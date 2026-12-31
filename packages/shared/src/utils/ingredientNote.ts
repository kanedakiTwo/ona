/**
 * PRO-184 — a countable amount at the start of an ingredient's note scales
 * with the servings, like the quantity does.
 *
 * Laura (hogares de prueba, 2026-10-16) opened «Espaguetis con ajo y aceite»
 * «Para 1 ración»: «Ajo · 6 dientes, laminados · 6 g» — the grams were
 * scaled, the note wasn't. The note is free text; when it starts with a
 * number and a unit you count («6 dientes», «2 hojas», «1 rama»), that number
 * is scaled and rounded to halves («1½ dientes»). Anything else («laminados»,
 * «picada fina», «200 g de…») is left as it is.
 *
 * The recipe linter warns about such notes (`NOTE_STARTS_WITH_NUMBER`), so new
 * recipes put the amount in quantity + unit instead.
 */

/** Countable units that can head a note: singular → plural. */
const COUNTABLE: Record<string, string> = {
  diente: 'dientes',
  hoja: 'hojas',
  rama: 'ramas',
  ramita: 'ramitas',
  hebra: 'hebras',
  rodaja: 'rodajas',
  loncha: 'lonchas',
  lonchita: 'lonchitas',
  trozo: 'trozos',
  tira: 'tiras',
  cabeza: 'cabezas',
  vaina: 'vainas',
  guindilla: 'guindillas',
  cayena: 'cayenas',
  pieza: 'piezas',
  unidad: 'unidades',
  bola: 'bolas',
  gajo: 'gajos',
  tallo: 'tallos',
  manojo: 'manojos',
}

const PLURAL_TO_SINGULAR: Record<string, string> = Object.fromEntries(
  Object.entries(COUNTABLE).map(([s, p]) => [p, s]),
)

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75 }

// «6 dientes…», «1,5 hojas…», «1½ dientes…», «½ rama…»
const LEADING_COUNT = /^(\s*)(\d+(?:[.,]\d+)?)?\s*([½¼¾])?\s+([a-záéíóúñü]+)/i

function parseCount(whole: string | undefined, frac: string | undefined): number | null {
  if (!whole && !frac) return null
  const n = whole ? Number(whole.replace(',', '.')) : 0
  if (!Number.isFinite(n)) return null
  return n + (frac ? FRACTIONS[frac] : 0)
}

/** 1.5 → «1½», 0.5 → «½», 2 → «2». Rounded to halves, never below ½. */
export function formatHalves(value: number): string {
  const halves = Math.max(1, Math.round(value * 2))
  const whole = Math.floor(halves / 2)
  const half = halves % 2 === 1
  if (whole === 0) return '½'
  return half ? `${whole}½` : String(whole)
}

/** The countable unit (singular, plural) a note starts with, or null. */
function countableUnit(word: string): { singular: string; plural: string } | null {
  const w = word.toLowerCase()
  if (COUNTABLE[w]) return { singular: w, plural: COUNTABLE[w] }
  if (PLURAL_TO_SINGULAR[w]) return { singular: PLURAL_TO_SINGULAR[w], plural: w }
  return null
}

/** True when a note starts with a number followed by a countable unit («6 dientes, laminados»). */
export function noteStartsWithCount(note: string | null | undefined): boolean {
  if (!note) return false
  const m = LEADING_COUNT.exec(note)
  return !!m && parseCount(m[2], m[3]) != null && !!countableUnit(m[4])
}

/** True when a note starts with any number («6 dientes», «200 g de…», «2 latas»). For the linter. */
export function noteStartsWithNumber(note: string | null | undefined): boolean {
  return !!note && /^\s*(\d|[½¼¾])/.test(note)
}

/**
 * PRO-1430 — Laura (2026-12-10), the week of the 14th for 1: «Patata · 6
 * grandes · 300 g», «Nata líquida · 1 brick · 50 ml», «Salsa de tomate · 6
 * cucharadas · 23 g». A size word stands for the pieces («6 grandes»); a
 * measure («6 cucharadas») scales like a piece, and under half a spoon it
 * turns to teaspoons or goes; a package («1 brick») only stays while it is
 * still whole packages, otherwise the count goes and the grams say it.
 */
const SIZES: Record<string, string> = {
  grande: 'grandes',
  mediano: 'medianos',
  mediana: 'medianas',
  'pequeño': 'pequeños',
  'pequeña': 'pequeñas',
  hermoso: 'hermosos',
  hermosa: 'hermosas',
}

const MEASURES: Record<string, string> = {
  cucharada: 'cucharadas',
  cucharadita: 'cucharaditas',
  vaso: 'vasos',
  vasito: 'vasitos',
  taza: 'tazas',
  'puñado': 'puñados',
  chorro: 'chorros',
  chorrito: 'chorritos',
}

const PACKAGES: Record<string, string> = {
  lata: 'latas',
  brick: 'bricks',
  brik: 'briks',
  bote: 'botes',
  sobre: 'sobres',
  paquete: 'paquetes',
  tarro: 'tarros',
  bolsa: 'bolsas',
  tableta: 'tabletas',
  tarrina: 'tarrinas',
  bandeja: 'bandejas',
}

type NoteWordKind = 'piece' | 'measure' | 'package'

function lookupWord(table: Record<string, string>, w: string): { singular: string; plural: string } | null {
  if (table[w]) return { singular: w, plural: table[w] }
  const singular = Object.keys(table).find((k) => table[k] === w)
  return singular ? { singular, plural: w } : null
}

/** What the word after the count is: a piece («dientes», «grandes»), a measure or a package. */
function noteWord(word: string): { kind: NoteWordKind; singular: string; plural: string } | null {
  const w = word.toLowerCase()
  const piece = countableUnit(w) ?? lookupWord(SIZES, w)
  if (piece) return { kind: 'piece', ...piece }
  const measure = lookupWord(MEASURES, w)
  if (measure) return { kind: 'measure', ...measure }
  const pkg = lookupWord(PACKAGES, w)
  if (pkg) return { kind: 'package', ...pkg }
  return null
}

function withCase(word: string, like: string): string {
  return like[0] === like[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word
}

/** The note without its count: «1 brick de 200 ml, frío» → «frío». */
function dropCount(rest: string): string {
  return rest
    .replace(/^\s*de\s+\d+(?:[.,]\d+)?\s*(?:g|gr|kg|ml|cl|l)\b/i, '')
    .replace(/^[\s,;:.\-–]+/, '')
    .trim()
}

/**
 * Scale the amount a note starts with by `factor` («6 dientes, laminados» ×
 * ¼ → «1½ dientes, laminados»; «6 grandes» × ¼ → «1½ grandes»; «1 cucharada»
 * × ¼ → «1 cucharadita»). A package that is no longer whole («1 brick» × ¼)
 * loses its count: what is left of the note comes back, or '' when nothing
 * is. Notes that don't start with a number and one of those words come back
 * unchanged.
 */
export function scaleIngredientNote(note: string | null | undefined, factor: number): string | null | undefined {
  if (!note || !Number.isFinite(factor) || factor <= 0 || factor === 1) return note
  const m = LEADING_COUNT.exec(note)
  if (!m) return note
  const count = parseCount(m[2], m[3])
  const word = noteWord(m[4])
  if (count == null || !word) return note
  const rest = note.slice(m[0].length)
  let scaled = count * factor
  let unit = word

  if (word.kind === 'package') {
    const whole = Math.round(scaled)
    if (whole < 1 || Math.abs(scaled - whole) > 0.05) return dropCount(rest)
    scaled = whole
  } else if (word.kind === 'measure' && scaled < 0.5) {
    // A third of a spoon is a teaspoon; under half a teaspoon is a pinch the grams already tell.
    if (word.singular !== 'cucharada' || scaled * 3 < 0.5) return dropCount(rest)
    scaled *= 3
    unit = { kind: 'measure', singular: 'cucharadita', plural: 'cucharaditas' }
  }

  const label = formatHalves(scaled)
  const chosen = label === '1' || label === '½' ? unit.singular : unit.plural
  return `${m[1]}${label} ${withCase(chosen, m[4])}${rest}`
}
