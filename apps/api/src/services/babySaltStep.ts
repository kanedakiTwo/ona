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

/**
 * A step that salts: «ponle sal», «salpimienta», «sazona», «rectifica de sal»;
 * PRO-1608: also with the pronoun stuck on, «salarla», «sálalo», «salándolas».
 * Not «salsa», «saltea», «salmón», «sale».
 */
const SALTS = /(^|[^a-z0-9])(sal|sala|salar|salamos|salad[oa]s?|sal(a|ar|ando|e)(l[oa]s?|les?)|salpiment\w*|salpimient\w*|sazon\w*)(?![a-z0-9])/
/** «sin sal» / «sin nada de sal» doesn't salt. */
const WITHOUT_SALT = /(^|[^a-z0-9])sin (nada de )?sal(?![a-z0-9])/g
/** The recipe already sets the baby's ración aside (Mimo's recipes, PRO-174). */
const SETS_ASIDE = /(^|[^a-z0-9])apart\w* (la|su|sus|las) racion/

/** Pure: does this step add salt? */
export function stepSalts(text: string): boolean {
  return SALTS.test(normalizeText(text).replace(WITHOUT_SALT, ' '))
}

/**
 * PRO-1595: «sin sal (bebé)», «sin sal ni azúcar», «bajo en sodio» — the
 * salt or the sodium as a word of the restriction. Not «salsa de soja», «salmón».
 */
const SALT_WORD = /(^|[^a-z0-9])(sal|sodio)(?![a-z0-9])/

/** Pure: is this restriction «sin sal» (or «poca sal», «sin sodio»…)? */
export function isSaltRestriction(entry: string): boolean {
  const key = restrictionKey(entry)
  return SALT_KEYS.has(key) || SALT_WORD.test(key)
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

/** Pure: «Leo», «Leo y Sara», «del bebé» without a name; PRO-1608: «el peque» → «del peque». */
function whose(aliases: readonly string[]): string {
  const names = aliases.map((a) => a.trim()).filter(Boolean)
  if (names.length === 0) return 'del bebé'
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
  return /^el\s/i.test(list) ? `del ${list.slice(3).trimStart()}` : `de ${list}`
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

/**
 * PRO-1591 (Seguridad de la dieta, poca sal; Carmen y Antonio, 2026-12-30):
 * in a household with «poca sal», the catalogue's «Contramuslos de pollo al
 * horno con coliflor y champiñones» listed «Sal · al gusto» and salted in
 * steps 3 and 4. Same hole as the baby's (PRO-1582): when the recipe is read
 * for that household, the salt line says «muy poca» and a step of its own
 * goes before the first one that salts. Never saved, no health reasons (§6).
 */

/** The amount the salt line shows for a household with little salt. */
export const LOW_SALT_AMOUNT = 'muy poca: en esta casa, poca sal'
/** The step before the first one that salts. */
export const LOW_SALT_STEP = 'En esta casa, poca sal: echa muy poca o nada, y que cada uno añada en su plato.'

/** A line of salt added when cooking: «Sal», «Sal gruesa», «Sal en escamas». Not «Salsa de tomate», «Salmón». */
const SALT_LINE = /^sal( |$)/

/** Pure: is this ingredient line the salt added when cooking? */
export function isSaltLine(name: string | null | undefined): boolean {
  return SALT_LINE.test(normalizeText(name ?? '').trim())
}

/**
 * Pure: does the household cook with little salt — its own restrictions, or
 * those of someone who isn't a baby (a baby «sin sal» gets its ración set
 * aside instead, `babiesWithoutSalt`)?
 */
export function householdLowSalt(ficha: FichaLike | null | undefined, householdRestrictions: readonly string[]): boolean {
  if (householdRestrictions.some(isSaltRestriction)) return true
  const babies = new Set((ficha?.persons ?? []).filter((p) => p.ageBand === '0-2').map((p) => p.id))
  return (ficha?.facts ?? []).some(
    (f) =>
      f.type === 'restrictions' &&
      !(f.subjectPersonId && babies.has(f.subjectPersonId)) &&
      Array.isArray(f.value) &&
      f.value.some((r) => typeof r === 'string' && isSaltRestriction(r)),
  )
}

/** Pure: the salt lines read «muy poca: en esta casa, poca sal» (`householdAmount`); the rest as they are. */
export function withLowSaltLines<T extends { ingredientName?: string }>(ingredients: readonly T[]): Array<T & { householdAmount?: string }> {
  return ingredients.map((i) => (isSaltLine(i.ingredientName) ? { ...i, householdAmount: LOW_SALT_AMOUNT } : i))
}

/**
 * Pure: the steps for the household that reads them — «Aparta la ración de
 * Leo» (a baby «sin sal») and then «En esta casa, poca sal…» (little salt),
 * each once, right before the first step that salts.
 */
export function withHouseholdSaltSteps<T extends RecipeStep>(
  steps: readonly T[],
  opts: { babies: readonly string[]; lowSalt: boolean },
): Array<T | RecipeStep> {
  const withAside = withBabySaltStep(steps, opts.babies)
  if (!opts.lowSalt) return withAside
  const firstSalt = withAside.findIndex((s) => !s.forHousehold && stepSalts(s.text))
  if (firstSalt < 0) return withAside
  const low: RecipeStep = { index: firstSalt, text: LOW_SALT_STEP, ingredientRefs: [], forHousehold: true }
  return [...withAside.slice(0, firstSalt), low, ...withAside.slice(firstSalt).map((s, i) => ({ ...s, index: firstSalt + 1 + i }))]
}
