/**
 * User-memory store — thin wrapper around the `user_memories` table that
 * validates every write against the per-key Zod schema in @ona/shared.
 *
 * PRO-316 (D-064, D-110): the ficha del hogar is the one source of what we
 * know about a person. Every write and every delete here also writes the
 * ficha, in the same transaction (`mirrorMemoryWrite` / `mirrorMemoryDelete`,
 * services/profile/writer.ts), with its history row; `user_memories` stays as
 * a mirror while the menu generator still reads it.
 *
 * Reads are cheap (one indexed lookup per user); the advisor caches the
 * digest per session so we don't fetch on every skill invocation.
 */
import { eq, and } from 'drizzle-orm'
import { db } from '../db/connection.js'
import { userMemories, users } from '../db/schema.js'
import { HealthConsentRequiredError, ReligionConsentRequiredError, assertReligionConsent, loadConsentScope } from './healthConsent.js'
import { mirrorMemoryDelete, mirrorMemoryWrite, type FactSignal } from './profile/writer.js'
import {
  isHealthMemoryKey,
  isNoConsentDiet,
  isReligiousDiet,
  validateMemoryFactValue,
  buildMemoryDigestText,
  type MemoryKey,
  type MemorySource,
  type MemoryFact,
  type UserMemory,
} from '@ona/shared'

export class UnknownMemoryKeyError extends Error {
  constructor(key: string) {
    super(`Unknown memory key: ${key}`)
    this.name = 'UnknownMemoryKeyError'
  }
}

export class MemoryValueValidationError extends Error {
  constructor(public readonly key: string, public readonly reason: string) {
    super(`Invalid value for ${key}: ${reason}`)
    this.name = 'MemoryValueValidationError'
  }
}

function rowToFact(row: typeof userMemories.$inferSelect): MemoryFact {
  return {
    key: row.key as MemoryKey,
    value: row.value,
    source: row.source as MemorySource,
    confidence: row.confidence,
    updatedAt: row.updatedAt.toISOString(),
  }
}

/**
 * Load every memory fact for the user as a key-indexed object. Missing
 * keys are absent (no nulls) so the frontend can use `memory?.key?.value`
 * without juggling undefined vs null.
 */
export async function getMemoryForUser(userId: string): Promise<UserMemory> {
  const rows = await db.select().from(userMemories).where(eq(userMemories.userId, userId))
  const out: UserMemory = {}
  for (const row of rows) {
    out[row.key as MemoryKey] = rowToFact(row)
  }
  return out
}

export { HealthConsentRequiredError, ReligionConsentRequiredError }

/**
 * Health keys (physical.*, restrictions) need the art. 9 consent (PRO-21);
 * a diet for religious reasons, the consent text that names it (E-19).
 * Returns whether the user has the consent.
 */
async function assertHealthConsentFor(userId: string, facts: ReadonlyArray<{ key: string; value: unknown }>, opts?: MemoryWriteOptions): Promise<boolean> {
  if (!facts.some((f) => isHealthMemoryKey(f.key))) return false
  // PRO-1305: the allergies said in the chat, under the chat's one-time permission (checked by the caller).
  if (opts?.chatAllergyPermit && facts.every((f) => f.key === 'restrictions')) return true
  // 2026-12-11 (Legal): each with its own scope — the physical data with theirs, «vegetariano»,
  // «vegano» and «sin alcohol» with none, the rest of the restrictions with the health one.
  const scope = await loadConsentScope(userId)
  for (const f of facts) {
    if (!isHealthMemoryKey(f.key)) continue
    if (f.key === 'restrictions') {
      const list = Array.isArray(f.value) ? f.value : [f.value]
      if (!scope.health && list.some((r) => typeof r !== 'string' || (!isNoConsentDiet(r) && !isReligiousDiet(r)))) throw new HealthConsentRequiredError()
      if (!scope.health && !scope.religion && list.some((r) => typeof r === 'string' && isReligiousDiet(r))) throw new HealthConsentRequiredError()
      await assertReligionConsent(userId, f.value)
    } else if (!scope.physical) throw new HealthConsentRequiredError()
  }
  return true
}

/** Where a memory write comes from (the ficha's evidence). Without one, from the source. */
export interface MemoryWriteOptions {
  signal?: FactSignal
  /**
   * PRO-1305: `restrictions` only, written by `chatAllergies` under the
   * permission for the allergies said in the chat (the web box or the
   * chat's one-time «Sí, doy mi permiso»), also from WhatsApp.
   */
  chatAllergyPermit?: boolean
}

function signalFor(source: MemorySource, opts?: MemoryWriteOptions): FactSignal {
  if (opts?.signal) return opts.signal
  return source === 'onboarding' ? 'onboarding' : source === 'inferred' ? 'chat' : 'profile'
}

/**
 * `household.adults` / `household.kids_2_to_10` are also the account's counts
 * (`users.adults` / `users.kidsCount`), the ones the profile, the shopping
 * list and the menu read: what Mimo notes («tenemos dos niños») lands there
 * too (2026-10-22: a tester's kids were in WhatsApp but not in her profile).
 */
export function householdCountsPatch(key: string, value: unknown): { adults: number } | { kidsCount: number } | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null
  if (key === 'household.adults') return value >= 1 ? { adults: value } : null
  if (key === 'household.kids_2_to_10') return value >= 0 ? { kidsCount: value } : null
  return null
}

/** Same transaction as the memory write. Also used by the ficha when it edits these keys. */
export async function syncHouseholdCounts(tx: any, userId: string, facts: ReadonlyArray<{ key: string; value: unknown }>): Promise<void> {
  const patch = Object.assign({}, ...facts.map((f) => householdCountsPatch(f.key, f.value) ?? {}))
  if (Object.keys(patch).length === 0) return
  await tx.update(users).set(patch).where(eq(users.id, userId))
}

/**
 * The other way round: counts changed in the profile (or with
 * `update_household`) refresh the memory copies, when there are any, so Mimo
 * doesn't keep reading the old ones.
 */
export async function alignHouseholdMemory(userId: string, counts: { adults?: number | null; kidsCount?: number | null }): Promise<void> {
  const memory = await getMemoryForUser(userId)
  const facts: Array<{ key: string; value: number }> = []
  const adults = memory['household.adults']
  const kids = memory['household.kids_2_to_10']
  if (typeof counts.adults === 'number' && adults && adults.value !== counts.adults) facts.push({ key: 'household.adults', value: counts.adults })
  if (typeof counts.kidsCount === 'number' && kids && kids.value !== counts.kidsCount) facts.push({ key: 'household.kids_2_to_10', value: counts.kidsCount })
  if (facts.length > 0) await setMemoryBatch(userId, facts, 'manual', { signal: 'profile' })
}

/**
 * Upsert one fact. Throws if the key is unknown or the value fails its
 * schema. Returns the resulting fact (for the route's response).
 */
export async function setMemoryFact(
  userId: string,
  key: string,
  value: unknown,
  source: MemorySource = 'manual',
  confidence: number = 1,
  opts?: MemoryWriteOptions,
): Promise<MemoryFact> {
  const v = validateMemoryFactValue(key, value)
  if (!v.ok) {
    if (v.reason.startsWith('unknown')) throw new UnknownMemoryKeyError(key)
    throw new MemoryValueValidationError(key, v.reason)
  }
  const consent = await assertHealthConsentFor(userId, [v])
  const signal = signalFor(source, opts)
  const review = v.key === 'restrictions' ? await menuReviewAfterSave(userId) : null
  const fact = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(userMemories)
      .values({
        userId,
        key: v.key,
        value: v.value as object,
        source,
        confidence,
      })
      .onConflictDoUpdate({
        target: [userMemories.userId, userMemories.key],
        set: {
          value: v.value as object,
          source,
          confidence,
          updatedAt: new Date(),
        },
      })
      .returning()
    await mirrorMemoryWrite(tx, { userId, memoryId: row.id, key: v.key, value: v.value, source, confidence, signal, hasHealthConsent: consent, chatAllergyPermit: opts?.chatAllergyPermit === true })
    await syncHouseholdCounts(tx, userId, [v])
    return rowToFact(row)
  })
  await review?.()
  return fact
}

/**
 * Bulk-upsert helper for the voice-onboarding flow + the assistant's
 * `update_memory` skill. Each fact is validated independently; the first
 * failure rolls back the whole batch so the user never ends up with a
 * half-written memory.
 *
 * A fact may carry its own `source` (PRO-201: the diet a person tells Mimo is
 * theirs, `manual`, in a batch Mimo otherwise writes as `inferred`).
 */
export async function setMemoryBatch(
  userId: string,
  facts: Array<{ key: string; value: unknown; confidence?: number; source?: MemorySource }>,
  source: MemorySource = 'manual',
  opts?: MemoryWriteOptions,
): Promise<UserMemory> {
  // Validate everything first — fail fast outside the transaction so the
  // 400 includes the offending key.
  const validated: Array<{ key: MemoryKey; value: unknown; confidence: number; source: MemorySource }> = []
  for (const f of facts) {
    const v = validateMemoryFactValue(f.key, f.value)
    if (!v.ok) {
      if (v.reason.startsWith('unknown')) throw new UnknownMemoryKeyError(f.key)
      throw new MemoryValueValidationError(f.key, v.reason)
    }
    validated.push({ key: v.key, value: v.value, confidence: f.confidence ?? 1, source: f.source ?? source })
  }
  const consent = await assertHealthConsentFor(userId, validated, opts)
  const signal = signalFor(source, opts)
  const review = validated.some((f) => f.key === 'restrictions') ? await menuReviewAfterSave(userId) : null
  await db.transaction(async (tx) => {
    for (const f of validated) {
      const [row] = await tx
        .insert(userMemories)
        .values({
          userId,
          key: f.key,
          value: f.value as object,
          source: f.source,
          confidence: f.confidence,
        })
        .onConflictDoUpdate({
          target: [userMemories.userId, userMemories.key],
          set: {
            value: f.value as object,
            source: f.source,
            confidence: f.confidence,
            updatedAt: new Date(),
          },
        })
        .returning({ id: userMemories.id })
      await mirrorMemoryWrite(tx, { userId, memoryId: row.id, key: f.key, value: f.value, source: f.source, confidence: f.confidence, signal, hasHealthConsent: consent })
    }
    await syncHouseholdCounts(tx, userId, validated)
  })
  await review?.()
  return await getMemoryForUser(userId)
}

/**
 * PRO-364: `restrictions` saved (Mimo, `/memory`, the fridge question) → the
 * household's saved menus from today on drop what no longer fits. Called
 * before the write (PRO-1067: the restrictions from before tell the review
 * what was just saved); the function it returns runs the review after it.
 * Imported lazily: the review reads the memory through this module.
 */
async function menuReviewAfterSave(userId: string): Promise<() => Promise<void>> {
  const { householdRestrictionsBefore, reviewHouseholdMenusSafely } = await import('./menuRestrictionsReview.js')
  const before = await householdRestrictionsBefore(userId)
  return async () => {
    await reviewHouseholdMenusSafely(userId, before)
  }
}

export async function deleteMemoryFact(userId: string, key: string, opts?: MemoryWriteOptions): Promise<void> {
  // PRO-1285: taking the restrictions away drops the warnings they left in the menus.
  const review = key === 'restrictions' ? await menuReviewAfterSave(userId) : null
  await db.transaction(async (tx) => {
    await tx
      .delete(userMemories)
      .where(and(eq(userMemories.userId, userId), eq(userMemories.key, key)))
    await mirrorMemoryDelete(tx, { userId, key, signal: opts?.signal ?? 'profile' })
  })
  await review?.()
}

/**
 * Compose the Spanish-language digest the advisor injects into its system
 * prompt. Stable shape — the prompt-cache assumes the digest only changes
 * when the user edits a memory fact, so don't reorder lines casually.
 */
export async function buildMemoryDigest(userId: string): Promise<string> {
  const memory = await getMemoryForUser(userId)
  return buildMemoryDigestText(memory)
}

/** Drop every memory fact for a user (used by test cleanup, not production). */
export async function clearMemoryForUser(userId: string): Promise<void> {
  await db.delete(userMemories).where(eq(userMemories.userId, userId))
}
