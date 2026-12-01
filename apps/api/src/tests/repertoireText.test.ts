/**
 * Simulación del alta (2026-12-01, A5 and M1): what the household writes in
 * «¿Qué soléis cocinar en casa?» was poorly understood without the model.
 *
 * - «Pan con tomate» was read as «tomate» (words under 4 letters dropped) and
 *   matched «Bacalao con tomate» (hogar 8, celiac).
 * - «Ahora tortilla de patatas», «pizza casera los viernes» lost their dish
 *   to the lead-in or tail words (hogares 10 and 14).
 * - Only the first 15 pieces were read (hogar 19 wrote ~40 dishes, 4 read).
 * - No typo was forgiven («tortiya», «pollo al orno», «macarrons», hogar 18).
 * - The model only read the answer when fewer than 2 dishes were understood.
 * - «Huevos» became «Flan de huevo casero», a dessert (hogar 2).
 */
import { describe, it, expect, vi } from 'vitest'
import { EVERYDAY_RECIPE_TAG } from '@ona/shared'
import { dishWords } from '../services/onboardingPreferences.js'
import { recipeForDish } from '../services/signupFirstMenu.js'
import { buildRepertoireDeck, splitDishes } from '../services/repertoire.js'
import { REPERTOIRE_MAX_DISHES } from '../services/tasteAI.js'
import type { TasteRecipe } from '../services/tasteDeck.js'

let n = 0
const r = (name: string, extra: Partial<TasteRecipe> = {}): TasteRecipe => ({
  id: `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`,
  name,
  imageUrl: null,
  prepTime: 15,
  totalTime: 30,
  tags: [],
  equipment: [],
  course: null,
  ingredients: [{ ingredientName: name.split(' ')[0].toLowerCase(), quantity: 200, unit: 'g' }],
  internalTags: [EVERYDAY_RECIPE_TAG],
  dishTypes: [],
  activeTime: 15,
  meals: ['lunch', 'dinner'],
  exotic: false,
  inSeason: true,
  ...extra,
})

describe('short words that matter («pan»)', () => {
  it('«pan con tomate» keeps «pan»; never «Bacalao con tomate»', () => {
    expect(dishWords('Pan con tomate')).toEqual(['pan', 'tomate'])
    const bacalao = { id: 'b', name: 'Bacalao con tomate' }
    const pan = { id: 'p', name: 'Pan con tomate' }
    expect(recipeForDish('pan con tomate', [bacalao])).toBeNull()
    expect(recipeForDish('pan con tomate', [bacalao, pan])).toBe(pan)
  })
  it('the little words still go («con», «del», «una», «los»)', () => {
    expect(dishWords('Arroz con pollo del día y una ensalada de los buenos')).toEqual(['arroz', 'pollo', 'dia', 'ensalada', 'buenos'])
  })
})

describe('lead-in and tail words', () => {
  it.each([
    ['Ahora tortilla de patatas', 'tortilla de patatas'],
    ['antes cocido', 'cocido'],
    ['pizza casera los viernes', 'pizza casera'],
    ['a veces croquetas', 'croquetas'],
    ['las croquetas de mi madre', 'croquetas'],
    ['mi madre hace cocido', 'cocido'],
    ['macarrones de vez en cuando', 'macarrones'],
    ['lentejas casi siempre', 'lentejas'],
    ['los domingos paella', 'paella'],
    ['salmorejo en verano', 'salmorejo'],
  ])('%s → %s', (text, dish) => {
    expect(splitDishes(text).map((d) => d.dish)).toEqual([dish])
  })
})

describe('a long answer is read whole', () => {
  it(`up to ${REPERTOIRE_MAX_DISHES} pieces, at least 40`, () => {
    expect(REPERTOIRE_MAX_DISHES).toBeGreaterThanOrEqual(40)
    const text = Array.from({ length: 45 }, (_, i) => `plato ${i}`).join(', ')
    expect(splitDishes(text)).toHaveLength(REPERTOIRE_MAX_DISHES)
  })
})

describe('simple typos', () => {
  const tortilla = { id: 't', name: 'Tortilla de patatas' }
  const pollo = { id: 'p', name: 'Pollo al horno' }
  const macarrones = { id: 'm', name: 'Macarrones de casa' }
  const lentejas = { id: 'l', name: 'Lentejas guisadas' }
  const batata = { id: 'b', name: 'Batata asada' }
  const all = [tortilla, pollo, macarrones, lentejas, batata]
  it.each([
    ['tortiya', tortilla],
    ['tortiya de patatas', tortilla],
    ['pollo al orno', pollo],
    ['macarrons', macarrones],
    ['lentajas', lentejas],
  ])('%s', (dish, expected) => {
    expect(recipeForDish(dish, all)).toBe(expected)
  })
  it('no look-alikes: «patata» is not «batata», «pasta» is not «patata»', () => {
    expect(recipeForDish('patata', [batata])).toBeNull()
    expect(recipeForDish('pasta', [{ id: 'x', name: 'Patatas guisadas' }])).toBeNull()
  })
})

describe('when the model reads the answer', () => {
  const catalog = ['Lentejas guisadas', 'Tortilla de patatas', 'Pollo asado', 'Merluza en salsa', 'Croquetas de jamón', 'Gazpacho andaluz'].map((x) => r(x))
  catalog.push(...Array.from({ length: 30 }, (_, i) => r(`Garbanzos ${i}`)))
  const allowedIds = new Set(catalog.map((x) => x.id))

  it('fewer than half the pieces understood: the model reads it (even with 2 understood)', async () => {
    const extract = vi.fn(async () => null)
    await buildRepertoireDeck({ text: 'lentejas, tortilla de patatas, caldo gallego, filloas, lacón con grelos', catalog, allowedIds, extract, pick: async () => null })
    expect(extract).toHaveBeenCalledOnce()
  })
  it('half or more: no model', async () => {
    const extract = vi.fn(async () => null)
    await buildRepertoireDeck({ text: 'lentejas, tortilla de patatas, caldo gallego, filloas', catalog, allowedIds, extract, pick: async () => null })
    expect(extract).not.toHaveBeenCalled()
  })
})

describe('a close match is a main dish, never a dessert', () => {
  it('«huevos» is not «Flan de huevo casero»', async () => {
    const flan = r('Flan de huevo casero', { course: 'dessert' })
    const catalog = [flan, r('Huevos rotos'), r('Lentejas guisadas'), ...Array.from({ length: 30 }, (_, i) => r(`Pollo ${i}`))]
    const deck = await buildRepertoireDeck({ text: 'huevos, lentejas', catalog, allowedIds: new Set(catalog.map((x) => x.id)), extract: async () => null, pick: async () => null })
    expect(deck.cards.map((c) => c.recipeId)).not.toContain(flan.id)
  })
  it('a cream they have for dinner still counts (a starter is a lunch or dinner dish); a snack does not (hogar 14)', async () => {
    const crema = r('Crema de verduras de aprovechamiento', { course: 'starter' })
    const bocadillo = r('Bocadillo de tortilla francesa', { meals: ['snack'] })
    const catalog = [crema, bocadillo, r('Lentejas guisadas'), ...Array.from({ length: 30 }, (_, i) => r(`Pollo ${i}`))]
    const deck = await buildRepertoireDeck({ text: 'crema de verduras, tortilla francesa, lentejas', catalog, allowedIds: new Set(catalog.map((x) => x.id)), extract: async () => null, pick: async () => null })
    expect(deck.recognizedDishes).toEqual(['crema de verduras', 'lentejas'])
    expect(deck.cards.map((c) => c.recipeId)).not.toContain(bocadillo.id)
  })
})
