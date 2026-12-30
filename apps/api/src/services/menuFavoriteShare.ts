/**
 * PRO-1262 · Los favoritos en la semana que se hace sola. The Ruiz family
 * (tortilla, macarrones, croquetas, pollo empanado) got from Mimo's Thursday
 * week lamb-stuffed peppers, sfiha and a seafood stew, and changed 6 of 9
 * dishes: the favourites only weigh ×2 in the draw (`pickRandom`), which
 * among hundreds of recipes is nearly nothing. Now a generated week carries
 * at least the share of the household's chosen recipes its own weeks carry:
 * the last `FAVORITE_SHARE_WEEKS` weeks before this one, each as it is now
 * (its newest row), leaving out a week Mimo made on Thursday that nobody
 * changed (no `menu_edits`: it would only copy the draw). «Chosen»: favourites, «Me encanta»,
 * «Me apetece», 5 stars and the dishes they said in the sign-up — not the
 * fridge.
 *
 * Short of it, drawn dishes (a main or a single dish of a lunch or a dinner;
 * never a locked slot, the week type's, a leftover, a táper nor a batch) are
 * swapped for a chosen recipe that fits that slot with the usual rules
 * (`pick`), in random order. Pure but the load.
 */
import { and, desc, eq, gte, inArray, like, lt } from 'drizzle-orm'
import { addDaysIso, isTaperVariant, type DayMenu, type LockedSlots, type RecipeDish } from '@ona/shared'
import { isBaseRecipe, isSideRecipe } from '@ona/shared'
import { menuEdits, menus, notificationSchedule } from '../db/schema.js'
import { resolveScope, scopeWhere } from './scopeResolver.js'
import { mainFoodKey } from './menuRules.js'
import { proteinKind } from './tasteDeck.js'
import { trackEvent } from './usageEvents.js'

export const FAVORITE_SHARE_WEEKS = 4

/**
 * D-1037 (2026-11-30, «la gente cocina lo que sabe»): a household that told
 * us what it cooks («Lo que ya cocináis», `repertoire.ts`) gets up to this
 * share of its lunch and dinner dishes from its repertoire — only the «A
 * menudo» / «A veces» of those cards, not an old «Me encanta» — and one slot
 * kept for the new idea (`NEW_IDEAS_PER_WEEK`). Never more than fits without
 * repeating a dish in the week: `ensureFavoriteShare` caps the target at the
 * repertoire's size and stops when `pick` finds none, so a short repertoire
 * lowers it by itself.
 */
export const REPERTOIRE_SHARE = 0.9
/** Repertoire recipes («A menudo» / «A veces») a household needs for `REPERTOIRE_SHARE` (fewer: its own weeks' share, as before). */
export const REPERTOIRE_MIN_CHOSEN = 4

/** One slot a week is the new idea (`reserveNewIdea`), never the repertoire. */
export const NEW_IDEAS_PER_WEEK = 1

/** Pure: whether a household's repertoire is enough for `REPERTOIRE_SHARE`. */
export function hasRepertoire(repertoireSize: number): boolean {
  return repertoireSize >= REPERTOIRE_MIN_CHOSEN
}

const SHARE_MEALS = new Set(['lunch', 'dinner'])

/** A dish of the draw that counts: a planned recipe, not a leftover, táper, the week type's fixed one nor a batch. */
const counts = (d: unknown): d is RecipeDish => {
  const dish = d as RecipeDish
  return !!dish && dish.kind === 'recipe' && !dish.leftoverOf && dish.variant !== 'leftover' && !isTaperVariant(dish.variant) && !dish.fixedDish
}

/** Pure: the share (0–1) of chosen recipes among the lunch and dinner dishes of these weeks; 0 with none. */
export function favoriteShareOf(weeks: ReadonlyArray<ReadonlyArray<DayMenu | null | undefined>>, chosen: ReadonlySet<string>): number {
  let all = 0
  let fav = 0
  for (const days of weeks) {
    for (const day of days) {
      for (const [meal, slot] of Object.entries(day ?? {})) {
        if (!SHARE_MEALS.has(meal)) continue
        for (const d of slot?.dishes ?? []) {
          if (!counts(d)) continue
          all++
          if (chosen.has(d.recipeId)) fav++
        }
      }
    }
  }
  return all ? fav / all : 0
}

export interface FavoriteShareOptions {
  share: number
  chosen: ReadonlySet<string>
  locked?: LockedSlots
  skippedDays?: ReadonlySet<number>
  /** Slots that aren't the draw's (the week type's preset or táper slots). */
  keep?: (dayIndex: number, meal: string) => boolean
  /** A chosen recipe for that dish of the slot (the week as it is now, recipes already in it in `used`), or null. */
  pick: (dayIndex: number, meal: string, dish: RecipeDish, days: DayMenu[], used: ReadonlySet<string>) => RecipeDish | null
  random?: () => number
  /**
   * D-1037: dishes of the week kept out of the share (the new idea's slot):
   * the target is never more than the counted dishes minus these, nor more
   * than the chosen recipes there are (a short repertoire doesn't break it).
   */
  reserve?: number
  /**
   * 2026-12-01 (simulación del alta): a drawn dish that is a weak whole meal
   * (greens on their own, no protein). Those spots are swapped first, so what
   * stays from the draw is a proper dish.
   */
  weak?: (dish: RecipeDish) => boolean
}

/** Pure: the week with at least `share` of its lunch and dinner dishes chosen ones, as far as `pick` finds them. */
export function ensureFavoriteShare(days: DayMenu[], o: FavoriteShareOptions): { days: DayMenu[]; swapped: number } {
  if (o.share <= 0 || o.chosen.size === 0) return { days, swapped: 0 }
  const out = days.map((d) => ({ ...(d ?? {}) }))
  const used = new Set<string>()
  let all = 0
  let fav = 0
  const spots: Array<{ dayIndex: number; meal: string; position: number }> = []
  out.forEach((day, dayIndex) => {
    for (const [meal, slot] of Object.entries(day)) {
      for (const d of slot?.dishes ?? []) if (d.kind === 'recipe') used.add(d.recipeId)
      if (!SHARE_MEALS.has(meal)) continue
      const own = !o.skippedDays?.has(dayIndex) && !o.locked?.[String(dayIndex)]?.[meal] && !o.keep?.(dayIndex, meal) && !slot?.taper
      ;(slot?.dishes ?? []).forEach((d, position) => {
        if (!counts(d)) return
        all++
        if (o.chosen.has(d.recipeId)) fav++
        else if (own && !d.batchDate && !d.fromWeekType && (d.course == null || d.course === 'main')) spots.push({ dayIndex, meal, position })
      })
    }
  })
  const target = Math.min(Math.ceil(o.share * all - 1e-9), all - (o.reserve ?? 0), o.chosen.size)
  let missing = target - fav
  if (missing <= 0) return { days, swapped: 0 }
  const random = o.random ?? Math.random
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[spots[i], spots[j]] = [spots[j], spots[i]]
  }
  if (o.weak) {
    const isWeak = (s: (typeof spots)[number]) => o.weak!(out[s.dayIndex][s.meal]!.dishes[s.position] as RecipeDish)
    spots.sort((a, b) => Number(isWeak(b)) - Number(isWeak(a)))
  }
  let swapped = 0
  for (const { dayIndex, meal, position } of spots) {
    if (missing <= 0) break
    const slot = out[dayIndex][meal]!
    const current = slot.dishes[position] as RecipeDish
    const other = o.pick(dayIndex, meal, current, out, used)
    if (!other || !o.chosen.has(other.recipeId) || used.has(other.recipeId)) continue
    const dishes = [...slot.dishes]
    dishes[position] = other
    out[dayIndex][meal] = { ...slot, dishes }
    used.delete(current.recipeId)
    used.add(other.recipeId)
    missing--
    swapped++
  }
  return { days: swapped ? out : days, swapped }
}

/**
 * D-1037 · The new idea of the week, a slot of its own: when the week has
 * more than `counted − count` chosen dishes (the draw also likes the
 * repertoire), that many of them (an own slot's main, never locked, the week
 * type's, a táper, a leftover nor a batch; the last ones of the week first)
 * are swapped for what `pick` finds outside `chosen`. Pure.
 */
export function reserveNewIdea(
  days: DayMenu[],
  o: Omit<FavoriteShareOptions, 'share' | 'reserve' | 'random'> & { count: number },
): { days: DayMenu[]; swapped: number } {
  if (o.count <= 0 || o.chosen.size === 0) return { days, swapped: 0 }
  const out = days.map((d) => ({ ...(d ?? {}) }))
  const used = new Set<string>()
  let all = 0
  let fav = 0
  const spots: Array<{ dayIndex: number; meal: string; position: number }> = []
  out.forEach((day, dayIndex) => {
    for (const [meal, slot] of Object.entries(day)) {
      for (const d of slot?.dishes ?? []) if (d.kind === 'recipe') used.add(d.recipeId)
      if (!SHARE_MEALS.has(meal)) continue
      const own = !o.skippedDays?.has(dayIndex) && !o.locked?.[String(dayIndex)]?.[meal] && !o.keep?.(dayIndex, meal) && !slot?.taper
      ;(slot?.dishes ?? []).forEach((d, position) => {
        if (!counts(d)) return
        all++
        if (!o.chosen.has(d.recipeId)) return
        fav++
        if (own && !d.batchDate && !d.fromWeekType && (d.course == null || d.course === 'main')) spots.push({ dayIndex, meal, position })
      })
    }
  })
  let extra = all >= 2 ? fav - (all - o.count) : 0
  let swapped = 0
  for (const { dayIndex, meal, position } of spots.reverse()) {
    if (extra <= 0) break
    const slot = out[dayIndex][meal]!
    const current = slot.dishes[position] as RecipeDish
    const other = o.pick(dayIndex, meal, current, out, used)
    if (!other || o.chosen.has(other.recipeId) || used.has(other.recipeId)) continue
    const dishes = [...slot.dishes]
    dishes[position] = other
    out[dayIndex][meal] = { ...slot, dishes }
    used.delete(current.recipeId)
    used.add(other.recipeId)
    extra--
    swapped++
  }
  return { days: swapped ? out : days, swapped }
}

/**
 * Pure (D-1037, M4 of 2026-12-01): with a repertoire, what stays from outside
 * it is the week's new idea for the household — never greens on their own
 * («Acelgas rehogadas» as a whole dinner). Each counted dish of an own slot
 * that is not in `chosen` and is `weak` is swapped for what `pick` finds (a
 * new idea with a protein), when it finds one that isn't weak.
 */
export function replaceWeakOutsiders(
  days: DayMenu[],
  o: Omit<FavoriteShareOptions, 'share' | 'reserve' | 'random' | 'weak'> & { weak: (dish: RecipeDish) => boolean },
): { days: DayMenu[]; swapped: number } {
  const out = days.map((d) => ({ ...(d ?? {}) }))
  const used = new Set<string>()
  for (const day of out) for (const slot of Object.values(day)) for (const d of slot?.dishes ?? []) if (d.kind === 'recipe') used.add(d.recipeId)
  let swapped = 0
  out.forEach((day, dayIndex) => {
    for (const [meal, slot] of Object.entries(day)) {
      if (!SHARE_MEALS.has(meal) || !slot) continue
      if (o.skippedDays?.has(dayIndex) || o.locked?.[String(dayIndex)]?.[meal] || o.keep?.(dayIndex, meal) || slot.taper) continue
      slot.dishes.forEach((d, position) => {
        if (!counts(d) || o.chosen.has(d.recipeId) || d.batchDate || d.fromWeekType || (d.course != null && d.course !== 'main') || !o.weak(d)) return
        const other = o.pick(dayIndex, meal, d, out, used)
        if (!other || o.chosen.has(other.recipeId) || used.has(other.recipeId) || o.weak(other)) return
        const dishes = [...out[dayIndex][meal]!.dishes]
        dishes[position] = other
        out[dayIndex][meal] = { ...out[dayIndex][meal]!, dishes }
        used.delete(d.recipeId)
        used.add(other.recipeId)
        swapped++
      })
    }
  })
  return { days: swapped ? out : days, swapped }
}

/**
 * Pure (2026-12-15, a dish on Sunday's dinner and again on Monday): no recipe
 * of the day before the week (last week's Sunday, `before`) on its Monday,
 * nor of the day after it (next week's Monday, `after`) on its Sunday — the
 * repertoire, the favourites and the catalogue alike. Each such lunch or
 * dinner dish is swapped for what `pick` finds out of that border day
 * (`avoid`) and the week; with nothing, it stays (never an empty meal).
 * Locked, skipped and kept slots, tápers, leftovers, fixed dishes and batch
 * dishes stay as they are; a dish of the week type's dish type is swapped
 * within that type (the caller's `pick`).
 */
export function avoidWeekBorderRepeats(
  days: DayMenu[],
  o: Omit<FavoriteShareOptions, 'share' | 'chosen' | 'reserve' | 'random' | 'weak' | 'pick'> & {
    before: ReadonlySet<string>
    after: ReadonlySet<string>
    pick: (dayIndex: number, meal: string, dish: RecipeDish, days: DayMenu[], used: ReadonlySet<string>, avoid: ReadonlySet<string>) => RecipeDish | null
  },
): { days: DayMenu[]; swapped: number } {
  const borders: Array<[number, ReadonlySet<string>]> = [[0, o.before], [6, o.after]]
  if (borders.every(([dayIndex, avoid]) => avoid.size === 0 || !days[dayIndex])) return { days, swapped: 0 }
  const out = days.map((d) => ({ ...(d ?? {}) }))
  const used = new Set<string>()
  for (const day of out) for (const slot of Object.values(day)) for (const d of slot?.dishes ?? []) if (d.kind === 'recipe') used.add(d.recipeId)
  let swapped = 0
  for (const [dayIndex, avoid] of borders) {
    if (avoid.size === 0 || !out[dayIndex] || o.skippedDays?.has(dayIndex)) continue
    for (const [meal, slot] of Object.entries(out[dayIndex])) {
      if (!SHARE_MEALS.has(meal) || !slot) continue
      if (o.locked?.[String(dayIndex)]?.[meal] || o.keep?.(dayIndex, meal) || slot.taper) continue
      slot.dishes.forEach((d, position) => {
        if (!counts(d) || !avoid.has(d.recipeId) || d.batchDate) return
        const other = o.pick(dayIndex, meal, d, out, used, avoid)
        if (!other || avoid.has(other.recipeId) || used.has(other.recipeId)) return
        const dishes = [...out[dayIndex][meal]!.dishes]
        dishes[position] = other
        out[dayIndex][meal] = { ...out[dayIndex][meal]!, dishes }
        used.delete(d.recipeId)
        used.add(other.recipeId)
        swapped++
      })
    }
  }
  return { days: swapped ? out : days, swapped }
}

/** Pure (D-1037): the share of a week's lunch and dinner dishes that are chosen ones, and how many dishes count. */
export function servedShare(days: ReadonlyArray<DayMenu | null | undefined>, chosen: ReadonlySet<string>): { share: number; dishes: number } {
  let dishes = 0
  for (const day of days) for (const [meal, slot] of Object.entries(day ?? {})) if (SHARE_MEALS.has(meal)) for (const d of slot?.dishes ?? []) if (counts(d)) dishes++
  return { share: favoriteShareOf([days], chosen), dishes }
}

/**
 * D-1037 audit: last week's menu (its newest row), for «never the same
 * repertoire dish on the same day as last week» and «"A veces" every other
 * week at most». Per day index, the recipes; [] on any error or none.
 * `weeks` = 1: next week's (its Monday, for the week's border on Sunday).
 */
export async function loadLastWeekRecipes(userId: string, weekStart: string, db: any, weeks = -1): Promise<Array<Set<string>>> {
  try {
    const scope = await resolveScope(userId)
    const last = addDaysIso(weekStart.slice(0, 10), 7 * weeks)
    const [row] = await db
      .select({ days: menus.days })
      .from(menus)
      .where(and(scopeWhere(menus.userId, menus.householdId, scope), eq(menus.weekStart, last)))
      .orderBy(desc(menus.createdAt))
      .limit(1)
    return ((row?.days ?? []) as DayMenu[]).map((day) => new Set(Object.values(day ?? {}).flatMap((slot) => (slot?.dishes ?? []).flatMap((d) => (d.kind === 'recipe' ? [d.recipeId] : [])))))
  } catch {
    return []
  }
}

/**
 * Pure (D-1037 audit): may this repertoire recipe go on `dayIndex` this week?
 * Not if it was on that very day last week, and an «A veces» not if it was
 * anywhere in last week (every other week at most). A «Mejor en fin de
 * semana» (2026-12-03) rests Monday to Friday (dayIndex 0–4).
 */
export function repertoireRestsToday(
  recipeId: string,
  dayIndex: number,
  lastWeek: ReadonlyArray<ReadonlySet<string>>,
  sometimes: ReadonlySet<string>,
  weekend: ReadonlySet<string> = new Set(),
): boolean {
  if (weekend.has(recipeId) && dayIndex < 5) return true
  if (lastWeek[dayIndex]?.has(recipeId)) return true
  return sometimes.has(recipeId) && lastWeek.some((d) => d.has(recipeId))
}

/**
 * The household's share of chosen recipes in its last weeks before
 * `weekStart` (each week's newest row; a Thursday week nobody changed left
 * out). 0 on any error.
 */
export async function loadFavoriteShare(userId: string, weekStart: string, chosen: ReadonlySet<string>, db: any): Promise<number> {
  if (chosen.size === 0) return 0
  try {
    const scope = await resolveScope(userId)
    const since = addDaysIso(weekStart.slice(0, 10), -7 * FAVORITE_SHARE_WEEKS)
    const rows = await db
      .select({ id: menus.id, weekStart: menus.weekStart, days: menus.days })
      .from(menus)
      .where(and(scopeWhere(menus.userId, menus.householdId, scope), lt(menus.weekStart, weekStart), gte(menus.weekStart, since)))
      .orderBy(desc(menus.createdAt))
    // The weeks Mimo made on Thursday (PRO-381's claim keeps them) that nobody changed (`menu_edits`).
    const claims = await db
      .select({ payload: notificationSchedule.payload })
      .from(notificationSchedule)
      .where(like(notificationSchedule.dedupKey, `autoplan:${scope.value}:%`))
    const made = (claims as Array<{ payload: { menuId?: string } | null }>).map((c) => c.payload?.menuId).filter((id): id is string => !!id)
    const edited = made.length
      ? new Set(((await db.selectDistinct({ menuId: menuEdits.menuId }).from(menuEdits).where(inArray(menuEdits.menuId, made))) as Array<{ menuId: string }>).map((e) => e.menuId))
      : new Set<string>()
    const untouched = new Set(made.filter((id) => !edited.has(id)))
    const seen = new Set<string>()
    const weeks: DayMenu[][] = []
    for (const r of rows as Array<{ id: string; weekStart: string; days: DayMenu[] }>) {
      const week = String(r.weekStart)
      if (seen.has(week)) continue
      seen.add(week)
      if (!untouched.has(r.id)) weeks.push(r.days ?? [])
    }
    return favoriteShareOf(weeks, chosen)
  } catch {
    return 0
  }
}

// ─── Simulación del alta (2026-12-01) ───────────────────────

/**
 * Pure (M2): the repertoire recipes that are a lunch or dinner on their own —
 * a main or a dish with no course, never a starter, a dessert, a side or a
 * base — and still in the pool. Only these count for `REPERTOIRE_MIN_CHOSEN`
 * and the 90 %: the menu never serves the others as a dish, so they only
 * inflated the target.
 */
export function repertoireMainIds(
  answered: Iterable<string>,
  pool: ReadonlyArray<{ id: string; course?: string | null; tags?: readonly string[] | null; internalTags?: readonly string[] | null }>,
): Set<string> {
  const byId = new Map(pool.map((r) => [r.id, r]))
  const out = new Set<string>()
  for (const id of answered) {
    const r = byId.get(id)
    if (!r || (r.course != null && r.course !== 'main') || isSideRecipe(r) || isBaseRecipe(r)) continue
    out.add(id)
  }
  return out
}

type VarietyRecipe = { name: string; ingredients: ReadonlyArray<{ ingredientName: string }> }

/** The protein kind of a main dish for the variety rules; null for vegetables. */
const kindOf = (r: VarietyRecipe): string | null => {
  const k = proteinKind({ name: r.name, ingredients: r.ingredients as never })
  return k === 'verdura' ? null : k
}

/** The same main food («pollo», «lenteja»…) at most this many times a week. */
export const SAME_FOOD_PER_WEEK = 2

/**
 * Pure (M3): may `candidate` go in that slot without breaking the week's
 * variety? Not the same protein kind (carne, pescado, legumbre, huevo) as the
 * other meal of that day, the same main food at most `SAME_FOOD_PER_WEEK`
 * times a week, and one protein kind in no more than a third of the week's
 * lunches and dinners — or, when the draw already went over, no more than
 * the slot's own dish gave (a chicken for a pork is fine with 5 meats). The
 * slot itself doesn't count (its dish is the one being changed). Used by the repertoire's share and the new idea: if it
 * lowers the share, so be it (Miguel, 2026-12-01).
 */
export function fitsWeekVariety(
  candidate: VarietyRecipe,
  dayIndex: number,
  meal: string,
  days: ReadonlyArray<DayMenu | null | undefined>,
  byId: ReadonlyMap<string, VarietyRecipe>,
): boolean {
  const kind = kindOf(candidate)
  const food = mainFoodKey(candidate as never)
  let dishes = 1
  let sameKind = kind ? 1 : 0
  let sameFood = food ? 1 : 0
  // What the slot's own dish adds today: a swap that doesn't make the week worse is fine.
  let slotKind = 0
  let slotFood = 0
  for (const [d, day] of days.entries()) {
    for (const [m, slot] of Object.entries(day ?? {})) {
      if (!SHARE_MEALS.has(m)) continue
      const here = d === dayIndex && m === meal
      for (const x of slot?.dishes ?? []) {
        if (!counts(x)) continue
        const r = byId.get(x.recipeId)
        const k = r ? kindOf(r) : null
        const f = r ? mainFoodKey(r as never) : null
        if (here) {
          if (kind && k === kind) slotKind++
          if (food && f === food) slotFood++
          continue
        }
        dishes++
        if (kind && k === kind) {
          sameKind++
          if (d === dayIndex) return false
        }
        if (food && f === food) sameFood++
      }
    }
  }
  const kindCap = Math.max(2, Math.ceil(dishes / 3))
  // Over a limit only when the slot's own dish wasn't of that food or kind (else the count doesn't grow).
  if (sameFood > SAME_FOOD_PER_WEEK && slotFood === 0) return false
  return !kind || sameKind <= kindCap || slotKind > 0
}

/**
 * Pure (A1): what the web sign-up's dishes do in the first menu. With a
 * repertoire, nothing by force — its 90 % already brings them, with the
 * rules. Without one, their recipes go through the generator's rules
 * (season, time, a main, the week's variety; `generateMenu`'s
 * `signupRecipeIds`) and a dish with no recipe stays a note, as before.
 */
export function signupPlacement<D extends { recipe: { id: string } | null }>(dishes: readonly D[], withRepertoire: boolean): { recipeIds: string[]; notes: D[] } {
  if (withRepertoire) return { recipeIds: [], notes: [] }
  return { recipeIds: dishes.flatMap((d) => (d.recipe ? [d.recipe.id] : [])), notes: dishes.filter((d) => !d.recipe) }
}

/**
 * D-1037: the share of its repertoire a week was served (`repertoire_menu`,
 * /admin/usage), measured on the menu as it is saved — after the meals
 * already gone and anything placed after the draw (2026-12-01: it used to be
 * measured before, 0,875 in the panel for a menu that was 100 %).
 */
export function trackRepertoireServed(userId: string, days: ReadonlyArray<DayMenu | null | undefined>, repertoireIds: ReadonlySet<string> | undefined): void {
  if (!repertoireIds?.size) return
  const served = servedShare(days, repertoireIds)
  trackEvent('repertoire_menu', { userId, props: { share: served.share, dishes: served.dishes, repertoire: repertoireIds.size } })
}
