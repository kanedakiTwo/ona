/**
 * PRO-271 · «Preguntar alergias y dieta al entrar en una casa» (Seguridad).
 *
 * Who in the household has told Mimoia their allergies and diet, and every
 * member's restrictions together for the menu.
 *
 * «Ha contestado» (answered) is: the person has restrictions saved (profile
 * or Mimo's memory) **or** the health-data consent in force. Restrictions are
 * only stored with that consent (PRO-21), and every screen that asks them
 * (the web sign-up, «Tu menú está listo», the profile and the new screen after
 * accepting an invitation) only saves with the box ticked; so consent in force
 * with nothing saved means «contestó que ninguna». No consent and nothing
 * saved means «no ha contestado» (WhatsApp sign-up that skipped the question,
 * a member who joined by invitation before PRO-271, consent withdrawn…).
 * PRO-347: «No tengo ninguna» said without the consent (`allergies_none_at`)
 * is an answer too: saying there are none stores no health data.
 *
 * Spec: specs/household.md → «Alergias y dieta al entrar en una casa».
 */
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { isHealthConsentActive } from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { profileFacts, userMemories, users } from '../db/schema.js'
import { mergeRestrictions } from './dietaryRestrictions.js'
import { menuOnlyRestrictions } from './menuOnlyRestrictions.js'
import { getPrimaryHouseholdId } from './scopeResolver.js'
import { householdMemberIds } from './tasteStore.js'

/** `GET /households/me/allergies` (mirrored in the web's `HouseholdAllergiesNotice`). */
export interface HouseholdAllergiesStatus {
  /** The caller has answered (allergies saved, or consent with «ninguna»). */
  meAnswered: boolean
  /** Other members who haven't answered, by username. */
  pending: string[]
  /** At least one person in the household has answered. */
  anyAnswered: boolean
}

export interface AllergyAnswerInput {
  restrictions?: readonly string[] | null
  memoryRestrictions?: unknown
  consentAt: Date | string | null
  withdrawnAt: Date | string | null
  /** «No tengo ninguna» without the consent (PRO-347). */
  noneAt?: Date | string | null
}

/** Pure: has this person answered the allergies and diet question? */
export function allergiesAnswered(p: AllergyAnswerInput): boolean {
  const saved = mergeRestrictions(p.restrictions, { restrictions: { value: p.memoryRestrictions } })
  if (saved.length > 0 || p.noneAt) return true
  return isHealthConsentActive(p.consentAt, p.withdrawnAt)
}

export interface AllergyMember extends AllergyAnswerInput {
  userId: string
  username: string
}

/** Pure: the household's status as `/menu` reads it. */
export function householdAllergiesStatus(members: readonly AllergyMember[], meId: string): HouseholdAllergiesStatus {
  const rows = members.map((m) => ({ userId: m.userId, username: m.username, answered: allergiesAnswered(m), isMe: m.userId === meId }))
  const me = rows.find((r) => r.isMe)
  return {
    meAnswered: me?.answered ?? false,
    pending: rows.filter((r) => !r.answered && !r.isMe).map((r) => r.username),
    anyAnswered: rows.some((r) => r.answered),
  }
}

async function loadMembers(userId: string, db: typeof defaultDb): Promise<AllergyMember[]> {
  const ids = await householdMemberIds(userId, db)
  const [profiles, memories] = await Promise.all([
    db
      .select({
        id: users.id,
        username: users.username,
        restrictions: users.restrictions,
        consentAt: users.healthConsentAt,
        withdrawnAt: users.healthConsentWithdrawnAt,
        noneAt: users.allergiesNoneAt,
      })
      .from(users)
      .where(inArray(users.id, ids)),
    db
      .select({ userId: userMemories.userId, key: userMemories.key, value: userMemories.value })
      .from(userMemories)
      .where(inArray(userMemories.userId, ids)),
  ])
  return profiles.map((p) => ({
    userId: p.id,
    username: p.username,
    restrictions: p.restrictions ?? [],
    memoryRestrictions: memories.find((m) => m.userId === p.id && m.key === 'restrictions')?.value,
    consentAt: p.consentAt,
    withdrawnAt: p.withdrawnAt,
    noneAt: p.noneAt,
  }))
}

export async function loadHouseholdAllergiesStatus(userId: string, db: typeof defaultDb = defaultDb): Promise<HouseholdAllergiesStatus> {
  return householdAllergiesStatus(await loadMembers(userId, db), userId)
}

/**
 * Pure: every member's restrictions in one list (deduped like
 * `mergeRestrictions`), the caller's first.
 */
export function unionMemberRestrictions(members: readonly Pick<AllergyMember, 'restrictions' | 'memoryRestrictions'>[]): string[] {
  const all: string[] = []
  for (const m of members) all.push(...mergeRestrictions(m.restrictions, { restrictions: { value: m.memoryRestrictions } }))
  return mergeRestrictions(all)
}

/**
 * Pure (PRO-1203): the allergies and diets of the people without an account
 * («Quién come», Mimo's «apunta que la pequeña…»): their ficha facts of type
 * `restrictions` in force (active, no end date or not reached).
 */
export function personRestrictionsInForce(
  facts: readonly { value: unknown; status: string; validUntil: Date | null }[],
  now: Date = new Date(),
): string[] {
  const all: string[] = []
  for (const f of facts) {
    if (f.status !== 'active' || (f.validUntil && f.validUntil.getTime() <= now.getTime())) continue
    if (Array.isArray(f.value)) for (const r of f.value) if (typeof r === 'string') all.push(r)
  }
  return mergeRestrictions(all)
}

/** The people without an account of the user's household (PRO-1203). */
export async function loadPersonRestrictions(userId: string, db: typeof defaultDb = defaultDb): Promise<string[]> {
  const householdId = await getPrimaryHouseholdId(userId, db)
  if (!householdId) return []
  const facts = await db
    .select({ value: profileFacts.value, status: profileFacts.status, validUntil: profileFacts.validUntil })
    .from(profileFacts)
    .where(and(
      eq(profileFacts.householdId, householdId),
      isNotNull(profileFacts.subjectPersonId),
      eq(profileFacts.type, 'restrictions'),
      eq(profileFacts.status, 'active'),
    ))
  return personRestrictionsInForce(facts)
}

/**
 * Everyone's allergies and diets in the household, for the weekly menu: the
 * owner generating the week must not bring back the shrimp a member said
 * they're allergic to. Since PRO-1203 also the people without an account
 * (a read error of those keeps the members': it never drops theirs).
 */
export async function loadHouseholdRestrictions(userId: string, db: typeof defaultDb = defaultDb, opts: { strict?: boolean } = {}): Promise<string[]> {
  const [members, persons] = await Promise.all([
    loadMembers(userId, db),
    opts.strict
      ? loadPersonRestrictions(userId, db)
      : loadPersonRestrictions(userId, db).catch((err) => {
        console.warn('[household-restrictions] people without an account:', (err as Error)?.message ?? err)
        return [] as string[]
      }),
  ])
  return mergeRestrictions([...unionMemberRestrictions(members), ...persons])
}

/**
 * PRO-305 (Seguridad): `own` (the menu owner's profile + memory restrictions)
 * plus every other member's, for every path that picks a recipe for the
 * household's menu — the weekly generator, «Cambiar al azar», adding a meal,
 * regenerating one dish and Mimo's `swap_meal`. A read error of the household
 * keeps the owner's own (never fails the pick). PRO-1041: plus the allergies
 * said to Mimo and not saved, while Mimo generates a menu with them
 * (`withMenuOnlyRestrictions`). PRO-1305: and, for 30 days, what any member
 * said in the chat and isn't saved (no permission, or no answer yet): every
 * menu of the household, the autopilot's too.
 * PRO-1378: `strict` (the paths that change a dish on their own) throws on a
 * read error instead, so nothing is picked without the household's rules.
 */
export async function withHouseholdRestrictions(
  own: readonly string[],
  userId: string,
  db: typeof defaultDb = defaultDb,
  load: (userId: string, db: typeof defaultDb) => Promise<string[]> = loadHouseholdRestrictions,
  pending: (userId: string, db: typeof defaultDb) => Promise<string[]> = loadSaidPending,
  opts: { strict?: boolean } = {},
): Promise<string[]> {
  const [saved, said] = await Promise.all([
    opts.strict ? load(userId, db) : load(userId, db).catch(() => [] as string[]),
    opts.strict ? pending(userId, db) : pending(userId, db).catch((err) => {
      console.warn('[household-restrictions] said in the chat:', (err as Error)?.message ?? err)
      return [] as string[]
    }),
  ])
  return mergeRestrictions([...own, ...saved, ...said, ...menuOnlyRestrictions()])
}

/** PRO-1305: the household members' allergies said in the chat and not saved, within their 30 days. */
export async function loadSaidPending(userId: string, db: typeof defaultDb = defaultDb): Promise<string[]> {
  const { loadHouseholdPending } = await import('./chatAllergies.js')
  return loadHouseholdPending(await householdMemberIds(userId, db), { db })
}
