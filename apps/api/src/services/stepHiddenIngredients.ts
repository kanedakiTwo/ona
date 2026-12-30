/**
 * PRO-1583 — stocks, bought sauces and spice blends a step names and the
 * ingredients don't list.
 *
 * Dani y Sara (coeliac household, 2026-12-30): the «Pollo a la cerveza con
 * tamari (sin gluten)» said in step 5 «tritura la verdura con un poco de
 * caldo antes de espesar», with no stock in the ingredients nor in the list,
 * so the recipe never told them «Elige caldo sin gluten» (PRO-1063 only reads
 * the ingredient lines). A cube or a brick may carry gluten, celery or milk
 * depending on the brand; a bought sauce or blend, the same.
 *
 * Not a word of the diet list (`stepDietMentions.ts`, which blocks the save):
 * these don't change the diet by themselves, the brand does. So they are
 * a warning for whoever writes the recipe, a line in Cocina's audit, and a
 * notice on the ficha for a household with one of the allergies they may
 * carry («El paso 5 nombra caldo y no está en los ingredientes: si lo usas,
 * elígelo sin gluten»).
 *
 * Reading (as PRO-268 / PRO-289: whole words, singular/plural only):
 *   - covered when every word of the term is in the recipe's ingredient
 *     names or notes («caldo» with «caldo de pollo» or «Agua · o caldo»);
 *   - never after «sin» («sin caldo»);
 *   - «el / su / del caldo» is the pot's own liquid in a recipe cooked in
 *     water («cuando el caldo espese» in some lentils), and «el caldo que
 *     suelta / de la cocción» always is; «un poco de caldo» isn't;
 *   - a dish that makes its own broth («Cocido madrileño», «Puchero», «Caldo
 *     gallego»: «sirve los garbanzos, las carnes y el caldo») isn't missing one;
 *   - a sauce made in the recipe («prepara la mayonesa batiendo…», «haz la
 *     salsa barbacoa») isn't one to buy, in that step or the ones after.
 *
 * Pure: steps and lines in, findings out.
 */
import { ALLERGEN_TAGS, brandDependentAllergens, inferAllergenTagsFromName, type AllergenTag } from './nutrition/allergens.js'
import { dietWords } from './stepDietMentions.js'

export type HiddenKind = 'caldo' | 'salsa' | 'especias'

export interface HiddenMention {
  /** 0-based step index. */
  step: number
  /** The term as listed here («caldo», «salsa barbacoa»). */
  term: string
  kind: HiddenKind
  /** What it may carry depending on the brand, gluten first (`ALLERGEN_TAGS` order). */
  allergens: AllergenTag[]
}

/** A recipe line: its name, and its note when it has one. */
export type HiddenLine = string | { name: string; note?: string | null }

const STOCKS = ['caldo', 'cubito', 'pastilla de caldo', 'caldo en polvo']
const SAUCES = [
  'salsa worcestershire', 'worcestershire', 'salsa perrins', 'salsa inglesa', 'salsa barbacoa', 'salsa bbq', 'ketchup',
  'salsa de ostras', 'salsa de pescado', 'salsa teriyaki', 'salsa hoisin', 'mayonesa', 'mahonesa',
]
const BLENDS = [
  'curry', 'curri', 'chili en polvo', 'chile en polvo', 'ras el hanout', 'garam masala', 'cinco especias',
  'mezcla de especias', 'especias cajun', 'sazonador',
]

interface Term {
  words: string[]
  kind: HiddenKind
  allergens: AllergenTag[]
}

/**
 * What a term may carry: what its name says for sure and by brand
 * (`allergens.ts`), plus gluten for any of them (PRO-1063) and celery for a
 * stock (PRO-363: bought broths almost always carry it).
 */
function termAllergens(term: string, kind: HiddenKind): AllergenTag[] {
  const out = new Set<AllergenTag>(['gluten', ...inferAllergenTagsFromName(term), ...brandDependentAllergens(term)])
  if (kind === 'caldo') out.add('apio')
  return ALLERGEN_TAGS.filter((t) => out.has(t))
}

const term = (text: string, kind: HiddenKind): Term => ({ words: dietWords(text), kind, allergens: termAllergens(text, kind) })

// Longest first, so «pastilla de caldo» is found before «caldo».
const TERMS: Term[] = [
  ...STOCKS.map((x) => term(x, 'caldo')),
  ...SAUCES.map((x) => term(x, 'salsa')),
  ...BLENDS.map((x) => term(x, 'especias')),
].sort((a, b) => b.words.length - a.words.length)

function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  return long === short + 's' || long === short + 'es'
}

const has = (words: readonly string[], w: string) => words.some((x) => sameWord(x, w))

/** «el / su / del caldo»: the pot's liquid when the recipe cooks in water. */
const OWN_LIQUID_BEFORE = new Set(['el', 'su', 'del', 'al', 'los', 'sus'])
/** «el caldo que suelta», «el caldo de la cocción»: always the pot's liquid. */
const OWN_LIQUID_AFTER = /^(que (suelta|sueltan|queda|quede|ha soltado|haya soltado|resulta|se forma)|de (la )?coccion|resultante|de cocerl)/
/** Dishes whose broth is made in the pot. */
const OWN_BROTH_DISHES = new Set(['cocido', 'puchero', 'escudella', 'pote', 'caldo', 'olla', 'consome'])
/** «prepara / haz / mezcla / bate…» just before a sauce, or «batiendo…» after (as PRO-1543). */
const MAKING_RE = /^(prepar|mezcl|haz$|hac|bat|emulsion|combin|junt|elabor)/
const MAKING_GERUND_RE = /^(mezcl|bat|emulsion|combin|junt|tritur)(iendo|ando)$/

/**
 * The stocks, sauces and blends the steps name and the lines don't account
 * for. One finding per term, at the first step that names it.
 */
export function unlistedHiddenIngredients(
  steps: readonly string[],
  lines: readonly HiddenLine[],
  recipeName?: string | null,
): HiddenMention[] {
  const ownBroth = dietWords(recipeName ?? '').some((x) => OWN_BROTH_DISHES.has(x))
  const listed = lines.flatMap((l) => (typeof l === 'string' ? dietWords(l) : [...dietWords(l.name), ...dietWords(l.note ?? '')]))
  const water = has(listed, 'agua') || steps.some((s) => has(dietWords(s ?? ''), 'agua'))
  const made = new Set<string>()
  const out: HiddenMention[] = []
  const found = new Set<string>()
  steps.forEach((text, step) => {
    const w = dietWords(text ?? '')
    const taken = new Set<number>()
    for (const t of TERMS) {
      const key = t.words.join(' ')
      if (found.has(key) || made.has(key)) continue
      if (t.words.every((x) => has(listed, x))) continue
      outer: for (let i = 0; i + t.words.length <= w.length; i++) {
        for (let k = 0; k < t.words.length; k++) {
          if (taken.has(i + k) || !sameWord(w[i + k], t.words[k])) continue outer
        }
        const end = i + t.words.length
        const prev = w[i - 1] ?? ''
        if (prev === 'sin' || ((prev === 'el' || prev === 'la') && w[i - 2] === 'sin')) continue
        if (t.kind === 'caldo') {
          if (ownBroth) continue
          const after = w.slice(end, end + 4).join(' ')
          if (OWN_LIQUID_AFTER.test(after)) continue
          if (water && OWN_LIQUID_BEFORE.has(prev)) continue
        }
        if (t.kind === 'salsa') {
          const makes = w.slice(Math.max(0, i - 3), i).some((x) => MAKING_RE.test(x)) || MAKING_GERUND_RE.test(w[end] ?? '')
          if (makes) {
            made.add(key)
            continue outer
          }
        }
        for (let k = i; k < end; k++) taken.add(k)
        found.add(key)
        out.push({ step, term: key, kind: t.kind, allergens: t.allergens })
        break
      }
    }
  })
  return out.sort((a, b) => a.step - b.step)
}

const ALLERGEN_WORD: Record<AllergenTag, string> = {
  gluten: 'gluten',
  lactosa: 'lactosa',
  leche: 'leche',
  huevo: 'huevo',
  frutos_secos: 'frutos secos',
  cacahuetes: 'cacahuetes',
  soja: 'soja',
  pescado: 'pescado',
  marisco: 'marisco',
  crustaceos: 'crustáceos',
  moluscos: 'moluscos',
  apio: 'apio',
  mostaza: 'mostaza',
  sesamo: 'sésamo',
  altramuces: 'altramuces',
  sulfitos: 'sulfitos',
}

/** «gluten», «gluten ni apio», «gluten, apio ni lactosa». */
function withoutList(tags: readonly AllergenTag[]): string {
  const words = tags.map((t) => ALLERGEN_WORD[t])
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ni ${words[words.length - 1]}`
}

/**
 * The ficha's notice for each finding that may carry one of the household's
 * allergens: «El paso 5 nombra caldo y no está en los ingredientes: si lo
 * usas, elígelo sin gluten» Empty when the household has none of them.
 */
export function hiddenIngredientNotices(mentions: readonly HiddenMention[], householdAllergens: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const m of mentions) {
    const tags = m.allergens.filter((t) => householdAllergens.has(t))
    if (tags.length === 0) continue
    const [it, pick] = /^(especias|cinco especias)/.test(m.term)
      ? ['las', 'elígelas']
      : /^(salsa|mayonesa|mahonesa|pastilla|mezcla)/.test(m.term)
        ? ['la', 'elígela']
        : ['lo', 'elígelo']
    out.push(`El paso ${m.step + 1} nombra ${m.term} y no está en los ingredientes: si ${it} usas, ${pick} sin ${withoutList(tags)}`)
  }
  return out
}

/** The lint warning for whoever writes the recipe. */
export function hiddenIngredientWarning(m: HiddenMention): string {
  return `El paso ${m.step + 1} nombra "${m.term}" pero no está en los ingredientes: añádelo (si es opcional, márcalo así) o quítalo del paso; según la marca puede llevar ${withoutList(m.allergens).replace(/ ni /, ' o ')}.`
}
