/**
 * «Quita la sal y la patata de la lubina» (PRO-1464, hogares de prueba
 * 2026-12-12/13/25).
 *
 * `change_recipe_ingredients` quitaba la línea del ingrediente, pero los pasos
 * seguían con «Pelar la patata y laminarla» y «Salpimentar la lubina», y Mimo
 * decía «los pasos no los puedo reescribir yo». Ahora, al quitar algo, los
 * pasos que lo nombran se reescriben en el mismo turno: se saca de la
 * enumeración donde va («con sal y pimienta» → «con pimienta»; «la patata y
 * 600 ml de agua, salar y cocer» → «600 ml de agua y cocer»), y la frase que
 * no se puede arreglar así (o el paso entero, si se queda vacío) se quita.
 *
 * Pure: sin base de datos. Spec: ../../../../../specs/advisor.md (Recipe skills)
 */
import { normalizeText } from '../dietaryRestrictions.js'

const L = '\\p{L}\\d'
const START = `(?<![${L}])`
const END = `(?![${L}])`

/** A word with accents or without: «limon» matches «limón». */
function loose(word: string): string {
  const map: Record<string, string> = { a: '[aá]', e: '[eé]', i: '[ií]', o: '[oó]', u: '[uúü]', n: '[nñ]' }
  return [...word].map((c) => map[c] ?? c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')
}

const ARTICLE = '(?:(?:el|la|los|las|un|una|unos|unas)\\s+)?'
const AMOUNT =
  '(?:(?:una\\s+pizca|un\\s+poco|un\\s+pellizco|un\\s+chorr(?:o|ito)|un\\s+puñado|\\d+(?:[.,]\\d+)?\\s*(?:g|gr|kg|ml|cl|l|cucharadas?|cucharaditas?|cdas?|cditas?)?)\\s+de\\s+)?'
/** «laminarla», «cocer», «remover»: what follows «y» is another action, not another thing. */
const ACTION = `[${L}]*(?:ar|er|ir|ír)(?:lo|la|los|las|le|les|se)?${END}`

/** Salt in a step: the noun, «salar», «salpimentar». */
const SALT_NOUN = `${AMOUNT}${ARTICLE}sal(?:\\s+(?:fina|gruesa|marina|en\\s+escamas|maldon|yodada))?(?:\\s+al\\s+gusto)?`
const SALT_VERB = `(?:salar|sala|salamos|salad|salarlos?|salarlas?|s[aá]lalos?|s[aá]lalas?)(?:\\s+(?:al\\s+gusto|ligeramente|un\\s+poco))?`
const SALT_ANY = new RegExp(`${START}(?:sal|${SALT_VERB}|salpiment[${L}]*|salpimienta)${END}`, 'iu')

/** Words of a name, without accents, case or a plural «s» («Patatas» → «patata»). */
function head(name: string): string | null {
  const words = normalizeText(name).split(/[^a-z0-9ñ]+/).filter(Boolean)
  const w = words[0]
  if (!w) return null
  return w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w
}

export const isSalt = (name: string): boolean => head(name) === 'sal'

interface Target {
  /** What it's called in a step, as a noun phrase («la patata», «una pizca de sal»). */
  np: string
  /** Is it still named? */
  any: RegExp
  salt: boolean
}

function targetOf(name: string): Target | null {
  if (isSalt(name)) return { np: SALT_NOUN, any: SALT_ANY, salt: true }
  const h = head(name)
  if (!h || h.length < 3) return null
  const word = `${loose(h)}(?:s|es)?`
  return {
    np: `${AMOUNT}${ARTICLE}${word}`,
    any: new RegExp(`${START}${word}${END}`, 'iu'),
    salt: false,
  }
}

/** Does this step name the ingredient (or the salt)? */
export function stepNames(text: string, ingredientName: string): boolean {
  const t = targetOf(ingredientName)
  return !!t && t.any.test(text)
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase('es') + s.slice(1)

function tidy(s: string): string {
  return s
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:)])/g, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/^[\s,;:]+/, '')
    .trim()
}

/** Out of one sentence, or null if it can't stay. */
function sentenceWithout(sentence: string, t: Target): string | null {
  let s = sentence
  if (!t.any.test(s)) return s
  const np = `${START}${t.np}${END}`
  const r = (src: string) => new RegExp(src, 'giu')
  if (t.salt) {
    // «Salpimentar la lubina» → «Sazonar con pimienta la lubina»; «salpimentarla» → «sazonarla con pimienta».
    s = s.replace(r(`${START}salpiment(ar|a|amos|ad|ado|ada|ados|adas)(lo|la|los|las)?${END}`), (_m, v: string, cl = '') => `sazon${v}${cl} con pimienta`)
    s = s.replace(r(`${START}salpimienta${END}`), 'sazona con pimienta')
    // «…, salar y cocer» → «… y cocer»; «salar y remover» → «remover».
    s = s.replace(r(`,\\s*${SALT_VERB}${END}(?=\\s+y\\s)`), '')
    s = s.replace(r(`\\s+y\\s+${SALT_VERB}${END}`), '')
    s = s.replace(r(`,\\s*${SALT_VERB}${END}`), '')
    s = s.replace(r(`^(\\s*)${SALT_VERB}\\s+y\\s+`), '$1')
  }
  // Out of a list: «A, X y B» → «A y B»; «A, X, B» → «A, B»; «A, B y X» → «A y B»; «A y X» → «A»; «X y B» → «B».
  const stop = `(?=\\s*(?:[.,;:)]|$|\\s(?:en|a|al|hasta|durante|para|por)${END}))`
  s = s.replace(r(`,\\s*${np}(?=\\s+y\\s)`), '')
  s = s.replace(r(`,\\s*${np}(?=\\s*,)`), '')
  s = s.replace(r(`,\\s+([^,.;]+?)\\s+y\\s+${np}${stop}`), ' y $1')
  s = s.replace(r(`\\s+y\\s+${np}${stop}`), '')
  s = s.replace(r(`${np}\\s+y\\s+(?!${ACTION})`), '')
  s = s.replace(r(`${np},\\s+(?!${ACTION})`), '')
  // «ponerla sobre la patata» → «ponerla»; «cocer con sal 10 minutos» → «cocer 10 minutos».
  s = s.replace(r(`\\s+(?:con|sobre|junto\\s+a|encima\\s+de)\\s+${np}`), '')
  s = tidy(s)
  if (!s || t.any.test(s) || !/\p{L}/u.test(s)) return null
  return capitalize(s)
}

/**
 * One step without the ingredient: the sentences that name it rewritten, the
 * ones that can't, dropped. Null when nothing is left of the step.
 */
export function stepWithout(text: string, ingredientName: string): string | null {
  const t = targetOf(ingredientName)
  if (!t || !t.any.test(text)) return text
  const sentences = text.split(/(?<=[.;!?])\s+/)
  const kept = sentences.map((x) => sentenceWithout(x, t)).filter((x): x is string => !!x)
  return kept.length ? kept.join(' ') : null
}

export interface StepRewrite<S> {
  /** The steps that stay, in order, with their new text. */
  steps: Array<S & { text: string }>
  /** «2: «…» → «…»», «quitado el 1 («…»)»: for the summary. */
  changes: string[]
}

/**
 * The recipe's steps without any of `removed`. A name that another ingredient
 * still in the recipe also answers to («cebolla morada» out, «cebolla» in) is
 * left alone: the step may be about the other one.
 */
export function stepsWithout<S extends { text: string }>(
  steps: readonly S[],
  removed: readonly string[],
  kept: readonly string[] = [],
): StepRewrite<S> {
  const keptHeads = new Set(kept.map(head).filter(Boolean))
  const names = removed.filter((n) => isSalt(n) || !keptHeads.has(head(n)))
  const out: Array<S & { text: string }> = []
  const changes: string[] = []
  steps.forEach((step, i) => {
    let text: string | null = step.text
    for (const n of names) {
      if (text === null) break
      text = stepWithout(text, n)
    }
    if (text === null) {
      changes.push(`quitado el paso ${i + 1} («${step.text}»)`)
      return
    }
    if (text !== step.text) changes.push(`paso ${i + 1}: «${text}» (antes «${step.text}»)`)
    out.push({ ...step, text })
  })
  return { steps: out, changes }
}
