/**
 * Which of the user's allergies / diets (not dislikes) a recipe breaks: its
 * stored `allergens`, its ingredients and what its steps name unlisted. The
 * menu tools never put a recipe that breaks one without the user's
 * confirmation (`confirmRestriction`): swap_meal and add_dish, with a recipe
 * that exists or one they create (PRO-1476).
 */
import { eq } from 'drizzle-orm'
import { ingredients, recipeIngredients, recipes, recipeSteps } from '../../db/schema.js'
import { compileRestrictions, violatesRestrictions, type RestrictableRecipe } from '../dietaryRestrictions.js'
import { unlistedDietMentions } from '../stepDietMentions.js'
import { loadUserRestrictions } from '../withWhatIHave.js'
import type { SkillContext } from './types.js'

/** `restrictions`, if the caller already loaded them (swap_meal, PRO-1523). */
export async function restrictionConflicts(ctx: SkillContext, recipeId: string, loaded?: readonly string[]): Promise<string[]> {
  const restrictions = loaded ?? (await loadUserRestrictions(ctx.userId, ctx.db)).restrictions
  if (restrictions.length === 0) return []
  const [row] = await ctx.db
    .select({ name: recipes.name, allergens: recipes.allergens })
    .from(recipes)
    .where(eq(recipes.id, recipeId))
    .limit(1)
  const ings = await ctx.db
    .select({ ingredientName: ingredients.name, allergenTags: ingredients.allergenTags, containsTags: ingredients.containsTags })
    .from(recipeIngredients)
    .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
    .where(eq(recipeIngredients.recipeId, recipeId))
  // PRO-346: what the steps name and the ingredients don't counts too.
  const steps = await ctx.db
    .select({ index: recipeSteps.index, text: recipeSteps.text })
    .from(recipeSteps)
    .where(eq(recipeSteps.recipeId, recipeId))
  const stepTexts = [...(steps ?? [])].sort((a: any, b: any) => a.index - b.index).map((s: any) => s.text ?? '')
  const ingredientRows = (ings ?? []) as RestrictableRecipe['ingredients']
  // A recipe id that isn't there has no allergens, ingredients or steps: no conflicts.
  const recipe: RestrictableRecipe = {
    allergens: row?.allergens ?? [],
    ingredients: ingredientRows,
    stepMentions: unlistedDietMentions(stepTexts, ingredientRows.map((i) => i.ingredientName), row?.name),
  }
  return restrictions.filter((r) => violatesRestrictions(recipe, compileRestrictions([r])))
}
