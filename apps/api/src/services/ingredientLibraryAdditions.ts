/**
 * PRO-1432 (E-156, Cocina 2026-12-10, D-1048) — ingredients Cocina's
 * catalogue fixes need that the library doesn't have: «tomate seco» (in oil),
 * dry beans and jarred roasted red pepper. The recipes say «alubias blancas
 * cocidas 320 g (secas)» or «tomate 120 g» because the right row is missing.
 *
 * Boot step (after `db:migrate`): each row is inserted only when no
 * ingredient has its name (`name` is unique); an existing row is never
 * touched. Idempotent and additive: the next boot finds nothing.
 *
 * Per-100 g values from USDA FoodData Central (SR Legacy), checked against
 * the API on 2026-12-10; salt = sodium × 2.5.
 */
import { ingredients } from '../db/schema.js'

type Db = typeof import('../db/connection.js').db

const ALL_YEAR = ['spring', 'summer', 'autumn', 'winter']

export const LIBRARY_ADDITIONS = [
  // 169384 «Tomatoes, sun-dried, packed in oil, drained»
  { name: 'tomate seco', category: 'verdura', aisle: 'despensa', fdcId: 169384, calories: 213, protein: 5.06, carbs: 23.3, fat: 14.1, fiber: 5.8, salt: 0.67 },
  // 175202 «Beans, white, mature seeds, raw»
  { name: 'alubias blancas secas', category: 'legumbre', aisle: 'despensa', fdcId: 175202, calories: 333, protein: 23.4, carbs: 60.3, fat: 0.85, fiber: 15.2, salt: 0.04 },
  // 175199 «Beans, pinto, mature seeds, raw»
  { name: 'alubias pintas secas', category: 'legumbre', aisle: 'despensa', fdcId: 175199, calories: 347, protein: 21.4, carbs: 62.6, fat: 1.23, fiber: 15.5, salt: 0.03 },
  // 168559 «Pimento, canned» (roasted red pepper, drained)
  { name: 'pimiento rojo asado', category: 'verdura', aisle: 'despensa', fdcId: 168559, calories: 23, protein: 1.1, carbs: 5.1, fat: 0.3, fiber: 1.9, salt: 0.04 },
].map((r) => ({ ...r, allergenTags: [] as string[], seasons: ALL_YEAR }))

export async function applyLibraryAdditions(db: Db, log: (line: string) => void = console.log): Promise<string[]> {
  const added: string[] = []
  for (const row of LIBRARY_ADDITIONS) {
    const inserted = await db.insert(ingredients).values(row).onConflictDoNothing().returning({ id: ingredients.id })
    if (inserted.length > 0) added.push(row.name)
  }
  log(added.length ? `[library-additions] añadidos: ${added.join(', ')}` : '[library-additions] nada que añadir')
  return added
}
