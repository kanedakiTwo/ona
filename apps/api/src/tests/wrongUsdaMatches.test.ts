/**
 * PRO-1399 — ingredients that took another food's nutrition from USDA, and
 * the «Tinga de pollo» of Dani y Sara (115 g of protein per serving).
 *
 * Run: cd apps/api && npx vitest run src/tests/wrongUsdaMatches.test.ts
 */
import { describe, it, expect } from 'vitest'
import type { RecipeIngredient, Unit } from '@ona/shared'
import { aggregateNutrition, catalogEntryFromRow, type IngredientCatalogEntry } from '../services/nutrition/aggregate.js'
import {
  REFERENCE_PER_100G,
  WRONG_USDA_MATCHES,
  referenceFor,
  wrongUsdaMatchOf,
  type StoredValues,
} from '../services/nutrition/wrongUsdaMatches.js'
import { sharesFoodWord } from '../services/ingredientAutoCreate.js'

type Row = StoredValues & { id: string; fiber: number; salt: number; density?: number | null; unitWeight?: number | null }

// As staging stored them on 2026-12-08 (`GET /ingredients`).
const DULCE_DE_LECHE = { fdcId: 173461, calories: 315, protein: 6.84, carbs: 55.35, fat: 7.35, fiber: 0, salt: 0.3225 }
const FLOR_DE_MAYO = { fdcId: 747432, calories: 101, protein: 23.3, carbs: 0, fat: 0.86, fiber: 4, salt: 0 }
const FILET_O_FISH = { fdcId: 170319, calories: 282, protein: 11.26, carbs: 26.39, fat: 14.64, fiber: 1.4, salt: 1.085 }

const STAGING: Row[] = [
  { id: 'contramuslos', name: 'contramuslos de pollo deshuesados y sin piel', ...FLOR_DE_MAYO },
  { id: 'frijoles', name: 'frijoles negros cocidos de bote', ...FLOR_DE_MAYO },
  { id: 'totopos', name: 'totopos de maíz (sin gluten)', ...FLOR_DE_MAYO },
  { id: 'chipotle', name: 'chipotle en adobo o en polvo (sin gluten)', ...FILET_O_FISH },
  { id: 'pechuga', name: 'pechuga de pollo', ...DULCE_DE_LECHE },
  { id: 'queso', name: 'queso cheddar', fdcId: 328637, calories: 403, protein: 22.87, carbs: 3.37, fat: 33.31, fiber: 0, salt: 1.6 },
  { id: 'cebolla', name: 'cebolla', fdcId: 170000, calories: 40, protein: 1.1, carbs: 9.34, fat: 0.1, fiber: 1.7, salt: 0.01, unitWeight: 150 },
  { id: 'tomate', name: 'tomate triturado', fdcId: 170051, calories: 32, protein: 1.64, carbs: 7.29, fat: 0.28, fiber: 1.9, salt: 0.33 },
  { id: 'ajo', name: 'ajo', fdcId: 169230, calories: 149, protein: 6.36, carbs: 33.06, fat: 0.5, fiber: 2.1, salt: 0.04, unitWeight: 5 },
  // Corrected by Cocina on 2026-10-17: same fdcId as the breast, but its own values.
  { id: 'aceite', name: 'aceite de oliva virgen extra', fdcId: 173461, calories: 884, protein: 0, carbs: 0, fat: 100, fiber: 0, salt: 0.01, density: 0.91 },
]

/** The catalogue after the boot step (`applyWrongUsdaMatchFixes`, same rules). */
function afterBootStep(rows: Row[]): Row[] {
  return rows.map((r) => {
    if (!wrongUsdaMatchOf(r)) return r
    const ref = referenceFor(r.name)
    return {
      ...r,
      fdcId: null,
      calories: ref?.kcal ?? 0,
      protein: ref?.proteinG ?? 0,
      carbs: ref?.carbsG ?? 0,
      fat: ref?.fatG ?? 0,
      fiber: ref?.fiberG ?? 0,
      salt: ref?.saltG ?? 0,
    }
  })
}

function catalogOf(rows: Row[]): Map<string, IngredientCatalogEntry> {
  return new Map(rows.map((r) => [r.id, catalogEntryFromRow(r)]))
}

function line(ingredientId: string, quantity: number, unit: Unit, note?: string): RecipeIngredient {
  return { id: ingredientId, ingredientId, quantity, unit, note, optional: false, displayOrder: 0 }
}

// «Tinga de pollo» for 6: 1300 g of boneless thighs, 800 g of beans, 200 g of
// cheese, in a chipotle and tomato sauce.
const TINGA = [
  line('contramuslos', 1300, 'g'),
  line('frijoles', 800, 'g'),
  line('queso', 200, 'g'),
  line('cebolla', 2, 'u'),
  line('tomate', 400, 'g'),
  line('chipotle', 2, 'cda'),
  line('ajo', 2, 'u'),
  line('aceite', 2, 'cda'),
]

describe('wrongUsdaMatchOf', () => {
  it('catches the rows that still hold the wrong entry, by its values', () => {
    for (const id of ['contramuslos', 'frijoles', 'totopos', 'chipotle', 'pechuga']) {
      expect(wrongUsdaMatchOf(STAGING.find((r) => r.id === id)!), id).not.toBeNull()
    }
  })

  it('leaves a row Cocina corrected by hand (same fdcId, its own values) and the right foods', () => {
    expect(wrongUsdaMatchOf(STAGING.find((r) => r.id === 'aceite')!)).toBeNull()
    expect(wrongUsdaMatchOf(STAGING.find((r) => r.id === 'queso')!)).toBeNull()
    expect(wrongUsdaMatchOf({ name: 'Dulce de leche', ...DULCE_DE_LECHE })).toBeNull()
    expect(wrongUsdaMatchOf({ name: 'pechuga de pollo', ...DULCE_DE_LECHE, fdcId: null })).toBeNull()
  })

  it('a float4 read back still matches', () => {
    expect(wrongUsdaMatchOf({ name: 'pechuga de pollo', ...DULCE_DE_LECHE, protein: 6.840000152587891 })).not.toBeNull()
  })

  it('every reference is per 100 g and has a source', () => {
    for (const [name, r] of Object.entries(REFERENCE_PER_100G)) {
      // USDA's carbs include the fibre.
      expect(r.proteinG + r.carbsG + r.fatG, name).toBeLessThanOrEqual(101)
      expect(r.kcal, name).toBeGreaterThan(0)
      expect(r.source.length, name).toBeGreaterThan(0)
      // A reference is never one of the wrong entries.
      expect(WRONG_USDA_MATCHES.some((m) => Math.abs(m.kcal - r.kcal) < 0.01 && Math.abs(m.proteinG - r.proteinG) < 0.01), name).toBe(false)
    }
  })

  it('names are found with accents and capitals', () => {
    expect(referenceFor('Totopos de maíz (sin gluten)')?.carbsG).toBeGreaterThan(50)
    expect(referenceFor('Pechuga de pollo')?.proteinG).toBe(22.5)
    expect(referenceFor('agua de rosas')).toBeNull()
  })
})

describe('«Tinga de pollo» para 6 (Dani y Sara, 2026-12-03)', () => {
  it('with the wrong values, protein is far too high (the bug)', () => {
    const { perServing } = aggregateNutrition({ servings: 6, ingredients: TINGA, catalog: catalogOf(STAGING) })
    expect(perServing.proteinG).toBeGreaterThan(80)
  })

  it('after the fix: 45–65 g of protein and 600–750 kcal per serving, complete', () => {
    const out = aggregateNutrition({ servings: 6, ingredients: TINGA, catalog: catalogOf(afterBootStep(STAGING)) })
    expect(out.incomplete).toBe(false)
    expect(out.perServing.proteinG).toBeGreaterThanOrEqual(45)
    expect(out.perServing.proteinG).toBeLessThanOrEqual(65)
    expect(out.perServing.kcal).toBeGreaterThanOrEqual(600)
    expect(out.perServing.kcal).toBeLessThanOrEqual(750)
  })

  it('the crispy chicken: 450 g of breast for 2 gives ~50 g of protein and no carbs from the breast', () => {
    const fixed = catalogOf(afterBootStep(STAGING))
    const out = aggregateNutrition({ servings: 2, ingredients: [line('pechuga', 450, 'g')], catalog: fixed })
    expect(out.perServing.proteinG).toBeCloseTo(50.6, 0)
    expect(out.perServing.carbsG).toBe(0)
  })
})

describe('sharesFoodWord — USDA hits must name the food (PRO-1399)', () => {
  it('«de», «o» and «con» alone are not a match', () => {
    expect(sharesFoodWord('pechuga de pollo', 'Dulce de Leche')).toBe(false)
    expect(sharesFoodWord('frijoles negros cocidos de bote', 'Beans, Dry, Flor de Mayo (0% moisture)')).toBe(false)
    expect(sharesFoodWord('calamar o pota limpio en anillas', "McDONALD'S, FILET-O-FISH")).toBe(false)
  })

  it('a hit with a word of the query is kept (singular and plural too)', () => {
    expect(sharesFoodWord('chicken breast raw', 'Chicken, broilers or fryers, breast, meat only, raw')).toBe(true)
    expect(sharesFoodWord('capers canned', 'Capers, canned')).toBe(true)
    expect(sharesFoodWord('tomatoes crushed', 'Tomato products, canned, puree')).toBe(true)
    expect(sharesFoodWord('white beans', 'White beans')).toBe(true)
  })
})
