/**
 * «Afina tu menú» (PRO-146, specs/taste.md) — DB side: the catalogue as
 * cards, the verdicts (`recipe_verdicts`, one per user and recipe, the last
 * wins), the offers stamped on `users.taste_state`, the household sets the
 * menu generator reads, and the memory writes of «¿Qué es lo que no?».
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { detectSeason, REPERTOIRE_ANSWER_VERDICT, REPERTOIRE_REASON_KIND, type CookingFormat, type RepertoireAnswer, type RepertoireFrequency, type TasteProteinGroup, type TasteReason, type TasteStatus, type TasteVerdict, type TasteVerdictRow } from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { householdMembers, recipeVerdicts, recipes, userMemories, users } from '../db/schema.js'
import { loadMatchableRecipes } from './matchableRecipes.js'
import { getPrimaryHouseholdId } from './scopeResolver.js'
import { getMemoryForUser, setMemoryFact } from './userMemoryStore.js'
import { compileRestrictions, mergeRestrictions, normalizeText, violatesRestrictions, type CompiledRestrictions, type RestrictableRecipe } from './dietaryRestrictions.js'
import type { TasteRecipe } from './tasteDeck.js'
import type { TasteMemoryFact } from './tasteAI.js'
import { hasAllergenDoubt, isExoticRecipe } from './repertoire.js'
import { seasonFitFor } from './recipeMatcher.js'

type Db = typeof defaultDb

export interface TasteState {
  introAt?: string
  introChoice?: 'start' | 'later'
  cardDismissedAt?: string
  onboardingAt?: string
  whatsappOfferedAt?: string
  flags?: TasteProteinGroup[]
  /** D-1037 «Lo que ya cocináis»: when this person answered it (sign-up or the card on /menu). */
  repertoireAt?: string
  /** D-1037: the one-time card on /menu was closed. */
  repertoireDismissedAt?: string
  /** «Ahora no» on «¿Añadimos más platos de los que cocináis?» (put off `REPERTOIRE_ASK_AGAIN_DAYS`). */
  repertoireMoreDismissedAt?: string
  /** D-1037: «¿Cómo cocináis entre semana?» (the household reads every member's). */
  formats?: CookingFormat[]
}

/**
 * Pure (PRO-197): what no one in the household may be shown — every member's
 * allergies, diets and free-text restrictions (profile + memory, merged like
 * the menu generator does) plus every member's ingredient vetoes (`dislikes`),
 * compiled into one rule set for `violatesRestrictions`.
 */
export function householdTasteRules(
  members: ReadonlyArray<{
    restrictions?: readonly string[] | null
    memory?: { restrictions?: { value?: unknown } | null; dislikes?: { value?: unknown } | null } | null
  }>,
): CompiledRestrictions {
  const restrictions: string[] = []
  const dislikes: string[] = []
  for (const m of members) {
    restrictions.push(...mergeRestrictions(m.restrictions, m.memory))
    const d = m.memory?.dislikes?.value
    if (Array.isArray(d)) dislikes.push(...d.filter((x): x is string => typeof x === 'string'))
  }
  return compileRestrictions(restrictions, dislikes)
}

/** The user plus every member of their primary household. */
export async function householdMemberIds(userId: string, db: Db = defaultDb): Promise<string[]> {
  const householdId = await getPrimaryHouseholdId(userId, db)
  if (!householdId) return [userId]
  const rows = await db.select({ userId: householdMembers.userId }).from(householdMembers).where(eq(householdMembers.householdId, householdId))
  return Array.from(new Set([userId, ...rows.map((r) => r.userId)]))
}

/** Pure (D-1037 audit): someone in the household has an allergy or a diet (vetoes of taste don't count). */
export function householdHasDiet(members: Parameters<typeof householdTasteRules>[0]): boolean {
  return members.some((m) => mergeRestrictions(m.restrictions, m.memory).length > 0)
}

/** Every member's restrictions and vetoes, from the DB (PRO-197). */
export async function loadHouseholdTasteRules(userId: string, db: Db = defaultDb): Promise<CompiledRestrictions> {
  return householdTasteRules(await loadHouseholdTasteMembers(userId, db))
}

async function loadHouseholdTasteMembers(userId: string, db: Db = defaultDb): Promise<Parameters<typeof householdTasteRules>[0]> {
  const memberIds = await householdMemberIds(userId, db)
  const [profiles, memories] = await Promise.all([
    db.select({ id: users.id, restrictions: users.restrictions }).from(users).where(inArray(users.id, memberIds)),
    db
      .select({ userId: userMemories.userId, key: userMemories.key, value: userMemories.value })
      .from(userMemories)
      .where(and(inArray(userMemories.userId, memberIds), inArray(userMemories.key, ['restrictions', 'dislikes']))),
  ])
  return profiles.map((p) => {
    const mine = memories.filter((m) => m.userId === p.id)
    const fact = (key: string) => {
      const row = mine.find((m) => m.key === key)
      return row ? { value: row.value } : null
    }
    return { restrictions: p.restrictions ?? [], memory: { restrictions: fact('restrictions'), dislikes: fact('dislikes') } }
  })
}

/**
 * Pure (PRO-197): the menu's check plus the recipe's **name** read as one more
 * ingredient, since the card shows it: «Bacalao con tomate» whose stored
 * ingredients lost the cod is still fish to a vegetarian, «Salmón al horno con
 * patatas» still potato to whoever vetoed it. Stricter than the menu on
 * purpose (a false positive costs a card, a false negative a reaction).
 */
export function breaksTasteRules(recipe: RestrictableRecipe & { name: string }, rules: CompiledRestrictions): boolean {
  return violatesRestrictions({ ...recipe, ingredients: [...recipe.ingredients, { ingredientName: recipe.name }] }, rules)
}

/**
 * Catalogue recipes the user can rate: the catalogue as the user sees it (not
 * retired) minus what the menu generator would never put on this household's
 * table (PRO-197, beta 2026-10-17: a coeliac was shown pizza and a
 * vegetarian cocido). Same filter as the matcher (`violatesRestrictions`), with
 * the restrictions and vetoes of every member of the household.
 */
export async function loadTasteCatalog(userId: string, db: Db = defaultDb): Promise<TasteRecipe[]> {
  const { recipes: all, allowedIds } = await loadTasteCatalogWithRules(userId, db)
  return all.filter((r) => allowedIds.has(r.id))
}

/**
 * The catalogue as cards, every one (`recipes`), and the ids no one in the
 * household is kept from (`allowedIds`, PRO-197's filter). D-1037's deck
 * needs both: a dish they named whose recipe is forbidden is neither shown
 * nor sent to the catalogue's wishes.
 */
export async function loadTasteCatalogWithRules(userId: string, db: Db = defaultDb): Promise<{ recipes: TasteRecipe[]; allowedIds: Set<string>; rules: CompiledRestrictions }> {
  const [matchable, members] = await Promise.all([loadMatchableRecipes(userId, db), loadHouseholdTasteMembers(userId, db)])
  const rules = householdTasteRules(members)
  // D-1037 audit: with an allergy or a diet at home, no recipe whose allergens the import doubted.
  const strict = householdHasDiet(members)
  const season = detectSeason()
  const extra = await db
    .select({ id: recipes.id, imageUrl: recipes.imageUrl, totalTime: recipes.totalTime, cookTime: recipes.cookTime, catalogSource: recipes.catalogSource })
    .from(recipes)
    .where(isNull(recipes.authorId))
  const byId = new Map(extra.map((r) => [r.id, r]))
  const catalogue = matchable.filter((r) => byId.has(r.id))
  return {
    rules,
    allowedIds: new Set(catalogue.filter((r) => !breaksTasteRules(r, rules) && !(strict && hasAllergenDoubt(r))).map((r) => r.id)),
    recipes: catalogue.map((r) => ({
      id: r.id,
      name: r.name,
      imageUrl: byId.get(r.id)!.imageUrl ?? null,
      prepTime: r.prepTime ?? null,
      totalTime: byId.get(r.id)!.totalTime ?? null,
      cookTime: byId.get(r.id)!.cookTime ?? null,
      tags: r.tags ?? [],
      equipment: r.equipment ?? [],
      course: r.course ?? null,
      ingredients: r.ingredients.map((i) => ({ ingredientName: i.ingredientName, quantity: i.quantity, unit: i.unit })),
      internalTags: r.internalTags ?? [],
      dishTypes: r.dishTypes ?? [],
      activeTime: r.activeTime ?? null,
      meals: r.meals ?? [],
      exotic: isExoticRecipe({ internalTags: r.internalTags, catalogSource: byId.get(r.id)!.catalogSource }),
      inSeason: seasonFitFor(r, season) !== null,
    })),
  }
}

/**
 * D-1037: the household's «Lo que ya cocináis» — done when any member
 * answered it (`repertoireAt`), and the ways of cooking every member picked,
 * together. A read error: not done, none.
 */
export async function loadHouseholdRepertoire(userId: string, db: Db = defaultDb): Promise<{ done: boolean; formats: CookingFormat[]; lastIntakeAt: Date | null }> {
  try {
    const memberIds = await householdMemberIds(userId, db)
    const rows = await db.select({ tasteState: users.tasteState }).from(users).where(inArray(users.id, memberIds))
    const states = rows.map((r) => (r.tasteState ?? {}) as TasteState)
    const formats = Array.from(new Set(states.flatMap((s) => (Array.isArray(s.formats) ? s.formats : []))))
    // The newest deck any member was dealt (`repertoireAt`, stamped by every deck).
    const stamps = states.map((s) => (s.repertoireAt ? Date.parse(s.repertoireAt) : NaN)).filter((t) => Number.isFinite(t))
    return { done: states.some((s) => Boolean(s.repertoireAt)), formats, lastIntakeAt: stamps.length ? new Date(Math.max(...stamps)) : null }
  } catch {
    return { done: false, formats: [], lastIntakeAt: null }
  }
}

export async function listVerdicts(userId: string, db: Db = defaultDb) {
  return db
    .select({
      recipeId: recipeVerdicts.recipeId,
      verdict: recipeVerdicts.verdict,
      reason: recipeVerdicts.reason,
      updatedAt: recipeVerdicts.updatedAt,
    })
    .from(recipeVerdicts)
    .where(eq(recipeVerdicts.userId, userId))
    .orderBy(recipeVerdicts.updatedAt)
}

/** For «Lo que recuerdo de ti»: every verdict with the recipe's name and photo, newest first. */
export async function listVerdictRows(userId: string, db: Db = defaultDb): Promise<TasteVerdictRow[]> {
  const rows = await db
    .select({
      recipeId: recipeVerdicts.recipeId,
      verdict: recipeVerdicts.verdict,
      reason: recipeVerdicts.reason,
      updatedAt: recipeVerdicts.updatedAt,
      name: recipes.name,
      imageUrl: recipes.imageUrl,
    })
    .from(recipeVerdicts)
    .innerJoin(recipes, eq(recipeVerdicts.recipeId, recipes.id))
    .where(eq(recipeVerdicts.userId, userId))
    .orderBy(sql`${recipeVerdicts.updatedAt} desc`)
  return rows.map((r) => ({
    recipeId: r.recipeId,
    name: r.name,
    imageUrl: r.imageUrl ?? null,
    verdict: r.verdict as TasteVerdict,
    reason: (r.reason as TasteReason | null) ?? null,
    updatedAt: r.updatedAt.toISOString(),
  }))
}

/** Upsert: one row per user and recipe, the last verdict wins (idempotent). */
export async function saveVerdict(
  userId: string,
  input: { recipeId: string; verdict: TasteVerdict; reason?: TasteReason | null },
  db: Db = defaultDb,
): Promise<void> {
  const reason = input.verdict === 'nope' ? input.reason ?? null : null
  await db
    .insert(recipeVerdicts)
    .values({ userId, recipeId: input.recipeId, verdict: input.verdict, reason })
    .onConflictDoUpdate({
      target: [recipeVerdicts.userId, recipeVerdicts.recipeId],
      set: { verdict: input.verdict, reason, updatedAt: new Date() },
    })
}

/**
 * D-1037: a card of «¿Cocináis algo parecido a esto?» answered. The verdict
 * the generator reads (`REPERTOIRE_ANSWER_VERDICT`) with the answer kept on
 * its reason, so the repertoire is only what was said here. Same row as
 * «Afina tu menú»: answering again or `DELETE /taste/:recipeId` undoes it.
 */
export async function saveRepertoireVerdict(userId: string, recipeId: string, answer: RepertoireAnswer, db: Db = defaultDb): Promise<void> {
  const verdict = REPERTOIRE_ANSWER_VERDICT[answer]
  const reason = { kind: REPERTOIRE_REASON_KIND, answer }
  await db
    .insert(recipeVerdicts)
    .values({ userId, recipeId, verdict, reason })
    .onConflictDoUpdate({
      target: [recipeVerdicts.userId, recipeVerdicts.recipeId],
      set: { verdict, reason, updatedAt: new Date() },
    })
}

/**
 * «Lo cocinamos en casa» on a recipe: the household's mark, whoever set it.
 * Clears every member's «A menudo» / «A veces» of that recipe (only those,
 * never a «No para mí» nor a verdict of «Afina tu menú»), then, with an
 * answer, writes the user's own. So the recipe shows what was just chosen.
 */
export async function setHouseholdRepertoireMark(userId: string, recipeId: string, answer: RepertoireFrequency | null, db: Db = defaultDb): Promise<void> {
  const memberIds = await householdMemberIds(userId, db)
  await db
    .delete(recipeVerdicts)
    .where(
      and(
        inArray(recipeVerdicts.userId, memberIds),
        eq(recipeVerdicts.recipeId, recipeId),
        eq(recipeVerdicts.verdict, 'love'),
        sql`${recipeVerdicts.reason}->>'kind' = ${REPERTOIRE_REASON_KIND}`,
      ),
    )
  if (answer) await saveRepertoireVerdict(userId, recipeId, answer, db)
}

/** Pure: a recipe's «Lo cocináis» mark in the household's repertoire, or null. */
export function repertoireMarkOf(sets: Pick<HouseholdRepertoire, 'often' | 'sometimes' | 'weekend'>, recipeId: string): RepertoireFrequency | null {
  return sets.often.has(recipeId) ? 'often' : sets.sometimes.has(recipeId) ? 'sometimes' : sets.weekend.has(recipeId) ? 'weekend' : null
}

/**
 * The household's repertoire (D-1037): «A menudo», «A veces» and «Mejor en fin
 * de semana» of any member, minus anyone's «No para mí»; the two «No, pero…»
 * apart (candidates for the new idea).
 */
export interface HouseholdRepertoire {
  often: Set<string>
  sometimes: Set<string>
  /** «Mejor en fin de semana» (2026-12-03): repertoire on Saturday and Sunday. */
  weekend: Set<string>
  /** often ∪ sometimes ∪ weekend. */
  all: Set<string>
  /** «No, pero podría comerlo a menudo» (and the old «Nunca, pero me apetece»). */
  want: Set<string>
  /** «No, pero me apetece de vez en cuando»: a new idea, not two weeks running. */
  wantSometimes: Set<string>
}

/** Pure: verdict rows → the repertoire. Only rows whose reason is a repertoire answer count. */
export function repertoireSets(rows: ReadonlyArray<{ recipeId: string; verdict: string; reason: unknown }>): HouseholdRepertoire {
  const often = new Set<string>()
  const sometimes = new Set<string>()
  const weekend = new Set<string>()
  const want = new Set<string>()
  const wantSometimes = new Set<string>()
  const nope = new Set<string>()
  for (const r of rows) {
    if (r.verdict === 'nope') {
      nope.add(r.recipeId)
      continue
    }
    const reason = r.reason && typeof r.reason === 'object' ? (r.reason as { kind?: unknown; answer?: unknown }) : null
    if (reason?.kind !== REPERTOIRE_REASON_KIND) continue
    if (r.verdict === 'love' && reason.answer === 'often') often.add(r.recipeId)
    else if (r.verdict === 'love' && reason.answer === 'sometimes') sometimes.add(r.recipeId)
    else if (r.verdict === 'love' && reason.answer === 'weekend') weekend.add(r.recipeId)
    else if (r.verdict === 'like' && reason.answer === 'want') want.add(r.recipeId)
    else if (r.verdict === 'like' && reason.answer === 'wantSometimes') wantSometimes.add(r.recipeId)
  }
  for (const id of nope) {
    often.delete(id)
    sometimes.delete(id)
    weekend.delete(id)
    want.delete(id)
    wantSometimes.delete(id)
  }
  // Two members answered differently: the most often wins (often > sometimes > weekend; want > wantSometimes).
  for (const id of often) (sometimes.delete(id), weekend.delete(id))
  for (const id of sometimes) weekend.delete(id)
  for (const id of want) wantSometimes.delete(id)
  return { often, sometimes, weekend, all: new Set([...often, ...sometimes, ...weekend]), want, wantSometimes }
}

export async function loadHouseholdRepertoireSets(userId: string, db: Db = defaultDb): Promise<HouseholdRepertoire> {
  const memberIds = await householdMemberIds(userId, db)
  const rows = await db
    .select({ recipeId: recipeVerdicts.recipeId, verdict: recipeVerdicts.verdict, reason: recipeVerdicts.reason })
    .from(recipeVerdicts)
    .where(and(inArray(recipeVerdicts.userId, memberIds), inArray(recipeVerdicts.verdict, ['love', 'like', 'nope'])))
  return repertoireSets(rows)
}

/**
 * Every recipe the household already answered (any verdict of any member: the
 * repertoire cards, a mark on a recipe, «Afina tu menú»): «¿Añadimos más
 * platos…?» never asks them again.
 */
export async function householdAnsweredRecipeIds(userId: string, db: Db = defaultDb): Promise<Set<string>> {
  const memberIds = await householdMemberIds(userId, db)
  const rows = await db.select({ recipeId: recipeVerdicts.recipeId }).from(recipeVerdicts).where(inArray(recipeVerdicts.userId, memberIds))
  return new Set(rows.map((r) => r.recipeId))
}

/** When anyone in the household last answered a repertoire card or marked a recipe (null: never). */
export async function lastRepertoireAnswerAt(userId: string, db: Db = defaultDb): Promise<Date | null> {
  const memberIds = await householdMemberIds(userId, db)
  const [r] = await db
    .select({ at: sql<Date | string | null>`max(${recipeVerdicts.updatedAt})` })
    .from(recipeVerdicts)
    .where(and(inArray(recipeVerdicts.userId, memberIds), sql`${recipeVerdicts.reason}->>'kind' = ${REPERTOIRE_REASON_KIND}`))
  return r?.at ? new Date(r.at) : null
}

/** Days «¿Añadimos más platos…?» waits (and «Ahora no» puts it off) once the repertoire has `REPERTOIRE_MIN_DISHES_TO_WAIT`. */
export const REPERTOIRE_ASK_AGAIN_DAYS = 21
/** Menus the household must have generated since the last answer before it is asked again. */
export const REPERTOIRE_ASK_AGAIN_MENUS = 2
/** Below this many repertoire dishes it is asked again the day after the last answer. */
export const REPERTOIRE_MIN_DISHES_TO_WAIT = 4

const DAY_MS = 86_400_000
const madridDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' })

/**
 * Pure: whether /menu offers «¿Añadimos más platos de los que cocináis?».
 * Only once the household went through «Lo que ya cocináis» (`done`), and
 * not within 21 days of «Ahora no». With fewer than 4 repertoire dishes, from
 * the day after (Madrid) the last answer or deck; with more, after 21 days
 * and 2 menus generated since. No date at all (an intake before the stamps
 * existed): offered.
 */
export function repertoireAskAgain(input: {
  now: Date
  done: boolean
  repertoireSize: number
  /** The newest of the last answer and the last deck dealt. */
  lastAt: Date | null
  /** `menu_generated` of the household since `lastAt`. */
  menusSince: number
  dismissedAt: Date | null
}): boolean {
  const { now, lastAt } = input
  if (!input.done) return false
  if (input.dismissedAt && now.getTime() - input.dismissedAt.getTime() < REPERTOIRE_ASK_AGAIN_DAYS * DAY_MS) return false
  if (!lastAt) return true
  if (input.repertoireSize < REPERTOIRE_MIN_DISHES_TO_WAIT) return madridDay(now) > madridDay(lastAt)
  return now.getTime() - lastAt.getTime() >= REPERTOIRE_ASK_AGAIN_DAYS * DAY_MS && input.menusSince >= REPERTOIRE_ASK_AGAIN_MENUS
}

/** How many verdicts the user has (skips included: a card answered is a card seen). */
export async function verdictCount(userId: string, db: Db = defaultDb): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(recipeVerdicts).where(eq(recipeVerdicts.userId, userId))
  return Number(r?.n ?? 0)
}

/**
 * Has the user said some recipe appeals to them («Me apetece» or «Me encanta»)?
 * The WhatsApp sign-up asks for a few favourite dishes when not (2026-11-03).
 */
export async function hasLikedRecipes(userId: string, db: Db = defaultDb): Promise<boolean> {
  const rows = await db
    .select({ recipeId: recipeVerdicts.recipeId })
    .from(recipeVerdicts)
    .where(and(eq(recipeVerdicts.userId, userId), inArray(recipeVerdicts.verdict, ['love', 'like'])))
    .limit(1)
  return rows.length > 0
}

/** Pure: a round of «Afina tu menú» (`TASTE_BATCH_SIZE` cards) has just ended (PRO-320). */
export function tasteRoundEnded(count: number, batchSize: number): boolean {
  return count > 0 && count % batchSize === 0
}

export async function deleteVerdict(userId: string, recipeId: string, db: Db = defaultDb): Promise<void> {
  await db.delete(recipeVerdicts).where(and(eq(recipeVerdicts.userId, userId), eq(recipeVerdicts.recipeId, recipeId)))
}

export async function recipeExists(recipeId: string, db: Db = defaultDb): Promise<{ name: string } | null> {
  const [r] = await db.select({ name: recipes.name, authorId: recipes.authorId }).from(recipes).where(eq(recipes.id, recipeId)).limit(1)
  return r && r.authorId === null ? { name: r.name } : null
}

export async function getTasteState(userId: string, db: Db = defaultDb): Promise<{ state: TasteState; onboardingDone: boolean }> {
  const [u] = await db.select({ tasteState: users.tasteState, onboardingDone: users.onboardingDone }).from(users).where(eq(users.id, userId)).limit(1)
  return { state: ((u?.tasteState ?? {}) as TasteState), onboardingDone: Boolean(u?.onboardingDone) }
}

/** Shallow-merge `patch` into `users.taste_state`. */
export async function patchTasteState(userId: string, patch: Partial<TasteState>, db: Db = defaultDb): Promise<void> {
  await db
    .update(users)
    .set({ tasteState: sql`${users.tasteState} || ${JSON.stringify(patch)}::jsonb` })
    .where(eq(users.id, userId))
}

/**
 * Pure: the offers. «Novedad» once for accounts that finished the sign-up
 * with no verdict and were never offered it (in the sign-up or here); the
 * card above the menu after «Ahora no», until they rate one or dismiss it.
 */
export function tasteOffers(input: { onboardingDone: boolean; verdictCount: number; state: TasteState }): { showIntro: boolean; showCard: boolean } {
  const { onboardingDone, verdictCount, state } = input
  const eligible = onboardingDone && verdictCount === 0
  return {
    showIntro: eligible && !state.introAt && !state.onboardingAt,
    showCard: eligible && state.introChoice === 'later' && !state.cardDismissedAt,
  }
}

export async function tasteStatus(userId: string, db: Db = defaultDb): Promise<TasteStatus> {
  const [catalog, verdicts, { state, onboardingDone }] = await Promise.all([
    loadTasteCatalog(userId, db),
    listVerdicts(userId, db),
    getTasteState(userId, db),
  ])
  const catalogIds = new Set(catalog.map((r) => r.id))
  return {
    rated: verdicts.filter((v) => v.verdict !== 'skip' && catalogIds.has(v.recipeId)).length,
    total: catalog.length,
    ...tasteOffers({ onboardingDone, verdictCount: verdicts.length, state }),
    offeredInOnboarding: Boolean(state.onboardingAt),
    flags: state.flags ?? [],
  }
}

/** Pure: verdict rows of the household → what the generator does with them. */
export function verdictSets(rows: ReadonlyArray<{ recipeId: string; verdict: string }>): {
  love: Set<string>
  like: Set<string>
  nope: Set<string>
} {
  const love = new Set<string>()
  const like = new Set<string>()
  const nope = new Set<string>()
  for (const r of rows) {
    if (r.verdict === 'nope') nope.add(r.recipeId)
    else if (r.verdict === 'love') love.add(r.recipeId)
    else if (r.verdict === 'like') like.add(r.recipeId)
  }
  // Anyone's «No para mí» wins: the recipe is not proposed to the household.
  for (const id of nope) {
    love.delete(id)
    like.delete(id)
  }
  for (const id of love) like.delete(id)
  return { love, like, nope }
}

/** Verdicts of every member of the user's household (just the user when there is none). */
export async function loadHouseholdVerdictSets(userId: string, db: Db = defaultDb) {
  const memberIds = await householdMemberIds(userId, db)
  const rows = await db
    .select({ recipeId: recipeVerdicts.recipeId, verdict: recipeVerdicts.verdict })
    .from(recipeVerdicts)
    .where(and(inArray(recipeVerdicts.userId, memberIds), inArray(recipeVerdicts.verdict, ['love', 'like', 'nope'])))
  return verdictSets(rows)
}

/**
 * Kitchen equipment assumed when the user says «no tengo horno» and has no
 * equipment list yet: the list is what they HAVE (specs/user-memory.md), so
 * we write the usual kit minus what they don't have.
 */
export const DEFAULT_KITCHEN_EQUIPMENT = [
  'fuegos', 'horno', 'microondas', 'sartén', 'olla', 'cazuela', 'batidora', 'plancha', 'freidora de aire', 'olla express', 'wok', 'robot de cocina', 'vaporera',
]

/** Pure: one fact merged into what is stored (lists only; dedupe and removals accent-insensitive). */
export function mergeTasteFact(existing: unknown, fact: TasteMemoryFact): string[] {
  const norm = (x: unknown) => normalizeText(String(x))
  const base: string[] = Array.isArray(existing)
    ? (existing as unknown[]).map(String)
    : fact.key === 'equipment' && fact.remove?.length
      ? [...DEFAULT_KITCHEN_EQUIPMENT]
      : []
  const removed = new Set((fact.remove ?? []).map(norm))
  const seen = new Set<string>()
  return [...base, ...fact.value].filter((item) => {
    const k = norm(item)
    if (!k || removed.has(k) || seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** Write «¿Qué es lo que no?» into the user's memory (the user said it: confidence 1). */
export async function applyTasteFacts(userId: string, facts: readonly TasteMemoryFact[]): Promise<void> {
  if (facts.length === 0) return
  const memory = await getMemoryForUser(userId)
  for (const f of facts) {
    const current = memory[f.key]
    const value = mergeTasteFact(current?.value, f)
    if (value.length === 0 && !current) continue
    const source = current?.source === 'manual' ? 'manual' : 'inferred'
    const fact = await setMemoryFact(userId, f.key, value, source, 1, { signal: 'afina' })
    memory[f.key] = fact
  }
}
