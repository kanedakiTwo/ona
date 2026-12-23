/**
 * The assistant's "¿qué tengo en casa?" reads the real pantry (pantry_items,
 * what /pantry shows) plus the list's "ya lo tengo" flags; "tengo X" / "se me
 * acabó X" write both. Before 2026-10-07 it only saw the list flags.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

const pantry: any[] = []
vi.mock('../services/pantryStore.js', () => ({
  NoHouseholdError: class NoHouseholdError extends Error {},
  listPantryForUser: vi.fn(async () => pantry),
  addPantryForUser: vi.fn(async (_u: string, input: any) => {
    const row = { id: `p-${pantry.length + 1}`, quantity: 0, unit: 'u', expiresAt: null, ...input }
    pantry.push(row)
    return row
  }),
  deletePantryForUser: vi.fn(async (_u: string, id: string) => {
    const i = pantry.findIndex((p) => p.id === id)
    if (i >= 0) pantry.splice(i, 1)
    return i >= 0
  }),
  patchPantryForUser: vi.fn(async (_u: string, id: string, patch: any) => {
    const row = pantry.find((p) => p.id === id)
    if (row) Object.assign(row, patch)
    return row ?? null
  }),
}))
vi.mock('../services/scopeResolver.js', () => ({
  resolveScope: vi.fn(async (userId: string) => ({ kind: 'user', value: userId })),
  scopeWhere: vi.fn(() => ({})),
  getPrimaryHouseholdId: vi.fn(async () => 'h-1'),
}))

import { skills } from '../services/assistant/skills.js'
import { addPantryForUser, deletePantryForUser, patchPantryForUser } from '../services/pantryStore.js'

const get = (n: string) => skills.find((s) => s.name === n)!
/** Chainable fake db: every awaited query returns the next queued value. */
function makeDb(...responses: any[]) {
  const queue = [...responses]
  const node: any = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return (res: any) => Promise.resolve(queue.shift()).then(res)
      return () => node
    },
  })
  return node
}
const ctx = (db: any) => ({ userId: 'u-1', db })
/** After the whole pantry (PRO-1369): what isn't there isn't at home. */
const WHOLE = ' Es la despensa entera: lo que no sale aquí no está apuntado en casa; no digas que lo tienen.'

describe('get_pantry_stock', () => {
  beforeEach(() => {
    pantry.length = 0
    // «Today» is fixed: what is past depends on it (PRO-1319).
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-10T18:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('gives the pantry (quantities, expiry) and, apart, the list flags, without duplicates', async () => {
    pantry.push({ id: 'p-1', name: 'Arroz', quantity: 1, unit: 'kg', expiresAt: '2026-11-20' })
    const list = { id: 'sl-1', items: [{ name: 'arroz', inStock: true }, { name: 'leche', inStock: true }, { name: 'huevos', inStock: false }] }
    const r = await get('get_pantry_stock').handler({}, ctx(makeDb([list])))
    expect(r.summary).toBe(
      `En tu despensa tienes: Arroz 1 kg (caduca 2026-11-20).${WHOLE}`
      + ' En la lista de la compra, marcado como «Ya en casa» pero NO apuntado en la despensa (sin cantidad ni sitio): leche.'
      + ' No digas que esto esta en la despensa ni lo des por seguro: di que en la lista sale como ya en casa y que lo miren.',
    )
  })

  // PRO-1369, Familia Ruiz 2026-11-30: «En tu despensa están apuntados el lomo (sin cantidad…)»; the lomo was
  // only ticked «Ya en casa» on the list, and the pantry (18 things) had no meat.
  it('a product only ticked on the list never reads as in the pantry (PRO-1369)', async () => {
    pantry.push({ id: 'p-1', name: 'Perejil', quantity: 1, unit: 'u', expiresAt: null }, { id: 'p-2', name: 'Aceite de oliva', quantity: 1, unit: 'l', expiresAt: null })
    const list = { id: 'sl-1', items: [{ name: 'Lomo de cerdo', inStock: true }, { name: 'perejil', inStock: true }] }
    const r = await get('get_pantry_stock').handler({}, ctx(makeDb([list])))
    const [despensa, lista] = String(r.summary).split(' En la lista de la compra')
    expect(despensa).toContain('Perejil')
    expect(despensa).not.toContain('Lomo')
    expect(lista).toContain('NO apuntado en la despensa (sin cantidad ni sitio): Lomo de cerdo.')
    expect(lista).not.toContain('erejil')
  })

  it('with an empty pantry, what the list ticks still goes as list, not pantry (PRO-1369)', async () => {
    const list = { id: 'sl-1', items: [{ name: 'Lomo de cerdo', inStock: true }] }
    const r = await get('get_pantry_stock').handler({}, ctx(makeDb([list])))
    expect(r.summary).toMatch(/^Tu despensa esta vacia\. En la lista de la compra, marcado como «Ya en casa» pero NO apuntado en la despensa/)
  })

  // PRO-1369, Familia Ruiz 2026-12-23: 180 g of macarrones and 85 g of queso rallado in the pantry, and Mimo:
  // «lo que te sale de tu despensa se corta antes de llegar al queso». It read the first 40 rows, by name.
  it('reads a long pantry whole: the queso rallado of row 55 is there (PRO-1369)', async () => {
    for (let i = 1; i <= 54; i++) pantry.push({ id: `p-${i}`, name: `Cosa ${String(i).padStart(2, '0')}`, quantity: 1, unit: 'u', expiresAt: null })
    pantry.push({ id: 'p-55', name: 'Queso rallado', quantity: 85, unit: 'g', expiresAt: null })
    const r = await get('get_pantry_stock').handler({}, ctx(makeDb([])))
    expect(r.summary).toContain('Queso rallado 85 g.')
    expect(r.summary).toContain(WHOLE)
    expect(r.summary).not.toContain('…')
  })

  it('past 150 rows it says how many are left out, never that the rest is not there (PRO-1369)', async () => {
    for (let i = 1; i <= 160; i++) pantry.push({ id: `p-${i}`, name: `Cosa ${i}`, quantity: 1, unit: 'u', expiresAt: null })
    const r = await get('get_pantry_stock').handler({}, ctx(makeDb([])))
    expect(r.summary).toContain('Y 10 cosas más que no salen aquí: si te preguntan por una que no ves, no digas que no está.')
    expect(r.summary).not.toContain(WHOLE)
  })

  it('works with no shopping list at all', async () => {
    pantry.push({ id: 'p-1', name: 'Aceite', quantity: 0, unit: 'u', expiresAt: null })
    const r = await get('get_pantry_stock').handler({}, ctx(makeDb([])))
    expect(r.summary).toBe(`En tu despensa tienes: Aceite.${WHOLE}`)
  })

  it('the fridge says since when, and fresh fish or meat of more than 2 days goes apart as PASADO (PRO-1319)', async () => {
    vi.setSystemTime(new Date('2026-11-24T18:30:00Z'))
    pantry.push(
      { id: 'p-1', name: 'Bacalao', quantity: 400, unit: 'g', expiresAt: null, location: 'nevera', storedAt: '2026-11-01T10:00:00.000Z' },
      { id: 'p-2', name: 'Pechuga de pollo', quantity: 500, unit: 'g', expiresAt: null, location: 'nevera', storedAt: '2026-11-23T10:00:00.000Z' },
      { id: 'p-3', name: 'Jamón serrano', quantity: 200, unit: 'g', expiresAt: null, location: 'nevera', storedAt: '2026-11-01T10:00:00.000Z' },
      { id: 'p-4', name: 'Yogures', quantity: 4, unit: 'u', expiresAt: '2026-11-20', location: 'nevera', storedAt: '2026-11-10T10:00:00.000Z' },
      { id: 'p-5', name: 'Merluza', quantity: 600, unit: 'g', expiresAt: null, location: 'congelador', storedAt: '2026-11-01T10:00:00.000Z' },
    )
    const r = await get('get_pantry_stock').handler({}, ctx(makeDb([])))
    expect(r.summary).toBe(
      `En tu despensa tienes: Pechuga de pollo 500 g [nevera desde 2026-11-23], Jamón serrano 200 g [nevera desde 2026-11-01], Merluza 600 g [congelador desde 2026-11-01].${WHOLE}`
      + ' PASADO, NO LO PROPONGAS para cocinar (ni «si es fresco»); dile que hay que tirarlo sin probarlo y ofrece quitarlo de la despensa:'
      + ' Bacalao 400 g [nevera desde 2026-11-01]: pescado o carne fresca, 23 días en la nevera; Yogures 4 u (caduca 2026-11-20) [nevera desde 2026-11-10]: caducó el 2026-11-20.',
    )
    expect((r.data as any).spoiled.map((x: any) => x.name)).toEqual(['Bacalao', 'Yogures'])
  })

  // PRO-1382, Familia Ruiz 2026-12-01: «uno de cada, sin cuándo entraron», with storedAt 2026-10-17 in /pantry.
  it('the pantry says since when too, and a later change says when (PRO-1382)', async () => {
    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'))
    pantry.push(
      { id: 'p-1', name: 'Pan de molde', quantity: 1, unit: 'u', expiresAt: null, location: 'despensa', storedAt: '2026-10-17T09:00:00.000Z', lastUpdatedAt: '2026-10-17T09:00:00.000Z' },
      { id: 'p-2', name: 'Queso en lonchas', quantity: 1, unit: 'u', expiresAt: null, location: 'nevera', storedAt: '2026-10-17T09:00:00.000Z' },
      { id: 'p-3', name: 'Huevo', quantity: 40, unit: 'u', expiresAt: null, location: 'despensa', storedAt: '2026-10-31T10:00:00.000Z', lastUpdatedAt: '2026-12-05T11:00:00.000Z' },
      // 00:30 of the 17th in Madrid is still the 16th in UTC: the day is Madrid's.
      { id: 'p-4', name: 'Arroz', quantity: 1, unit: 'kg', expiresAt: null, location: 'despensa', storedAt: '2026-10-16T22:30:00.000Z' },
    )
    const r = await get('get_pantry_stock').handler({}, ctx(makeDb([])))
    expect(r.summary).toBe(
      'En tu despensa tienes: Pan de molde 1 u [despensa desde 2026-10-17], Queso en lonchas 1 u [nevera desde 2026-10-17],'
      + ` Huevo 40 u [despensa desde 2026-10-31, ultimo cambio 2026-12-05], Arroz 1 kg [despensa desde 2026-10-17].${WHOLE}`,
    )
  })
})

describe('mark_in_stock', () => {
  beforeEach(() => {
    pantry.length = 0
    vi.mocked(addPantryForUser).mockClear()
    vi.mocked(deletePantryForUser).mockClear()
    vi.mocked(patchPantryForUser).mockClear()
  })

  it('"tengo garbanzos" with no list → straight into the pantry', async () => {
    const r = await get('mark_in_stock').handler({ ingredient: 'garbanzos', inStock: true }, ctx(makeDb([])))
    expect(addPantryForUser).toHaveBeenCalledWith('u-1', { name: 'garbanzos' }, expect.anything())
    expect(r.summary).toContain('marcado como en casa')
  })

  it('"se me acabó el aceite" → off the list and out of the pantry', async () => {
    pantry.push({ id: 'p-9', name: 'Aceite de oliva', quantity: 1, unit: 'l', expiresAt: null })
    const item = { name: 'aceite de oliva', inStock: true }
    const r = await get('mark_in_stock').handler({ ingredient: 'aceite de oliva', inStock: false }, ctx(makeDb([{ id: 'sl-1', items: [item] }], undefined)))
    expect(item.inStock).toBe(false)
    expect(deletePantryForUser).toHaveBeenCalledWith('u-1', 'p-9', expect.anything())
    expect(r.summary).toContain('eliminado de la despensa')
  })

  // PRO-182: «nos queda una cebolla y medio pimiento» marked the week's 7 onions «en casa».
  it('"nos queda una cebolla" → the list buys only the rest, and the pantry keeps that one (PRO-349)', async () => {
    const cebolla = { id: 'menu:ceb:u', ingredientId: 'ceb', name: 'Cebolla', quantity: 7, unit: 'u', inStock: false, checked: false }
    const r = await get('mark_in_stock').handler({ ingredient: 'cebolla', quantity: 1 }, ctx(makeDb([{ id: 'sl-1', items: [cebolla] }], undefined)))
    expect(cebolla).toMatchObject({ inStock: false, haveQuantity: 1, haveSource: 'inStock' })
    expect(r.summary).toContain('quedan 6 u por comprar')
    expect(addPantryForUser).toHaveBeenCalledWith('u-1', { name: 'Cebolla', quantity: 1, unit: 'u', location: undefined }, expect.anything())
    expect(r.summary).toContain('En la despensa queda apuntado: Cebolla: 1 u.')
  })

  // PRO-349, Dani y Sara 2026-10-22: Mimo said both were in the pantry, and it
  // had «huevos 1 u» and no broccoli.
  it('"nos quedan 4 huevos y medio brócoli" → the pantry holds 4 huevos and 0.5 brócoli, and the summary says so', async () => {
    pantry.push({ id: 'p-1', name: 'Huevos', quantity: 1, unit: 'u', expiresAt: null })
    const huevos = { id: 'menu:hue:u', ingredientId: 'hue', name: 'Huevos', quantity: 6, unit: 'u', inStock: false, checked: false }
    const brocoli = { id: 'menu:bro:u', ingredientId: 'bro', name: 'Brócoli', quantity: 1, unit: 'u', inStock: false, checked: false }
    const list = { id: 'sl-1', items: [huevos, brocoli] }
    const r1 = await get('mark_in_stock').handler({ ingredient: 'huevos', quantity: 4 }, ctx(makeDb([list], undefined)))
    const r2 = await get('mark_in_stock').handler({ ingredient: 'brócoli', quantity: 0.5 }, ctx(makeDb([list], undefined)))
    expect(patchPantryForUser).toHaveBeenCalledWith('u-1', 'p-1', { quantity: 4, unit: 'u' }, expect.anything())
    expect(pantry.map((p) => [p.name, p.quantity, p.unit])).toEqual([['Huevos', 4, 'u'], ['Brócoli', 0.5, 'u']])
    expect(r1.summary).toContain('En la despensa queda apuntado: Huevos: 4 u.')
    expect(r2.summary).toContain('En la despensa queda apuntado: Brócoli: 0.5 u.')
  })

  it('"tengo 4 huevos" with no list → the pantry gets 4, not «1 u»', async () => {
    const r = await get('mark_in_stock').handler({ ingredient: 'huevos', inStock: true, quantity: 4 }, ctx(makeDb([])))
    expect(addPantryForUser).toHaveBeenCalledWith('u-1', { name: 'huevos', quantity: 4, unit: 'u', location: undefined }, expect.anything())
    expect(r.summary).toBe('huevos marcado como en casa. En la despensa queda apuntado: huevos: 4 u.')
  })

  it('an amount in another unit is converted with the catalogue (1 pimiento → 150 g)', async () => {
    const pimiento = { id: 'menu:pim:g', ingredientId: 'pim', name: 'Pimiento rojo', quantity: 600, unit: 'g', inStock: false, checked: false }
    const db = makeDb([{ id: 'sl-1', items: [pimiento] }], [{ density: null, unitWeight: 150 }], undefined)
    const r = await get('mark_in_stock').handler({ ingredient: 'pimiento', quantity: 1, unit: 'unidad' }, ctx(db))
    expect(pimiento).toMatchObject({ haveQuantity: 150 })
    expect(r.summary).toContain('quedan 450 g por comprar')
  })

  // PRO-1265: «Tamari (salsa de soja sin gluten) 1 u · MANUAL» went to «Ya en casa» by itself.
  it('"tengo tamari" leaves a manual line as it was and writes the pantry', async () => {
    const tamari = { id: 'm-1', ingredientId: null, kind: 'manual', name: 'Tamari (salsa de soja sin gluten)', quantity: 1, unit: 'u', inStock: false }
    const r = await get('mark_in_stock').handler({ ingredient: 'tamari', inStock: true }, ctx(makeDb([{ id: 'sl-1', items: [tamari] }])))
    expect(tamari.inStock).toBe(false)
    expect(addPantryForUser).toHaveBeenCalledWith('u-1', { name: 'Tamari (salsa de soja sin gluten)' }, expect.anything())
    expect(r.summary).toContain('marcado como en casa')
  })

  // PRO-1265: arroz twice in «Ya en casa» (the menu's and a manual one), and «Ya en casa» is what the pantry holds.
  it('"tengo arroz" marks the menu line, not the manual one, and the pantry gets the line\'s amount', async () => {
    const manual = { id: 'm-1', ingredientId: null, kind: 'manual', name: 'Arroz', quantity: 1, unit: 'u', inStock: false }
    const menu = { id: 'menu:arr:g', ingredientId: 'arr', kind: 'menu', name: 'Arroz', quantity: 300, unit: 'g', inStock: false }
    const r = await get('mark_in_stock').handler({ ingredient: 'arroz', inStock: true }, ctx(makeDb([{ id: 'sl-1', items: [manual, menu] }], undefined, [{ density: null, unitWeight: null }])))
    expect(menu.inStock).toBe(true)
    expect(manual.inStock).toBe(false)
    expect(addPantryForUser).toHaveBeenCalledWith('u-1', { name: 'Arroz', quantity: 300, unit: 'g', location: undefined, ingredientId: 'arr' }, expect.anything())
    expect(r.summary).toBe('Arroz marcado como en casa.')
  })
})

// PRO-1294: «tengo en la nevera…» with twenty things was twenty calls; now one, with the list written once.
describe('mark_in_stock with a list of products', () => {
  beforeEach(() => {
    pantry.length = 0
    vi.mocked(addPantryForUser).mockClear()
    vi.mocked(deletePantryForUser).mockClear()
  })

  it('marks them all, writes the list once and returns what it could not place as a doubt', async () => {
    const leche = { name: 'Leche', inStock: false }
    const huevos = { name: 'Huevos', inStock: false }
    const list = { id: 'sl-1', items: [leche, huevos] }
    let updates = 0
    const db = makeDb([list], undefined)
    const counting: any = new Proxy(db, { get: (t, prop) => (prop === 'update' && updates++, t[prop]) })
    const names = ['leche', 'huevos', ...Array.from({ length: 17 }, (_, i) => `cosa ${i + 1}`)]
    const r = await get('mark_in_stock').handler(
      { inStock: true, location: 'nevera', items: [...names.map((ingredient) => ({ ingredient })), { ingredient: 'trufa negra', inStock: false }] },
      ctx(counting),
    )
    expect(updates).toBe(1)
    expect(leche.inStock).toBe(true)
    expect(huevos.inStock).toBe(true)
    expect(addPantryForUser).toHaveBeenCalledTimes(19)
    expect(addPantryForUser).toHaveBeenCalledWith('u-1', { name: 'cosa 1', location: 'nevera' }, expect.anything())
    expect(r.data).toEqual({ added: 19, removed: 0, doubts: ['trufa negra'] })
    expect(r.summary).toBe('Hecho: 19 productos apuntados en la despensa (19 en la nevera). Dudas: no he reconocido "trufa negra"; pregúntale qué es, como una duda, sin hablar de fallos. Resúmeselo en una línea, sin recitar la lista.')
  })

  it('the same product twice in a dictation is one pantry row', async () => {
    await get('mark_in_stock').handler({ items: [{ ingredient: 'arroz', inStock: true }, { ingredient: 'Arroz', inStock: true }] }, ctx(makeDb([])))
    expect(addPantryForUser).toHaveBeenCalledTimes(1)
  })
})

describe('the battery case «tengo en la nevera…» with 20 things (PRO-1294)', async () => {
  const { MIMO_EVAL_CASES, mimoReplyProblems, pantryProductsNamed } = await import('../services/assistant/mimoEvalCases.js')
  const c = MIMO_EVAL_CASES.find((x) => x.id === 'despensa-dictada-nevera')!
  const good = 'Apuntadas 19 cosas en la nevera. Solo una duda: ¿qué es «fuet»? No lo he reconocido.'

  it('dictates 20 products', () => {
    expect(pantryProductsNamed(c.message, c.message)).toBe(20)
    expect(pantryProductsNamed(good, c.message)).toBe(1)
  })

  it('fails the literal bad reply (technical error, the list read back)', () => {
    expect(mimoReplyProblems(c.badReply, c)).toEqual(['error-tecnico', 'recita-lista'])
  })

  it('live: one call with the 20 products passes; one call per product does not', () => {
    const one = [{ name: 'update_pantry', input: JSON.stringify({ action: 'add', location: 'nevera', items: Array.from({ length: 20 }, (_, i) => ({ name: `p${i}` })) }) }]
    expect(mimoReplyProblems(good, c, ['update_pantry'], one)).toEqual([])
    const many = Array.from({ length: 20 }, (_, i) => ({ name: 'update_pantry', input: JSON.stringify({ action: 'add', name: `p${i}` }) }))
    expect(mimoReplyProblems(good, c, ['update_pantry'], many)).toEqual(['una-por-producto'])
    expect(mimoReplyProblems(good, c, [], [])).toEqual(['no-guarda'])
  })
})
