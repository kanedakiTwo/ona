/**
 * PRO-268 — steps that name meat, fish, shellfish or an allergen the recipe
 * doesn't list (safety of the diet filter).
 *
 * «Lentejas guisadas» said «añadir chorizo y morcilla» and «añadir huesos»
 * with none of them in the ingredients: the shopping list missed them and,
 * since the diet and allergen filters read the ingredients, the recipe still
 * looked fine for a home without pork or a vegetarian one. The reviewer's
 * STEP_INGREDIENT_NOT_LISTED only sees names that exist in the ingredient
 * catalogue (a fresh catalogue has no chorizo, and no catalogue has «huesos»),
 * so this check carries its own word list, independent of the catalogue.
 *
 * Pure: steps and the recipe's ingredient names in, findings out. Used by
 * the reviewer (`recipeLint`, code STEP_DIET_INGREDIENT_NOT_LISTED) and by
 * the catalogue audit `scripts/auditStepDietMentions.ts`.
 *
 * Reading (same spirit as PRO-289: whole words, singular/plural only):
 *   - a term is covered when every word of it is in the recipe's ingredient
 *     names («pollo» with «caldo de pollo», «vino» with «vinagre de vino»);
 *   - generic words and cuts («carne», «pescado», «marisco», «frutos secos»,
 *     «pechuga», «lomo», «huesos», «albóndigas») are covered by any listed
 *     member of their family — the diet doesn't change;
 *   - «clara», «yema» are covered by a listed egg;
 *   - never after «sin» («sin hueso», «sin gluten»), «sin restos de», «libre
 *     de (trazas de)» («sin restos de pan normal», PRO-1476);
 *   - a cut or «carne» followed by «de» lets the next word speak
 *     («lomos de merluza», «la carne del tomate», «huesos de aceituna»);
 *   - «nuez moscada» is a spice; «leche de coco / avena / arroz» isn't dairy;
 *   - a size isn't the food («del tamaño de una nuez», «como un huevo»,
 *     «una nuez de mantequilla»);
 *   - homographs that are also adjectives («dorada», «clara», «bonito»)
 *     count only after an article, a number or «de», and not after «y» that
 *     joins another adjective («crujiente y dorada»);
 *   - PRO-401 (the Jerusalem book, 2026-10-25: 40 of 109 rejected): «la
 *     carne» taken out of a listed aubergine or tomato is its flesh («saca la
 *     carne con una cuchara»), «el hueso» of a listed peach or olive is its
 *     stone, unless the word goes on as meat («la carne picada»);
 *   - PRO-1543 (Carmen's sea bass, 2026-12-25): with fish or shellfish listed,
 *     «hasta que la carne se separe», «cuando la carne esté opaca» is the
 *     fish's flesh telling it's done, not meat («dora la carne» still counts);
 *   - the dish the title is made of isn't an unlisted ingredient: «forma las
 *     galletas» in «Galletas de tahini» (flour listed), «forma las
 *     hamburguesas» in «Hamburguesas de garbanzos» (chickpeas listed).
 */

export type DietCategory =
  | 'carne' | 'pescado' | 'marisco' | 'gluten' | 'lacteos' | 'huevo' | 'frutos_secos' | 'cacahuete'
  | 'soja' | 'sesamo' | 'mostaza' | 'apio' | 'sulfitos' | 'altramuz'

export const DIET_CATEGORY_LABEL: Record<DietCategory, string> = {
  carne: 'carne',
  pescado: 'pescado',
  marisco: 'marisco',
  gluten: 'gluten',
  lacteos: 'lácteos',
  huevo: 'huevo',
  frutos_secos: 'frutos secos',
  cacahuete: 'cacahuete',
  soja: 'soja',
  sesamo: 'sésamo',
  mostaza: 'mostaza',
  apio: 'apio',
  sulfitos: 'sulfitos',
  altramuz: 'altramuz',
}

export interface DietMention {
  /** 0-based step index. */
  step: number
  /** The term as it is listed here, normalized («chorizo», «huesos» → «hueso»). */
  term: string
  category: DietCategory
  /** PRO-1116: the words as the step says them («gambas», «salmón»), lowercase. */
  said: string
}

interface Term {
  words: string[]
  category: DietCategory
  /** Covered by any listed member of these categories (generic words, cuts). */
  family?: DietCategory[]
  /** Only after an article, a number or «de» (also an adjective). */
  cue?: boolean
  /** Covered by a listed «huevo». */
  egg?: boolean
}

const t = (text: string, category: DietCategory, extra: Omit<Term, 'words' | 'category'> = {}): Term => ({
  words: text.split(' '),
  category,
  ...extra,
})

const MEAT = [
  'ternera', 'vaca', 'cerdo', 'cochinillo', 'cordero', 'lechazo', 'cabrito', 'pollo', 'gallina', 'pavo', 'conejo',
  'pato', 'codorniz', 'perdiz', 'chorizo', 'morcilla', 'jamon', 'panceta', 'bacon', 'beicon', 'tocino', 'lacon',
  'salchicha', 'salchichon', 'sobrasada', 'fuet', 'butifarra', 'longaniza', 'cecina', 'mortadela', 'chistorra',
  'codillo', 'oreja', 'manitas', 'callos', 'higado', 'mollejas', 'foie', 'magret', 'lardo', 'pancetta', 'guanciale',
  'pepperoni', 'carrillera', 'carrillada', 'rabo de toro',
]
const MEAT_GENERIC = ['carne', 'albondiga', 'hamburguesa']
const CUTS = ['pechuga', 'muslo', 'contramuslo', 'alita', 'lomo', 'costilla', 'chuleta', 'solomillo', 'filete', 'entrecot', 'hueso', 'jarrete']
const FISH = [
  'merluza', 'bacalao', 'salmon', 'atun', 'sardina', 'boqueron', 'anchoa', 'caballa', 'lubina', 'rape', 'rodaballo',
  'lenguado', 'corvina', 'besugo', 'pescadilla', 'trucha', 'emperador', 'abadejo', 'panga', 'palometa', 'perca',
  'jurel', 'anguila', 'angula', 'gula', 'surimi', 'fumet', 'huevas', 'pez espada',
]
const FISH_CUE = ['dorada', 'bonito', 'mero', 'gallo']
const SHELLFISH = [
  'gamba', 'langostino', 'cigala', 'camaron', 'carabinero', 'bogavante', 'langosta', 'cangrejo', 'necora',
  'centollo', 'mejillon', 'almeja', 'berberecho', 'vieira', 'ostra', 'calamar', 'chipiron', 'sepia', 'pulpo',
  'percebe', 'puntillita',
]
const NUTS = ['almendra', 'nuez', 'avellana', 'anacardo', 'pistacho', 'pinon', 'macadamia', 'pecana']

const TERMS: Term[] = [
  ...MEAT.map((x) => t(x, 'carne')),
  ...MEAT_GENERIC.map((x) => t(x, 'carne', { family: ['carne'] })),
  ...CUTS.map((x) => t(x, 'carne', { family: ['carne', 'pescado'] })),
  ...FISH.map((x) => t(x, 'pescado')),
  ...FISH_CUE.map((x) => t(x, 'pescado', { cue: true })),
  t('pescado', 'pescado', { family: ['pescado'] }),
  ...SHELLFISH.map((x) => t(x, 'marisco')),
  t('choco', 'marisco', { cue: true }),
  t('marisco', 'marisco', { family: ['marisco'] }),
  ...['harina', 'pan', 'trigo', 'cebada', 'centeno', 'espelta', 'cuscus', 'bulgur', 'semola', 'cerveza', 'galleta', 'picatoste', 'seitan', 'naan'].map((x) => t(x, 'gluten')),
  ...['leche', 'nata', 'queso', 'mantequilla', 'yogur', 'requeson', 'mozzarella', 'parmesano', 'kefir', 'ghee', 'mascarpone'].map((x) => t(x, 'lacteos')),
  t('huevo', 'huevo'),
  t('yema', 'huevo', { egg: true }),
  t('clara', 'huevo', { egg: true, cue: true }),
  ...NUTS.map((x) => t(x, 'frutos_secos')),
  t('frutos secos', 'frutos_secos', { family: ['frutos_secos'] }),
  t('cacahuete', 'cacahuete'),
  ...['soja', 'tofu', 'miso', 'tempeh', 'edamame'].map((x) => t(x, 'soja')),
  ...['sesamo', 'tahini', 'tahin'].map((x) => t(x, 'sesamo')),
  t('mostaza', 'mostaza'),
  t('apio', 'apio'),
  t('vino', 'sulfitos'),
  t('altramuz', 'altramuz'),
]

/**
 * PRO-401: «la carne» and «el hueso» of a fruit or vegetable. Flesh needs a
 * verb taking it out just before; a stone also reads so when the fruit is
 * named in the same step.
 */
const FLESHY = [
  'berenjena', 'calabaza', 'calabacin', 'aguacate', 'tomate', 'pimiento', 'melon', 'sandia', 'mango', 'coco',
  'boniato', 'patata', 'papaya', 'pina', 'higo', 'melocoton', 'albaricoque', 'ciruela', 'nectarina', 'pera',
  'manzana', 'membrillo', 'granada', 'kiwi', 'chirimoya', 'aceituna', 'oliva',
]
const STONE_FRUIT = [
  'melocoton', 'albaricoque', 'ciruela', 'cereza', 'nectarina', 'paraguayo', 'aceituna', 'oliva', 'mango',
  'aguacate', 'datil', 'nispero', 'lichi', 'chirimoya',
]
const PART_OF: Record<string, readonly string[]> = { carne: FLESHY, hueso: STONE_FRUIT }
/** Word starts of «sacar», «vaciar», «extraer», «raspar», «retirar», «quitar», «separar», «recoger», «desechar». */
const TAKE_OUT = ['sac', 'vaci', 'extra', 'rasp', 'retir', 'quit', 'separ', 'recog', 'desech']
/**
 * PRO-1543: «hasta que la carne se separe / esté opaca / quede blanca»: how
 * a listed fish or shellfish looks when done. The word after «carne», or
 * «que» / «cuando» just before its article.
 */
const DONENESS_AFTER = new Set([
  'se', 'este', 'esta', 'esten', 'estan', 'quede', 'queda', 'empiece', 'empieza', 'pierda', 'cambie', 'tome',
  'tenga', 'sea', 'vuelva', 'pase', 'ya',
])
const DONENESS_BEFORE = new Set(['que', 'cuando'])
const SEA_FOOD = [...FISH, ...FISH_CUE, ...SHELLFISH, 'pescado', 'marisco', 'choco']
/** «la carne picada» is meat whatever else is listed. */
const MEAT_AFTER = new Set(['picada', 'picado', 'molida', 'molido', 'magra', 'guisada', 'roja', 'blanca', 'adobada', 'marinada'])
/** Dishes made in the recipe: a word of the title, not a bought ingredient. */
const DISH = ['galleta', 'pan', 'picatoste', 'naan', 'hamburguesa', 'albondiga', 'seitan']
/** «crujiente y dorada»: the word before «y» is an adjective, so is this one. */
const ADJECTIVES = new Set([
  'crujiente', 'tierna', 'tierno', 'blanda', 'blando', 'firme', 'suave', 'ligera', 'ligero', 'espesa', 'espeso',
  'brillante', 'caliente', 'fina', 'fino', 'jugosa', 'jugoso', 'esponjosa', 'esponjoso', 'melosa', 'meloso',
  'transparente', 'fragante', 'dorada', 'dorado', 'clara', 'claro',
])
function isAdjective(word: string): boolean {
  const base = word.replace(/s$/, '')
  return ADJECTIVES.has(base) || /(ad|id)[ao]$/.test(base) || /(ente|ante|os[ao])$/.test(base)
}

const NOUN_CUES = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'cada', 'ese', 'esa', 'esos', 'esas', 'su', 'sus', 'de',
  'del', 'con', 'al', 'y', 'e', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'ocho', 'media', 'medio',
])
const PLANT_MILK = new Set(['coco', 'avena', 'arroz', 'almendra', 'almendras', 'soja', 'avellana', 'avellanas', 'anacardo', 'anacardos'])
const WITHOUT_FILLER = new Set(['el', 'la', 'los', 'las', 'su', 'sus'])
/** «sin restos de», «libre de trazas de»: what's kept away, not an ingredient (PRO-1476). */
const TRACE_FILLER = new Set([
  'de', 'del', 'el', 'la', 'los', 'las', 'ningun', 'ninguna', 'nada',
  'resto', 'restos', 'rastro', 'rastros', 'traza', 'trazas', 'miga', 'migas',
])
const FREE_OF = new Set(['sin', 'libre', 'libres'])

/** Lowercase, no accents, ñ → n, [a-z0-9] runs. */
export function dietWords(text: string): string[] {
  const out = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ñ/g, 'n')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return out ? out.split(' ') : []
}

/** Same word up to Spanish number: «hueso»/«huesos», «limón»/«limones», «pez»/«peces». */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  if (long === short + 's' || long === short + 'es') return true
  return short.endsWith('z') && long === short.slice(0, -1) + 'ces'
}

function inWords(set: readonly string[], word: string): boolean {
  return set.some((x) => sameWord(x, word))
}

/** Categories present in the recipe's own ingredient names. */
function listedCategories(listedWords: readonly string[]): Set<DietCategory> {
  const out = new Set<DietCategory>()
  for (const term of TERMS) {
    if (term.egg) continue
    if (term.words.every((w) => inWords(listedWords, w))) out.add(term.category)
  }
  return out
}

/** Does the term at step words `w[i…]` read as the ingredient here? */
function readsAsFood(term: Term, w: readonly string[], i: number, listedWords: readonly string[]): boolean {
  const prev = w[i - 1] ?? ''
  const next = w[i + term.words.length] ?? ''
  const after = w[i + term.words.length + 1] ?? ''
  if (prev === 'sin' || (WITHOUT_FILLER.has(prev) && w[i - 2] === 'sin')) return false
  // PRO-1476: «sin restos de pan normal», «libre de trazas de trigo».
  if (prev === 'de' || prev === 'del') {
    let j = i - 1
    while (j >= 0 && j >= i - 5 && TRACE_FILLER.has(w[j])) j--
    if (j >= 0 && j < i - 1 && FREE_OF.has(w[j])) return false
  }
  if (term.cue && !NOUN_CUES.has(prev) && !/^\d+$/.test(prev)) return false
  if (term.cue && (prev === 'y' || prev === 'e') && isAdjective(w[i - 2] ?? '')) return false
  const head = term.words[0]
  const produce = PART_OF[head]?.filter((x) => inWords(listedWords, x)) ?? []
  if (produce.length > 0 && !MEAT_AFTER.has(next)) {
    const takenOut = w.slice(Math.max(0, i - 3), i).some((x) => TAKE_OUT.some((v) => x.startsWith(v)))
    const named = head === 'hueso' && w.some((x) => inWords(produce, x))
    if (takenOut || named) return false
  }
  if (head === 'carne' && !MEAT_AFTER.has(next) && SEA_FOOD.some((x) => x.split(' ').every((y) => inWords(listedWords, y)))) {
    const before = WITHOUT_FILLER.has(prev) ? w[i - 2] ?? '' : prev
    if (DONENESS_AFTER.has(next) || DONENESS_BEFORE.has(before)) return false
  }
  if (head === 'nuez' && next === 'moscada') return false
  // A size, not the food: «bolas del tamaño de una nuez», «como un huevo»,
  // «una nuez de mantequilla».
  if (w.slice(Math.max(0, i - 4), i).includes('tamano')) return false
  if ((prev === 'un' || prev === 'una') && w[i - 2] === 'como') return false
  if (head === 'nuez' && next === 'de') return false
  if (head === 'leche' && next === 'de' && PLANT_MILK.has(after)) return false
  if (term.family && term.category === 'carne' && (next === 'de' || next === 'del')) return false
  return true
}

/**
 * Meat, fish, shellfish and allergens the steps name and the ingredient
 * names don't account for. One finding per step and term.
 */
export function unlistedDietMentions(
  steps: readonly string[],
  ingredientNames: readonly string[],
  recipeName?: string | null,
): DietMention[] {
  const listedWords = ingredientNames.flatMap(dietWords)
  const listedCats = listedCategories(listedWords)
  const hasEgg = inWords(listedWords, 'huevo')
  const dish = titleDish(recipeName ?? '', listedWords, listedCats)
  const out: DietMention[] = []
  steps.forEach((text, step) => {
    const w = dietWords(text ?? '')
    const asWritten = writtenWords(text ?? '', w.length)
    const seen = new Set<string>()
    for (const term of TERMS) {
      const key = term.words.join(' ')
      if (seen.has(key)) continue
      if (term.words.every((x) => inWords(listedWords, x))) continue
      if (term.family && term.family.some((c) => listedCats.has(c))) continue
      if (term.egg && hasEgg) continue
      if (dish && term.words.length === 1 && sameWord(term.words[0], dish)) continue
      outer: for (let i = 0; i + term.words.length <= w.length; i++) {
        for (let k = 0; k < term.words.length; k++) {
          if (!sameWord(w[i + k], term.words[k])) continue outer
        }
        if (!readsAsFood(term, w, i, listedWords)) continue
        seen.add(key)
        // PRO-1574: «leche sin lactosa» is milk, not lactose (PRO-1538): the
        // term keeps it, so its allergens read `leche`.
        const end = i + term.words.length
        const lactoseFree = term.category === 'lacteos' && w[end] === 'sin' && w[end + 1] === 'lactosa'
        const len = term.words.length + (lactoseFree ? 2 : 0)
        out.push({ step, term: lactoseFree ? `${key} sin lactosa` : key, category: term.category, said: asWritten.slice(i, i + len).join(' ') })
        break
      }
    }
  })
  return out
}

/**
 * The step's words with their accents, lowercase, aligned with `dietWords`
 * (same count); when they don't line up, the plain ones.
 */
function writtenWords(text: string, count: number): string[] {
  const out = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  return out.length === count ? out : dietWords(text)
}

/**
 * The dish the title makes («Galletas de tahini» → «galleta»), when the
 * ingredients account for it: its own category is listed (flour for the
 * biscuits) or the title says what it's made of and that is listed
 * («Hamburguesas de garbanzos»). «Pan con tomate» without bread still counts.
 */
function titleDish(name: string, listedWords: readonly string[], listedCats: ReadonlySet<DietCategory>): string | null {
  const w = dietWords(name)
  const dish = DISH.find((x) => sameWord(x, w[0] ?? ''))
  if (!dish) return null
  const category = TERMS.find((t) => t.words.length === 1 && t.words[0] === dish)!.category
  if (listedCats.has(category)) return dish
  const madeOf = w[1] === 'de' ? w.slice(2).filter((x) => x.length > 2) : []
  return madeOf.some((x) => inWords(listedWords, x)) ? dish : null
}

/** Is this term part of a name (e.g. a catalogue name the reviewer already flagged)? */
export function nameHasTerm(name: string, term: string): boolean {
  const nw = dietWords(name)
  const tw = dietWords(term)
  return tw.every((x) => inWords(nw, x))
}
