/**
 * PRO-1194 (E-80, D-1034) · The creator's recipes in the first menu of whoever
 * comes with her link (specs/menus.md «Las recetas de tu creadora»).
 *
 * A catalogue recipe is a creator's when `catalog_source.creatorRef` holds
 * her `cr-<alias>` (set with `PATCH /admin/catalog-recipes/:id/source`). Only
 * creators with their own `cr-` link are the ones who accepted to collaborate,
 * and that is the permission (D-1034). The household created by someone who
 * came with that link (`creatorRefsSql`, PRO-353) gets 2 or 3 of her recipes
 * in its first menu — the sign-up's weeks (`fromDate`) — as long as they
 * pass the same filters as any drawn dish (allergies, diet, dislikes, time,
 * equipment): the generator picks them through the matcher, slot by slot
 * (`ensureCreatorRecipes`). None fits → none goes in; never in place of a
 * dish the household chose.
 *
 * The count of how those recipes do against the rest of the catalogue (in
 * the menu, changed, cooked) is `creatorRecipes` in `/admin/usage`.
 */
import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm'
import { isCreatorRef, type DayMenu, type Dish, type RecipeDish } from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { households, menus, recipes, users } from '../db/schema.js'
import { creatorRefsSql } from './creatorTrial.js'
import { asksWeekType } from './weekTypePlan.js'

type Db = typeof defaultDb

/** How many of the creator's recipes the first menu brings, at most (2 or 3: 3 when they fit). */
export const CREATOR_FIRST_MENU_DISHES = 3

/** `cr-<alias>` as stored and compared: trimmed, lowercase; null when it isn't one. */
export function normalizeCreatorRef(ref: unknown): string | null {
  return isCreatorRef(ref) ? String(ref).trim().toLowerCase() : null
}

/**
 * Pure: a recipe of `recipeRef` belongs to a household that came with any of
 * `refs`. The link may carry the network (`cr-<alias>-ig`, `-tt`,
 * departments/marketing/enlaces-ref.md), so `cr-maria-ig` counts for `cr-maria`.
 */
export function creatorRefMatches(recipeRef: string | null | undefined, refs: readonly string[]): boolean {
  const own = normalizeCreatorRef(recipeRef)
  if (!own) return false
  return refs.some((r) => {
    const ref = normalizeCreatorRef(r)
    return !!ref && (ref === own || ref.startsWith(`${own}-`))
  })
}

const MAIN_SLOTS = ['dinner', 'lunch'] as const

/**
 * Pure: put the creator's recipes in the week, up to `want` of them in all
 * (those already drawn count). One per day, Monday first, dinner before
 * lunch; each one takes the main planned dish of the slot — never a slot
 * `skipSlot` keeps (locked, the week type's), a skipped day, a leftover or táper, what the week type asks for, nor
 * a dish `keep` protects (the household's favourites, the fridge's, a
 * batch). `pick` is the matcher over her recipes for that slot (so every
 * filter of a drawn dish applies); nothing → that slot stays as it was.
 */
export function ensureCreatorRecipes(
  days: DayMenu[],
  opts: {
    ids: ReadonlySet<string>
    want: number
    pick: (dayIndex: number, meal: string, usedRecipeIds: Set<string>) => { id: string; name: string; course?: RecipeDish['course'] } | undefined
    /** Slots never touched (locked, the week type's preset or táper slots). */
    skipSlot?: (dayIndex: number, meal: string) => boolean
    skippedDays?: ReadonlySet<number>
    keep?: (dish: RecipeDish) => boolean
  },
): { days: DayMenu[]; placed: number } {
  if (opts.ids.size === 0 || opts.want <= 0) return { days, placed: 0 }
  const used = new Set<string>()
  const usedDays = new Set<number>()
  let already = 0
  days.forEach((d, dayIndex) => {
    for (const slot of Object.values(d ?? {})) {
      for (const dish of slot?.dishes ?? []) {
        if (dish.kind !== 'recipe') continue
        used.add(dish.recipeId)
        if (opts.ids.has(dish.recipeId)) {
          already++
          usedDays.add(dayIndex)
        }
      }
    }
  })
  let need = opts.want - already
  if (need <= 0) return { days, placed: 0 }
  const next = days.map((d) => ({ ...d }))
  let placed = 0
  for (let dayIndex = 0; dayIndex < next.length && need > 0; dayIndex++) {
    if (usedDays.has(dayIndex) || opts.skippedDays?.has(dayIndex)) continue
    for (const meal of MAIN_SLOTS) {
      const slot = next[dayIndex]?.[meal]
      if (!slot || opts.skipSlot?.(dayIndex, meal)) continue
      const at = (slot.dishes ?? []).findIndex(
        (d: Dish) =>
          d.kind === 'recipe' &&
          (d.variant ?? 'planned') === 'planned' &&
          !d.leftoverOf &&
          !d.batchDate &&
          !asksWeekType(d) &&
          (d.course == null || d.course === 'main') &&
          !opts.keep?.(d),
      )
      if (at < 0) continue
      const recipe = opts.pick(dayIndex, meal, used)
      if (!recipe) continue
      const dishes = [...slot.dishes]
      dishes[at] = { kind: 'recipe', recipeId: recipe.id, recipeName: recipe.name, course: recipe.course ?? null } as RecipeDish
      next[dayIndex] = { ...next[dayIndex], [meal]: { ...slot, dishes } }
      used.add(recipe.id)
      placed++
      need--
      break
    }
  }
  return placed ? { days: next, placed } : { days, placed: 0 }
}

/** The Monday (ISO) of the week `isoDate` falls in. */
function mondayOf(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

/**
 * For the sign-up's weeks (`fromDate`) of a household created with a
 * creator's link: her published recipes and how many more of them this week
 * may take (`CREATOR_FIRST_MENU_DISHES` minus those already in an earlier
 * first week: Friday to Sunday the sign-up makes two). Null when the
 * household didn't come with a link, she has no recipes, or it already had
 * menus before signing up (not its first menu).
 */
export async function loadCreatorFirstMenu(
  userId: string,
  weekStart: string,
  fromDate: string,
  db: Db = defaultDb,
): Promise<{ ids: Set<string>; want: number } | null> {
  const [u] = await db
    .select({ householdId: users.primaryHouseholdId, refs: creatorRefsSql('households') })
    .from(users)
    .leftJoin(households, eq(households.id, users.primaryHouseholdId))
    .where(eq(users.id, userId))
    .limit(1)
  const refs = (u?.refs ?? []).map(normalizeCreatorRef).filter((r): r is string => !!r)
  if (refs.length === 0) return null
  const rows = await db
    .select({ id: recipes.id, ref: sql<string | null>`${recipes.catalogSource}->>'creatorRef'` })
    .from(recipes)
    .where(and(isNull(recipes.authorId), eq(recipes.status, 'published'), sql`${recipes.catalogSource}->>'creatorRef' IS NOT NULL`))
  const ids = new Set(rows.filter((r) => creatorRefMatches(r.ref, refs)).map((r) => r.id))
  if (ids.size === 0) return null
  const householdId = u?.householdId ?? null
  const earlier = await db
    .select({ weekStart: menus.weekStart, days: menus.days })
    .from(menus)
    .where(and(householdId ? or(eq(menus.householdId, householdId), eq(menus.userId, userId)) : eq(menus.userId, userId), lt(menus.weekStart, weekStart)))
    .orderBy(desc(menus.createdAt))
  const firstWeek = mondayOf(fromDate)
  const hasDishes = (days: DayMenu[]) => (days ?? []).some((d) => Object.values(d ?? {}).some((s) => (s?.dishes?.length ?? 0) > 0))
  if (earlier.some((r) => String(r.weekStart) < firstWeek && hasDishes(r.days as DayMenu[]))) return null
  // Hers already in the first weeks before this one (each week as it is now: its newest row).
  const seen = new Set<string>()
  let placed = 0
  for (const r of earlier) {
    const week = String(r.weekStart)
    if (seen.has(week)) continue
    seen.add(week)
    for (const day of (r.days as DayMenu[]) ?? []) {
      for (const slot of Object.values(day ?? {})) {
        for (const d of slot?.dishes ?? []) if (d.kind === 'recipe' && ids.has(d.recipeId)) placed++
      }
    }
  }
  return { ids, want: Math.max(0, CREATOR_FIRST_MENU_DISHES - placed) }
}

// ─── /admin/usage: how her recipes do (PRO-1194, on PRO-1120's counts) ───

export type CreatorRecipeKind = 'creator' | 'catalogue'

export interface CreatorRecipeCountRow {
  kind: CreatorRecipeKind
  metric: 'inMenu' | 'swappedOut' | 'cooked'
  count: number
}

export interface CreatorRecipeCounts {
  inMenu: number
  swappedOut: number
  cooked: number
}

export interface CreatorRecipeReport {
  /** Households created with a creator's link that have a menu in the window. */
  households: number
  /** The recipes of the household's own creator. */
  creator: CreatorRecipeCounts
  /** Every other catalogue recipe in those same households' menus. */
  catalogue: CreatorRecipeCounts
}

/** Pure: the rows of the query into the block. */
export function buildCreatorRecipeReport(households: number, rows: readonly CreatorRecipeCountRow[]): CreatorRecipeReport {
  const empty = (): CreatorRecipeCounts => ({ inMenu: 0, swappedOut: 0, cooked: 0 })
  const out: CreatorRecipeReport = { households, creator: empty(), catalogue: empty() }
  for (const r of rows) {
    if ((r.kind === 'creator' || r.kind === 'catalogue') && (r.metric === 'inMenu' || r.metric === 'swappedOut' || r.metric === 'cooked')) out[r.kind][r.metric] += r.count
  }
  return out
}

export const CREATOR_RECIPES_DEFINITION =
  'PRO-1194: households created by someone who came with a creator\'s link (cr-…, on the account or the waitlist row, as the 4-week trial) whose owner counts; households = those with a menu of a week starting in the window. creator = the catalogue recipes of that household\'s own creator (catalog_source.creatorRef, cr-<alias>; the link cr-<alias>-ig counts for cr-<alias>); catalogue = every other catalogue recipe in those households. inMenu = planned dishes (no leftovers or tápers) in the newest menu of each week starting in the window; swappedOut = menu changes in the window (swap, remove, ban) that took one out; cooked = cooked from a menu in the window (cook_logs with a menu). Counts only.'

/** The `creatorRecipes` block of `/admin/usage`. Ids stay in this process: only counts leave. */
export async function loadCreatorRecipeReport(opts: { from: Date; fromDay: string; includeInternal: boolean }, db: Db = defaultDb): Promise<CreatorRecipeReport> {
  const inc = opts.includeInternal
  const kindOf = (r: string) => sql.raw(`CASE
      WHEN ${r}.author_id IS NOT NULL THEN NULL
      WHEN ${r}.catalog_source->>'creatorRef' IS NOT NULL AND EXISTS (
        SELECT 1 FROM unnest(ch.refs) x
         WHERE lower(x) = lower(${r}.catalog_source->>'creatorRef') OR starts_with(lower(x), lower(${r}.catalog_source->>'creatorRef') || '-')
      ) THEN 'creator'
      ELSE 'catalogue' END`)
  const result = await db.execute(sql`
    WITH owners AS (
      SELECT h.id, ${creatorRefsSql('h')} AS refs
        FROM households h JOIN users ou ON ou.id = h.owner_id
       WHERE (${inc}::boolean OR (ou.role <> 'admin' AND ou.suspended_at IS NULL))
    ), creator_households AS (
      SELECT id, refs FROM owners WHERE COALESCE(cardinality(refs), 0) > 0
    ), latest AS (
      SELECT DISTINCT ON (m.household_id, m.week_start) m.household_id, m.days
        FROM menus m JOIN creator_households c ON c.id = m.household_id
       WHERE m.week_start >= ${opts.fromDay}::date AND jsonb_typeof(m.days) = 'array'
       ORDER BY m.household_id, m.week_start, m.created_at DESC
    ), menu_dishes AS (
      SELECT l.household_id, d->>'recipeId' AS recipe_id
        FROM latest l
        CROSS JOIN LATERAL jsonb_array_elements(l.days) AS day(v)
        CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(day.v) = 'object' THEN day.v ELSE '{}'::jsonb END) AS slot(meal, v)
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(slot.v->'dishes') = 'array' THEN slot.v->'dishes' ELSE '[]'::jsonb END) AS d
       WHERE d->>'kind' = 'recipe' AND COALESCE(d->>'variant', 'planned') = 'planned'
         AND (d->'leftoverOf' IS NULL OR d->'leftoverOf' = 'null'::jsonb)
    ), counted AS (
      SELECT ${kindOf('r')} AS kind, 'inMenu' AS metric
        FROM menu_dishes md JOIN creator_households ch ON ch.id = md.household_id JOIN recipes r ON r.id::text = md.recipe_id
      UNION ALL
      SELECT ${kindOf('r')}, 'swappedOut'
        FROM menu_edits e JOIN creator_households ch ON ch.id = e.household_id JOIN recipes r ON r.id = e.before_recipe_id
       WHERE e.created_at >= ${opts.from} AND e.action IN ('swap', 'remove', 'ban')
      UNION ALL
      SELECT ${kindOf('r')}, 'cooked'
        FROM cook_logs cl JOIN creator_households ch ON ch.id = cl.household_id JOIN recipes r ON r.id = cl.recipe_id
       WHERE cl.cooked_at >= ${opts.from} AND cl.menu_id IS NOT NULL
    )
    SELECT 'households' AS kind, 'households' AS metric, (SELECT COUNT(DISTINCT household_id) FROM latest)::int AS count
    UNION ALL
    SELECT kind, metric, COUNT(*)::int FROM counted WHERE kind IS NOT NULL GROUP BY kind, metric
  `)
  const rows = (result.rows as any[]).map((r) => ({ kind: String(r.kind), metric: String(r.metric), count: Number(r.count) }))
  const households = rows.find((r) => r.kind === 'households')?.count ?? 0
  return buildCreatorRecipeReport(households, rows as CreatorRecipeCountRow[])
}
