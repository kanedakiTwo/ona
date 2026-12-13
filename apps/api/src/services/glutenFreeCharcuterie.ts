/**
 * PRO-196 — cured meats and gluten.
 *
 * Whether a chorizo, a morcilla, a sausage, a pâté or a jamón de york has
 * gluten depends on the brand (most Spanish chorizos say «sin gluten»).
 * Tagging them all `gluten` (Cocina, 2026-10-17, by prudence) left coeliac
 * households without lentejas con chorizo, fabada or cocido. Miguel
 * (2026-10-18, answer B): the catalogue drops that tag (migration
 * `0072_embutidos_sin_gluten.sql`; the cocido leftovers keep it) and, in a
 * household with coeliac disease, the shopping list asks for «<embutido> sin
 * gluten» and the recipe says «Elige embutido sin gluten». PRO-1063 does the
 * same for blended spices and stocks («Elige chili en polvo sin gluten»).
 *
 * Spec: specs/shopping.md, specs/recipes.md.
 */
import type { ShoppingItem } from '@ona/shared'
import { compileRestrictions, nameHasTerm, normalizeText } from './dietaryRestrictions.js'

/** Appended to a cured meat's name on a coeliac household's shopping list. */
export const GLUTEN_FREE_SUFFIX = 'sin gluten'

/** Shown on the recipe (web ficha and Mimo) to a coeliac household. Legal reviews it (PRO-196). */
export const CHOOSE_GLUTEN_FREE_CHARCUTERIE = 'Elige embutido sin gluten'

/** Cured meats whose gluten depends on the brand. Whole words, plural-tolerant. */
const BRAND_DEPENDENT_TERMS = [
  'chorizo', 'chistorra', 'morcilla', 'butifarra', 'salchicha', 'salchichon', 'fuet', 'longaniza', 'sobrasada',
  'mortadela', 'salami', 'foie', 'foie gras', 'pate', 'jamon de york', 'jamon cocido', 'fiambre', 'embutido',
]

/** Compounds that keep their own tag (the cocido leftovers, PRO-198) or aren't a cured meat to buy. */
const NOT_CHARCUTERIE = ['^sobras', 'caldo']

/** True for a cured meat whose gluten depends on the brand («chorizo oreado», «jamón de york»). */
export function isBrandDependentGlutenCharcuterie(name: string): boolean {
  const n = normalizeText(name)
  if (!n || n.includes('sin gluten')) return false
  if (NOT_CHARCUTERIE.some((t) => nameHasTerm(n, t))) return false
  return BRAND_DEPENDENT_TERMS.some((t) => nameHasTerm(n, t))
}

// PRO-1063 (Dani y Sara, 2026-10-27): blended spices and stocks are the same
// case. Chili en polvo, curry, ras el hanout and a stock in a cube or a brick
// may carry gluten depending on the brand; Mimo said so in the chat but the
// recipe and the list didn't. Cocina adds the blends that are missing here.
/** Blended spices whose gluten depends on the brand. Whole words, plural-tolerant. */
const BRAND_DEPENDENT_BLENDS = ['chili en polvo', 'chile en polvo', 'curry', 'ras el hanout']

/** Stocks (cube, brick or powder) whose gluten depends on the brand. */
const BRAND_DEPENDENT_STOCKS = ['caldo', 'cubito', 'pastilla de caldo', 'fumet']

/** Bones for making the stock at home aren't a stock to buy. */
const NOT_STOCK = ['hueso', 'huesos']

/** True for a blended spice or a stock whose gluten depends on the brand («chili en polvo», «caldo de verduras»). */
export function isBrandDependentGlutenBlendOrStock(name: string): boolean {
  const n = normalizeText(name)
  if (!n || n.includes('sin gluten')) return false
  if (BRAND_DEPENDENT_BLENDS.some((t) => nameHasTerm(n, t))) return true
  if (NOT_STOCK.some((t) => nameHasTerm(n, t))) return false
  return BRAND_DEPENDENT_STOCKS.some((t) => nameHasTerm(n, t))
}

/** True for anything a coeliac household must buy with the «sin gluten» label: a cured meat, a blend or a stock. */
export function needsGlutenFreeLabel(name: string): boolean {
  return isBrandDependentGlutenCharcuterie(name) || isBrandDependentGlutenBlendOrStock(name)
}

// PRO-1362 (Dani y Sara, 2026-11-30): the fideuá's stock came as the note of
// the water («Agua · o caldo de pollo») and neither the recipe nor Mimo told
// a coeliac household to pick it gluten-free. An alternative named in a note
// counts as a line of its own.
/** Leading words dropped from an alternative («o un cubito» → «cubito»). */
const ALTERNATIVE_ARTICLES = /^(?:(?:un|una|unos|unas|el|la|los|las|de|del|algo de|un poco de)\s+)+/i

/**
 * The blends and stocks a note offers as an alternative: «o caldo de pollo»
 * → ['caldo de pollo'], «o un cubito disuelto» → ['cubito disuelto']. Only
 * what comes after «o» / «u» counts («para el caldo» isn't one to buy).
 */
export function glutenAlternativesInNote(note: string | null | undefined): string[] {
  const out: string[] = []
  for (const part of (note ?? '').split(/[,;()/]/)) {
    const m = /(?:^|\s)[ou]\s+(.+)$/i.exec(part.trim())
    if (!m) continue
    const alt = m[1]!.trim().replace(ALTERNATIVE_ARTICLES, '').trim()
    if (alt && isBrandDependentGlutenBlendOrStock(alt)) out.push(alt)
  }
  return out
}

/** A recipe line for the notices: its name, and its note when it has one. */
export type DietNoticeLine = string | { name: string; note?: string | null }

/** The recipe notice for one blend or stock line: «Elige chili en polvo sin gluten». */
export function chooseGlutenFree(name: string): string {
  return `Elige ${name.trim().toLocaleLowerCase('es')} ${GLUTEN_FREE_SUFFIX}`
}

/** True when the user's restrictions (profile + memory, already merged) include gluten. */
export function isCoeliacHousehold(restrictions: readonly string[]): boolean {
  return compileRestrictions(restrictions).allergens.has('gluten')
}

/**
 * Coeliac household: menu items that are a brand-dependent cured meat, blend
 * or stock ask for the gluten-free version («Chorizo oreado» → «Chorizo
 * oreado sin gluten», «Caldo de verduras» → «Caldo de verduras sin gluten»).
 * Staples and manual items are the user's own words and stay as they are.
 */
export function withGlutenFreeCharcuterieNames(items: ShoppingItem[], coeliac: boolean): ShoppingItem[] {
  if (!coeliac) return items
  return items.map((it) => {
    if ((it.kind ?? 'menu') !== 'menu') return it
    const named = needsGlutenFreeLabel(it.name) ? { ...it, name: `${it.name} ${GLUTEN_FREE_SUFFIX}` } : it
    // PRO-1362: a stock offered in the line's note («o caldo de pollo») is asked for «sin gluten» too.
    if (!it.notes?.some((n) => glutenAlternativesInNote(n).length > 0)) return named
    return { ...named, notes: it.notes.map((n) => withGlutenFreeAlternatives(n)) }
  })
}

/** «o caldo de pollo» → «o caldo de pollo sin gluten» (each alternative blend or stock in the note). */
function withGlutenFreeAlternatives(note: string): string {
  let out = note
  for (const alt of glutenAlternativesInNote(note)) {
    const at = out.toLocaleLowerCase('es').lastIndexOf(alt.toLocaleLowerCase('es'))
    if (at >= 0) out = `${out.slice(0, at + alt.length)} ${GLUTEN_FREE_SUFFIX}${out.slice(at + alt.length)}`
  }
  return out
}

/** True when a recipe line, or an alternative in its note, needs the «sin gluten» label. */
export function lineNeedsGlutenFreeLabel(line: DietNoticeLine): boolean {
  if (typeof line === 'string') return needsGlutenFreeLabel(line)
  return needsGlutenFreeLabel(line.name) || glutenAlternativesInNote(line.note).length > 0
}

/**
 * The notices a recipe shows to this household (empty when none apply):
 * «Elige embutido sin gluten» once, then one «Elige <blend or stock> sin
 * gluten» per line and per alternative in a line's note («Agua · o caldo de
 * pollo», PRO-1362), in the recipe's order and without repeats.
 */
export function recipeDietNotices(lines: readonly DietNoticeLine[], coeliac: boolean): string[] {
  if (!coeliac) return []
  const names = lines.map((l) => (typeof l === 'string' ? l : l.name))
  const notices = names.some(isBrandDependentGlutenCharcuterie) ? [CHOOSE_GLUTEN_FREE_CHARCUTERIE] : []
  const add = (name: string) => {
    const notice = chooseGlutenFree(name)
    if (!notices.includes(notice)) notices.push(notice)
  }
  for (const line of lines) {
    const name = typeof line === 'string' ? line : line.name
    if (!isBrandDependentGlutenCharcuterie(name) && isBrandDependentGlutenBlendOrStock(name)) add(name)
    if (typeof line !== 'string') glutenAlternativesInNote(line.note).forEach(add)
  }
  return notices
}
