/**
 * Shopping list: which lines are the same product (PRO-177).
 *
 * The list used to join lines only by catalogue ingredient, so «Huevo 4 u» and
 * «Huevos 6 u», «Limón» and «Limon», or «Jamón cocido» and «Jamón de york»
 * came out as separate lines. The buy rules already know they are the same
 * thing, so the list groups by rule (and preset choice: «tomate pera» and
 * «tomate de rama» stay apart); rules whose names are different products
 * (`LIST_SPLIT_RULES`, `{name}` nouns) and names without a rule group by the
 * normalized name, which still joins «Pimentón dulce» twice or «Limón» and
 * «Limon» spelled two ways.
 */

import type { Aisle } from '../constants/enums.js'
import type { BuyableUnit } from '../types/shopping.js'
import { normalizeBuyName, orderQtyInGrams, pieceCount, resolveBuyRule } from './convert.js'
import { BUY_RULES, LIST_SPLIT_RULES, type BuyRule } from './rules.js'

export interface ShoppingGroup {
  /** Lines with the same key are one product on the list. */
  key: string
  /** The rule the line merged by (null when it groups by name). */
  rule: BuyRule | null
  /** Aisle the rule gives the line, beating the catalogue's. */
  aisle: Aisle | null
  /**
   * Aisle of the shop the name is bought at (fish and meat → «Carnes y
   * pescados», PRO-1092), only for a catalogue line filed under «Otros» or
   * with no aisle: Carmen's pescadilla and pescado blanco were in «Otros».
   */
  shopAisle: Aisle | null
}

const baseName = (name: string) => normalizeBuyName(name.split(' · ')[0] ?? name)

/**
 * Names that are the same product on the list though no rule joins them
 * (PRO-1092, Familia Ruiz: «Levadura» and «Levadura quimica» in two lines
 * for one bizcocho). A bare «levadura» in a recipe is the chemical one; bread
 * says «levadura de panadería» or «fresca».
 */
const SAME_NAME: Record<string, string> = { levadura: 'levadura quimica' }
const nameKey = (name: string) => {
  const n = baseName(name)
  return SAME_NAME[n] ?? n
}

/** Exact rule names (first rule wins, like `resolveBuyRule`). */
const EXACT = new Map<string, { rule: BuyRule; preset: string | null }>()
for (const rule of BUY_RULES) {
  for (const n of rule.names) {
    const [name, preset] = Array.isArray(n) ? n : [n, null]
    const k = normalizeBuyName(name)
    if (!EXACT.has(k)) EXACT.set(k, { rule, preset })
  }
}

/** Trailing words that don't make another product («salmón fresco», «lomo de salmón sin piel»). */
const HARMLESS = new Set([
  'fresco', 'fresca', 'frescos', 'frescas', 'sin', 'piel', 'espinas', 'hueso', 'limpio', 'limpia', 'limpios', 'limpias',
  'grande', 'grandes', 'mediano', 'mediana', 'medianos', 'medianas', 'pequeno', 'pequena', 'maduro', 'madura', 'maduros', 'maduras',
  'entero', 'entera', 'enteros', 'enteras', 'y', 'con',
])

/**
 * The rule a catalogue name is *exactly* (or plus harmless words). Unlike
 * `resolveBuyRule` it never drops a meaningful word: «aceite de coco» is not
 * olive oil and «pan rallado» is not bread, so they keep their own line.
 */
function exactRule(name: string): { rule: BuyRule; preset: string | null } | null {
  const base = baseName(name).replace(/\s*\(.*\)\s*$/, '').split(',')[0]!.trim()
  const words = base.split(' ')
  for (let i = words.length; i >= 1; i--) {
    if (i < words.length && !HARMLESS.has(words[i]!)) break
    const hit = EXACT.get(words.slice(0, i).join(' '))
    if (hit) return hit
  }
  return null
}

export function shoppingGroupOf(name: string): ShoppingGroup {
  const exact = exactRule(name)
  const aisle = (exact?.rule ?? resolveBuyRule(name)?.rule)?.aisle ?? null
  const rule = exact?.rule ?? null
  const shopAisle = rule && (rule.shop === 'pescaderia' || rule.shop === 'carniceria') ? 'proteinas' : null
  if (!rule || LIST_SPLIT_RULES.has(rule.key) || rule.noun.some((n) => n.includes('{name}'))) {
    return { key: `name:${nameKey(name)}`, rule: null, aisle, shopAisle }
  }
  return { key: `rule:${rule.key}:${exact?.preset ?? ''}`, rule, aisle, shopAisle }
}

/** «Huevo» = «huevos», «limón» = «limones», «hueso» = «huesos». */
function sameWord(a: string, b: string): boolean {
  return a === b || `${a}s` === b || `${b}s` === a || `${a}es` === b || `${b}es` === a
}

/** Words of a name as the list compares them: no accents, no «(1 sobre)», no « · MANUAL». */
const words = (name: string) => baseName(name).replace(/\s*\(.*?\)\s*/g, ' ').trim().split(' ').filter(Boolean)

/**
 * Whether a line typed by hand (or by Mimo) is the same product as a line of
 * the menu (PRO-1092): «Jamón cocido» and «Jamón de york», «Hueso de pollo»
 * and «Huesos de pollo», «Levadura química (1 sobre)» and «Levadura», or a
 * shorter name of the same rule: «Leche» and «Leche entera». Never two
 * different products of a rule: «Leche desnatada» is not «Leche entera», and
 * «Pan» is not «Pan rallado».
 */
export function sameListProduct(a: string, b: string): boolean {
  const wa = words(a)
  const wb = words(b)
  if (wa.length === 0 || wb.length === 0) return false
  if (shoppingGroupOf(wa.join(' ')).key === shoppingGroupOf(wb.join(' ')).key) return true
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa]
  if (!short.every((w, i) => sameWord(w, long[i]!))) return false
  if (short.length === long.length) return true
  const rs = exactRule(short.join(' '))?.rule
  const rl = exactRule(long.join(' '))?.rule
  return !!rs && rs === rl
}

/** The buy rule a catalogue name is exactly (plus harmless words); null when it only reaches one by dropping a word. */
export function exactBuyRule(name: string): BuyRule | null {
  return exactRule(name)?.rule ?? null
}

/**
 * Grams a recipe «u» weighs for a fruit-and-veg rule sold by the piece
 * (PRO-1307): its `ug` (a clove of garlic, a mushroom, a stick of celery),
 * else the piece itself (`g`: una cebolla, un puerro, un brócoli) when the
 * shop sells it loose; null for anything else (a «u» of strawberries isn't a
 * 500 g bandeja), and then the list converts as before.
 */
export function listPieceGrams(rule: BuyRule | null): number | null {
  if (!rule || rule.shop !== 'fruteria' || rule.by !== 'pieza') return null
  return rule.ug ?? (rule.unit ? null : rule.g ?? null)
}

const qtyNum = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')

/**
 * How a list line is bought when the shop sells it in something other than
 * what the recipes count (PRO-1307): garlic in heads, mushrooms in trays,
 * parsley in bunches. `pieces` is what to ask for («4 cabezas», «3
 * bandejas»); `counted` is the recipes' own count when it has a name («35
 * dientes»). null when the line's name has no such rule (an onion is already
 * «9 u»).
 */
export function listBuyAs(name: string, quantity: number, unit: BuyableUnit): { pieces: string; counted: string | null } | null {
  if (!(quantity > 0)) return null
  const rule = exactBuyRule(name)
  if (!rule || rule.shop !== 'fruteria' || rule.by !== 'pieza' || !rule.unit) return null
  const grams = orderQtyInGrams(quantity, unit, rule.key)
  if (grams == null) return null
  const n = pieceCount(rule, quantity, unit, grams)
  const counted = unit === 'u' && rule.uName ? `${qtyNum(quantity)} ${rule.uName[quantity === 1 ? 0 : 1]}` : null
  return { pieces: `${n} ${rule.unit[n === 1 ? 0 : 1]}`, counted }
}

/** Exact names that never go on the list (tap water, salt). */
const NOT_BOUGHT = new Set<string>()
for (const rule of BUY_RULES) {
  if (!rule.notBought) continue
  for (const n of rule.names) NOT_BOUGHT.add(normalizeBuyName(Array.isArray(n) ? n[0] : n))
}

/** «Agua», «agua del grifo», «sal»… — never something to buy. «Agua de coco» or «agua con gas» are. */
export function isNotBought(name: string): boolean {
  return NOT_BOUGHT.has(baseName(name))
}

/** Exact catalogue names whose rule fixes the aisle (huevo, yema, clara, tofu…). */
const AISLE_BY_NAME = new Map<string, Aisle>()
for (const rule of BUY_RULES) {
  if (!rule.aisle) continue
  for (const n of rule.names) AISLE_BY_NAME.set(normalizeBuyName(Array.isArray(n) ? n[0] : n), rule.aisle)
}

/**
 * Fish, seafood and meat by name (PRO-1287). Many catalogue ingredients were
 * created without an aisle (recipe imports, Mimo's dishes) and the list put
 * «Pescado blanco», «Cangrejos», «Pato» or «Pechuga de pollo» under «Otros».
 * Whole words, accents and plural «s» / «es» folded.
 */
const PROTEIN_WORDS = new Set([
  // pescado
  'pescado', 'pescadilla', 'merluza', 'bacalao', 'salmon', 'atun', 'bonito', 'dorada', 'lubina', 'corvina', 'rape',
  'rodaballo', 'lenguado', 'trucha', 'sardina', 'boqueron', 'anchoa', 'caballa', 'jurel', 'chicharro', 'emperador',
  'mero', 'besugo', 'cabracho', 'salmonete', 'raya', 'palometa', 'panga', 'abadejo', 'perca', 'tilapia', 'bacaladilla',
  // marisco
  'marisco', 'gamba', 'langostino', 'cigala', 'carabinero', 'bogavante', 'langosta', 'cangrejo', 'necora', 'centollo',
  'galera', 'mejillon', 'almeja', 'chirla', 'berberecho', 'navaja', 'ostra', 'vieira', 'zamburina', 'calamar',
  'chipiron', 'sepia', 'pulpo', 'choco', 'puntilla', 'surimi', 'percebe',
  // carne y aves
  'carne', 'pollo', 'gallina', 'pavo', 'pato', 'magret', 'codorniz', 'codornice', 'perdiz', 'perdice', 'conejo',
  'cerdo', 'cochinillo', 'ternera', 'vaca', 'buey', 'cordero', 'lechazo', 'cabrito', 'chuleton', 'chuleta',
  'solomillo', 'entrecot', 'lomo', 'costilla', 'aguja', 'carrillera', 'carrillada', 'morcillo', 'rabo', 'codillo',
  'magro', 'pechuga', 'muslo', 'contramuslo', 'alita', 'hamburguesa', 'albondiga', 'higadillo', 'higado', 'rinon',
  'callo', 'panceta', 'tocino', 'bacon', 'jamon', 'chorizo', 'salchicha', 'salchichon', 'butifarra', 'morcilla',
  'longaniza', 'guanciale',
])

/** Words that make it something else: a stock, a sauce, a tin, a sweet. */
const NOT_PROTEIN_WORDS = new Set([
  'caldo', 'fumet', 'salsa', 'extracto', 'tinta', 'helado', 'caramelo', 'pastilla', 'conserva', 'lata', 'aceite',
  'crema', 'sopa', 'pate', 'sazonador', 'pan', 'harina', 'sobra',
])

const singular = (w: string) => (w.length > 4 && w.endsWith('es') && !PROTEIN_WORDS.has(w.slice(0, -1)) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w)

/** «Carnes y pescados» when the name is fish, seafood or meat; null when it isn't (or isn't sure). */
export function proteinAisleByName(name: string): Aisle | null {
  const words = normalizeBuyName(name).replace(/[(),/]/g, ' ').split(' ').filter(Boolean).map(singular)
  if (words.some((w) => NOT_PROTEIN_WORDS.has(w))) return null
  return words.some((w) => PROTEIN_WORDS.has(w)) ? 'proteinas' : null
}

/**
 * A line's aisle: the buy rule's (eggs, tofu), else the catalogue's, else —
 * when the catalogue has none or «otros» — fish, seafood and meat by name
 * (PRO-1287), else «otros».
 */
export function listAisleFor(name: string, ruleAisle: Aisle | null, catalogAisle: Aisle | null): Aisle {
  if (ruleAisle) return ruleAisle
  if (catalogAisle && catalogAisle !== 'otros') return catalogAisle
  return proteinAisleByName(name) ?? catalogAisle ?? 'otros'
}

/**
 * The aisle a catalogue ingredient should have when the stored one is wrong
 * (PRO-177 data fix): only exact rule names (huevo, huevos, yema, clara,
 * tofu…) filed under `proteinas`. null = leave it as it is.
 */
export function catalogAisleFix(name: string, aisle: string | null): Aisle | null {
  const want = AISLE_BY_NAME.get(normalizeBuyName(name))
  if (!want || aisle === want) return null
  if (aisle !== 'proteinas') return null
  return want
}
