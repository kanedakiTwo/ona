/**
 * PRO-1341 (D-1033, specs/recipes.md → «Bases»): «hazla o cómprala».
 *
 * A dish links a base (`recipe_bases`) and says how a household starts with
 * it: «la hago» (`make`) or «la compro» (`buy`), set by Cocina dish by dish
 * (no rule of minutes). The base says what to buy if you don't make it («Si
 * no la haces»: a catalogue product and what to look for on the label, never
 * a brand) or that it is only made at home («solo casera», the sofrito). The
 * household's choice is one per base, for all its dishes
 * (`household_buy_prefs`, key `base:<id>`), and wins over Cocina's.
 *
 * One serving of a base is 100 g or 100 ml (the proposal's convention): «4
 * raciones» of salsa de tomate are 400 g, and «la compro» buys 400 g of the
 * product.
 */

export const BASE_CHOICES = ['make', 'buy'] as const
export type BaseChoice = (typeof BASE_CHOICES)[number]

export function isBaseChoice(v: unknown): v is BaseChoice {
  return typeof v === 'string' && (BASE_CHOICES as readonly string[]).includes(v)
}

/** Grams (or ml) of one serving of a base. */
export const BASE_SERVING_AMOUNT = 100

/** Where a household's choice was made (`base_choice_set.props.from`). */
export const BASE_CHOICE_SOURCES = ['ficha', 'mimo'] as const
export type BaseChoiceSource = (typeof BASE_CHOICE_SOURCES)[number]

/** `household_buy_prefs.rule_key` of a household's choice for a base. */
export function baseChoicePrefKey(baseRecipeId: string): string {
  return `base:${baseRecipeId}`
}

/** The base's id in a `household_buy_prefs.rule_key`, or null when the key is another kind of choice. */
export function baseIdOfPrefKey(ruleKey: string): string | null {
  return ruleKey.startsWith('base:') ? ruleKey.slice(5) || null : null
}

/** What a base says about buying it. */
export interface BaseBuyability {
  /** «Solo casera» (the sofrito): never «la compro». */
  homeMadeOnly: boolean
  /** It has «Si no la haces» (a product to buy). */
  hasProduct: boolean
}

/** Pure: whether the base can be bought instead of made. */
export function canBuyBase(base: BaseBuyability): boolean {
  return !base.homeMadeOnly && base.hasProduct
}

/**
 * Pure: why a household can't choose `choice` for this base, or null when it
 * can. «La hago» always can; «la compro» needs a product and a base that is
 * not «solo casera».
 */
export function baseChoiceProblem(base: BaseBuyability, choice: unknown): 'eleccion' | 'solo_casera' | 'sin_producto' | null {
  if (!isBaseChoice(choice)) return 'eleccion'
  if (choice === 'make') return null
  if (base.homeMadeOnly) return 'solo_casera'
  if (!base.hasProduct) return 'sin_producto'
  return null
}

/**
 * Pure: how this household does this base in this dish — its own choice,
 * else what Cocina set on the link, else «la hago». A base that can't be
 * bought is always «la hago».
 */
export function effectiveBaseChoice(opts: {
  household?: string | null
  startsWith?: string | null
  base: BaseBuyability
}): BaseChoice {
  if (!canBuyBase(opts.base)) return 'make'
  if (isBaseChoice(opts.household)) return opts.household
  if (isBaseChoice(opts.startsWith)) return opts.startsWith
  return 'make'
}

/** Short slug of a base's name for usage props («Salsa de tomate» → `salsa-de-tomate`). */
export function baseSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '') || 'base'
}

/** «400 g», «1,3 kg», «750 ml», «1,5 l». */
export function formatBaseAmount(amount: number, unit: 'g' | 'ml'): string {
  const n = Math.round(amount)
  if (n >= 1000) {
    const big = Math.round(n / 100) / 10
    return `${String(big).replace('.', ',')} ${unit === 'g' ? 'kg' : 'l'}`
  }
  return `${n} ${unit}`
}
