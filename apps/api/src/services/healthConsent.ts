/**
 * Explicit consent for health data (RGPD art. 9.2.a, PRO-21).
 *
 * Health data = allergies / intolerances / restrictions and the physical
 * profile (sex, age, weight, height, activity). It lives in four places: the
 * `users` columns, `user_memories` (physical.*, restrictions), the profile
 * page's copy in `user_settings.template` and whatever the assistant writes
 * through those. Without consent none of them may hold it; withdrawing the
 * consent wipes all four.
 */
import { and, eq, inArray } from 'drizzle-orm'
import {
  HEALTH_CONSENT_SHORT_VERSION,
  HEALTH_CONSENT_VERSION,
  HEALTH_MEMORY_KEYS,
  HEALTH_PROFILE_FIELDS,
  PHYSICAL_CONSENT_VERSION,
  RELIGION_CONSENT_VERSION,
  consentCoversPhysical,
  consentCoversReligiousDiet,
  isHealthConsentActive,
  isNoConsentDiet,
  isReligiousDiet,
  needsHealthConsentPrompt,
  type HealthConsentState,
} from '@ona/shared'
import { db } from '../db/connection.js'
import { profileChanges, profileFacts, userMemories, users, userSettings } from '../db/schema.js'
import { env } from '../config/env.js'
import { ensureErasureLog, recordErasure } from './erasureLog.js'
import { clearPending, hasChatPermission } from './chatAllergies.js'

/**
 * WhatsApp is not for special-category data (Meta's terms 4.2, PRO-24): over
 * WhatsApp health data is never stored, consent or not — still so on
 * Telegram (LEG-35). PRO-1305 (D-1025): on WhatsApp allergies, intolerances
 * and food not eaten for health are, with the chat's one-time permission
 * (chatAllergies.ts); the physical data and a religious diet still aren't.
 */
export const WHATSAPP_HEALTH_DATA_REPLY = `Por WhatsApp no guardo datos de salud (alergias, intolerancias, restricciones ni datos físicos). Añádelos en tu perfil de la web: ${env.WEB_PUBLIC_URL}/profile`

/** PRO-1305: what WhatsApp still doesn't store (the allergies go through the chat's permission). */
export const WHATSAPP_PHYSICAL_DATA_REPLY = `Por WhatsApp no guardo datos de salud físicos (edad, sexo, peso, altura, actividad) ni una dieta por motivos religiosos. Añádelos en tu perfil de la web: ${env.WEB_PUBLIC_URL}/profile`

/** The refusal for health data over WhatsApp: the physical one where the chat takes allergies, the old one on Telegram. */
export function whatsappHealthReply(ctx: { surface?: string }): string {
  return ctx.surface === 'telegram' ? WHATSAPP_HEALTH_DATA_REPLY : WHATSAPP_PHYSICAL_DATA_REPLY
}

/** What the assistant says when asked to store health data without consent. */
export const HEALTH_CONSENT_SKILL_REPLY = `No lo he guardado: las alergias, intolerancias y datos físicos son datos de salud y solo los guardo si das tu consentimiento en tu perfil: ${env.WEB_PUBLIC_URL}/profile`

/**
 * PRO-1041: the web link for the consent, on «Tus alergias y tu dieta», with
 * `restrictions` already marked (the box stays unticked). They go in the
 * fragment (`#marcar=`): browsers never send it, so no server log keeps
 * them. `next=/menu`: after saving, the page offers to remake this week.
 */
export function healthConsentLink(restrictions: readonly string[] = []): string {
  const base = `${env.WEB_PUBLIC_URL}/profile/casa/alergias?next=%2Fmenu`
  const marked = [...new Set(restrictions.map((r) => r.trim().toLowerCase()).filter((r) => r && r.length <= 40))].slice(0, 8)
  return marked.length > 0 ? `${base}#marcar=${marked.map(encodeURIComponent).join(',')}` : base
}

/**
 * PRO-1041: what Mimo says when someone tells it an allergy it can't save
 * (no consent, or over WhatsApp): the link with it already marked, and that
 * the menu it generates applies it meanwhile.
 */
export function saidAllergyReply(restrictions: readonly string[], channel?: string): string {
  const why = channel === 'whatsapp'
    ? 'Por WhatsApp no guardo datos de salud (alergias, intolerancias ni restricciones)'
    : 'No lo he guardado: las alergias e intolerancias son datos de salud y solo los guardo con tu consentimiento'
  return `${why}. Para guardarlo, abre este enlace: ya va marcado y solo tienes que dar tu permiso: ${healthConsentLink(restrictions)} Mientras no este guardado, el menu que te genere lo aplica igualmente (solo ese menu).`
}

/** …and a diet for religious reasons under a consent text that didn't name it (v1, Legal E-19). */
export const RELIGION_CONSENT_SKILL_REPLY = `No lo he guardado: para guardar una dieta por motivos religiosos (como halal) necesito que aceptes el texto nuevo del consentimiento en tu perfil: ${env.WEB_PUBLIC_URL}/profile`

export const RELIGION_CONSENT_MESSAGE = 'Para guardar una dieta por motivos religiosos (como halal) necesitas aceptar el texto nuevo del consentimiento en tu perfil.'

export class HealthConsentRequiredError extends Error {
  readonly code: string = 'HEALTH_CONSENT_REQUIRED'
  constructor(message = 'Para guardar datos de salud necesitas dar tu consentimiento en tu perfil.') {
    super(message)
    this.name = 'HealthConsentRequiredError'
  }
}

export class ReligionConsentRequiredError extends HealthConsentRequiredError {
  override readonly code = 'RELIGION_CONSENT_REQUIRED'
  constructor() {
    super(RELIGION_CONSENT_MESSAGE)
    this.name = 'ReligionConsentRequiredError'
  }
}

/** Pure: the religious diets in a list of restrictions («halal», «soy musulmán»). */
export function religiousDietsIn(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && isReligiousDiet(v)) : []
}

export async function getHealthConsent(userId: string): Promise<HealthConsentState | null> {
  const [u] = await db
    .select({
      sex: users.sex,
      age: users.age,
      weight: users.weight,
      height: users.height,
      activityLevel: users.activityLevel,
      restrictions: users.restrictions,
      consentAt: users.healthConsentAt,
      version: users.healthConsentVersion,
      withdrawnAt: users.healthConsentWithdrawnAt,
      religionAt: users.religionConsentAt,
      religionWithdrawnAt: users.religionConsentWithdrawnAt,
      physicalAt: users.physicalConsentAt,
      physicalWithdrawnAt: users.physicalConsentWithdrawnAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!u) return null
  const scope = consentScope(u)
  const memoryRows = await db
    .select({ key: userMemories.key })
    .from(userMemories)
    .where(and(eq(userMemories.userId, userId), inArray(userMemories.key, [...HEALTH_MEMORY_KEYS])))
    .limit(1)
  const hasHealthData =
    u.sex != null ||
    u.age != null ||
    u.weight != null ||
    u.height != null ||
    (u.activityLevel != null && u.activityLevel !== 'none') ||
    (u.restrictions?.length ?? 0) > 0 ||
    memoryRows.length > 0
  return {
    active: isHealthConsentActive(u.consentAt, u.withdrawnAt),
    consentAt: u.consentAt?.toISOString() ?? null,
    version: u.version,
    withdrawnAt: u.withdrawnAt?.toISOString() ?? null,
    hasHealthData,
    // PRO-1305: allergies saved under the chat's permission don't bring the web's one-time screen.
    // 2026-12-11: nor «vegetariano» on its own, which needs no permission any more.
    needsPrompt:
      needsHealthConsentPrompt({ hasHealthData: hasHealthData && !onlyNoConsentData(u), consentAt: u.consentAt, withdrawnAt: u.withdrawnAt }) &&
      !(await hasChatPermission(userId)),
    religionActive: isHealthConsentActive(u.religionAt, u.religionWithdrawnAt),
    physicalActive: scope.physical,
    physicalOwnActive: isHealthConsentActive(u.physicalAt, u.physicalWithdrawnAt),
  }
}

/** Only diets that need no permission (and nothing physical): no one-time «do you consent?» screen for them. */
function onlyNoConsentData(u: { sex: unknown; age: unknown; weight: unknown; height: unknown; activityLevel: unknown; restrictions: string[] | null }): boolean {
  const physical = u.sex != null || u.age != null || u.weight != null || u.height != null || (u.activityLevel != null && u.activityLevel !== 'none')
  return !physical && (u.restrictions ?? []).every(isNoConsentDiet)
}

/** What each permission in force lets save (Legal, 2026-12-11): pure, from the `users` record. */
export interface ConsentScope {
  /** Allergies and intolerances (any health version in force). */
  health: boolean
  /** A religious diet: v2/v3 in force, or its own permission. */
  religion: boolean
  /** Age, sex, weight, height, activity: v1–v3 in force, or their own permission. */
  physical: boolean
}

export function consentScope(u: {
  consentAt: Date | string | null
  version: string | null
  withdrawnAt: Date | string | null
  religionAt?: Date | string | null
  religionWithdrawnAt?: Date | string | null
  physicalAt?: Date | string | null
  physicalWithdrawnAt?: Date | string | null
}): ConsentScope {
  const health = isHealthConsentActive(u.consentAt, u.withdrawnAt)
  return {
    health,
    religion: (health && consentCoversReligiousDiet(u.version)) || isHealthConsentActive(u.religionAt ?? null, u.religionWithdrawnAt ?? null),
    physical: (health && consentCoversPhysical(u.version)) || isHealthConsentActive(u.physicalAt ?? null, u.physicalWithdrawnAt ?? null),
  }
}

export async function loadConsentScope(userId: string): Promise<ConsentScope> {
  const [u] = await db
    .select({
      consentAt: users.healthConsentAt,
      version: users.healthConsentVersion,
      withdrawnAt: users.healthConsentWithdrawnAt,
      religionAt: users.religionConsentAt,
      religionWithdrawnAt: users.religionConsentWithdrawnAt,
      physicalAt: users.physicalConsentAt,
      physicalWithdrawnAt: users.physicalConsentWithdrawnAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  return u ? consentScope(u) : { health: false, religion: false, physical: false }
}

/**
 * Pure: may this restriction be stored under these permissions? «Vegetariano»,
 * «vegano» and «sin alcohol» always (Legal, 2026-12-11); a religious diet with
 * its permission; the rest (allergies, intolerances) with the health one.
 */
export function restrictionAllowed(r: string, scope: ConsentScope): boolean {
  if (isNoConsentDiet(r)) return true
  if (isReligiousDiet(r)) return scope.religion
  return scope.health
}

/** Pure: the restrictions these permissions let store, in order. */
export function allowedRestrictions(list: readonly string[], scope: ConsentScope): string[] {
  return list.filter((r) => restrictionAllowed(r, scope))
}

export async function hasHealthConsent(userId: string): Promise<boolean> {
  const [u] = await db
    .select({ consentAt: users.healthConsentAt, withdrawnAt: users.healthConsentWithdrawnAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  return !!u && isHealthConsentActive(u.consentAt, u.withdrawnAt)
}

/** A diet for religious reasons may be saved: the health consent names it (v2, v3) or its own permission (2026-12-11). */
export async function healthConsentCoversReligion(userId: string): Promise<boolean> {
  return (await loadConsentScope(userId)).religion
}

/** The physical data may be saved: v1–v3 in force, or their own permission given in Perfil (2026-12-11). */
export async function hasPhysicalConsent(userId: string): Promise<boolean> {
  return (await loadConsentScope(userId)).physical
}

/** Throws when `restrictions` hold a religious diet the user's consent doesn't cover yet. */
export async function assertReligionConsent(userId: string, restrictions: unknown): Promise<void> {
  if (religiousDietsIn(restrictions).length > 0 && !(await healthConsentCoversReligion(userId))) throw new ReligionConsentRequiredError()
}

/**
 * Record the consent. `short`: the sign-up's one line (v4, 2026-12-11); else
 * the full text of Perfil and the one-time screen (v3). A v4 never replaces a
 * v1–v3 in force (it covers less: Legal, «a quien ya lo dio no se le vuelve a
 * preguntar»).
 */
export async function grantHealthConsent(userId: string, opts: { short?: boolean } = {}): Promise<void> {
  if (opts.short) {
    const scope = await loadConsentScope(userId)
    if (scope.health) return
  }
  await db
    .update(users)
    .set({ healthConsentAt: new Date(), healthConsentVersion: opts.short ? HEALTH_CONSENT_SHORT_VERSION : HEALTH_CONSENT_VERSION })
    .where(eq(users.id, userId))
}

/** «Halal»'s own permission (`religion-v1`), from its line in the sign-up. */
export async function grantReligionConsent(userId: string): Promise<void> {
  await db.update(users).set({ religionConsentAt: new Date(), religionConsentVersion: RELIGION_CONSENT_VERSION }).where(eq(users.id, userId))
}

/** Withdraw «halal»'s own permission: the date, and every religious diet out of the account and its memory. */
export async function withdrawReligionConsent(userId: string, at = new Date()): Promise<void> {
  const [u] = await db.select({ restrictions: users.restrictions }).from(users).where(eq(users.id, userId)).limit(1)
  await db
    .update(users)
    .set({ religionConsentWithdrawnAt: at, restrictions: (u?.restrictions ?? []).filter((r) => !isReligiousDiet(r)) })
    .where(eq(users.id, userId))
  const [mem] = await db
    .select({ value: userMemories.value })
    .from(userMemories)
    .where(and(eq(userMemories.userId, userId), eq(userMemories.key, 'restrictions')))
    .limit(1)
  if (mem && Array.isArray(mem.value)) {
    await db
      .update(userMemories)
      .set({ value: (mem.value as unknown[]).filter((r) => !(typeof r === 'string' && isReligiousDiet(r))) })
      .where(and(eq(userMemories.userId, userId), eq(userMemories.key, 'restrictions')))
  }
}

/** The physical data's own permission (`salud-fisico-v1`), from Perfil. */
export async function grantPhysicalConsent(userId: string): Promise<void> {
  await db.update(users).set({ physicalConsentAt: new Date(), physicalConsentVersion: PHYSICAL_CONSENT_VERSION }).where(eq(users.id, userId))
}

/** Withdraw it: the date, and the physical data out of the account and its memory. */
export async function withdrawPhysicalConsent(userId: string, at = new Date()): Promise<void> {
  await db
    .update(users)
    .set({ physicalConsentWithdrawnAt: at, sex: null, age: null, weight: null, height: null, activityLevel: null })
    .where(eq(users.id, userId))
  await db
    .delete(userMemories)
    .where(and(eq(userMemories.userId, userId), inArray(userMemories.key, HEALTH_MEMORY_KEYS.filter((k) => k.startsWith('physical.')))))
}

/**
 * Withdraw (or decline) the consent: record the date and delete every copy
 * of the health data. The consent date and version stay as the record, and
 * the erasure log keeps the id and the date (PRO-1122) for a restored backup.
 */
export async function withdrawHealthConsent(userId: string, opts: { db?: typeof db; at?: Date } = {}): Promise<void> {
  const conn = opts.db ?? db
  const at = opts.at ?? new Date()
  // Legal 2026-12-11: with v4 (or none) the diets that need no permission stay, and so do
  // «halal» and the physical data under their own permissions. v1–v3 promised to erase
  // everything they covered («se borran esos datos»): as before.
  const [before] = await conn
    .select({
      version: users.healthConsentVersion,
      restrictions: users.restrictions,
      religionAt: users.religionConsentAt,
      religionWithdrawnAt: users.religionConsentWithdrawnAt,
      physicalAt: users.physicalConsentAt,
      physicalWithdrawnAt: users.physicalConsentWithdrawnAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  const keep = withdrawalKeeps(before ?? null)
  await ensureErasureLog(conn)
  await conn.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        healthConsentWithdrawnAt: at,
        // A «No tengo ninguna» from before no longer stands for what was saved since.
        allergiesNoneAt: null,
        ...(keep.physical ? {} : { sex: null, age: null, weight: null, height: null, activityLevel: null }),
        restrictions: keep.restrictions,
      })
      .where(eq(users.id, userId))
    const erased = HEALTH_MEMORY_KEYS.filter((k) => (k === 'restrictions' ? keep.restrictions.length === 0 : !keep.physical))
    if (erased.length) await tx.delete(userMemories).where(and(eq(userMemories.userId, userId), inArray(userMemories.key, [...erased])))
    if (keep.restrictions.length && !erased.includes('restrictions')) {
      await tx
        .update(userMemories)
        .set({ value: keep.restrictions })
        .where(and(eq(userMemories.userId, userId), eq(userMemories.key, 'restrictions')))
    }
    // The ficha's copy too (PRO-150): the person's health facts and their history.
    const healthFacts = and(eq(profileFacts.subjectUserId, userId), inArray(profileFacts.type, [...HEALTH_MEMORY_KEYS]))
    await tx
      .delete(profileChanges)
      .where(inArray(profileChanges.factId, tx.select({ id: profileFacts.id }).from(profileFacts).where(healthFacts)))
    await tx.delete(profileFacts).where(healthFacts)
    const [settings] = await tx
      .select({ template: userSettings.template })
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1)
    if (settings) {
      await tx
        .update(userSettings)
        .set({ template: stripHealthFromTemplate(settings.template) as object })
        .where(eq(userSettings.userId, userId))
    }
    await recordErasure(tx, 'health_consent', userId, at)
  })
  // PRO-1305: what was said in the chat and kept out of the menus goes too.
  await clearPending(userId, { db: conn }).catch((err) => console.warn('[health-consent] said allergies not cleared:', err?.message ?? err))
}

/**
 * Pure (Legal, 2026-12-11): what a withdrawal of the health consent keeps.
 * Under v1–v3 nothing (their text promised erasing it all). Under v4: the
 * diets that need no permission, «halal» with its own permission in force,
 * and the physical data with theirs.
 */
export function withdrawalKeeps(
  u: {
    version: string | null
    restrictions: string[] | null
    religionAt?: Date | null
    religionWithdrawnAt?: Date | null
    physicalAt?: Date | null
    physicalWithdrawnAt?: Date | null
  } | null,
): { restrictions: string[]; physical: boolean } {
  if (!u || u.version !== HEALTH_CONSENT_SHORT_VERSION) return { restrictions: [], physical: false }
  const religion = isHealthConsentActive(u.religionAt ?? null, u.religionWithdrawnAt ?? null)
  return {
    restrictions: allowedRestrictions(u.restrictions ?? [], { health: false, religion, physical: false }),
    physical: isHealthConsentActive(u.physicalAt ?? null, u.physicalWithdrawnAt ?? null),
  }
}

const PHYSICAL_PROFILE_FIELDS = HEALTH_PROFILE_FIELDS.filter((f) => f !== 'restrictions')

/**
 * `PUT /user/:id` body with only what the permissions in force let save:
 * the physical fields with their scope, and of the restrictions the ones
 * allowed (`restrictionAllowed`). Restrictions that are all left out drop the
 * key (nothing is wiped); an empty list stays (clearing needs no permission).
 */
export function filterHealthProfileFields<T extends Record<string, unknown>>(body: T, scope: ConsentScope): Partial<T> {
  const out: Record<string, unknown> = { ...body }
  if (!scope.physical) for (const f of PHYSICAL_PROFILE_FIELDS) delete out[f]
  if (Array.isArray(out.restrictions)) {
    const list = out.restrictions as unknown[]
    // A religious diet without its permission stays in, so the route answers RELIGION_CONSENT_REQUIRED.
    const kept = list.filter((r) => typeof r === 'string' && (restrictionAllowed(r, scope) || (scope.health && isReligiousDiet(r))))
    if (kept.length === 0 && list.length > 0) delete out.restrictions
    else out.restrictions = kept
  }
  return out as Partial<T>
}

/** `PUT /user/:id` body without the health fields (no consent): the diets that need none stay. */
export function stripHealthProfileFields<T extends Record<string, unknown>>(body: T): Partial<T> {
  return filterHealthProfileFields(body, { health: false, religion: false, physical: false })
}

/**
 * The profile page's blob, keeping its restrictions but a religious diet the
 * consent doesn't cover yet (v1, Legal E-19): the account's copy got a 403.
 */
export function withoutUncoveredReligiousDiets(template: unknown, covered: boolean): unknown {
  if (covered || !template || typeof template !== 'object' || Array.isArray(template)) return template
  const prefs = (template as Record<string, unknown>).preferences as Record<string, unknown> | undefined
  if (!prefs || typeof prefs !== 'object' || !Array.isArray(prefs.restrictions)) return template
  const restrictions = (prefs.restrictions as unknown[]).filter((r) => !(typeof r === 'string' && isReligiousDiet(r)))
  return { ...(template as Record<string, unknown>), preferences: { ...prefs, restrictions } }
}

/**
 * The profile page's `user_settings.template` blob without its health copy:
 * no `physical`, and `preferences.restrictions` emptied.
 */
export function stripHealthFromTemplate(template: unknown): unknown {
  if (!template || typeof template !== 'object' || Array.isArray(template)) return template
  const { physical: _physical, ...rest } = template as Record<string, unknown>
  const prefs = rest.preferences
  if (prefs && typeof prefs === 'object' && !Array.isArray(prefs) && 'restrictions' in prefs) {
    rest.preferences = { ...(prefs as Record<string, unknown>), restrictions: [] }
  }
  return rest
}
