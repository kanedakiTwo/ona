/**
 * PRO-1407 — bought ingredients and their allergens (Cocina, cruce de las 482
 * recetas publicadas, 2026-12-01, `departments/cocina/alergenos-compuestos.md`).
 *
 * One recipe per row of table 1 (always) and table 2 (almost always / depends
 * on the brand), with the stored union it has today in production, which
 * lacks the allergen. After: the ficha carries it as an allergen (table 1 and
 * «casi siempre») or as a doubt «Revisa la etiqueta» («según la marca»), and a
 * household with that allergy never gets the recipe.
 */
import { describe, it, expect } from 'vitest'
import {
  brandDependentAllergens,
  effectiveAllergens,
  recipeAllergenDoubts,
  type AllergenTag,
} from '../services/nutrition/allergens.js'
import { missingNameAllergens } from '../services/nutrition/allergenBackfill.js'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'

type Row = {
  /** The row of Cocina's tables. */
  row: string
  recipe: string
  ingredients: string[]
  /** `recipes.allergens` today: without the allergen. */
  stored: AllergenTag[]
  /** What it must carry for sure. */
  sure?: AllergenTag[]
  /** What it must carry as a doubt. */
  doubt?: AllergenTag[]
}

const ROWS: Row[] = [
  // Table 1: always.
  {
    row: 'alioli → huevo',
    recipe: 'Butifarra con judías',
    ingredients: ['butifarra blanca', 'alioli', 'judías blancas cocidas', 'aceite de oliva', 'ajo'],
    stored: [],
    sure: ['huevo'],
    doubt: ['lactosa', 'soja'],
  },
  // Table 2: almost always.
  {
    row: 'mostaza de Dijon → sulfitos',
    recipe: 'Strogonoff',
    ingredients: ['solomillo de ternera', 'champiñones', 'nata para cocinar', 'mostaza de Dijon', 'cebolla'],
    stored: ['lactosa', 'mostaza'],
    sure: ['sulfitos'],
  },
  {
    row: 'mostaza a la antigua → sulfitos',
    recipe: 'Cordero a la mostaza',
    ingredients: ['pierna de cordero', 'mostaza a la antigua', 'romero'],
    stored: ['mostaza'],
    sure: ['sulfitos'],
  },
  {
    row: 'langostinos cocidos → sulfitos',
    recipe: 'Albóndigas de merluza y langostinos',
    ingredients: ['merluza', 'langostinos cocidos', 'huevo', 'pan rallado'],
    stored: ['crustaceos', 'gluten', 'huevo', 'marisco', 'pescado'],
    sure: ['sulfitos'],
  },
  {
    row: 'chocolate negro → soja (y lactosa según la marca)',
    recipe: 'Mousse de chocolate y aguacate',
    ingredients: ['chocolate negro', 'aguacate', 'azúcar'],
    stored: [],
    sure: ['soja'],
    doubt: ['lactosa'],
  },
  {
    row: 'chocolate blanco → soja',
    recipe: 'Trufas de chocolate blanco',
    ingredients: ['chocolate blanco', 'nata para montar', 'coco rallado'],
    stored: ['lactosa'],
    sure: ['soja'],
  },
  // Table 2: depends on the brand.
  {
    row: 'chorizo → lactosa, soja, sulfitos',
    recipe: 'Lentejas con chorizo',
    ingredients: ['lentejas pardinas', 'chorizo oreado', 'zanahoria', 'patata', 'pimentón'],
    stored: [],
    doubt: ['lactosa', 'soja', 'sulfitos'],
  },
  {
    row: 'butifarra negra → lactosa, soja',
    recipe: 'Butifarra esparracada',
    ingredients: ['butifarra negra', 'huevos', 'aceite de oliva'],
    stored: ['huevo'],
    doubt: ['lactosa', 'soja'],
  },
  {
    row: 'jamón de York → lactosa, soja',
    recipe: 'Arroz tres delicias',
    ingredients: ['arroz', 'jamón de York', 'huevo', 'guisantes', 'gambas'],
    stored: ['crustaceos', 'huevo', 'marisco'],
    doubt: ['lactosa', 'soja'],
  },
  {
    row: 'salchichas de Frankfurt → soja',
    recipe: 'Perritos calientes',
    ingredients: ['salchichas de Frankfurt', 'pan de perrito', 'cebolla frita'],
    stored: ['gluten'],
    doubt: ['soja'],
  },
  {
    row: 'pavo en lonchas → soja',
    recipe: 'Sándwich vegetal',
    ingredients: ['pan integral', 'pavo en lonchas', 'lechuga', 'tomate'],
    stored: ['gluten'],
    doubt: ['soja'],
  },
  {
    row: 'caldo de pescado → crustáceos y moluscos',
    recipe: 'Merluza en salsa verde',
    ingredients: ['merluza', 'caldo de pescado', 'perejil', 'ajo', 'harina'],
    stored: ['apio', 'gluten', 'pescado'],
    doubt: ['crustaceos', 'marisco', 'moluscos'],
  },
  {
    row: 'mayonesa → mostaza',
    recipe: 'Ensaladilla rusa',
    ingredients: ['patata', 'zanahoria', 'mayonesa', 'atún', 'huevo'],
    stored: ['huevo', 'pescado'],
    doubt: ['mostaza'],
  },
  {
    row: 'curry en polvo → mostaza y apio',
    recipe: 'Curry de lentejas',
    ingredients: ['lentejas rojas', 'curry en polvo', 'leche de coco', 'cebolla'],
    stored: [],
    doubt: ['apio', 'mostaza'],
  },
  {
    row: 'pasta de curry amarillo → crustáceos y pescado',
    recipe: 'Ternera guisada al curry thai',
    ingredients: ['ternera para guisar', 'pasta de curry amarillo', 'leche de coco'],
    stored: [],
    doubt: ['crustaceos', 'marisco', 'pescado'],
  },
  {
    row: 'salsa barbacoa → mostaza y sulfitos',
    recipe: 'Costillas con salsa barbacoa',
    ingredients: ['costillas de cerdo', 'salsa barbacoa', 'ajo en polvo'],
    stored: [],
    doubt: ['mostaza', 'sulfitos'],
  },
  {
    row: 'salsa Worcestershire → sulfitos',
    recipe: 'Steak tartar',
    ingredients: ['solomillo de ternera', 'salsa Worcestershire', 'alcaparras', 'yema de huevo'],
    stored: ['gluten', 'huevo', 'pescado'],
    doubt: ['sulfitos'],
  },
  {
    row: 'zamburiñas en salsa de vieira → gluten y pescado',
    recipe: 'Ensalada de garbanzos con zamburiñas',
    ingredients: ['garbanzos cocidos', 'zamburiñas en salsa de vieira', 'pimiento rojo'],
    stored: ['marisco', 'moluscos'],
    doubt: ['gluten', 'pescado'],
  },
  {
    row: 'pan de molde → lactosa y soja',
    recipe: 'Torrijas de pan de molde',
    ingredients: ['pan de molde', 'huevos', 'azúcar', 'canela'],
    stored: ['gluten', 'huevo'],
    doubt: ['lactosa', 'soja'],
  },
  {
    row: 'pan de hamburguesa → huevo',
    recipe: 'Hamburguesa casera',
    ingredients: ['carne picada de ternera', 'pan de hamburguesa', 'lechuga', 'tomate'],
    stored: ['gluten'],
    doubt: ['huevo'],
  },
  {
    row: 'galletas tipo María → soja',
    recipe: 'Natillas',
    ingredients: ['leche', 'huevos', 'azúcar', 'galletas María'],
    stored: ['gluten', 'huevo', 'lactosa'],
    doubt: ['soja'],
  },
  {
    row: 'helados → huevo',
    recipe: 'Helado variado',
    ingredients: ['helado de vainilla', 'helado de turrón', 'helado de tarta de queso'],
    stored: ['frutos_secos', 'lactosa'],
    doubt: ['huevo'],
  },
  {
    row: 'helado de chocolate → soja',
    recipe: 'Copa de helado de chocolate',
    ingredients: ['helado de chocolate', 'nata montada'],
    stored: ['lactosa'],
    sure: ['soja'],
  },
  {
    row: 'caldo de pollo en polvo → lactosa',
    recipe: 'Arroz con caldo de pollo',
    ingredients: ['arroz', 'caldo de pollo en polvo', 'agua'],
    stored: ['apio'],
    doubt: ['lactosa'],
  },
  {
    row: 'extracto de carne → apio',
    recipe: 'Consomé rápido',
    ingredients: ['extracto de carne', 'agua', 'jerez'],
    stored: ['sulfitos'],
    doubt: ['apio'],
  },
  {
    row: 'margarina → lactosa',
    recipe: 'Bizcocho de margarina',
    ingredients: ['harina', 'margarina', 'azúcar', 'huevos'],
    stored: ['gluten', 'huevo'],
    doubt: ['lactosa'],
  },
]

/** The restriction a household with this allergen writes. */
const ALLERGY: Record<AllergenTag, string> = {
  gluten: 'gluten',
  lactosa: 'lactosa',
  huevo: 'huevo',
  frutos_secos: 'frutos secos',
  cacahuetes: 'cacahuetes',
  soja: 'soja',
  pescado: 'pescado',
  marisco: 'marisco',
  crustaceos: 'crustaceos',
  moluscos: 'moluscos',
  apio: 'apio',
  mostaza: 'mostaza',
  sesamo: 'sesamo',
  altramuces: 'altramuces',
  sulfitos: 'sulfitos',
}

describe('bought ingredients carry their allergens (PRO-1407)', () => {
  describe.each(ROWS)('$row ($recipe)', (r) => {
    const recipe = {
      name: r.recipe,
      allergens: r.stored,
      ingredients: r.ingredients.map((ingredientName) => ({ ingredientName, allergenTags: [] })),
    }

    it('today the stored union lacks it', () => {
      for (const t of [...(r.sure ?? []), ...(r.doubt ?? [])]) expect(r.stored).not.toContain(t)
    })

    it('now the ficha carries it, for sure or as a doubt', () => {
      const sure = effectiveAllergens(r.stored, r.ingredients)
      const doubts = recipeAllergenDoubts(r.stored, r.ingredients)
      for (const t of r.sure ?? []) expect(sure, `${r.recipe}: ${t}`).toContain(t)
      for (const t of r.doubt ?? []) {
        expect(doubts, `${r.recipe}: duda ${t}`).toContain(t)
        expect(sure, `${r.recipe}: ${t} is a doubt, not a tag`).not.toContain(t)
      }
      for (const t of doubts) expect(sure).not.toContain(t)
    })

    it('a household with that allergy never gets it', () => {
      for (const t of [...(r.sure ?? []), ...(r.doubt ?? [])]) {
        expect(violatesRestrictions(recipe, compileRestrictions([ALLERGY[t]])), `${r.recipe} con alergia a ${t}`).toBe(true)
      }
    })
  })

  it('a household with another allergy still gets it', () => {
    const lentejas = { name: 'Lentejas con chorizo', allergens: [], ingredients: ['lentejas pardinas', 'chorizo oreado', 'zanahoria'].map((ingredientName) => ({ ingredientName, allergenTags: [] })) }
    expect(violatesRestrictions(lentejas, compileRestrictions(['huevo']))).toBe(false)
    expect(violatesRestrictions(lentejas, compileRestrictions(['frutos secos']))).toBe(false)
  })

  it('a name that says it hasn\'t the allergen has no doubt about it', () => {
    // PRO-1538: «sin lactosa» may still carry caseinate (milk); «sin leche» has neither.
    expect(brandDependentAllergens('chorizo sin lactosa')).toEqual(['leche', 'soja', 'sulfitos'])
    expect(brandDependentAllergens('chorizo sin leche')).toEqual(['soja', 'sulfitos'])
    expect(brandDependentAllergens('galletas sin soja')).toEqual([])
    expect(brandDependentAllergens('cubitos de hielo')).toEqual([])
  })

  it('the boot step stores the «casi siempre» tags, never a doubt', () => {
    expect(missingNameAllergens('mostaza de Dijon', ['mostaza'])).toEqual(['sulfitos'])
    expect(missingNameAllergens('langostinos cocidos', ['crustaceos', 'marisco'])).toEqual(['sulfitos'])
    expect(missingNameAllergens('chocolate negro', [])).toEqual(['soja'])
    expect(missingNameAllergens('chorizo oreado', [])).toEqual([])
    expect(missingNameAllergens('mayonesa', ['huevo'])).toEqual([])
  })

  it('pine nuts stay as they are (not an EU allergen; Producto with Legal)', () => {
    expect(effectiveAllergens([], ['piñones'])).toEqual([])
    expect(brandDependentAllergens('piñones')).toEqual([])
  })
})
