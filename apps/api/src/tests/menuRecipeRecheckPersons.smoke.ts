/**
 * Smoke (real Postgres) for PRO-1378 (Seguridad de la dieta, bebé): the
 * recheck of saved menus when a recipe changes (PRO-345, the dish «que ha
 * cambiado y ya no encaja con vuestra dieta») never puts a dish with cured
 * meat in a household where «el peque», without an account, is «sin
 * embutidos». Marta y Jorge, 2026-12-01: «Merluza a la plancha con patata»
 * became «Guisantes lágrima» with «Jamón serrano, en taquitos».
 *
 * Every other recipe is vetoed for the week, so the guisantes are the only
 * candidate; a household without the baby gets them (they are in the pool),
 * the baby's gets a note, also when «embutidos» was saved as what the peque
 * doesn't eat (the pick follows «Cambiar»: the ficha's dislikes too).
 *
 * Needs Postgres (DATABASE_URL) and a running API (API_URL, for `reachable`),
 * like the CI smoke job; skips otherwise.
 */
import { describe, expect, it } from 'vitest'
import { eq, inArray, like, ne } from 'drizzle-orm'
import { reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { householdMembers, householdPersons, households, ingredients, menus, profileFacts, recipeIngredients, recipeSteps, recipes, users } from '../db/schema.js'
import { recheckSavedMenus } from '../services/menuRecipeRecheck.js'
import { madridWeekStart } from '../services/madridTime.js'
import type { DayMenu } from '@ona/shared'

const tag = `rchkp${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const ALL_SEASONS = ['spring', 'summer', 'autumn', 'winter']

async function recipeWith(name: string, lines: Array<[string, number, string?]>, steps: string[]) {
  const [r] = await db
    .insert(recipes)
    .values({ name, servings: 2, meals: ['lunch', 'dinner'], seasons: ALL_SEASONS, prepTime: 5, cookTime: 10, totalTime: 15 } as any)
    .returning({ id: recipes.id })
  for (const [ing, quantity, note] of lines) {
    const [i] = await db.insert(ingredients).values({ name: `${ing} ${tag}` }).returning({ id: ingredients.id })
    await db.insert(recipeIngredients).values({ recipeId: r.id, ingredientId: i.id, quantity, unit: 'g', note: note ?? null } as any)
  }
  await db.insert(recipeSteps).values(steps.map((text, index) => ({ recipeId: r.id, index, text })) as any)
  return r.id
}

/** A household (owner only), optionally with «el peque» «sin embutidos», and the merluza on Sunday's lunch. */
async function household(name: string, opts: { baby: boolean | 'dislikes'; restrictions: string[] }, merluzaId: string, banned: string[]) {
  const [u] = await db
    .insert(users)
    .values({ username: `${tag}${name}`, email: `${tag}${name}@test.local`, passwordHash: 'x', restrictions: opts.restrictions })
    .returning({ id: users.id })
  const [h] = await db.insert(households).values({ ownerId: u.id }).returning({ id: households.id })
  await db.insert(householdMembers).values({ householdId: h.id, userId: u.id, role: 'owner' } as any)
  await db.update(users).set({ primaryHouseholdId: h.id }).where(eq(users.id, u.id))
  if (opts.baby) {
    const [leo] = await db.insert(householdPersons).values({ householdId: h.id, alias: 'el peque', ageBand: '0-2' }).returning({ id: householdPersons.id })
    // Saved as an allergy or diet, or (Mimo, PRO-1379) as what the peque doesn't eat.
    const fact = opts.baby === 'dislikes' ? { type: 'dislikes', value: ['embutidos'] } : { type: 'restrictions', value: ['sin embutidos', 'sin sal'] }
    await db.insert(profileFacts).values({ householdId: h.id, subjectPersonId: leo.id, ...fact, origin: 'user' })
  }
  // Sunday of this week: never in the past.
  const days: DayMenu[] = [{}, {}, {}, {}, {}, {}, {}]
  days[6] = { lunch: { dishes: [{ kind: 'recipe', recipeId: merluzaId, recipeName: 'Merluza a la plancha con patata', course: null }] } }
  const [m] = await db
    .insert(menus)
    .values({ userId: u.id, householdId: h.id, weekStart: madridWeekStart(), days, bannedRecipeIds: banned, createdAt: new Date(Date.now() - 3_600_000) } as any)
    .returning({ id: menus.id })
  return { userId: u.id, menuId: m.id }
}

async function sundayLunch(menuId: string) {
  const [saved] = await db.select({ days: menus.days }).from(menus).where(eq(menus.id, menuId))
  return (saved.days as DayMenu[])[6].lunch!.dishes[0]
}

describe.skipIf(!reachable)('the recheck never gives cured meat to «el peque», «sin embutidos» (PRO-1378)', () => {
  it('«Merluza» changes and no longer fits: never «Guisantes lágrima» with jamón serrano', async () => {
    const merluza = await recipeWith(`Merluza a la plancha con patata ${tag}`, [['Merluza', 300], ['Patata', 300], ['Aceite de oliva', 15]], [
      'Pela y corta la patata en rodajas finas y cuécela 12 minutos.',
      'Haz la merluza a la plancha 3 minutos por cada lado.',
      'Sirve la merluza con la patata y un hilo de aceite.',
    ])
    const guisantes = await recipeWith(`Guisantes lágrima ${tag}`, [['Guisantes', 300], ['Jamón serrano', 50, 'en taquitos'], ['Cebolla', 80], ['Ajo', 10]], [
      'Cuece los guisantes 5 minutos en agua hirviendo.',
      'Sofríe la cebolla y el ajo picados en una sartén.',
      'Añade los taquitos y los guisantes, y saltea 3 minutos.',
    ])
    // The whole catalogue vetoed for the week, the guisantes aside.
    const others = (await db.select({ id: recipes.id }).from(recipes).where(ne(recipes.id, guisantes))).map((r) => r.id)
    const withBaby = await household('peque', { baby: true, restrictions: [] }, merluza, others)
    const control = await household('ctrl', { baby: false, restrictions: ['sin chorizo'] }, merluza, others)
    const disliked = await household('nole', { baby: 'dislikes', restrictions: ['sin chorizo'] }, merluza, others)

    // Cocina changes the merluza: now with chorizo (breaks «sin embutidos» and «sin chorizo»).
    const [chorizo] = await db.insert(ingredients).values({ name: `Chorizo ${tag}` }).returning({ id: ingredients.id })
    await db.insert(recipeIngredients).values({ recipeId: merluza, ingredientId: chorizo.id, quantity: 40, unit: 'g' } as any)
    await db.update(recipes).set({ updatedAt: new Date() }).where(eq(recipes.id, merluza))

    const result = await recheckSavedMenus({ recipeIds: [merluza] })
    const mine = (id: string) => result.changes.filter((c) => c.menuId === id).map((c) => [c.meal, c.reason, c.to?.id ?? null])

    // Without the baby the guisantes fit, so they are a real candidate…
    expect(mine(control.menuId)).toEqual([['lunch', 'diet', guisantes]])
    expect(await sundayLunch(control.menuId)).toMatchObject({ kind: 'recipe', recipeId: guisantes, replaced: { reason: 'diet' } })
    // …and the baby's household never gets them: nothing else fits, a note.
    expect(mine(withBaby.menuId)).toEqual([['lunch', 'diet', null]])
    expect(await sundayLunch(withBaby.menuId)).toEqual({ kind: 'note', text: expect.stringMatching(/ya no encaja con vuestra dieta: elegid otro plato/) })
    // What the household doesn't eat counts too, as in «Cambiar» (before, only allergies and diets did).
    expect(mine(disliked.menuId)).toEqual([['lunch', 'diet', null]])

    // Done: a second pass changes nothing.
    expect((await recheckSavedMenus({ recipeIds: [merluza] })).changes).toEqual([])

    await db.delete(users).where(inArray(users.id, [withBaby.userId, control.userId, disliked.userId]))
    await db.delete(recipes).where(inArray(recipes.id, [merluza, guisantes]))
    await db.delete(ingredients).where(like(ingredients.name, `% ${tag}`))
  })
})
