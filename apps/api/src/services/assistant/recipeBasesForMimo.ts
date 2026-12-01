/**
 * PRO-1343 (D-1033, propuesta de bases, punto 4): Mimo lee las bases del plato.
 *
 * get_recipe_details reads, with the dish, the bases it links (PRO-1341):
 * how this household does each one («la hago» / «la compro», its own choice
 * or Cocina's start), the grams for the dish, the base's numbered steps («¿cómo
 * hago la salsa?») and «Si no la haces»: the product and what to look for on
 * its label («¿qué salsa de tomate compro?»), never a brand until Legal says
 * so (LEG-511). Reading a base itself, its «Si no la haces» and the batch.
 *
 * Raw egg: a homemade mayonnaise or alioli goes with pasteurised egg, or
 * bought, for a baby or a pregnancy. A person aged 0-2 in the ficha makes it
 * the rule for the household; Mimoia doesn't keep pregnancy (D-1009), so the
 * line «Para embarazo o bebés: …» goes for everyone, as in the recipes'
 * steps (undercookedRecipes.ts).
 *
 * Changing the choice from Mimo is out of this version: Mimo says where it's
 * changed (the dish's ficha, «La hago» / «La compro»).
 */
import { asc, inArray } from 'drizzle-orm'
import { formatBaseAmount, type RecipeBaseInfo, type RecipeBaseUse } from '@ona/shared'
import { recipes, recipeSteps } from '../../db/schema.js'
import { loadRecipeBaseUses } from '../recipeBases.js'
import { SAFETY_PREFIX } from '../undercookedRecipes.js'
import { untrustedText } from './skills.js'

/** A base of the dish as Mimo reads it: the ficha's line plus its steps. */
export interface MimoRecipeBase extends RecipeBaseUse {
  steps: string[]
  freezable: boolean | null
}

const RAW_EGG_BASE = /\b(mayonesa|alioli|allioli|ali ?oli)\b/i

/** Pure: a base made with raw egg (mayonnaise, alioli), by its name. */
export function isRawEggBase(name: string): boolean {
  return RAW_EGG_BASE.test(name.normalize('NFD').replace(/\p{M}/gu, ''))
}

/** Pure: the raw-egg line for a mayonnaise or alioli. */
export function rawEggLine(name: string, babyAtHome: boolean): string {
  const base = untrustedText(name, 60).toLowerCase()
  return babyAtHome
    ? `En este hogar hay un bebé (0-2 años en la ficha): la ${base} casera, solo con huevo pasteurizado (de brik), o comprada (la de bote es pasteurizada). Nunca con huevo crudo.`
    : `${SAFETY_PREFIX} la ${base} casera, con huevo pasteurizado (de brik), o comprada (la de bote es pasteurizada). Si hablan de embarazo o de un bebé, díselo.`
}

const NO_BRANDS = 'Si pregunta qué comprar: da estos criterios de la etiqueta y nunca una marca (ni de ejemplo).'
const WHERE_TO_CHANGE = 'La elección «la hago» / «la compro» se cambia en la ficha del plato, en la línea de la base (botones «La hago» y «La compro»), y vale para todos sus platos. Tú no puedes cambiarla: si la quiere cambiar, dile dónde.'

function boughtLine(bought: { name: string; label: string | null } | null | undefined): string | null {
  if (!bought) return null
  const label = bought.label?.trim() ? `; en la etiqueta, mirar: ${untrustedText(bought.label, 200)}` : ''
  return `Si no la hace: ${untrustedText(bought.name, 60)}${label}. ${NO_BRANDS}`
}

function stepsLine(steps: readonly string[]): string {
  if (steps.length === 0) return 'Pasos de la base: no tiene pasos guardados.'
  const text = steps.map((t, i) => `${i + 1}. ${untrustedText(t, 300)}`).join('\n')
  return `Pasos de la base:\n${text.length > 1500 ? `${text.slice(0, 1490)}…` : text}`
}

/**
 * Pure: what get_recipe_details adds for the dish's bases. `ratio` scales the
 * grams to the menu's servings, like the ingredients.
 */
export function recipeBasesSummary(bases: readonly MimoRecipeBase[], opts: { babyAtHome: boolean; ratio?: number }): string {
  if (bases.length === 0) return ''
  const ratio = opts.ratio && opts.ratio > 0 ? opts.ratio : 1
  const lines = ['Bases del plato (recetas aparte, enlazadas al plato; cada una como la hace este hogar):']
  for (const b of bases) {
    const amount = b.amount != null ? ` · ${formatBaseAmount(b.amount * ratio, b.unit ?? 'g')}` : ''
    const who = b.chosen ? 'lo eligió el hogar' : 'empieza así, lo puso Cocina; el hogar lo puede cambiar'
    const how = b.homeMadeOnly
      ? 'solo casera (no se compra hecha)'
      : b.choice === 'buy'
        ? `la compra hecha (${who})`
        : `la hace en casa${b.makeMinutes ? `, +${b.makeMinutes} min de trabajo` : ''}${b.canBuy ? ` (${who})` : ''}`
    lines.push(`- ${untrustedText(b.name, 80)}${amount}: ${how}.`)
    const buy = b.homeMadeOnly ? null : boughtLine(b.bought)
    if (buy) lines.push(`  ${buy}`)
    lines.push(`  ${stepsLine(b.steps).replace(/\n/g, '\n  ')}`)
    if (b.freezable) lines.push('  Si la hace: haz el doble y congela en tarros de 400 g.')
    if (isRawEggBase(b.name)) lines.push(`  ${rawEggLine(b.name, opts.babyAtHome)}`)
  }
  if (bases.some((b) => b.canBuy)) lines.push(WHERE_TO_CHANGE)
  return lines.join('\n')
}

/** Pure: what get_recipe_details adds when the recipe read is a base. */
export function baseOwnSummary(name: string, info: RecipeBaseInfo, opts: { freezable: boolean | null; babyAtHome: boolean }): string {
  const uses = info.usedBy.length === 1 ? 'la usa 1 plato' : `la usan ${info.usedBy.length} platos`
  const lines = [`Es una base: ${uses}. Una tanda da ${formatBaseAmount(info.batchAmount, info.unit)} (${info.batchServings} raciones de 100 ${info.unit}).`]
  if (opts.freezable) lines.push('Haz el doble y congela en tarros de 400 g.')
  if (info.homeMadeOnly) lines.push('Solo casera: no se compra hecha.')
  else {
    const buy = boughtLine(info.bought)
    if (buy) lines.push(buy)
  }
  if (isRawEggBase(name)) lines.push(rawEggLine(name, opts.babyAtHome))
  return lines.join('\n')
}

/** The dish's bases for Mimo: the household's choice (as the ficha) and each base's steps. */
export async function loadRecipeBasesForMimo(
  recipeId: string,
  viewer: { userId: string; householdId: string | null },
  db: any,
): Promise<MimoRecipeBase[]> {
  const uses = await loadRecipeBaseUses(recipeId, viewer, db)
  if (uses.length === 0) return []
  const ids = uses.map((u) => u.id)
  const stepRows: Array<{ recipeId: string; text: string | null }> = await db
    .select({ recipeId: recipeSteps.recipeId, text: recipeSteps.text })
    .from(recipeSteps)
    .where(inArray(recipeSteps.recipeId, ids))
    .orderBy(asc(recipeSteps.index))
  const freezeRows: Array<{ id: string; freezable: boolean | null }> = await db
    .select({ id: recipes.id, freezable: recipes.freezable })
    .from(recipes)
    .where(inArray(recipes.id, ids))
  return uses.map((u) => ({
    ...u,
    steps: stepRows.filter((s) => s.recipeId === u.id).map((s) => String(s.text ?? '').trim()).filter(Boolean),
    freezable: freezeRows.find((r) => r.id === u.id)?.freezable ?? null,
  }))
}
