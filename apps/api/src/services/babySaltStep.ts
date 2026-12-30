/**
 * PRO-1582 (Seguridad de la dieta, bebés; Marta y Jorge, 2026-12-30): with
 * Leo (10 months, «sin sal») at home, a catalogue recipe salted the tomato
 * in step 1 and the fillets in step 2 and never said to set his ración
 * aside. Mimo's own recipes already carry «Aparta la ración del bebé» right
 * before the salt (PRO-174); the recipes the household opens from the menu
 * or the catalogue now carry it too, when the recipe is read for them.
 *
 * The step is added to what the API sends (`forHousehold: true`), never to
 * the recipe saved: «Editar receta» leaves it out, so it isn't stored.
 */
import type { RecipeStep } from '@ona/shared'
import { normalizeText, restrictionKey, SALT_KEYS } from './dietaryRestrictions.js'

/** A step that salts: «ponle sal», «salpimienta», «sazona», «rectifica de sal». Not «salsa», «saltea», «salmón». */
const SALTS = /(^|[^a-z0-9])(sal|sala|salar|salamos|salad[oa]s?|salpiment\w*|salpimient\w*|sazon\w*)(?![a-z0-9])/
/** «sin sal» / «sin nada de sal» doesn't salt. */
const WITHOUT_SALT = /(^|[^a-z0-9])sin (nada de )?sal(?![a-z0-9])/g
/** The recipe already sets the baby's ración aside (Mimo's recipes, PRO-174). */
const SETS_ASIDE = /(^|[^a-z0-9])apart\w* (la|su|sus|las) racion/

/** Pure: does this step add salt? */
export function stepSalts(text: string): boolean {
  return SALTS.test(normalizeText(text).replace(WITHOUT_SALT, ' '))
}

/** Pure: is this restriction «sin sal» (or «poca sal», «sin sodio»…)? */
export function isSaltRestriction(entry: string): boolean {
  return SALT_KEYS.has(restrictionKey(entry))
}

interface FichaLike {
  persons: ReadonlyArray<{ id: string; alias: string; ageBand: string }>
  facts: ReadonlyArray<{ subjectPersonId: string | null; type: string; value: unknown }>
}

/**
 * Pure: the babies (aged 0 to 2) whose ración goes without salt — every
 * baby when the household is «sin sal», else the ones whose own
 * restrictions say it.
 */
export function babiesWithoutSalt(ficha: FichaLike | null | undefined, householdRestrictions: readonly string[]): string[] {
  const babies = (ficha?.persons ?? []).filter((p) => p.ageBand === '0-2')
  if (babies.length === 0) return []
  if (householdRestrictions.some(isSaltRestriction)) return babies.map((b) => b.alias)
  const noSalt = new Set(
    (ficha?.facts ?? [])
      .filter((f) => f.type === 'restrictions' && f.subjectPersonId && Array.isArray(f.value) && f.value.some((r) => typeof r === 'string' && isSaltRestriction(r)))
      .map((f) => f.subjectPersonId as string),
  )
  return babies.filter((b) => noSalt.has(b.id)).map((b) => b.alias)
}

/** Pure: «Leo», «Leo y Sara», «del bebé» without a name. */
function whose(aliases: readonly string[]): string {
  const names = aliases.map((a) => a.trim()).filter(Boolean)
  if (names.length === 0) return 'del bebé'
  if (names.length === 1) return `de ${names[0]}`
  return `de ${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
}

/** Pure: the step's text («Aparta la ración de Leo antes de echar la sal…»). */
export function babySaltStepText(aliases: readonly string[]): string {
  return `Aparta la ración ${whose(aliases)} antes de echar la sal: la sal, solo para el resto.`
}

/**
 * Pure: the steps with «Aparta la ración…» as its own step right before the
 * first one that salts, and the rest renumbered. As they were when there's
 * no baby without salt, nothing salts, or the recipe already sets it aside.
 */
export function withBabySaltStep<T extends RecipeStep>(steps: readonly T[], babies: readonly string[]): Array<T | RecipeStep> {
  if (babies.length === 0) return [...steps]
  const at = steps.findIndex((s) => stepSalts(s.text))
  if (at < 0) return [...steps]
  if (steps.slice(0, at + 1).some((s) => SETS_ASIDE.test(normalizeText(s.text)))) return [...steps]
  const aside: RecipeStep = { index: at, text: babySaltStepText(babies), ingredientRefs: [], forHousehold: true }
  return [...steps.slice(0, at), aside, ...steps.slice(at).map((s, i) => ({ ...s, index: at + 1 + i }))]
}
