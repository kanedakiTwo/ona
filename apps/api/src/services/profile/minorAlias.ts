/**
 * PRO-1381 (specs/privacy.md: «Para un menor solo se guarda un alias
 * genérico, nunca su nombre»). Irene told Mimo «Lucía que tiene 9 y Hugo que
 * tiene 6» and the ficha said «Lucía tiene 9 años y Hugo 6… A Hugo (6 años)
 * le cuesta mucho el pescado» (2026-12-01).
 *
 * Pure: finds the names of minors in what the person said or in what is about
 * to be saved («mi hija Lucía», «Lucía, de 9», «Hugo (6 años)», «Lucía tiene 9
 * años y Hugo 6») and swaps every one of them for a generic alias («la mayor»,
 * «el pequeño», «la peque») in the text that goes to the memory or the ficha.
 * Mimo's tools, the ficha route and the refiner call it before writing.
 */

export interface MinorName {
  name: string
  /** Age in years when said (months count as 0). */
  age: number | null
  /** From the word said with it («hija», «niño»); null when nothing said it. */
  gender: 'f' | 'm' | null
}

const NAME = '[A-ZÁÉÍÓÚÑ][a-záéíóúñü]+'
const FEMALE_KIN = 'hija|niña|nena|pequeña|nieta|sobrina|cría|bebita'
const MALE_KIN = 'hijo|niño|nene|pequeño|nieto|sobrino|crío|bebito'
const ANY_KIN = 'peque|bebé|bebe'
/** «mi hija Lucía», «mis hijos Lucía y Hugo», «el peque, Hugo». */
const KIN_RE = new RegExp(`\\b(${FEMALE_KIN}|${MALE_KIN}|${ANY_KIN})s?\\b,?\\s+((?:${NAME})(?:(?:\\s*,\\s*|\\s+[ye]\\s+)(?:${NAME}))*)`, 'gu')
/** «Lucía, de 9», «Lucía que tiene 9 años», «Hugo (6 años)», «Hugo con 6 meses». */
const AGE_RE = new RegExp(`(?<![\\p{L}])(${NAME})\\s*(?:,\\s*|\\(\\s*)?(?:que\\s+)?(tiene|ya tiene|cumple|de|con)?\\s*(\\d{1,2})\\s*(años|añitos|año|meses|mes)?`, 'gu')
/** Words that start with a capital and are not names. */
const NOT_NAMES = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'mi', 'mis', 'tu', 'su', 'sus', 'nuestro', 'nuestra', 'a', 'al', 'de', 'del', 'y', 'e', 'o', 'que', 'con', 'sin',
  'para', 'por', 'en', 'hoy', 'ayer', 'mañana', 'tiene', 'tienen', 'son', 'es', 'come', 'comen', 'semana', 'menú', 'menu', 'mimo', 'mimoia',
  'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo',
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
  'hija', 'hijo', 'hijos', 'hijas', 'niño', 'niña', 'niños', 'niñas', 'peque', 'peques', 'bebé', 'mayor', 'pequeño', 'pequeña', 'mediano', 'mediana',
])
const isName = (w: string) => !NOT_NAMES.has(w.toLowerCase())
/** Words that open a message with a capital and are not names either (PRO-1379). */
const NOT_NAMES_AT_START = new Set(['oye', 'vale', 'bueno', 'ojo', 'nada', 'nadie', 'apunta', 'recuerda', 'porfa', 'gracias', 'mejor', 'ya', 'pues', 'casi', 'tampoco', 'nunca', 'ninguno', 'ninguna', 'aqui', 'aquí', 'esta', 'este', 'eso', 'esto'])
/** Pure: could this capitalised word be a person's name? */
export const looksLikeName = (w: string) => isName(w) && !NOT_NAMES_AT_START.has(w.toLowerCase())

const genderOf = (kin: string): 'f' | 'm' | null => {
  const k = kin.toLowerCase().replace(/s$/, '')
  if (new RegExp(`^(${FEMALE_KIN})$`).test(k)) return 'f'
  if (new RegExp(`^(${MALE_KIN})$`).test(k)) return 'm'
  return null
}

/** Pure: the minors named in a text, in order of appearance. */
export function minorNamesIn(text: string): MinorName[] {
  const found = new Map<string, MinorName>()
  const add = (name: string, patch: Partial<MinorName>) => {
    if (!isName(name)) return
    const prev = found.get(name) ?? { name, age: null, gender: null }
    found.set(name, { name, age: prev.age ?? patch.age ?? null, gender: prev.gender ?? patch.gender ?? null })
  }
  for (const m of text.matchAll(KIN_RE)) {
    const gender = genderOf(m[1])
    for (const name of m[2].split(/\s*,\s*|\s+[ye]\s+/)) add(name, { gender: m[2].includes(',') || /\s[ye]\s/.test(m[2]) ? null : gender })
  }
  for (const m of text.matchAll(AGE_RE)) {
    const [whole, name, verb, num, unit] = m
    const before = text.slice(0, m.index).trimEnd()
    const after = text.slice((m.index ?? 0) + whole.length)
    // «de 9 a 21», «a las 9:30»: hours, not an age.
    if (/^\s*(a|-|:|h\b)\s*\d?/.test(after) && !unit) continue
    const sure = unit !== undefined || whole.includes('(') || verb === 'tiene' || verb === 'ya tiene' || verb === 'cumple' || (verb === 'de' && whole.includes(','))
    // A bare number («… y Hugo 6») only right after another minor's age.
    const bare = !verb && !unit && !whole.includes('(') && /\s[ye]$/.test(` ${before}`) && [...found.values()].some((x) => x.age !== null)
    if (!sure && !bare) continue
    const age = unit && /^mes/.test(unit) ? 0 : Number(num)
    if (age >= 18) continue
    add(name, { age })
  }
  return [...found.values()]
}

const ALIAS = { f: { mayor: 'la mayor', mediano: 'la mediana', pequeño: 'la pequeña', solo: 'la peque', n: 'hija' }, m: { mayor: 'el mayor', mediano: 'el mediano', pequeño: 'el pequeño', solo: 'el peque', n: 'hijo' } } as const

/**
 * Pure: an alias for each minor. One: «la peque» / «el peque». Two or three
 * with different ages: oldest «el mayor», youngest «el pequeño», between
 * «el mediano». Otherwise «hijo 1», «hija 2»… With nothing that says it, the
 * Spanish generic masculine (the name never decides).
 */
export function aliasesFor(minors: readonly MinorName[]): Map<string, string> {
  const out = new Map<string, string>()
  const g = (m: MinorName) => ALIAS[m.gender ?? 'm']
  if (minors.length === 1) {
    out.set(minors[0].name, g(minors[0]).solo)
    return out
  }
  const ages = minors.map((m) => m.age)
  const ranked = ages.every((a) => a !== null) && new Set(ages).size === ages.length && minors.length <= 3
  if (ranked) {
    const sorted = [...minors].sort((a, b) => b.age! - a.age!)
    sorted.forEach((m, i) => out.set(m.name, g(m)[i === 0 ? 'mayor' : i === sorted.length - 1 ? 'pequeño' : 'mediano']))
    return out
  }
  minors.forEach((m, i) => out.set(m.name, `${g(m).n} ${i + 1}`))
  return out
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Pure: every name in `text` swapped for its alias («a el» → «al», «de el» → «del», capital at the start of a sentence). */
export function replaceNames(text: string, aliases: ReadonlyMap<string, string>): string {
  let out = text
  for (const [name, alias] of aliases) {
    // «mi hija Lucía, de 9» → «mi hija, de 9»: the word said with it already is an alias.
    out = out.replace(new RegExp(`\\b((?:${FEMALE_KIN}|${MALE_KIN}|${ANY_KIN})s?)\\b(,?)\\s+${escape(name)}(?![\\p{L}])`, 'gu'), '$1$2')
    const re = new RegExp(`(^|[^\\p{L}])(?:(a|de|A|De)\\s+)?${escape(name)}(?![\\p{L}])`, 'gu')
    out = out.replace(re, (_m, lead: string, prep: string | undefined, offset: number) => {
      let a: string = alias
      if (prep && a.startsWith('el ')) a = `${prep.toLowerCase() === 'a' ? 'al' : 'del'} ${a.slice(3)}`
      else if (prep) a = `${prep.toLowerCase()} ${a}`
      const head = out.slice(0, offset) + lead
      const startsSentence = /(^|[.!?¿¡]\s*|\n\s*)$/.test(head) || (prep !== undefined && /^[AD]/.test(prep))
      if (startsSentence) a = a.charAt(0).toUpperCase() + a.slice(1)
      return `${lead}${a}`
    })
  }
  return out
}

function stringsOf(value: unknown, acc: string[] = []): string[] {
  if (typeof value === 'string') acc.push(value)
  else if (Array.isArray(value)) value.forEach((v) => stringsOf(v, acc))
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => stringsOf(v, acc))
  return acc
}

function mapStrings<T>(value: T, f: (s: string) => string): T {
  if (typeof value === 'string') return f(value) as T
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, f)) as T
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, f)])) as T
  return value
}

export interface AliasedMinors<T> {
  value: T
  /** Name → alias of what was swapped (empty: nothing to swap). */
  swapped: Map<string, string>
}

/**
 * Pure: `value` (a string, a list, an object) with the names of minors
 * swapped for aliases. The names come from `said` (what the person said this
 * turn and before) and from `value` itself; a name only counts if it shows up
 * in `value`.
 */
export function aliasMinorNames<T>(value: T, said: string = ''): AliasedMinors<T> {
  const texts = stringsOf(value)
  if (texts.length === 0) return { value, swapped: new Map() }
  const minors = new Map<string, MinorName>()
  for (const m of [...minorNamesIn(said), ...minorNamesIn(texts.join('\n'))]) {
    const prev = minors.get(m.name)
    minors.set(m.name, prev ? { name: m.name, age: prev.age ?? m.age, gender: prev.gender ?? m.gender } : m)
  }
  if (minors.size === 0) return { value, swapped: new Map() }
  const aliases = aliasesFor([...minors.values()])
  const inValue = new Map([...aliases].filter(([name]) => texts.some((t) => new RegExp(`(^|[^\\p{L}])${escape(name)}(?![\\p{L}])`, 'u').test(t))))
  if (inValue.size === 0) return { value, swapped: inValue }
  return { value: mapStrings(value, (s) => replaceNames(s, inValue)), swapped: inValue }
}

/** What Mimo is told when names were swapped, so it can explain the alias. */
export function minorAliasNote(swapped: ReadonlyMap<string, string>): string {
  if (swapped.size === 0) return ''
  const list = [...swapped].map(([name, alias]) => `a ${name} como «${alias}»`).join(' y ')
  return ` De un menor no se guarda el nombre (privacidad): he apuntado ${list}. Díselo en una frase, con ese apodo, y que en Perfil puede cambiarlo por otro apodo («la pequeña», «hijo 2»), nunca por su nombre.`
}
