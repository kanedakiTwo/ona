/**
 * «Arreglar» of La mesa de la Yaya (D-1065, specs/mesa-yaya.md): what she
 * says becomes concrete changes she reads (before → after), what she
 * accepts becomes the patch Cocina's fixes use, and a change that touches
 * the allergens is held for Miguel.
 */
import { describe, expect, it } from 'vitest'
import { mesaCambioSchema, mesaGuardarArregloSchema, type MesaCambio } from '@ona/shared'
import { buildProposal, cambiosFit, patchFromCambios, qtyText, readModelReply, recipeForModel, splitForAllergens, type FixRecipe } from '../services/mesaArreglar.js'

const ROW = {
  sal: '11111111-1111-4111-8111-111111111111',
  ajo: '22222222-2222-4222-8222-222222222222',
  harina: '33333333-3333-4333-8333-333333333333',
  tomate: '44444444-4444-4444-8444-444444444444',
}
const ING = {
  sal: 'a0000000-0000-4000-8000-000000000001',
  ajo: 'a0000000-0000-4000-8000-000000000002',
  harina: 'a0000000-0000-4000-8000-000000000003',
  tomate: 'a0000000-0000-4000-8000-000000000004',
  nuez: 'a0000000-0000-4000-8000-000000000005',
  pimiento: 'a0000000-0000-4000-8000-000000000006',
  panRallado: 'a0000000-0000-4000-8000-000000000007',
}

function recipe(): FixRecipe {
  return {
    id: 'r0000000-0000-4000-8000-000000000000',
    name: 'Pollo al ajillo',
    kind: 'publicada',
    internalTags: [],
    input: {
      name: 'Pollo al ajillo',
      servings: 4,
      prepTime: 10,
      cookTime: 20,
      activeTime: 15,
      difficulty: 'easy',
      meals: ['lunch'],
      seasons: ['winter'],
      ingredients: [
        { id: ROW.sal, ingredientId: ING.sal, quantity: 10, unit: 'g' },
        { id: ROW.ajo, ingredientId: ING.ajo, quantity: 10, unit: 'g', displayQuantity: 2, displayUnit: 'dientes' },
        { id: ROW.harina, ingredientId: ING.harina, quantity: 20, unit: 'g' },
        { id: ROW.tomate, ingredientId: ING.tomate, quantity: 200, unit: 'g' },
      ],
      steps: [
        { index: 0, text: 'Pela y lamina los ajos.', ingredientRefs: [ROW.ajo] },
        { index: 1, text: 'Enharina el pollo y dóralo.', ingredientRefs: [ROW.harina], durationMin: 8 },
        { index: 2, text: 'Añade el tomate y deja 20 minutos.', ingredientRefs: [ROW.tomate, ROW.sal] },
      ],
    } as FixRecipe['input'],
    catalog: new Map([
      [ING.sal, { name: 'Sal', allergenTags: [] }],
      [ING.ajo, { name: 'Ajo', allergenTags: [] }],
      [ING.harina, { name: 'Harina de trigo', allergenTags: ['gluten'] }],
      [ING.tomate, { name: 'Tomate', allergenTags: [] }],
      [ING.nuez, { name: 'Nuez', allergenTags: ['frutos_secos'] }],
      [ING.pimiento, { name: 'Pimiento rojo', allergenTags: [] }],
      [ING.panRallado, { name: 'Pan rallado', allergenTags: ['gluten'] }],
    ]),
  }
}

describe('what the model reads and what it says back', () => {
  it('the recipe with its ingredients as i1, i2… and its steps from 1', () => {
    const text = recipeForModel(recipe())
    expect(text).toContain('i1 | Sal | 10 g')
    expect(text).toContain('i2 | Ajo | 2 dientes')
    expect(text).toContain('2. Enharina el pollo y dóralo.')
    expect(text).toContain('preparación 10 min, cocción 20 min, trabajo activo 15 min')
  })

  it('reads the JSON even with words around it; anything else is no changes', () => {
    expect(readModelReply('Aquí va:\n{"cambios":[{"tipo":"cantidad","ref":"i1"}],"nota":" Lo de la foto, a la cocina. "}')).toEqual({
      raw: [{ tipo: 'cantidad', ref: 'i1' }],
      nota: 'Lo de la foto, a la cocina.',
    })
    expect(readModelReply('no sé')).toEqual({ raw: [], nota: null })
    expect(readModelReply('{"cambios":"x"}')).toEqual({ raw: [], nota: null })
  })

  it('a quantity she reads as before → after, its own words scaled («2 dientes» → «3 dientes»)', () => {
    const p = buildProposal(
      [
        { tipo: 'cantidad', ref: 'i1', cantidad: 5, unidad: 'g' },
        { tipo: 'cantidad', ref: 'i2', cantidad: 15, unidad: 'g' },
      ],
      recipe(),
      new Map(),
      null,
    )
    expect(p.cambios).toEqual([
      { cambio: { tipo: 'cantidad', fila: ROW.sal, cantidad: 5, unidad: 'g' }, que: 'Sal', antes: '10 g', despues: '5 g' },
      { cambio: { tipo: 'cantidad', fila: ROW.ajo, cantidad: 15, unidad: 'g' }, que: 'Ajo', antes: '2 dientes', despues: '3 dientes' },
    ])
  })

  it('drops what points nowhere, changes nothing, or repeats a line', () => {
    const p = buildProposal(
      [
        { tipo: 'cantidad', ref: 'i9', cantidad: 5, unidad: 'g' },
        { tipo: 'cantidad', ref: 'i1', cantidad: 10, unidad: 'g' },
        { tipo: 'cantidad', ref: 'i1', cantidad: 5, unidad: 'kg' },
        { tipo: 'quitar_ingrediente', ref: 'i4' },
        { tipo: 'cantidad', ref: 'i4', cantidad: 300, unidad: 'g' },
        { tipo: 'paso', paso: 7, texto: 'Otro paso' },
        { tipo: 'tiempo', campo: 'coccion', minutos: 20 },
        { tipo: 'inventado' },
      ],
      recipe(),
      new Map(),
      null,
    )
    expect(p.cambios.map((c) => c.cambio)).toEqual([{ tipo: 'quitar_ingrediente', fila: ROW.tomate }])
    expect(p.cambios[0]).toMatchObject({ que: 'Tomate', antes: '200 g', despues: null })
  })

  it('an ingredient added by its catalogue name; one not found is said in the note', () => {
    const p = buildProposal(
      [
        { tipo: 'anadir_ingrediente', nombre: 'pimiento', cantidad: 1, unidad: 'u' },
        { tipo: 'anadir_ingrediente', nombre: 'chiltepín', cantidad: 1, unidad: 'u' },
      ],
      recipe(),
      new Map([
        ['pimiento', { id: ING.pimiento, name: 'Pimiento rojo' }],
        ['chiltepín', null],
      ]),
      'El nombre lo cambia la cocina.',
    )
    expect(p.cambios).toEqual([
      { cambio: { tipo: 'anadir_ingrediente', ingrediente: ING.pimiento, nombre: 'Pimiento rojo', cantidad: 1, unidad: 'u' }, que: 'Pimiento rojo', antes: null, despues: '1 ud' },
    ])
    expect(p.nota).toBe('El nombre lo cambia la cocina. No encuentro «chiltepín» entre los ingredientes de Mimoia; si hace falta, mándalo a la cocina con «Hay que mirarla».')
  })

  it('steps counted from 1 by the model, from 0 in the change; a time by its Spanish name', () => {
    const p = buildProposal(
      [
        { tipo: 'paso', paso: 3, texto: 'Añade el tomate y deja 40 minutos a fuego lento.' },
        { tipo: 'anadir_paso', despues: 0, texto: 'Salpimienta el pollo.' },
        { tipo: 'quitar_paso', paso: 1 },
        { tipo: 'tiempo', campo: 'cocción', minutos: 40 },
      ],
      recipe(),
      new Map(),
      null,
    )
    expect(p.cambios.map((c) => c.cambio)).toEqual([
      { tipo: 'paso', paso: 2, texto: 'Añade el tomate y deja 40 minutos a fuego lento.' },
      { tipo: 'anadir_paso', despues: -1, texto: 'Salpimienta el pollo.' },
      { tipo: 'quitar_paso', paso: 0 },
      { tipo: 'tiempo', campo: 'cookTime', minutos: 40 },
    ])
    expect(p.cambios.map((c) => c.que)).toEqual(['Paso 3', 'Paso nuevo, al principio', 'Paso 1', 'Tiempo de cocción'])
    expect(p.cambios[3]).toMatchObject({ antes: '20 min', despues: '40 min' })
  })

  it('the only step is never taken out', () => {
    const r = recipe()
    r.input.steps = r.input.steps.slice(0, 1)
    expect(buildProposal([{ tipo: 'quitar_paso', paso: 1 }], r, new Map(), null).cambios).toEqual([])
  })

  it('quantities as the recipe page shows them', () => {
    expect(qtyText(1, 'u')).toBe('1 ud')
    expect(qtyText(2, 'cda')).toBe('2 cdas')
    expect(qtyText(0, 'pizca')).toBe('una pizca')
    expect(qtyText(0, 'g')).toBe('sin cantidad')
    expect(qtyText(1.5, 'cdita')).toBe('1.5 cditas')
  })
})

describe('what she accepts becomes the patch of Cocina’s fixes', () => {
  it('a quantity: the full list with the amount changed (and its own words scaled)', () => {
    const patch = patchFromCambios(recipe().input, [{ tipo: 'cantidad', fila: ROW.ajo, cantidad: 15, unidad: 'g' }])
    expect(patch.steps).toBeUndefined()
    expect(patch.ingredients?.map((i) => [i.id, i.quantity, i.displayQuantity ?? null])).toEqual([
      [ROW.sal, 10, null],
      [ROW.ajo, 15, 3],
      [ROW.harina, 20, null],
      [ROW.tomate, 200, null],
    ])
  })

  it('an ingredient out and one in; the steps that are sent drop the links to the row that left', () => {
    const patch = patchFromCambios(recipe().input, [
      { tipo: 'quitar_ingrediente', fila: ROW.harina },
      { tipo: 'anadir_ingrediente', ingrediente: ING.pimiento, nombre: 'Pimiento rojo', cantidad: 1, unidad: 'u' },
      { tipo: 'paso', paso: 1, texto: 'Dora el pollo sin harina.' },
    ])
    expect(patch.ingredients?.map((i) => i.ingredientId)).toEqual([ING.sal, ING.ajo, ING.tomate, ING.pimiento])
    expect(patch.ingredients?.map((i) => i.displayOrder)).toEqual([0, 1, 2, 3])
    expect(patch.steps?.map((s) => [s.text, s.ingredientRefs])).toEqual([
      ['Pela y lamina los ajos.', [ROW.ajo]],
      ['Dora el pollo sin harina.', []],
      ['Añade el tomate y deja 20 minutos.', [ROW.tomate, ROW.sal]],
    ])
    expect(patch.steps?.[1].durationMin).toBe(8)
  })

  it('steps rewritten, added (at the start and after one) and taken out, against the recipe as it was', () => {
    const patch = patchFromCambios(recipe().input, [
      { tipo: 'anadir_paso', despues: -1, texto: 'Salpimienta el pollo.' },
      { tipo: 'quitar_paso', paso: 0 },
      { tipo: 'anadir_paso', despues: 1, texto: 'Retira el exceso de aceite.' },
      { tipo: 'paso', paso: 2, texto: 'Añade el tomate y deja 40 minutos.' },
    ])
    expect(patch.ingredients).toBeUndefined()
    expect(patch.steps?.map((s) => s.text)).toEqual([
      'Salpimienta el pollo.',
      'Enharina el pollo y dóralo.',
      'Retira el exceso de aceite.',
      'Añade el tomate y deja 40 minutos.',
    ])
  })

  it('a time, or a time taken away', () => {
    expect(patchFromCambios(recipe().input, [{ tipo: 'tiempo', campo: 'cookTime', minutos: 40 }, { tipo: 'tiempo', campo: 'activeTime', minutos: null }])).toEqual({ cookTime: 40, activeTime: null })
  })

  it('a change that no longer fits the recipe (a row gone, a step past the end) is stale', () => {
    const r = recipe()
    expect(cambiosFit(r, [{ tipo: 'cantidad', fila: ROW.sal, cantidad: 5, unidad: 'g' }, { tipo: 'paso', paso: 2, texto: 'Otro texto del paso.' }])).toBe(true)
    expect(cambiosFit(r, [{ tipo: 'quitar_ingrediente', fila: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }])).toBe(false)
    expect(cambiosFit(r, [{ tipo: 'quitar_paso', paso: 3 }])).toBe(false)
    expect(cambiosFit(r, [{ tipo: 'anadir_paso', despues: 2, texto: 'Sirve caliente.' }])).toBe(true)
  })
})

describe('a change that touches the allergens is held for Miguel', () => {
  const split = (cambios: MesaCambio[]) => {
    const s = splitForAllergens(recipe(), cambios)
    return { ok: s.ok.map((c) => c.tipo), held: s.held.map((c) => c.tipo) }
  }

  it('amounts, times and step changes that name what the recipe carries go', () => {
    expect(
      split([
        { tipo: 'cantidad', fila: ROW.sal, cantidad: 5, unidad: 'g' },
        { tipo: 'tiempo', campo: 'cookTime', minutos: 40 },
        { tipo: 'paso', paso: 2, texto: 'Añade el tomate y deja 40 minutos.' },
        { tipo: 'quitar_paso', paso: 0 },
      ]),
    ).toEqual({ ok: ['cantidad', 'tiempo', 'paso', 'quitar_paso'], held: [] })
  })

  it('a new ingredient with an allergen the recipe doesn’t have is held; one it already has goes', () => {
    expect(split([{ tipo: 'anadir_ingrediente', ingrediente: ING.nuez, nombre: 'Nuez', cantidad: 50, unidad: 'g' }])).toEqual({ ok: [], held: ['anadir_ingrediente'] })
    expect(split([{ tipo: 'anadir_ingrediente', ingrediente: ING.panRallado, nombre: 'Pan rallado', cantidad: 30, unidad: 'g' }])).toEqual({ ok: ['anadir_ingrediente'], held: [] })
  })

  it('taking out the only source of an allergen is held; taking out one without it goes', () => {
    expect(split([{ tipo: 'quitar_ingrediente', fila: ROW.harina }])).toEqual({ ok: [], held: ['quitar_ingrediente'] })
    expect(split([{ tipo: 'quitar_ingrediente', fila: ROW.tomate }])).toEqual({ ok: ['quitar_ingrediente'], held: [] })
  })

  it('a step that names what the ingredients don’t carry (jamón) is held', () => {
    expect(split([{ tipo: 'anadir_paso', despues: 2, texto: 'Sirve con unas lonchas de jamón por encima.' }])).toEqual({ ok: [], held: ['anadir_paso'] })
  })
})

describe('the shapes the web sends', () => {
  it('a change is checked strictly; saving needs at least one', () => {
    expect(mesaCambioSchema.safeParse({ tipo: 'cantidad', fila: ROW.sal, cantidad: 5, unidad: 'g' }).success).toBe(true)
    expect(mesaCambioSchema.safeParse({ tipo: 'cantidad', fila: ROW.sal, cantidad: -1, unidad: 'g' }).success).toBe(false)
    expect(mesaCambioSchema.safeParse({ tipo: 'cantidad', fila: ROW.sal, cantidad: 5, unidad: 'kg' }).success).toBe(false)
    expect(mesaCambioSchema.safeParse({ tipo: 'nombre', texto: 'Otro' }).success).toBe(false)
    expect(mesaGuardarArregloSchema.safeParse({ texto: 'menos sal', cambios: [] }).success).toBe(false)
  })
})
