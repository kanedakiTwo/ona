/**
 * Per-user monthly spend cap for the text advisor.
 *
 * The advisor chat (`POST /assistant/:userId/chat`) and WhatsApp call Claude
 * Sonnet 5.5 (Haiku 4.5 until 2026-10-12) — one request per tool round. Left unbounded, a chatty user is unbounded cost. This module meters
 * each turn's real token `usage` into a per-user, per-month running total
 * (micro-euros) and lets the route reject further turns once the configured
 * euro budget is spent. The month rolls over implicitly (same stateless
 * pattern as the image-generation quota) — no cron.
 *
 * Pricing is kept in USD (Anthropic's list price, the source of truth) and
 * converted to euros with a single `ADVISOR_EUR_PER_USD` knob, so re-pegging
 * the exchange rate or the budget is an env change, not a code change.
 */
import { eq, sql } from 'drizzle-orm'
import { db as defaultDb } from '../db/connection.js'
import { users } from '../db/schema.js'
import { env } from '../config/env.js'
import { mimoCapsFor } from './householdMimoCap.js'
import { capOverrideEur } from './capOverrides.js'
import { householdMimoCapEur } from './householdMimoCap.js'
import { NO_CAP_MICROS, underMonthlyPace } from './spendPace.js'
import { ACTIVE_PRICES } from '../config/pricing.js'
import { attributeCostToUser, currentCostChannel, recordCost } from './costLedger.js'
import { CLAUDE_MODEL } from '../config/models.js'
import { MIMO_UNCONFIRMED_CAP_EUR } from '@ona/shared'

type Db = typeof defaultDb

/** Model the advisor budget prices — keep in sync with `ASSISTANT_MODEL` in `services/assistant/engine.ts`. */
export const ADVISOR_PRICE_MODEL = CLAUDE_MODEL

/**
 * The assistant model's list price, USD per million tokens, read from the
 * shared price table (config/pricing.ts): Sonnet 5.5 is $2.00 input / $10.00
 * output; prompt-cache writes bill at 1.25× the input rate (5-minute
 * ephemeral: each household's context and history), 2× with the 1-hour TTL
 * (the fixed block, PRO-393), and cache reads at 0.1× (0.05× on Opus 5.5). A
 * `COST_PRICE_OVERRIDES` entry moves both the budget and the ledger, so they
 * never disagree.
 */
const MODEL_PRICE = ACTIVE_PRICES[`anthropic/${ADVISOR_PRICE_MODEL}`]
export const ASSISTANT_USD_PER_MTOK = {
  input: MODEL_PRICE.inputPerMTok!,
  output: MODEL_PRICE.outputPerMTok!,
  cacheWrite: MODEL_PRICE.cacheWritePerMTok!,
  cacheWrite1h: MODEL_PRICE.cacheWrite1hPerMTok ?? 2 * MODEL_PRICE.inputPerMTok!,
  cacheRead: MODEL_PRICE.cacheReadPerMTok!,
} as const

/** Normalised token counts pulled from one or more Anthropic responses. */
export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  /** Every cache write, both TTLs. */
  cacheWriteTokens: number
  /** The part of `cacheWriteTokens` written with the 1-hour TTL (Mimo's fixed block, PRO-393). */
  cacheWrite1hTokens?: number
  cacheReadTokens: number
}

/** One Mimo turn (PRO-393): its tokens plus how many model calls and tools it took. */
export interface TurnUsage extends TokenUsage {
  rounds?: number
  toolCalls?: number
}

export const EMPTY_USAGE: TokenUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheWrite1hTokens: 0,
  cacheReadTokens: 0,
}

/**
 * Fold an Anthropic `message.usage` block into a running `TokenUsage`. The SDK
 * field names are snake_case and cache fields may be absent — coalesce to 0.
 */
export function addAnthropicUsage(
  acc: TokenUsage,
  usage: {
    input_tokens?: number
    output_tokens?: number
    cache_creation_input_tokens?: number | null
    cache_read_input_tokens?: number | null
    /** Split of `cache_creation_input_tokens` by TTL. */
    cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null
  } | null
  | undefined,
): TokenUsage {
  if (!usage) return acc
  return {
    inputTokens: acc.inputTokens + (usage.input_tokens ?? 0),
    outputTokens: acc.outputTokens + (usage.output_tokens ?? 0),
    cacheWriteTokens: acc.cacheWriteTokens + (usage.cache_creation_input_tokens ?? 0),
    cacheWrite1hTokens: (acc.cacheWrite1hTokens ?? 0) + (usage.cache_creation?.ephemeral_1h_input_tokens ?? 0),
    cacheReadTokens: acc.cacheReadTokens + (usage.cache_read_input_tokens ?? 0),
  }
}

/** Pure: cost of a usage block in USD (the assistant model's list price). */
export function usageCostUsd(usage: TokenUsage): number {
  const write1h = Math.min(usage.cacheWrite1hTokens ?? 0, usage.cacheWriteTokens)
  return (
    (usage.inputTokens * ASSISTANT_USD_PER_MTOK.input +
      usage.outputTokens * ASSISTANT_USD_PER_MTOK.output +
      (usage.cacheWriteTokens - write1h) * ASSISTANT_USD_PER_MTOK.cacheWrite +
      write1h * ASSISTANT_USD_PER_MTOK.cacheWrite1h +
      usage.cacheReadTokens * ASSISTANT_USD_PER_MTOK.cacheRead) /
    1_000_000
  )
}

/** Pure: cost of a usage block in micro-euros (integer), given the FX rate. */
export function usageCostMicros(usage: TokenUsage, eurPerUsd: number): number {
  return Math.round(usageCostUsd(usage) * eurPerUsd * 1_000_000)
}

/** Current month bucket in `YYYY-MM` (UTC — matches the image-quota key). */
export function currentMonthKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7)
}

/** The monthly budget in micro-euros: the user's own cap if they have one (capOverrides.ts), else the configured one. */
export function budgetMicros(userId?: string): number {
  return Math.round((capOverrideEur(userId) ?? env.ADVISOR_MONTHLY_BUDGET_EUR) * 1_000_000)
}

/**
 * The monthly budget in micro-euros (householdMimoCap.ts): the person's own
 * cap, else their household's set by hand (PRO-1290), else their plan's
 * (Miguel, 2026-12-11: Plus 15 euros, anything else 6 euros). One read for the
 * household's cap and plan; a failed read gives the 6 €.
 */
export async function budgetMicrosFor(userId: string, db: Db = defaultDb): Promise<number> {
  return (await mimoBudgetFor(userId, db)).micros
}

/**
 * Pure: the cap in euros. A person's own cap wins; else the household's set by
 * hand, else the plan's; and while the email isn't confirmed (Correo
 * comprobado, specs/auth.md) never more than `MIMO_UNCONFIRMED_CAP_EUR`.
 */
export function mimoCapEur(i: { ownEur?: number | null; householdEur?: number; planEur: number; unconfirmed?: boolean }): number {
  if (i.ownEur != null) return i.ownEur
  const cap = i.householdEur ?? i.planEur
  return i.unconfirmed ? Math.min(cap, MIMO_UNCONFIRMED_CAP_EUR) : cap
}

/** The cap in micro-euros and whether it is the unconfirmed one's. */
export async function mimoBudgetFor(userId: string, db: Db = defaultDb): Promise<{ micros: number; unconfirmed: boolean }> {
  const own = capOverrideEur(userId)
  if (own != null) return { micros: Math.round(own * 1_000_000), unconfirmed: false }
  const caps = await mimoCapsFor(userId, db)
  return { micros: Math.round(mimoCapEur(caps) * 1_000_000), unconfirmed: caps.unconfirmed === true }
}

/** 18-nov: the share of the month's cap at which Mimo says it's running low. */
export const BUDGET_WARNING_SHARE = 0.8
/** The line added, once a month, to the reply that crosses it (credits, never euros). */
export const BUDGET_WARNING_LINE = 'Te quedan pocos créditos de Mimo este mes; se renuevan el día 1.'

/**
 * Pure: this turn (`addedMicros`) takes the month's spend from under 80 % of
 * the cap to 80 % or more. The spend only grows within a month, so it is
 * true once a month at most, with no state to keep.
 */
export function crossesBudgetWarning(spentBeforeMicros: number, addedMicros: number, budgetMicros: number): boolean {
  const line = budgetMicros * BUDGET_WARNING_SHARE
  return budgetMicros > 0 && addedMicros > 0 && spentBeforeMicros < line && spentBeforeMicros + addedMicros >= line
}

/**
 * This user's advisor spend so far this month, in micro-euros. Returns 0 when
 * the stored month key doesn't match the current month (the total has logically
 * reset even though the DB column hasn't been rewritten yet).
 */
export async function getMonthlySpendMicros(
  userId: string,
  db: Db = defaultDb,
  monthKey: string = currentMonthKey(),
): Promise<number> {
  const [row] = await db
    .select({
      key: users.advisorSpendMonthKey,
      micros: users.advisorSpendMicros,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!row || row.key !== monthKey) return 0
  return row.micros ?? 0
}

/**
 * Budget gate for the chat route. `exceeded` is true once the user has already
 * spent at least the monthly budget — the route should 429 before calling the
 * model. (A user just under the line may still run one more turn; the small
 * single-turn overage is acceptable for a soft cap.)
 *
 * Every channel calls this before any paid work, so it is also where a
 * WhatsApp turn learns whom to bill: the cost-ledger context of the turn is
 * attributed to `userId` (transcription, photo import and chat that follow).
 */
export async function checkAdvisorBudget(
  userId: string,
  db: Db = defaultDb,
): Promise<{ exceeded: boolean; spentMicros: number; budgetMicros: number; unconfirmed?: boolean }> {
  attributeCostToUser(userId)
  return advisorBudgetStatus(userId, db)
}

/** From this share of the cap on, the month's pace is read (a turn never takes anyone from under it past 80 %). */
const PACE_CHECK_SHARE = 0.5

/**
 * Mimo's budget for this user right now, without touching the cost context.
 *
 * D-1040 (spendPace.ts): from half the cap on, while the whole month's API
 * spend is under its pace line there is no cap — `budgetMicros` comes back as
 * NO_CAP_MICROS, so the user isn't stopped and neither the 80 % line nor the
 * cap notice goes out. A cap of 0 still means «no Mimo».
 */
export async function advisorBudgetStatus(
  userId: string,
  db: Db = defaultDb,
  opts: { underPace?: () => Promise<boolean> } = {},
): Promise<{ exceeded: boolean; spentMicros: number; budgetMicros: number; unconfirmed?: boolean }> {
  const { micros: limit, unconfirmed } = await mimoBudgetFor(userId, db)
  const spentMicros = await getMonthlySpendMicros(userId, db)
  // The unconfirmed cap is a cap whatever the month's pace (it is there against made-up emails).
  if (!unconfirmed && limit > 0 && spentMicros >= limit * PACE_CHECK_SHARE) {
    const underPace = opts.underPace ?? (() => underMonthlyPace({ db }))
    if (await underPace()) return { exceeded: false, spentMicros, budgetMicros: NO_CAP_MICROS }
  }
  return { exceeded: spentMicros >= limit, spentMicros, budgetMicros: limit, ...(unconfirmed ? { unconfirmed } : {}) }
}

/**
 * Add one turn's cost to the user's monthly total (returns the micro-euros
 * added; 0 when nothing was). Atomic increment-or-reset:
 * if the stored month key is the current month we add to it, otherwise we
 * start a fresh month at this turn's cost. No-op when the turn cost rounds to
 * zero (e.g. a fully cache-read turn on a tiny prompt).
 *
 * Also appends the turn to the cost ledger (`cost_events`, fire-and-forget)
 * under `feature` — `whatsapp_chat` inside a WhatsApp turn, `telegram_chat`
 * inside a Telegram one (PRO-313), `assistant_chat` otherwise — so business metrics see the same spend the budget meters.
 */
/** The cost-ledger feature of one Mimo turn, by the channel it ran in. */
export function chatFeatureFor(channel: string | null): 'assistant_chat' | 'whatsapp_chat' | 'telegram_chat' {
  return channel === 'whatsapp' ? 'whatsapp_chat' : channel === 'telegram' ? 'telegram_chat' : 'assistant_chat'
}

export async function recordAdvisorUsage(
  userId: string,
  usage: TurnUsage,
  db: Db = defaultDb,
  feature: 'assistant_chat' | 'whatsapp_chat' | 'telegram_chat' = chatFeatureFor(currentCostChannel()),
  opts: { countsTowardBudget?: boolean } = {},
): Promise<number> {
  // «Mimo remoto» (PRO-1102): the office answered the turn, nothing was paid.
  if (env.MIMO_REMOTO) return 0
  recordCost({ feature, provider: 'anthropic', model: ADVISOR_PRICE_MODEL, units: { ...usage }, userId })
  // 18-nov: the WhatsApp sign-up and its first menu are in the ledger, not in the cap.
  if (opts.countsTowardBudget === false) return 0
  const micros = usageCostMicros(usage, env.ADVISOR_EUR_PER_USD)
  if (micros <= 0) return 0
  const monthKey = currentMonthKey()
  await db.execute(sql`
    UPDATE users SET
      advisor_spend_micros = CASE
        WHEN advisor_spend_month_key = ${monthKey} THEN advisor_spend_micros + ${micros}
        ELSE ${micros}
      END,
      advisor_spend_month_key = ${monthKey}
    WHERE id = ${userId}::uuid
  `)
  return micros
}
