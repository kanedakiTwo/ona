/**
 * D-1037 (2026-11-30) · «Lo que ya cocináis». The sign-up (and a one-time
 * card on /menu) asks «¿Qué soléis cocinar en casa?», typed or spoken. From
 * that answer this builds the deck of «¿Cocináis algo parecido a esto?»:
 *
 * 1. the dishes named, split by commas and «y» (`splitDishes`) and matched
 *    with the catalogue without the model: a recipe of that very name is a
 *    named card (`named`, `saidAs`); one whose name has every word of the dish
 *    (`recipeForDish`, as the WhatsApp sign-up, simple typos forgiven) comes
 *    next. When that finds fewer than 2, or fewer than half the pieces,
 *    Claude reads the answer (`extractDishesWithClaude`);
 * 2. up to `REPERTOIRE_DECK_SIZE` with recipes like them: same dish types or
 *    protein, «de diario» and ≤ 30 min of work first, of this season, never a
 *    book or cuisine far from a Spanish home (`isExoticRecipe`). Claude picks
 *    numbers from that list (`pickSimilarWithClaude`); without it, or past
 *    the time, the variety order.
 *
 * Every recipe goes through the household's allergies, diets and vetoes (and,
 * with any allergy or diet, out with the recipes whose allergens the import
 * doubted) before anything else: Claude never sees one they can't eat, and
 * nothing it answers outside the list gets in. An empty or vague answer («de
 * todo»), or fewer than 2 dishes understood, gives the default deck.
 *
 * Pure but the model calls, which come in as functions (unit-tested).
 */
import { EVERYDAY_RECIPE_TAG, type RepertoireCard } from '@ona/shared'
import { normalizeText } from './dietaryRestrictions.js'
import { normalizeRecipeName } from './catalogSourceLinks.js'
import { recipeForDish } from './signupFirstMenu.js'
import { proteinKind, starterDeck, toCard, varietyOrder, type TasteRecipe } from './tasteDeck.js'
import { REPERTOIRE_MAX_DISHES, type SaidDish } from './tasteAI.js'

/** Cards of the deck. */
export const REPERTOIRE_DECK_SIZE = 24
/** Dishes understood below this: the default deck. */
export const REPERTOIRE_MIN_DISHES = 2
/** Most favourite dishes kept on the user (`users.favorite_dishes`). */
export const FAVORITE_DISHES_MAX = 30
/** «≤ 30 min de trabajo». */
const SIMPLE_WORK_MINUTES = 30
/** Candidates the model chooses from. */
const SIMILAR_CANDIDATES = 80

// ─── Allergens in doubt (`allergenDoubt.ts`) ────────────────

export { ALLERGEN_DOUBT_TAG, hasAllergenDoubt } from './allergenDoubt.js'

// ─── Exotic ─────────────────────────────────────────────────

/** Books whose recipes aren't a weekday at home (Ottolenghi's «Jerusalem», Adrià…). */
const EXOTIC_SOURCE = /\b(ottolenghi|jerusalem|adria|bulli|tamimi)\b/
/** Cuisines of a Spanish home (`cocina:<slug>`); any other is far. */
const HOME_CUISINES = new Set(['espanola', 'mediterranea', 'italiana', 'francesa', 'portuguesa', 'griega', 'provenzal', 'casera', 'tradicional'])

/** Pure: a recipe from a book or a cuisine far from a Spanish home. */
export function isExoticRecipe(r: {
  internalTags?: readonly string[] | null
  catalogSource?: { book?: string | null; credit?: string | null } | null
}): boolean {
  const source = normalizeText(`${r.catalogSource?.book ?? ''} ${r.catalogSource?.credit ?? ''}`)
  if (EXOTIC_SOURCE.test(source)) return true
  const cuisine = (r.internalTags ?? []).find((t) => t.toLowerCase().startsWith('cocina:'))
  if (!cuisine) return false
  const slug = normalizeText(cuisine.slice('cocina:'.length)).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return !!slug && !HOME_CUISINES.has(slug)
}

// ─── The answer ─────────────────────────────────────────────

const VAGUE = /^(de todo( un poco)?|un poco de todo|lo normal|lo tipico|lo de siempre|cualquier cosa|lo que sea|nada|no se|ni idea|variado|comida normal|comida sana|sano|normal|de todo, la verdad)$/
const DAYS = '(?:lunes|martes|miercoles|miércoles|jueves|viernes|sabados?|sábados?|domingos?|fines? de semana|finde)'
const KIN = '(?:madre|abuela|abuelo|suegra|padre|mujer|marido|pareja|tía|tia)'
const LEAD = new RegExp(
  `^(pues|bueno|normalmente|en casa|solemos|soléis|soleis|hacemos|cocinamos|comemos|cenamos|hago|como|ceno|mucho|muchas veces|a menudo|a veces|también|tambien|sobre todo|ahora|antes|siempre|casi siempre|de vez en cuando|cada semana|alguna vez|en (?:verano|invierno)|(?:los|el|cada|todos los) ${DAYS}|(?:mi|la) ${KIN} (?:hace|nos hace|prepara|cocina)|y|o)(?=\\s|$)\\s*`,
  'i',
)
/** What comes after the dish («los viernes», «de mi madre», «a veces», «en verano»). */
const TRAIL = new RegExp(
  `\\s+((?:los|el|cada|todos los) ${DAYS}|(?:de|que hace|como (?:la |lo |las |los )?hace) (?:mi|la|el) ${KIN}|a veces|a menudo|de vez en cuando|casi siempre|siempre|cada semana|alguna vez|en (?:verano|invierno))$`,
  'i',
)

/** Pure: nothing to read in the answer («de todo», «lo normal», empty). */
export function isVagueAnswer(text: string): boolean {
  const n = normalizeText(text).replace(/[.!¡¿?…]+/g, ' ').replace(/\s+/g, ' ').trim()
  return n.length < 3 || VAGUE.test(n)
}

/**
 * Pure: without the model, the dishes split by commas, full stops, lines and
 * «y» / «o»; the usual lead-in words out («solemos hacer…», «pues»). Never
 * the whole text: each piece is a dish of 1 to 6 words.
 */
export function splitDishes(text: string): SaidDish[] {
  const out: SaidDish[] = []
  const seen = new Set<string>()
  for (const raw of text.split(/[,;.\n:]+|\s+(?:y|e|o|u)\s+/i)) {
    const said = raw.trim()
    let dish = said.toLowerCase()
    for (let i = 0; i < 4; i++) dish = dish.replace(LEAD, '')
    for (let i = 0; i < 3; i++) dish = dish.replace(TRAIL, '')
    dish = dish.replace(/^(hacer|cocinar|comer|cenar)\s+/, '').replace(/^(el|la|los|las|un|una|unos|unas)\s+/, '').trim()
    for (let i = 0; i < 3; i++) dish = dish.replace(TRAIL, '').trim()
    const words = dish.split(/\s+/).filter(Boolean)
    if (dish.length < 3 || words.length > 6) continue
    const key = normalizeText(dish)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ said: said.slice(0, 80), dish })
    if (out.length >= REPERTOIRE_MAX_DISHES) break
  }
  return out
}

// ─── The deck ───────────────────────────────────────────────

const isEveryday = (r: TasteRecipe) => (r.internalTags ?? []).includes(EVERYDAY_RECIPE_TAG) || (r.tags ?? []).includes(EVERYDAY_RECIPE_TAG)
const workMinutes = (r: TasteRecipe) => r.activeTime ?? r.prepTime ?? null
/** A lunch or dinner dish (not a dessert, nor only a breakfast). */
const isMainDish = (r: TasteRecipe) => r.course !== 'dessert' && (!r.meals?.length || r.meals.some((m) => m === 'lunch' || m === 'dinner'))
/** More than this in all is no weekday dish (never offered unless they named it). */
const LONG_TOTAL_MINUTES = 90

/**
 * Pure: a recipe the deck may offer on its own (not named by the household) —
 * the similar ones and the default deck alike: a lunch or dinner dish of this
 * season, not exotic, not over 90 minutes in all.
 */
export function offerable(r: TasteRecipe): boolean {
  return isMainDish(r) && r.inSeason !== false && !r.exotic && !((r.totalTime ?? 0) > LONG_TOTAL_MINUTES)
}

/**
 * Pure: the recipes like the named ones, best first — same dish type (+3),
 * «de diario» (+3), ≤ 30 min of work (+2), same protein (+1), more than
 * Only what the deck may offer by itself (`offerable`).
 */
export function similarCandidates(named: readonly TasteRecipe[], pool: readonly TasteRecipe[], exclude: ReadonlySet<string>): TasteRecipe[] {
  const types = new Set(named.flatMap((r) => r.dishTypes ?? []))
  const proteins = new Set(named.map((r) => proteinKind(r)))
  const scored = pool
    .filter((r) => !exclude.has(r.id) && offerable(r))
    .map((r, i) => {
      let score = 0
      if ((r.dishTypes ?? []).some((t) => types.has(t))) score += 3
      if (isEveryday(r)) score += 3
      const work = workMinutes(r)
      if (work != null && work <= SIMPLE_WORK_MINUTES) score += 2
      if (proteins.has(proteinKind(r))) score += 1
      return { r, score, i }
    })
  scored.sort((a, b) => b.score - a.score || a.i - b.i)
  return scored.map((s) => s.r)
}

export interface RepertoireDeckInput {
  text: string
  /** Every catalogue recipe as a card. */
  catalog: readonly TasteRecipe[]
  /** What no one in the household is kept from (PRO-197): nothing else is shown nor sent to the model. */
  allowedIds: ReadonlySet<string>
  /** A dish written with no recipe that someone can't eat (its name read as an ingredient). */
  dishBreaks?: (dish: string) => boolean
  /** Claude reading the answer; only called when the plain match finds fewer than 2 dishes. */
  extract: (text: string) => Promise<SaidDish[] | null>
  pick: (input: { dishes: string[]; candidates: TasteRecipe[]; limit: number }) => Promise<string[] | null>
  size?: number
}

export interface RepertoireDeck {
  cards: RepertoireCard[]
  /** Dishes understood that the household can eat. */
  recognizedDishes: string[]
  fallback: boolean
  /** Recipes whose name is a dish they said, as is (→ the sign-up's dishes, `users.favorite_dishes`). */
  exactRecipeNames: string[]
  /** Dishes with no recipe in the catalogue (→ Cocina's wishes). */
  unmatched: string[]
  /** How many cards are dishes they said (exact or every word). */
  matched: number
  /** Whether Claude read the answer, and where the rest of the cards came from. */
  extractedBy: 'plain' | 'ai'
  source: 'ai' | 'variety' | 'default'
}

const asCard = (r: TasteRecipe, said: string | null): RepertoireCard => ({ ...toCard(r), named: said != null, saidAs: said })
const nameKey = (name: string) => normalizeRecipeName(name.replace(/\s*\([^)]*\)\s*$/, ''))

interface Matched {
  exact: Array<{ recipe: TasteRecipe; said: string }>
  close: TasteRecipe[]
  recognized: string[]
  unmatched: string[]
}

/**
 * Pure: the dishes said, against the allowed recipes (exact name first, then
 * every word), and the rest. A piece with no recipe only counts as a dish
 * (`unmatched`, Cocina's wishes) when the model read it (`trustUnmatched`):
 * a plain split can't tell «paella» from «mi pareja es celíaca», and nothing
 * about health may end up anywhere.
 */
export function matchDishes(
  dishes: readonly SaidDish[],
  allowed: readonly TasteRecipe[],
  catalog: readonly TasteRecipe[],
  dishBreaks?: (dish: string) => boolean,
  trustUnmatched = true,
): Matched {
  const byName = new Map<string, TasteRecipe>()
  for (const r of [...allowed].sort((a, b) => a.name.length - b.name.length)) if (!byName.has(nameKey(r.name))) byName.set(nameKey(r.name), r)
  const out: Matched = { exact: [], close: [], recognized: [], unmatched: [] }
  const allowedMains = allowed.filter((r) => isMainDish(r) && r.course !== 'starter')
  const used = new Set<string>()
  for (const d of dishes.slice(0, REPERTOIRE_MAX_DISHES)) {
    const exact = byName.get(nameKey(d.dish))
    // A close match is a lunch or dinner dish («huevos» is not «Flan de huevo casero», 2026-12-01).
    const recipe = exact ?? recipeForDish(d.dish, allowedMains)
    if (recipe) {
      out.recognized.push(d.dish)
      if (used.has(recipe.id)) continue
      used.add(recipe.id)
      if (exact) out.exact.push({ recipe, said: d.said })
      else out.close.push(recipe)
      continue
    }
    // Its recipe has what someone can't eat, or its name does: left out altogether.
    if (!trustUnmatched || recipeForDish(d.dish, catalog) || dishBreaks?.(d.dish)) continue
    out.recognized.push(d.dish)
    out.unmatched.push(d.dish)
  }
  return out
}

const found = (m: Matched) => m.exact.length + m.close.length

export async function buildRepertoireDeck(input: RepertoireDeckInput): Promise<RepertoireDeck> {
  const size = input.size ?? REPERTOIRE_DECK_SIZE
  const allowed = input.catalog.filter((r) => input.allowedIds.has(r.id))
  const allowedById = new Map(allowed.map((r) => [r.id, r]))

  const vague = isVagueAnswer(input.text)
  const pieces = vague ? [] : splitDishes(input.text)
  let m = matchDishes(pieces, allowed, input.catalog, input.dishBreaks, false)
  let extractedBy: RepertoireDeck['extractedBy'] = 'plain'
  // Claude reads the answer when the plain match understood fewer than 2, or fewer than half the
  // pieces (2026-12-01: a partial reading stayed partial). Within the route's 8 s budget.
  if (!vague && (found(m) < REPERTOIRE_MIN_DISHES || m.recognized.length < pieces.length / 2)) {
    const said = await input.extract(input.text).catch(() => null)
    if (said?.length) {
      const ai = matchDishes(said, allowed, input.catalog, input.dishBreaks)
      if (found(ai) > found(m) || (found(ai) === found(m) && ai.recognized.length > m.recognized.length)) {
        m = ai
        extractedBy = 'ai'
      }
    }
  }

  const cards: RepertoireCard[] = [...m.exact.map((n) => asCard(n.recipe, n.said)), ...m.close.map((r) => asCard(r, null))].slice(0, size)
  const used = new Set(cards.map((c) => c.recipeId))
  const need = () => size - cards.length
  const fallback = m.recognized.length < REPERTOIRE_MIN_DISHES || found(m) === 0
  const base = {
    recognizedDishes: m.recognized,
    exactRecipeNames: m.exact.map((n) => n.recipe.name),
    unmatched: m.unmatched,
    matched: found(m),
    extractedBy,
  }
  // The same filters for the default deck and the similar ones (`offerable`).
  const fits = (r: TasteRecipe) => !used.has(r.id) && offerable(r)

  if (fallback) {
    const pool = allowed.filter(fits)
    for (const r of starterDeck(pool)) if (need() > 0 && !used.has(r.id)) (cards.push(asCard(r, null)), used.add(r.id))
    // A fixed card of TASTE_STARTER_DECK that doesn't pass is not in `pool`: «de diario» fills its place.
    const everyday = pool.filter((r) => !used.has(r.id) && isEveryday(r))
    const rest = pool.filter((r) => !used.has(r.id) && !isEveryday(r))
    const seen = cards.map((c) => allowedById.get(c.recipeId)!).filter(Boolean)
    for (const r of [...varietyOrder(everyday, seen), ...varietyOrder(rest, seen)]) {
      if (need() <= 0) break
      cards.push(asCard(r, null))
      used.add(r.id)
    }
    return { ...base, cards, fallback: true, source: 'default' }
  }

  const said = [...m.exact.map((n) => n.recipe), ...m.close]
  const candidates = similarCandidates(said, allowed.filter(fits), used).slice(0, SIMILAR_CANDIDATES)
  let source: RepertoireDeck['source'] = 'variety'
  if (need() > 0 && candidates.length > 0) {
    const ids = await input.pick({ dishes: m.recognized, candidates, limit: need() }).catch(() => null)
    const candidateIds = new Set(candidates.map((r) => r.id))
    for (const id of ids ?? []) {
      // Only the list's own, never anything else the model answers.
      if (need() <= 0 || used.has(id) || !candidateIds.has(id) || !input.allowedIds.has(id)) continue
      cards.push(asCard(allowedById.get(id)!, null))
      used.add(id)
      source = 'ai'
    }
    // Plan B (and what the model left): the best of the list, varied.
    const left = candidates.filter((r) => !used.has(r.id))
    for (const r of varietyOrder(left.slice(0, need() * 2), said)) {
      if (need() <= 0) break
      cards.push(asCard(r, null))
      used.add(r.id)
    }
  }
  return { ...base, cards, fallback: false, source }
}

/**
 * Pure: what a deck may show — allowed for the household (PRO-197) and never
 * answered by anyone in it (any answer, a mark by hand, «Afina tu menú»):
 * «¿Añadimos más platos…?» asks only new ones.
 */
export function unansweredAllowed(allowedIds: ReadonlySet<string>, answered: ReadonlySet<string>): Set<string> {
  return new Set([...allowedIds].filter((id) => !answered.has(id)))
}

/** Pure: favourite dishes with the new ones (accents and case aside, no repeats), the newest `FAVORITE_DISHES_MAX` kept. */
export function mergeFavoriteDishes(current: readonly string[] | null | undefined, added: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const d of [...(current ?? []), ...added]) {
    const dish = d.trim()
    const key = normalizeText(dish)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(dish)
  }
  return out.slice(-FAVORITE_DISHES_MAX)
}
