import { env } from '../config/env.js'
import { db as defaultDb } from '../db/connection.js'
import { getUserMonthlySpendEur } from './costLedger.js'
import { mimoCapsFor } from './householdMimoCap.js'
import { capOverrideEur } from './capOverrides.js'
import { householdMimoCapEur } from './householdMimoCap.js'
import { underMonthlyPace } from './spendPace.js'

export interface SpendCapStatus {
  exceeded: boolean
  spentEur: number
  capEur: number
}

/**
 * Has this user used up this month's AI allowance? The sum comes from the
 * cost ledger (every paid provider call writes a cost_events row), so one cap
 * covers chat, WhatsApp, voice, transcription, imports, nutrition estimates
 * and images. `capEur <= 0` disables it. Fails open on a ledger error (the
 * per-feature limits still apply): a DB hiccup must not take the app down.
 *
 * D-1040 (spendPace.ts): someone over the cap is not stopped while the whole
 * month's API spend is under its pace line; the pace is read only then.
 */
export async function spendCapStatus(
  userId: string,
  opts: {
    capEur?: number
    now?: Date
    db?: any
    spent?: (userId: string, now: Date) => Promise<number>
    underPace?: (now: Date) => Promise<boolean>
  } = {},
): Promise<SpendCapStatus> {
  const capEur = opts.capEur ?? capOverrideEur(userId) ?? (await generalCapEur(userId, opts.db ?? defaultDb))
  if (!(capEur > 0)) return { exceeded: false, spentEur: 0, capEur }
  const now = opts.now ?? new Date()
  try {
    const spentEur = opts.spent
      ? await opts.spent(userId, now)
      : await getUserMonthlySpendEur(userId, now, opts.db ?? defaultDb)
    if (spentEur < capEur) return { exceeded: false, spentEur, capEur }
    const underPace = opts.underPace ?? ((at: Date) => underMonthlyPace({ now: at, db: opts.db ?? defaultDb }))
    return { exceeded: !(await underPace(now)), spentEur, capEur }
  } catch (err) {
    console.warn('[spendCap] ledger read failed, allowing:', (err as Error)?.message ?? err)
    return { exceeded: false, spentEur: 0, capEur }
  }
}

/**
 * The general cap, raised to the person's Mimo cap when that is higher: the
 * household's set by hand (PRO-1290), else their plan's (Plus 15 euros > 10 euros,
 * Miguel 2026-12-11). Mimo's cap is never stopped here first.
 */
async function generalCapEur(userId: string, db: any): Promise<number> {
  const general = env.USER_MONTHLY_SPEND_CAP_EUR
  if (!(general > 0)) return general
  const caps = await mimoCapsFor(userId, db)
  return Math.max(general, caps.householdEur ?? caps.planEur)
}

/** What the user reads when the cap on all paid AI stops a route (no figure: users never see euros). */
export function spendCapMessage(): string {
  return 'Has llegado al límite de uso de la IA de este mes. Se renueva el día 1.'
}
