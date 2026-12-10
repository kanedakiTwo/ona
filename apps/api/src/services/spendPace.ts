/**
 * D-1040 (Miguel, 2026-12-10) — the month's API budget as a pace line.
 *
 * Mimoia's Anthropic bill is paid first with a monthly credit that expires if
 * it isn't used. So the month has a line: the part of the budget
 * (`API_MONTHLY_BUDGET_EUR`) that should be spent by today to end the month
 * on budget, `budget × day of the month / days in the month` (Madrid). While
 * the whole month's Anthropic spend in the cost ledger — households, system
 * jobs and internal accounts alike — is under that line, nobody is held to a
 * personal cap: not Mimo's (advisorBudget.ts), not the one on all paid AI
 * (spendCap.ts), whichever figure it has (general, household's, person's).
 * Once the total reaches the line, the caps are back for whoever is over
 * theirs. The rule never spends past the budget by itself: it only lets
 * through what the line still has room for.
 *
 * It is read only for someone close to or over a cap (one SUM over the
 * month's ledger). Budget 0 turns the rule off; a ledger error leaves the
 * personal caps on. Specs: advisor.md → Cost guardrail, metrics.md → `apiPace`.
 */
import { sql } from 'drizzle-orm'
import { env } from '../config/env.js'
import { db as defaultDb } from '../db/connection.js'
import { madridMonthStartUtc } from './costLedger.js'
import { madridParts } from './madridTime.js'

type Db = typeof defaultDb

/** The budget a cap check returns while the month is under the pace: no cap, so no notice ever fires. */
export const NO_CAP_MICROS = Number.MAX_SAFE_INTEGER

/** Pure: what should be spent by today (counted whole) to end the Madrid month on `budgetEur`. */
export function paceLineEur(now: Date, budgetEur: number): number {
  const [year, month, day] = madridParts(now).isoDate.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return (budgetEur * day) / daysInMonth
}

/** The whole month's Anthropic spend in the ledger (Madrid month), in EUR: every user and the system's own calls. */
export async function monthAnthropicSpendEur(now: Date = new Date(), db: Db = defaultDb): Promise<number> {
  const res = await db.execute(sql`
    SELECT COALESCE(SUM(cost_micros), 0)::bigint AS micros
      FROM cost_events
     WHERE provider = 'anthropic' AND created_at >= ${madridMonthStartUtc(now)}
  `)
  return Number((res.rows[0] as { micros?: string | number } | undefined)?.micros ?? 0) / 1_000_000
}

export interface PaceOptions {
  now?: Date
  db?: Db
  budgetEur?: number
  spent?: (now: Date) => Promise<number>
}

/** Is the month's spend under the pace line? False with the rule off or when the ledger can't be read. */
export async function underMonthlyPace(opts: PaceOptions = {}): Promise<boolean> {
  const budgetEur = opts.budgetEur ?? env.API_MONTHLY_BUDGET_EUR
  if (!(budgetEur > 0)) return false
  const now = opts.now ?? new Date()
  try {
    const spentEur = opts.spent ? await opts.spent(now) : await monthAnthropicSpendEur(now, opts.db ?? defaultDb)
    return spentEur < paceLineEur(now, budgetEur)
  } catch (err) {
    console.warn('[spendPace] ledger read failed, personal caps apply:', (err as Error)?.message ?? err)
    return false
  }
}

export interface ApiPace {
  /** AAAA-MM in Madrid. */
  mes: string
  presupuestoEur: number
  lineaEur: number
  gastadoEur: number
  /** True while nobody is held to a personal cap. */
  porDebajo: boolean
}

const cents = (eur: number) => Math.round(eur * 100) / 100

/** `apiPace` of `/admin/metrics`: where the month's spend is against the line. */
export async function loadApiPace(opts: Omit<PaceOptions, 'budgetEur'> = {}): Promise<ApiPace> {
  const now = opts.now ?? new Date()
  const budgetEur = env.API_MONTHLY_BUDGET_EUR > 0 ? env.API_MONTHLY_BUDGET_EUR : 0
  const spentEur = opts.spent ? await opts.spent(now) : await monthAnthropicSpendEur(now, opts.db ?? defaultDb)
  const lineEur = paceLineEur(now, budgetEur)
  return {
    mes: madridParts(now).isoDate.slice(0, 7),
    presupuestoEur: budgetEur,
    lineaEur: cents(lineEur),
    gastadoEur: cents(spentEur),
    porDebajo: budgetEur > 0 && spentEur < lineEur,
  }
}
