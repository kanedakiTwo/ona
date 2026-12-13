/**
 * PRO-1367: a dish the «semana tipo» wrote by its name («Lentejas guisadas»,
 * `fixedDish` note with nothing on it) in a week made before the generator
 * looked for the household's recipe of that name (`ownRecipeNamed`). On every
 * menu response it goes out as that recipe, so tapping it opens it. Not
 * persisted: the next «Generar» of the week puts the recipe itself.
 */
import { and, eq, inArray } from 'drizzle-orm'
import type { DayMenu, Dish, MealSlot, RecipeDish } from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { recipes } from '../db/schema.js'
import { PUBLISHED, visibleAuthorIds } from './recipeVisibility.js'
import { ownRecipeNamed } from './weekTypePlan.js'

type Db = typeof defaultDb
type OwnRecipe = { id: string; name: string; authorId: string | null; course: string | null }

/** Pure: a written dish of the week type (not a «Fijo: …» with its things). */
export function isWrittenWeekTypeDish(d: Dish): boolean {
  return d.kind === 'note' && d.fixedDish === true && !d.fixed && !!d.text?.trim()
}

/** Pure: the days with each written dish of the week type that names one of `own` as that recipe. */
export function linkWrittenDishes(days: DayMenu[], own: readonly OwnRecipe[]): DayMenu[] {
  return days.map((day) => {
    if (!day) return day
    const next: DayMenu = {}
    for (const [meal, slot] of Object.entries(day) as Array<[string, MealSlot | undefined]>) {
      if (!slot || !Array.isArray(slot.dishes)) {
        if (slot) next[meal] = slot
        continue
      }
      const dishes = slot.dishes.map((d): Dish => {
        if (!isWrittenWeekTypeDish(d) || d.kind !== 'note') return d
        const r = ownRecipeNamed(d.text, own)
        if (!r) return d
        const course = r.course === 'starter' || r.course === 'main' || r.course === 'dessert' ? r.course : null
        return { kind: 'recipe', recipeId: r.id, recipeName: r.name, course, fixedDish: true } as RecipeDish
      })
      next[meal] = { ...slot, dishes }
    }
    return next
  })
}

/** The menu with its written dishes of the week type linked to the household's recipes (unchanged on a read error). */
export async function linkWrittenWeekTypeDishes<T extends { days: unknown }>(menu: T, db: Db = defaultDb): Promise<T> {
  const days = (menu.days as DayMenu[] | null | undefined) ?? []
  const owner = (menu as { userId?: string | null }).userId ?? null
  if (!owner || !days.some((day) => Object.values(day ?? {}).some((s) => (s as MealSlot | undefined)?.dishes?.some(isWrittenWeekTypeDish)))) return menu
  try {
    const own = (await db
      .select({ id: recipes.id, name: recipes.name, authorId: recipes.authorId, course: recipes.course })
      .from(recipes)
      .where(and(eq(recipes.status, PUBLISHED), inArray(recipes.authorId, await visibleAuthorIds(owner, db))))) as OwnRecipe[]
    if (own.length === 0) return menu
    return { ...menu, days: linkWrittenDishes(days, own) }
  } catch (err) {
    console.warn('[menus] linking written week type dishes failed:', err)
    return menu
  }
}
