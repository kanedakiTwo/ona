/**
 * PRO-1399 — ingredients that took another food's nutrition from USDA.
 *
 * The auto-create passed a Spanish name it couldn't translate straight to
 * USDA's search, which matched it by «de», «o» or «con» alone: «pechuga de
 * pollo» got «Dulce de Leche» (315 kcal, 55 g of carbs), «frijoles negros
 * cocidos de bote» and «totopos de maíz» got dry «Flor de Mayo» beans at 0 %
 * moisture (23 g of protein), «calamar o pota» a Filet-O-Fish. The «Tinga de
 * pollo» of a test household showed 115 g of protein per serving; the
 * crispy chicken with 450 g of breast for 2, 31.7 g. `sharesFoodWord`
 * (`ingredientAutoCreate.ts`) stops new ones; this fixes the rows already in
 * the catalogue.
 *
 * A row is caught only while it still holds the wrong entry's values (a row
 * Cocina corrected by hand keeps its fdcId but not those values, e.g. «aceite
 * de oliva virgen extra»), and never when its name is that food. It gets the
 * reference values below; a name without them is left with no nutrition
 * (fdcId null, values at 0), so Cocina's fill lists it (PRO-1125) and its
 * recipes say «Aún no podemos calcular la nutrición» instead of a wrong figure.
 *
 * Spec: ../../../../../specs/nutrition.md ("Wrong USDA matches")
 */
import { and, eq } from 'drizzle-orm'
import { ingredients } from '../../db/schema.js'
import { recomputeRecipesUsing } from './recomputeRecipes.js'

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export interface WrongUsdaMatch {
  fdcId: number
  /** USDA's description of the entry. */
  description: string
  /** Its per-100 g values, as the auto-create stored them. */
  kcal: number
  proteinG: number
  carbsG: number
  fatG: number
  /** Names that really are this food. */
  isThisFood: RegExp
}

/** The first two checked against the USDA API (`/fdc/v1/food/:id`) on 2026-12-08. */
export const WRONG_USDA_MATCHES: readonly WrongUsdaMatch[] = [
  { fdcId: 173461, description: 'Dulce de Leche', kcal: 315, proteinG: 6.84, carbsG: 55.35, fatG: 7.35, isThisFood: /\bdulce de leche\b/ },
  {
    fdcId: 747432,
    description: 'Beans, Dry, Flor de Mayo (0% moisture)',
    kcal: 101,
    proteinG: 23.3,
    carbsG: 0,
    fatG: 0.86,
    isThisFood: /\bflor de mayo\b/,
  },
  {
    fdcId: 170319,
    description: "McDONALD'S, FILET-O-FISH",
    kcal: 282,
    proteinG: 11.26,
    carbsG: 26.39,
    fatG: 14.64,
    isThisFood: /\bfilet-o-fish\b/,
  },
  {
    fdcId: 167663,
    description: 'Restaurant, Latino, pupusas del cerdo (pupusas, pork)',
    kcal: 232,
    proteinG: 11.51,
    carbsG: 23.02,
    fatG: 10.43,
    isThisFood: /\bpupusas?\b/,
  },
  {
    fdcId: 172097,
    description: 'Chili con carne with beans, canned entree',
    kcal: 107,
    proteinG: 5.8,
    carbsG: 13.1,
    fatG: 3.47,
    isThisFood: /\bchili con carne\b/,
  },
]

export interface Per100g {
  kcal: number
  proteinG: number
  carbsG: number
  fatG: number
  fiberG: number
  saltG: number
  /** Where the values come from, like the fill's `fuente` (PRO-1125). */
  source: string
}

const v = (kcal: number, proteinG: number, carbsG: number, fatG: number, fiberG: number, saltG: number, source: string): Per100g => ({
  kcal,
  proteinG,
  carbsG,
  fatG,
  fiberG,
  saltG,
  source,
})

const OIL = v(884, 0, 0, 100, 0, 0, 'USDA SR Legacy, aceites vegetales (todos 884 kcal y 100 g de grasa)')

/**
 * Per-100 g values for the names caught in staging on 2026-12-08 (the
 * catalogue and the households' rows). «como «X»» = the same values as that
 * catalogue row, whose USDA entry is the right food; «estimación» = typical
 * values, for Cocina to review.
 */
export const REFERENCE_PER_100G: Readonly<Record<string, Per100g>> = {
  // Meat and fish
  'pechuga de pollo': v(120, 22.5, 0, 2.62, 0, 0.11, 'USDA 171077, pechuga de pollo cruda (como «pollo»)'),
  'contramuslos de pollo deshuesados y sin piel': v(121, 19.66, 0, 4.12, 0, 0.24, 'USDA SR Legacy, contramuslo solo carne, crudo (como «contramuslos de pollo»)'),
  'corazones de pollo': v(153, 15.55, 0.71, 9.33, 0, 0.18, 'estimación: USDA SR Legacy, corazón de pollo crudo'),
  'solomillo de pavo': v(114, 23.66, 0.14, 1.48, 0, 0.28, 'USDA 171098, pechuga de pavo cruda (como «pechuga de pavo»)'),
  'carne picada de pavo': v(148, 17.5, 0, 8.3, 0, 0.15, 'estimación: USDA SR Legacy, pavo picado crudo'),
  'carne picada de cordero': v(282, 16.56, 0, 23.41, 0, 0.15, 'USDA SR Legacy, cordero picado crudo (como «cordero»)'),
  'pierna de cordero': v(230, 17.9, 0, 17, 0, 0.15, 'estimación: USDA SR Legacy, pierna de cordero con su grasa, cruda'),
  'solomillo de cerdo': v(109, 20.95, 0, 2.17, 0, 0.13, 'estimación: USDA SR Legacy, solomillo de cerdo magro, crudo'),
  'hamburguesas de cerdo': v(260, 17, 0, 21, 0, 0.2, 'estimación (como «carne picada de cerdo»)'),
  'lengua de ternera': v(224, 14.9, 3.68, 16.09, 0, 0.17, 'estimación: USDA SR Legacy, lengua de vaca cruda'),
  'panceta o guanciale': v(518, 9.34, 0, 53.01, 0, 0.08, 'estimación (como «panceta»)'),
  'calamar o pota limpio en anillas': v(92, 15.58, 3.08, 1.38, 0, 0.11, 'USDA SR Legacy, calamar crudo (como «calamares»)'),
  'corazones de merluza': v(82, 17.81, 0, 0.67, 0, 0.14, 'estimación: pescado blanco crudo (como «pescado blanco»)'),
  'sobras del cocido madrileno': v(180, 13, 12, 9, 4, 0.9, 'estimación: garbanzos, carne, chorizo y tocino del cocido'),
  'preparado de pescado para paella congelado': v(75, 14, 1.5, 1.2, 0, 0.8, 'estimación: calamar, mejillón y gamba'),
  // Legumes, cereals, seeds
  'frijoles negros cocidos de bote': v(91, 6.03, 16.56, 0.29, 6.9, 0.6, 'estimación: USDA SR Legacy, alubia negra de bote escurrida'),
  'totopos de maiz (sin gluten)': v(472, 7.1, 67.78, 20.68, 5.4, 0.82, 'USDA 167558, totopos de maíz (como «nachos»)'),
  'copos de maiz sin gluten certificados (sin malta de cebada)': v(357, 7.5, 84, 0.4, 3.3, 1.8, 'estimación: copos de maíz (como «Cereales»)'),
  'mazorca de maiz': v(86, 3.27, 18.7, 1.35, 2, 0.04, 'estimación: USDA SR Legacy, maíz dulce crudo'),
  'semola de trigo': v(360, 12.68, 72.83, 1.05, 3.9, 0, 'estimación: USDA SR Legacy, sémola de trigo'),
  'pipas de calabaza': v(559, 30.23, 10.71, 49.05, 6, 0.02, 'estimación: USDA SR Legacy, pipas de calabaza peladas'),
  'semillas de hinojo': v(345, 15.8, 52.29, 14.87, 39.8, 0.22, 'estimación: USDA SR Legacy, semillas de hinojo'),
  'semillas de mostaza': v(508, 26.08, 28.09, 36.24, 12.2, 0.03, 'estimación: USDA SR Legacy, semillas de mostaza'),
  'crema de cacahuete': v(588, 25.09, 19.56, 50.39, 6, 0.04, 'estimación: USDA SR Legacy, crema de cacahuete sin sal'),
  'bebida de soja': v(54, 3.27, 6.28, 1.75, 0.6, 0.13, 'estimación: USDA SR Legacy, bebida de soja sin enriquecer'),
  'coles de bruselas': v(43, 3.38, 8.95, 0.3, 3.8, 0.06, 'estimación: USDA SR Legacy, coles de Bruselas crudas'),
  // Fats
  'aceite de cacahuete': OIL,
  'aceite de nuez': OIL,
  'grasa de pato': v(882, 0, 0, 99.8, 0, 0, 'estimación: USDA SR Legacy, grasa de pato'),
  'grasa de oca': v(900, 0, 0, 99.8, 0, 0, 'estimación: USDA SR Legacy, grasa de oca'),
  // Sweet, fruit, flavourings
  'zumo de naranja': v(45, 0.7, 10.4, 0.2, 0.2, 0, 'estimación: USDA SR Legacy, zumo de naranja natural'),
  'ralladura de limon': v(47, 1.5, 16, 0.3, 10.6, 0.02, 'estimación: USDA SR Legacy, piel de limón'),
  'piel de naranja confitada': v(300, 0.4, 80, 0.1, 2, 0.02, 'estimación: piel de cítrico confitada'),
  'mermelada de naranja': v(246, 0.3, 66.27, 0, 0.7, 0.14, 'estimación: USDA SR Legacy, mermelada de naranja'),
  'melaza de granada': v(270, 0.5, 67, 0, 0.5, 0.03, 'estimación: melaza de granada'),
  'sirope de datil': v(280, 1.5, 70, 0.2, 1, 0.03, 'estimación: sirope de dátil'),
  'extracto de vainilla': v(288, 0.06, 12.65, 0.06, 0, 0.02, 'estimación: USDA SR Legacy, extracto de vainilla'),
  'pimienta de jamaica': v(263, 6.09, 72.12, 8.69, 21.6, 0.19, 'estimación: USDA SR Legacy, pimienta de Jamaica molida'),
  'caldo de pollo en polvo': v(267, 16.66, 18.01, 13.88, 0, 59.7, 'estimación: USDA SR Legacy, caldo de pollo deshidratado'),
  'caldo de paella': v(10, 1, 0.5, 0.4, 0, 0.8, 'estimación: caldo de pescado'),
  'eneldo o perejil': v(36, 2.97, 6.33, 0.79, 3.3, 0.14, 'USDA 170416, perejil fresco (como «perejil»)'),
  'chipotle en adobo o en polvo (sin gluten)': v(40, 1.4, 7, 1, 3, 2.5, 'estimación: chipotle en adobo de lata (etiqueta típica)'),
  'hueso de pollo': v(50, 5, 0, 3, 0, 0.1, 'estimación (como «huesos para caldo»)'),
  'revuelto de ajetes congelado': v(40, 2.5, 5, 1, 2, 0.5, 'estimación: ajetes y setas congelados'),
  'petalos de rosa': v(30, 0.5, 7, 0, 2, 0, 'estimación: pétalos de flor comestible'),
}

/** The values of a row as the catalogue stores them. */
export interface StoredValues {
  name: string
  fdcId: number | null
  calories: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
}

// `real` columns: 6.84 comes back as 6.840000152…
const close = (a: number | null, b: number) => a != null && Math.abs(a - b) < 0.01

/** The wrong USDA entry a row still holds, or null (pure). */
export function wrongUsdaMatchOf(row: StoredValues): WrongUsdaMatch | null {
  if (row.fdcId == null) return null
  const m = WRONG_USDA_MATCHES.find((w) => w.fdcId === row.fdcId)
  if (!m || m.isThisFood.test(normalize(row.name))) return null
  const holdsIt =
    close(row.calories, m.kcal) && close(row.protein, m.proteinG) && close(row.carbs, m.carbsG) && close(row.fat, m.fatG)
  return holdsIt ? m : null
}

/** The values a caught row gets: its reference, or null (left with no nutrition). */
export function referenceFor(name: string): Per100g | null {
  return REFERENCE_PER_100G[normalize(name)] ?? null
}

type Db = typeof import('../../db/connection.js').db

export interface WrongUsdaMatchResult {
  /** Rows that got reference values. */
  fixed: string[]
  /** Rows left with no nutrition, for Cocina's fill. */
  cleared: string[]
  /** Recipes whose cached nutrition was recomputed. */
  recomputed: number
}

/**
 * Boot step (after `db:migrate`): give every row still holding a wrong USDA
 * entry its reference values (or none), then recompute the nutrition and
 * the «incompleta» mark of every recipe that uses one. Idempotent: a fixed
 * row no longer holds the wrong values, so the next boot finds nothing.
 */
export async function applyWrongUsdaMatchFixes(
  db: Db,
  log: (line: string) => void = console.log,
): Promise<WrongUsdaMatchResult> {
  const rows = await db
    .select({
      id: ingredients.id,
      name: ingredients.name,
      fdcId: ingredients.fdcId,
      calories: ingredients.calories,
      protein: ingredients.protein,
      carbs: ingredients.carbs,
      fat: ingredients.fat,
    })
    .from(ingredients)
  const fixed: string[] = []
  const cleared: string[] = []
  const ids: string[] = []
  for (const r of rows) {
    const m = wrongUsdaMatchOf(r)
    if (!m) continue
    const ref = referenceFor(r.name)
    await db
      .update(ingredients)
      .set({
        fdcId: null,
        calories: ref?.kcal ?? 0,
        protein: ref?.proteinG ?? 0,
        carbs: ref?.carbsG ?? 0,
        fat: ref?.fatG ?? 0,
        fiber: ref?.fiberG ?? 0,
        salt: ref?.saltG ?? 0,
        updatedAt: new Date(),
      })
      .where(and(eq(ingredients.id, r.id), eq(ingredients.fdcId, m.fdcId)))
    ids.push(r.id)
    ;(ref ? fixed : cleared).push(r.name)
  }
  if (ids.length === 0) {
    log('[wrong-usda-match] nada que cambiar')
    return { fixed, cleared, recomputed: 0 }
  }
  const recomputed = (await recomputeRecipesUsing(db, ids)).length
  log(
    `[wrong-usda-match] con valores: ${fixed.map((n) => `«${n}»`).join(', ') || '—'}; ` +
      `sin nutrición (para Cocina): ${cleared.map((n) => `«${n}»`).join(', ') || '—'}; ` +
      `${recomputed} receta(s) recalculada(s)`,
  )
  return { fixed, cleared, recomputed }
}
