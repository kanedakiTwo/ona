/**
 * «Sin sal queda muy rica» and the recipe it put in the menu says «Sal · al
 * gusto» (PRO-1537, hogares de prueba, 2026-12-24: a lubina for the 25th in a
 * house with «poca sal»; «me fío de lo que dice y luego pone sal al gusto»).
 *
 * After a turn that put a recipe in the menu (`swap_meal`, `add_dish`), the
 * reply's «sin X» / «ni X» are checked against that recipe's ingredients: a
 * line that is X is taken out with `change_recipe_ingredients` (the
 * household's own copy, the menu moves to it), and the reply says so. A
 * question or an offer («si la quieres sin sal…») changes nothing.
 *
 * Spec: ../../../../../specs/advisor.md (Recipe skills)
 */
import { asc, eq } from 'drizzle-orm'
import { ingredients, recipeIngredients } from '../../db/schema.js'
import { normalizeText } from '../dietaryRestrictions.js'
import { changeRecipeIngredients, nameWords } from './recipeIngredientEdit.js'
import type { SkillContext, SkillResult } from './types.js'

/** Tools that put a recipe in a meal of the menu. */
const PLACING_TOOLS = new Set(['swap_meal', 'add_dish'])

export interface PlacedRecipe {
  id: string
  name: string
}

/** Recipes the turn's tools put in the menu (the last one of each id). */
export function placedRecipes(executed: readonly { name: string; result: SkillResult; isError: boolean }[]): PlacedRecipe[] {
  const out = new Map<string, PlacedRecipe>()
  for (const e of executed) {
    if (!PLACING_TOOLS.has(e.name) || e.isError || e.result.uiHint !== 'menu') continue
    const d = e.result.data as Record<string, any> | null
    if (!d || typeof d !== 'object') continue
    // add_dish: { recipeId, recipeName }; swap_meal: the saved menu and the slot it changed.
    if (typeof d.recipeId === 'string' && typeof d.recipeName === 'string') out.set(d.recipeId, { id: d.recipeId, name: d.recipeName })
    const c = d.change
    const slot = c && Array.isArray(d.days) ? d.days[c.dayIndex]?.[c.meal] : null
    for (const dish of slot?.dishes ?? []) {
      if (dish?.kind === 'recipe' && typeof dish.recipeId === 'string') out.set(dish.recipeId, { id: dish.recipeId, name: String(dish.recipeName ?? '') })
    }
  }
  return [...out.values()]
}

/**
 * An offer, not something the dish is: «si la prefieres sin sal», «puedo
 * hacerla sin sal». Read on the text with its accents: «Sí, va sin sal» is not «si».
 */
const OFFER_RE = /(?:^|[^\p{L}])(?:si|puedo|puedes|podemos|quieres|queréis|prefieres|preferís)(?![\p{L}])/u

/**
 * What the reply says a dish goes without: one entry per «sin X» / «ni X»
 * (after a «sin»), with X's first one or two words and the sentence it's in.
 * Questions and offers are left out.
 */
export function withoutMentions(text: string): { words: string[]; sentence: string }[] {
  const out: { words: string[]; sentence: string }[] = []
  for (const raw of text.split(/(?<=[.!?\n])\s*/)) {
    const sentence = normalizeText(raw)
    const firstSin = sentence.search(/\bsin\b/)
    if (firstSin < 0 || /[?¿]/.test(raw)) continue
    if (OFFER_RE.test(raw.toLowerCase().slice(0, raw.toLowerCase().search(/(?<![\p{L}])sin(?![\p{L}])/u)))) continue
    // The second word is only looked at, so «sin sal ni patata» also finds «ni patata».
    const re = /\b(sin|ni)\s+(?:nada de\s+|(?:el|la|los|las)\s+)?([a-zñ]+)(?=(?:\s+([a-zñ]+))?)/g
    for (let m = re.exec(sentence); m; m = re.exec(sentence)) {
      if (m.index < firstSin) continue
      out.push({ words: m[3] ? [m[2], m[3]] : [m[2]], sentence })
    }
  }
  return out
}

/** The recipe lines X means: same name, or a name that starts with X («sal» → «Sal», «Sal gruesa»; never «Salsa de soja»). */
export function linesWithout<T extends { name: string }>(lines: readonly T[], words: string[]): T[] {
  for (const n of [words.length, 1]) {
    const q = nameWords(words.slice(0, n).join(' '))
    if (q.length === 0) continue
    const hit = lines.filter((l) => {
      const w = nameWords(l.name)
      return q.length <= w.length && q.every((x, i) => w[i] === x)
    })
    if (hit.length > 0) return hit
  }
  return []
}

/** Which placed recipes a sentence is about: the only one, or those it names. */
function recipesOf(sentence: string, placed: readonly PlacedRecipe[]): PlacedRecipe[] {
  if (placed.length === 1) return [...placed]
  const said = new Set(nameWords(sentence))
  return placed.filter((r) => nameWords(r.name).some((w) => w.length >= 4 && said.has(w)))
}

export interface SaidWithoutDeps {
  lines(recipeId: string): Promise<{ name: string }[]>
  remove(recipeId: string, names: string[]): Promise<SkillResult>
}

function dbDeps(ctx: SkillContext): SaidWithoutDeps {
  return {
    lines: (recipeId) =>
      ctx.db
        .select({ name: ingredients.name })
        .from(recipeIngredients)
        .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
        .where(eq(recipeIngredients.recipeId, recipeId))
        .orderBy(asc(recipeIngredients.displayOrder)),
    remove: (recipeId, names) =>
      changeRecipeIngredients.handler({ recipeId, changes: names.map((ingredient) => ({ ingredient, remove: true })) }, ctx),
  }
}

function listEs(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`
}

/**
 * The reply, with what the menu's recipes now are: each «sin X» of a recipe
 * the turn put in the menu that still has X loses X, and a line says so.
 * Nothing placed, nothing said «sin», or nothing to take out: the reply as is.
 */
export async function keepSaidWithout(
  text: string,
  executed: readonly { name: string; result: SkillResult; isError: boolean }[],
  ctx: SkillContext,
  deps: SaidWithoutDeps = dbDeps(ctx),
): Promise<{ text: string; fixed: boolean }> {
  const placed = placedRecipes(executed)
  if (placed.length === 0 || !/\bsin\b/i.test(text)) return { text, fixed: false }
  const mentions = withoutMentions(text)
  if (mentions.length === 0) return { text, fixed: false }

  const notes: string[] = []
  for (const recipe of placed) {
    const about = mentions.filter((m) => recipesOf(m.sentence, placed).some((r) => r.id === recipe.id))
    if (about.length === 0) continue
    const lines = await deps.lines(recipe.id)
    const names = [...new Set(about.flatMap((m) => linesWithout(lines, m.words).map((l) => l.name)))]
    if (names.length === 0) continue
    const r = await deps.remove(recipe.id, names)
    const done = /^Hecho/.test(String(r.summary ?? ''))
    const what = listEs(names.map((n) => n.toLowerCase()))
    notes.push(
      done
        ? `Ojo: la receta de «${recipe.name}» llevaba ${what}; se lo he quitado en vuestra versión para que vaya como te digo.`
        : `Ojo: la receta de «${recipe.name}» lleva ${what} y no he podido quitárselo; al cocinarla, no lo pongas.`,
    )
  }
  if (notes.length === 0) return { text, fixed: false }
  return { text: `${text}\n\n${notes.join('\n')}`, fixed: true }
}
