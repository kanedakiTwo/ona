import { eq, or, sql } from 'drizzle-orm'
import { db as defaultDb } from '../db/connection.js'
import { households, menus, users } from '../db/schema.js'
import { allowedRestrictions, grantHealthConsent, loadConsentScope } from './healthConsent.js'
import { recordWishesFromFavoriteDishes } from './catalogWishes.js'
import { applyFreezeAnswer, asksShopper, cookingFreqForStyle, needsHealthConsent, timeAvailableForAnswers, timeAvailableForChoice, type CookMinutesChoice, type CookingFrequency, type CookingStyle, type FreezeAnswer, type Priority, type Shopper, type WeekdayCookingChoice } from '@ona/shared'
import { getMemoryForUser, setMemoryFact } from './userMemoryStore.js'
import { cookingStyleHousehold, setCookingStyle } from './profile/cookingStyle.js'
import { setShopper } from './profile/shopper.js'
import { trackEvent } from './usageEvents.js'
import { readFreeRestrictions } from './restrictionReader.js'

/**
 * Save the first-steps answers and mark the user onboarded. Shared by the web
 * (`POST /user/:id/onboarding`) and Mimo's WhatsApp onboarding
 * (`complete_onboarding`, WhatsApp-first sign-up, 2026-10-10).
 *
 * `restrictions` are health data (RGPD art. 9, PRO-21): stored only with the
 * consent box, ticked now or earlier. WhatsApp never sends them (health data
 * stays out of WhatsApp, PRO-24), so `undefined` leaves the column as it is.
 */
export interface OnboardingInput {
  adults: number
  kidsCount: number
  /**
   * Not asked since 2026-11-03: without it, it comes from `cookingStyle`
   * (`onboardingCookingFreq`). A cached older app still sends it.
   */
  cookingFreq?: CookingFrequency
  favoriteDishes: string[]
  /** Not asked since 2026-11-03; absent leaves it as it is (Perfil and Mimo can set it). */
  priority?: Priority
  restrictions?: string[]
  healthConsent?: boolean
  /**
   * PRO-138 «Entre semana, ¿cómo te gusta cocinar?» → `time_available`
   * (source onboarding). Absent (WhatsApp onboarding) leaves it as it is.
   */
  weekdayCooking?: WeekdayCookingChoice
  /**
   * 2026-12-11: «¿Cuánto rato quieres estar cocinando?» and «¿Puede quedarse
   * algo haciéndose solo?» → Monday to Friday of `time_available`
   * (`timeAvailableForAnswers`). Win over `weekdayCooking`.
   */
  cookMinutes?: CookMinutesChoice
  leaveCooking?: boolean
  /** «¿Y algo que no os guste nada?»: added to the `dislikes` memory (not health data). */
  dislikes?: string[]
  /**
   * PRO-138 free «tu caso» text; since 2026-12-11 «¿Qué soléis cocinar en
   * casa?» (the one free box). Kept (≤ 500 chars) for the household's ficha
   * (PRO-151): the sign-up day's signals read it. Absent leaves it as it is.
   */
  cookingNote?: string | null
  /**
   * PRO-217 «¿Cómo cocináis en casa?» → the household's ficha
   * (`cooking_style`, origin onboarding) and `cookingFreq`. Absent leaves the
   * ficha as it is.
   */
  cookingStyle?: CookingStyle
  /**
   * PRO-221 «¿Congeláis la carne o el pescado cuando compráis?» → a habit in
   * `prep_habits` (source onboarding): «Sí» / «A veces» save their sentence,
   * «No» saves nothing. Absent leaves it as it is.
   */
  freezesMeatFish?: FreezeAnswer
  /**
   * PRO-383 «¿Quién hace la compra?» → the household's ficha (`shopper`,
   * origin onboarding) and the event `shopper_answered`. Only kept with 2
   * adults or more (only they are asked). Absent saves nothing.
   */
  shopper?: Shopper
  /** Where the sign-up happened, for the shopper's evidence and event (default the web). */
  via?: 'web' | 'whatsapp'
}

export const ONBOARDING_NOTE_MAX = 500

/** How often they cook: the answer when there is one (older app), else read from how they cook. */
export function onboardingCookingFreq(input: Pick<OnboardingInput, 'cookingFreq' | 'cookingStyle'>): CookingFrequency | undefined {
  return input.cookingFreq ?? (input.cookingStyle ? cookingFreqForStyle(input.cookingStyle) : undefined)
}

export const onboardedUserColumns = {
  id: users.id,
  username: users.username,
  email: users.email,
  householdSize: users.householdSize,
  adults: users.adults,
  kidsCount: users.kidsCount,
  cookingFreq: users.cookingFreq,
  restrictions: users.restrictions,
  favoriteDishes: users.favoriteDishes,
  priority: users.priority,
  onboardingDone: users.onboardingDone,
  healthConsentAt: users.healthConsentAt,
  healthConsentVersion: users.healthConsentVersion,
  healthConsentWithdrawnAt: users.healthConsentWithdrawnAt,
}

export async function saveOnboarding(userId: string, input: OnboardingInput, database: any = defaultDb) {
  const { adults, kidsCount, favoriteDishes, priority, healthConsent } = input
  // Since 2026-12-11 the web gives it with the sign-up's line (v4, `POST /user/:id/health-consent`)
  // and doesn't send this: `true` is an older app's box, the full text (v3).
  if (healthConsent === true) await grantHealthConsent(userId)
  const cookingFreq = onboardingCookingFreq(input)
  const set: Record<string, unknown> = {
    adults,
    kidsCount,
    // Clear the deprecated enum so it doesn't shadow the new fields.
    householdSize: null,
    onboardingDone: true,
    // The sign-up in progress (PRO-178) is over.
    onboardingDraft: null,
    // The first time only: the day the ficha reads the sign-up answers (PRO-151).
    onboardingCompletedAt: sql`COALESCE(${users.onboardingCompletedAt}, now())`,
  }
  // The web sends [] (the schema's default): the dishes «Lo que ya cocináis» saved stay (2026-12-01, M6).
  if (favoriteDishes.length > 0) set.favoriteDishes = favoriteDishes
  if (cookingFreq) set.cookingFreq = cookingFreq
  if (priority) set.priority = priority
  const note = typeof input.cookingNote === 'string' ? input.cookingNote.trim().slice(0, ONBOARDING_NOTE_MAX) : undefined
  if (note) set.onboardingNote = note
  if (input.restrictions !== undefined) {
    // Legal 2026-12-11: each restriction under its own permission — the allergies with the
    // health one, «halal» with its own (or v2/v3), «vegetariano», «vegano», «sin alcohol» always.
    const scope = await loadConsentScope(userId).catch(() => ({ health: false, religion: false, physical: false }))
    let restrictions = allowedRestrictions(input.restrictions, scope)
    // PRO-1263: what was written by hand in «Otra», read as Mimo reads it
    // («nada d alergias. la abuela no come higado…» → «higado»). Real database only.
    if (scope.health && restrictions.some(needsHealthConsent) && database === defaultDb) restrictions = await readFreeRestrictions(userId, restrictions)
    set.restrictions = restrictions
  }
  const [updated] = await database.update(users).set(set).where(eq(users.id, userId)).returning(onboardedUserColumns)
  // PRO-154: favourites the catalogue doesn't have become «deseos del
  // catálogo» (web and WhatsApp sign-up both land here). Best effort, real
  // database only (unit tests pass their own `database`).
  if (updated && database === defaultDb) await recordWishesFromFavoriteDishes(userId, favoriteDishes)
  const timeAvailable = onboardingTimeAvailable(input)
  if (updated && timeAvailable) await setMemoryFact(userId, 'time_available', timeAvailable, 'onboarding')
  if (updated && input.dislikes?.length && database === defaultDb) await addDislikes(userId, input.dislikes)
  if (updated && input.freezesMeatFish && database === defaultDb) {
    await saveFreezeAnswer(userId, input.freezesMeatFish)
  }
  if (updated && input.cookingStyle && database === defaultDb) {
    const home = await cookingStyleHousehold(userId)
    if (home?.canEdit) {
      await setCookingStyle({ householdId: home.householdId, style: input.cookingStyle, origin: 'onboarding', actorUserId: userId, signal: 'onboarding' })
    }
  }
  if (updated && input.shopper && asksShopper(adults) && database === defaultDb) {
    const via = input.via ?? 'web'
    const home = await cookingStyleHousehold(userId)
    if (home?.canEdit) {
      await setShopper({ householdId: home.householdId, who: input.shopper, actorUserId: userId, signal: via === 'whatsapp' ? 'whatsapp' : 'onboarding' })
    }
    trackEvent('shopper_answered', { userId, channel: via, props: { value: input.shopper } })
  }
  return updated ?? null
}

/**
 * Pure: the `time_available` the sign-up stores. The two questions of
 * 2026-12-11 when both came; an older app's (or Mimo's) `weekdayCooking`;
 * else nothing (what was saved stays).
 */
export function onboardingTimeAvailable(input: Pick<OnboardingInput, 'cookMinutes' | 'leaveCooking' | 'weekdayCooking'>) {
  if (input.cookMinutes && typeof input.leaveCooking === 'boolean') return timeAvailableForAnswers(input.cookMinutes, input.leaveCooking)
  if (input.weekdayCooking) return timeAvailableForChoice(input.weekdayCooking)
  return null
}

/** Pure: the dislikes after the sign-up's, without repeating any (case and accents aside). */
export function mergeDislikes(current: readonly unknown[], added: readonly string[]): string[] {
  const key = (t: string) => t.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const out = current.filter((d): d is string => typeof d === 'string')
  const seen = new Set(out.map(key))
  for (const d of added) {
    const t = d.trim()
    if (t && !seen.has(key(t))) {
      out.push(t)
      seen.add(key(t))
    }
  }
  return out
}

async function addDislikes(userId: string, added: string[]): Promise<void> {
  const memory = await getMemoryForUser(userId)
  const current = Array.isArray(memory.dislikes?.value) ? (memory.dislikes!.value as unknown[]) : []
  const next = mergeDislikes(current, added)
  if (next.length !== current.length) await setMemoryFact(userId, 'dislikes', next, 'onboarding')
}

/** PRO-221: the freezing answer into `prep_habits`, keeping the other habits; nothing when it doesn't change. */
export async function saveFreezeAnswer(userId: string, answer: FreezeAnswer): Promise<void> {
  const memory = await getMemoryForUser(userId)
  const current = Array.isArray(memory.prep_habits?.value) ? (memory.prep_habits!.value as string[]) : []
  const next = applyFreezeAnswer(current, answer)
  if (next.length === current.length && next.every((h, i) => h === current[i])) return
  await setMemoryFact(userId, 'prep_habits', next, 'onboarding')
}

/**
 * PRO-178: does this account still have to go through /onboarding? Not when
 * it finished it, and not when it joined someone else's household through an
 * invitation (it reads that household's menu; the sign-up would generate on
 * top of it). Only an account whose own household drives the app is sent
 * back to the sign-up.
 */
export function needsOnboarding(row: { onboardingDone: boolean | null; householdOwnerId: string | null; id: string }): boolean {
  if (row.onboardingDone) return false
  return row.householdOwnerId === null || row.householdOwnerId === row.id
}

export async function onboardingStatus(userId: string, database: any = defaultDb) {
  const [row] = await database
    .select({
      id: users.id,
      onboardingDone: users.onboardingDone,
      onboardingDraft: users.onboardingDraft,
      householdOwnerId: households.ownerId,
      // PRO-1042: a menu already made (Mimo by WhatsApp, an API sign-up).
      hasMenu: sql<boolean>`EXISTS (SELECT 1 FROM ${menus} WHERE ${or(eq(menus.userId, users.id), eq(menus.householdId, users.primaryHouseholdId))})`,
    })
    .from(users)
    .leftJoin(households, eq(households.id, users.primaryHouseholdId))
    .where(eq(users.id, userId))
    .limit(1)
  if (!row) return null
  return onboardingGate(row)
}

/**
 * PRO-1042: /menu goes to /onboarding only while there is no menu to show.
 * With a menu already made, /menu shows it and offers the sign-up still to
 * do apart (`onboardingPending`), instead of starting it again from zero.
 */
export function onboardingGate(row: { onboardingDone: boolean | null; householdOwnerId: string | null; id: string; hasMenu?: boolean | null; onboardingDraft?: unknown }) {
  const pending = needsOnboarding(row)
  return {
    onboardingRequired: pending && !row.hasMenu,
    onboardingPending: pending,
    hasMenu: Boolean(row.hasMenu),
    onboardingDraft: row.onboardingDraft ?? null,
  }
}
