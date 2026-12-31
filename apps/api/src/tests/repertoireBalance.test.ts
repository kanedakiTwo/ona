/**
 * 2026-12-03 · «Lo que ya cocináis»: Miguel said six dishes, lentejas first,
 * and the deck came out mostly pulses. Now the similar cards go round every
 * dish said, no family passes its cap (3 + the dishes said of it, 6 at most),
 * a third of the deck is variety and a dish said with no recipe («merluza a
 * la plancha») still brings its family.
 */
import { describe, expect, it } from 'vitest'
import { EVERYDAY_RECIPE_TAG } from '@ona/shared'
import { buildRepertoireDeck, deckFamily, familyOfDish, REPERTOIRE_DECK_SIZE } from '../services/repertoire.js'
import type { TasteRecipe } from '../services/tasteDeck.js'

let n = 0
const r = (name: string, dishTypes: string[], everyday = true): TasteRecipe => ({
  id: `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`,
  name,
  imageUrl: null,
  prepTime: 15,
  totalTime: 40,
  tags: [],
  equipment: [],
  course: null,
  ingredients: [{ ingredientName: name.split(' ')[0].toLowerCase(), quantity: 200, unit: 'g' }],
  internalTags: everyday ? [EVERYDAY_RECIPE_TAG] : [],
  dishTypes,
  activeTime: 15,
  meals: ['lunch', 'dinner'],
  exotic: false,
  inSeason: true,
})

// Pulses with many dish types (as in production: legumbres + guisos + cremas + huevos…), many of them.
const pulses = Array.from({ length: 30 }, (_, i) => r(`Lentejas ${i}`, ['legumbres', 'guisos', 'cremas-sopas', 'huevos', 'verduras']))
const fish = Array.from({ length: 8 }, (_, i) => r(`Lubina ${i}`, ['pescado'], i % 2 === 0))
const chicken = Array.from({ length: 8 }, (_, i) => r(`Pollo asado ${i}`, ['pollo'], i % 2 === 0))
const pasta = Array.from({ length: 8 }, (_, i) => r(`Espaguetis ${i}`, ['pasta'], i % 2 === 0))
const eggs = Array.from({ length: 8 }, (_, i) => r(`Revuelto ${i}`, ['huevos'], i % 2 === 0))
const salads = Array.from({ length: 8 }, (_, i) => r(`Ensalada ${i}`, ['ensaladas'], i % 2 === 0))
const rice = Array.from({ length: 8 }, (_, i) => r(`Arroz ${i}`, ['arroz'], i % 2 === 0))
const said = [
  r('Lentejas estofadas', ['legumbres', 'guisos']),
  r('Pollo al horno', ['pollo']),
  r('Tortilla de patatas', ['huevos']),
  r('Macarrones con tomate', ['pasta']),
]
const catalog = [...pulses, ...fish, ...chicken, ...pasta, ...eggs, ...salads, ...rice, ...said]
const allowedIds = new Set(catalog.map((x) => x.id))
const byId = new Map(catalog.map((x) => [x.id, x]))

function families(cards: Array<{ recipeId: string }>): Map<string, number> {
  const out = new Map<string, number>()
  for (const c of cards) {
    const f = deckFamily(byId.get(c.recipeId)!)
    out.set(f, (out.get(f) ?? 0) + 1)
  }
  return out
}

describe('the deck is varied, leaning to what they said', () => {
  it('the first dish said never takes the deck: at most 3 + 1 pulses with lentejas said first', async () => {
    const deck = await buildRepertoireDeck({
      text: 'Lentejas estofadas, pollo al horno, tortilla de patatas, merluza a la plancha y macarrones con tomate',
      catalog,
      allowedIds,
      extract: async () => null,
      pick: async () => null,
    })
    expect(deck.cards).toHaveLength(REPERTOIRE_DECK_SIZE)
    const f = families(deck.cards)
    expect(f.get('legumbre') ?? 0).toBeLessThanOrEqual(4)
    // The fish they said, with no recipe of it, still brings fish.
    expect(f.get('pescado') ?? 0).toBeGreaterThanOrEqual(1)
    // Variety: families they didn't mention too.
    expect(f.get('ensalada') ?? 0).toBeGreaterThanOrEqual(1)
    expect(f.get('arroz') ?? 0).toBeGreaterThanOrEqual(1)
    expect(f.size).toBeGreaterThanOrEqual(6)
  })

  it('a model that picks only pulses is held to the cap', async () => {
    const deck = await buildRepertoireDeck({
      text: 'Lentejas estofadas, pollo al horno, tortilla de patatas, macarrones con tomate',
      catalog,
      allowedIds,
      extract: async () => null,
      pick: async ({ candidates, limit }) => candidates.filter((c) => c.name.startsWith('Lentejas ')).slice(0, limit).map((c) => c.id),
    })
    expect(families(deck.cards).get('legumbre') ?? 0).toBeLessThanOrEqual(4)
    expect(deck.cards).toHaveLength(REPERTOIRE_DECK_SIZE)
  })

  it('a household that says several pulses gets more of them, never over 6', async () => {
    const deck = await buildRepertoireDeck({
      text: 'Lentejas estofadas, lentejas 1, lentejas 2, pollo al horno',
      catalog,
      allowedIds,
      extract: async () => null,
      pick: async () => null,
    })
    const pulsesShown = families(deck.cards).get('legumbre') ?? 0
    expect(pulsesShown).toBeGreaterThan(4)
    expect(pulsesShown).toBeLessThanOrEqual(6)
  })

  it('the dishes said come first, the rest never four of a family in a row', async () => {
    const deck = await buildRepertoireDeck({ text: 'Lentejas estofadas, pollo al horno, tortilla de patatas', catalog, allowedIds, extract: async () => null, pick: async () => null })
    expect(deck.cards.slice(0, 3).map((c) => c.name)).toEqual(['Lentejas estofadas', 'Pollo al horno', 'Tortilla de patatas'])
    const fams = deck.cards.map((c) => deckFamily(byId.get(c.recipeId)!))
    for (let i = 3; i + 3 < fams.length; i++) expect(new Set(fams.slice(i, i + 4)).size).toBeGreaterThan(1)
  })
})

describe('families', () => {
  it('one per recipe, the most telling first', () => {
    expect(deckFamily(r('Fabes con pollo', ['legumbres', 'pollo']))).toBe('legumbre')
    expect(deckFamily(r('Macarrones con chorizo', ['carne', 'pasta']))).toBe('pasta')
    expect(deckFamily(r('Arroz al horno', ['carne', 'arroz']))).toBe('arroz')
  })
  it('a dish said with no recipe: from its words, or none', () => {
    expect(familyOfDish('merluza a la plancha')).toBe('pescado')
    expect(familyOfDish('pollo al ajillo')).toBe('pollo')
    expect(familyOfDish('macarrones')).toBe('pasta')
    expect(familyOfDish('mi pareja es celíaca')).toBeNull()
  })
})
