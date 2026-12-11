/**
 * PRO-1072 — cured cheeses with animal rennet and vegetarian households.
 *
 * «Vegetariano» is no meat and no fish (specs/menus.md), so the cheese stays
 * on the menu. But some cheeses are made with animal rennet by their
 * denomination (Parmigiano Reggiano, Grana Padano, Pecorino, Idiazabal), and
 * a strict vegetarian wants to know before buying. Laura (hogares de prueba,
 * 2026-10-28) got «Espaguetis con tomate y albahaca» with 60 g of parmesano
 * and no word on the recipe; the note was only in «Notas» or when she asked
 * Mimo. Now, in a vegetarian household, the recipe (web ficha and Mimo) says
 * «Mira el sello del queso parmesano: suele llevar cuajo animal».
 *
 * Spec: specs/menus.md, specs/recipes.md.
 */
import { nameHasTerm, normalizeText, restrictionKey } from './dietaryRestrictions.js'
import type { DietNoticeLine } from './glutenFreeCharcuterie.js'

/** Cheeses whose denomination asks for animal rennet. Whole words, plural-tolerant. Cocina adds the missing ones. */
const ANIMAL_RENNET_CHEESES = ['parmesano', 'parmigiano', 'grana padano', 'pecorino', 'idiazabal']

/** A line that already says it isn't («queso curado con cuajo vegetal», «parmesano vegano»). */
const NOT_ANIMAL_RENNET = ['cuajo vegetal', 'cuajo microbiano', 'sin cuajo animal', 'vegano', 'vegana', 'vegetal']

/** The diets that keep the cheese but not the animal: «vegetariano» and its forms (vegano drops the cheese already). */
const VEGETARIAN_KEYS = new Set(['vegetariano', 'vegetariana', 'ovolactovegetariano', 'ovolactovegetariana', 'lactovegetariano', 'lactovegetariana'])

/** True for a cheese that usually carries animal rennet by its denomination («Queso parmesano», «Pecorino romano»). */
export function isAnimalRennetCheese(name: string): boolean {
  const n = normalizeText(name)
  if (!n) return false
  if (NOT_ANIMAL_RENNET.some((t) => nameHasTerm(n, t))) return false
  return ANIMAL_RENNET_CHEESES.some((t) => nameHasTerm(n, t))
}

/** True when the user's restrictions (profile + memory, already merged) include a vegetarian diet. */
export function isVegetarianHousehold(restrictions: readonly string[]): boolean {
  return restrictions.some((r) => VEGETARIAN_KEYS.has(restrictionKey(r)))
}

/** The recipe notice for one cheese line: «Mira el sello del queso parmesano: suele llevar cuajo animal». */
export function checkRennetNotice(name: string): string {
  const n = name.trim().toLocaleLowerCase('es')
  const cheese = normalizeText(n).startsWith('queso') ? n : `queso ${n}`
  return `Mira el sello del ${cheese}: suele llevar cuajo animal`
}

/** True when a recipe line is a cheese with animal rennet by denomination. */
export function lineNeedsRennetNotice(line: DietNoticeLine): boolean {
  return isAnimalRennetCheese(typeof line === 'string' ? line : line.name)
}

/**
 * The notices a recipe shows to a vegetarian household (empty otherwise):
 * one «Mira el sello del queso …: suele llevar cuajo animal» per cheese line,
 * in the recipe's order and without repeats.
 */
export function rennetNotices(lines: readonly DietNoticeLine[], vegetarian: boolean): string[] {
  if (!vegetarian) return []
  const notices: string[] = []
  for (const line of lines) {
    if (!lineNeedsRennetNotice(line)) continue
    const notice = checkRennetNotice(typeof line === 'string' ? line : line.name)
    if (!notices.includes(notice)) notices.push(notice)
  }
  return notices
}
