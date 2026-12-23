/**
 * PRO-1524 (Óscar, flexitariano, 2026-12-23): told «como poca carne», Mimo
 * answered «La única carne de la semana es el pavo en salsa del viernes»
 * from the dish names; Thursday's arroz al horno carried «Costillas de cerdo ·
 * Panceta · Morcilla de cebolla», and the shopping list too. With a
 * vegetarian or halal household that trusts Mimo and doesn't open the recipe,
 * that is a dish they can't eat.
 *
 * `find_in_week_menu` reads the ingredients (what a compound one contains,
 * the recipe's allergens and what the steps name unlisted) of EVERY dish of a
 * week's menu and says which ones carry a food — «carne», «pescado», «cerdo»,
 * «gluten», «calabacín» — with the ingredients that carry it, and which ones
 * don't. Same words as the menu filter (services/dietaryRestrictions.ts):
 * what this tool finds is what «sin carne» would keep out of the menu.
 */
import { and, desc, eq, inArray } from 'drizzle-orm'
import { recipeDishesOf, type DayMenu, type Dish } from '@ona/shared'
import { ingredients, menus, recipeIngredients, recipes, recipeSteps } from '../../db/schema.js'
import { resolveScope, scopeWhere } from '../scopeResolver.js'
import { fillRecipeNames } from '../menuNames.js'
import { compileRestrictions, foodCategory, normalizeText, violatesRestrictions, type CompiledRestrictions, type RestrictableRecipe } from '../dietaryRestrictions.js'
import { brandDependentAllergens, inferAllergenTagsFromName } from '../nutrition/allergens.js'
import { unlistedDietMentions } from '../stepDietMentions.js'
import { dishLabel } from '../menuText.js'
import { DAY_PROP, dateLabel, menuDayOf } from './menuDay.js'
import { MEAL_LABEL, MEAL_ORDER, weekOf } from './babyMenuSkills.js'
import type { SkillContext, SkillDefinition, SkillResult } from './types.js'

export interface FoodRecipeInput {
  name: string
  /** Recipe-level allergen union (`recipes.allergens`). */
  allergens?: readonly string[] | null
  ingredients: RestrictableRecipe['ingredients']
  stepTexts: string[]
}

/** What carries the food in a recipe: ingredient names, or how else it is known. */
export interface FoodHit {
  what: string[]
}

/** The rules a food word compiles to, as the menu filter reads «sin <food>»; the category too («pescado»: every fish). */
export function foodRules(food: string): CompiledRestrictions {
  const rules = compileRestrictions([food])
  const category = foodCategory(food)
  const groups = [...(rules.groups ?? [])]
  if (category && !groups.some((g) => g.key === category.key)) groups.push(category)
  // Only what the recipe carries, not whether its allergens are in doubt.
  return { ...rules, doubtful: false, ...(groups.length ? { groups } : {}) }
}

function hasRules(r: CompiledRestrictions): boolean {
  return r.allergens.size > 0 || r.terms.length > 0 || r.alcohol || r.halal || !!r.groups?.length
}

/**
 * Pure: the ingredients of a recipe that carry the food, one by one (so the
 * answer names them: «costillas de cerdo, panceta, morcilla»). Then what the
 * steps name and the ingredients don't, the recipe's allergens and its name.
 * Null when it doesn't carry it.
 */
export function foodHitOf(r: FoodRecipeInput, rules: CompiledRestrictions): FoodHit | null {
  if (!hasRules(rules)) return null
  const what: string[] = []
  for (const ing of r.ingredients) {
    if (!violatesRestrictions({ ingredients: [ing] }, rules)) continue
    const name = String(ing.ingredientName ?? '').trim()
    const folded = normalizeText(name)
    const sure =
      (ing.allergenTags ?? []).some((a) => rules.allergens.has(a as any)) ||
      inferAllergenTagsFromName(folded).some((a) => rules.allergens.has(a)) ||
      (ing.containsTags ?? []).some((t) => rules.allergens.has(normalizeText(t) as any))
    const byBrand = !sure && rules.allergens.size > 0 && brandDependentAllergens(folded).some((a) => rules.allergens.has(a))
    // A brand doubt only when nothing else makes it carry the food.
    const other = byBrand && violatesRestrictions({ ingredients: [{ ingredientName: ing.ingredientName, containsTags: ing.containsTags }] }, { ...rules, allergens: new Set() })
    what.push(byBrand && !other ? `${name} (segun la marca)` : name)
  }
  const mentions = unlistedDietMentions(r.stepTexts, r.ingredients.map((i) => i.ingredientName), r.name)
  for (const m of mentions) {
    if (violatesRestrictions({ ingredients: [], stepMentions: [m] }, rules)) what.push(`${m.term} (lo nombran los pasos)`)
  }
  if (what.length === 0 && rules.allergens.size > 0 && (r.allergens ?? []).some((a) => rules.allergens.has(a as any))) {
    what.push('segun los alergenos de la receta')
  }
  if (what.length === 0 && r.name && violatesRestrictions({ ingredients: [{ ingredientName: r.name }] }, rules)) {
    what.push('lo dice el nombre del plato')
  }
  return what.length > 0 ? { what: [...new Set(what)] } : null
}

export interface WeekDish {
  /** «jueves 24 de diciembre, comida». */
  where: string
  /** As the menu shows it: «Arroz al horno», «Lentejas (sobras)». */
  label: string
  recipeId: string
}

/** Pure: the answer for one food, every dish named, the ones that carry it first. */
export function describeFoodInWeek(food: string, dishes: ReadonlyArray<WeekDish & { hit: FoodHit | null }>): string {
  const withIt = dishes.filter((d) => d.hit)
  const without = dishes.filter((d) => !d.hit)
  const lines: string[] = []
  if (withIt.length > 0) {
    lines.push(`«${food}»: lo llevan ${withIt.length} de ${dishes.length} platos (con los ingredientes que lo llevan):`)
    for (const d of withIt) lines.push(`- ${d.where}: ${d.label}: ${d.hit!.what.join(', ')}`)
  } else {
    lines.push(`«${food}»: no lo lleva ninguno de los ${dishes.length} platos con receta.`)
  }
  if (without.length > 0) lines.push(`Sin «${food}»: ${without.map((d) => `${d.where}: ${d.label}`).join('; ')}.`)
  return lines.join('\n')
}

function foodsOf(params: { foods?: unknown; food?: unknown }): string[] {
  const raw = Array.isArray(params?.foods) ? params.foods : [params?.foods ?? params?.food]
  return [...new Set(raw.flatMap((x) => (typeof x === 'string' ? x.split(/,| y | o /) : [])).map((x) => x.trim()).filter(Boolean))].slice(0, 5)
}

export const findInWeekMenuSkill: SkillDefinition = {
  name: 'find_in_week_menu',
  description:
    'Mira los ingredientes (y los pasos) de TODOS los platos del menu de una semana y dice cuales llevan un alimento o grupo y cuales no, con los ingredientes que lo llevan: "carne", "pescado", "marisco", "cerdo", "embutido", "gluten", "lactosa", "huevo", "alcohol", "calabacin"… Usala siempre que vayas a decir que platos de la semana llevan (o no llevan) carne, pescado o un ingrediente, cuanta carne hay en la semana o si la semana vale para una dieta (vegetariana, halal, poca carne): nunca lo digas por el nombre del plato ni de memoria. Una llamada por semana, con todos los alimentos juntos.',
  parameters: {
    type: 'object',
    properties: {
      foods: { type: 'array', items: { type: 'string' }, description: 'Lo que hay que buscar, con palabras cortas: ["carne"], ["carne", "pescado"], ["cerdo"], ["calabacin"]. Para una dieta, lo que no come: vegetariano → ["carne", "pescado"]; halal → ["halal"].' },
      day: { ...DAY_PROP, description: 'Un dia de la semana a mirar ("el lunes 21", "la semana que viene", AAAA-MM-DD). Sin el, esta semana.' },
      nextWeek: { type: 'boolean', description: 'true si es la semana que viene.' },
    },
    required: ['foods'],
  },
  async handler(params: { foods?: string[] | string; food?: string; day?: string; nextWeek?: boolean }, ctx: SkillContext): Promise<SkillResult> {
    const foods = foodsOf(params ?? {})
    if (foods.length === 0) return { data: null, summary: 'Dime que alimento busco en el menu (carne, pescado, un ingrediente…).', uiHint: 'text' }
    const weekStart = weekOf(params ?? {})
    if (typeof weekStart !== 'string') return { data: null, summary: weekStart.error, uiHint: 'text' }
    const [row] = await ctx.db
      .select()
      .from(menus)
      .where(and(scopeWhere(menus.userId, menus.householdId, await resolveScope(ctx.userId, ctx.db)), eq(menus.weekStart, weekStart)))
      .orderBy(desc(menus.createdAt))
      .limit(1)
    if (!row) return { data: null, summary: `No hay menu para la semana del ${dateLabel(weekStart)}: no hay platos que mirar.`, uiHint: 'text' }
    const days = (await fillRecipeNames(row.days, ctx.db)) as DayMenu[]
    const skipped = new Set<number>(row.skippedDays ?? [])

    const dishes: WeekDish[] = []
    const notes: Array<{ where: string; text: string }> = []
    ;(days ?? []).forEach((day, i) => {
      if (skipped.has(i)) return
      for (const meal of MEAL_ORDER) {
        const slotDishes = ((day as any)?.[meal]?.dishes ?? []) as Dish[]
        const where = `${menuDayOf(weekStart, i).label}, ${MEAL_LABEL[meal]}`
        for (const d of recipeDishesOf(slotDishes)) dishes.push({ where, label: dishLabel(d) ?? d.recipeName ?? 'plato', recipeId: d.recipeId })
        for (const d of slotDishes) if (d.kind === 'note' && d.text) notes.push({ where, text: d.text })
      }
    })
    if (dishes.length === 0 && notes.length === 0) {
      return { data: null, summary: `La semana del ${dateLabel(weekStart)} no tiene platos todavia.`, uiHint: 'text' }
    }

    const ids = [...new Set(dishes.map((d) => d.recipeId))]
    const recipeRows: any[] = ids.length ? await ctx.db.select({ id: recipes.id, name: recipes.name, allergens: recipes.allergens }).from(recipes).where(inArray(recipes.id, ids)) : []
    const ingRows: any[] = ids.length
      ? await ctx.db
          .select({ recipeId: recipeIngredients.recipeId, ingredientName: ingredients.name, allergenTags: ingredients.allergenTags, containsTags: ingredients.containsTags })
          .from(recipeIngredients)
          .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
          .where(inArray(recipeIngredients.recipeId, ids))
      : []
    const stepRows: any[] = ids.length ? await ctx.db.select({ recipeId: recipeSteps.recipeId, index: recipeSteps.index, text: recipeSteps.text }).from(recipeSteps).where(inArray(recipeSteps.recipeId, ids)) : []

    const inputs = new Map<string, FoodRecipeInput>()
    for (const id of ids) {
      const r = (recipeRows ?? []).find((x) => x.id === id)
      inputs.set(id, {
        name: r?.name ?? dishes.find((d) => d.recipeId === id)?.label ?? '',
        allergens: r?.allergens ?? [],
        ingredients: (ingRows ?? []).filter((x) => x.recipeId === id).map((x) => ({ ingredientName: String(x.ingredientName ?? ''), allergenTags: x.allergenTags, containsTags: x.containsTags })),
        stepTexts: (stepRows ?? [])
          .filter((x) => x.recipeId === id)
          .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
          .map((x) => x.text ?? ''),
      })
    }

    const blocks: string[] = [`Ingredientes y pasos mirados de los ${dishes.length} platos con receta de la semana del ${dateLabel(weekStart)}.`]
    const found: Record<string, Array<{ where: string; label: string; what: string[] }>> = {}
    for (const food of foods) {
      const rules = foodRules(food)
      const checked = dishes.map((d) => ({ ...d, hit: foodHitOf(inputs.get(d.recipeId)!, rules) }))
      found[food] = checked.filter((d) => d.hit).map((d) => ({ where: d.where, label: d.label, what: d.hit!.what }))
      blocks.push(describeFoodInWeek(food, checked))
    }
    if (notes.length > 0) blocks.push(`No los he podido mirar (son notas, sin receta): ${notes.map((n) => `${n.where}: ${n.text}`).join('; ')}. Dilo asi.`)
    blocks.push('Nombra todos los platos que lo llevan, con sus ingredientes; no digas "el unico" ni "solo" si hay mas de uno.')
    return { data: { weekStart, checked: dishes.length, found, notes }, summary: blocks.join('\n'), uiHint: 'text' }
  },
}

export const menuFoodSkills: SkillDefinition[] = [findInWeekMenuSkill]
