/**
 * Restriction chips offered in onboarding and in the profile — one list so
 * the two screens can't drift ("sin lacteos" vs "sin lactosa", "marisco" vs
 * "mariscos"). Stored as-is in `users.restrictions`; the API compiles every
 * entry into allergen tags / ingredient rules (apps/api/src/services/
 * dietaryRestrictions.ts), and a test checks each preset maps to a real rule.
 * Users can still type free text ("cilantro", "picante").
 */
/**
 * PRO-1570 · How many «Alergias y dieta» one person can keep (the same cap as
 * `PUT /households/me/people/:id/restrictions`). A baby easily has nine or ten.
 */
export const MAX_RESTRICTIONS = 40

export const RESTRICTION_PRESETS = [
  'sin gluten',
  'sin lactosa',
  // PRO-312: allergy to milk protein (APLV) is not lactose intolerance —
  // no dairy at all, lactose-free products included.
  'leche (alergia)',
  'huevo',
  'frutos secos',
  'cacahuetes',
  'marisco',
  'pescado',
  'soja',
  'vegetariano',
  'vegano',
  // 2026-10-25: no pork or anything made from it, no blood, gelatine or lard
  // of unknown origin, no alcohol. A religion-based diet: special-category
  // data like the rest, stored only with the health consent.
  'halal',
  // PRO-144: skips recipes with wine, sherry, beer… (not health data per se).
  'sin alcohol',
] as const

export type RestrictionPreset = (typeof RESTRICTION_PRESETS)[number]

// ─── The sign-up's «¿Hay algo que no coméis?» (prueba de cero, 2026-12-11) ───

/**
 * «En casa somos…»: the household's diet, its own block above the allergies.
 * Stored as the same restriction strings. «Vegetarianos», «Veganos» and «Sin
 * alcohol» need no permission (Legal: they say what is eaten, never why);
 * «Halal» has its own (`RELIGION_CONSENT_*`).
 */
export const HOUSEHOLD_DIETS = [
  { value: 'vegetariano', label: 'Vegetarianos' },
  { value: 'vegano', label: 'Veganos' },
  { value: 'halal', label: 'Halal' },
  { value: 'sin alcohol', label: 'Sin alcohol' },
] as const

/** «Alergias e intolerancias»: health data, saved only after «Sí, doy mi permiso». */
export const ALLERGY_PRESETS = [
  { value: 'sin gluten', label: 'Gluten' },
  { value: 'sin lactosa', label: 'Lactosa' },
  { value: 'leche (alergia)', label: 'Leche' },
  { value: 'huevo', label: 'Huevo' },
  { value: 'frutos secos', label: 'Frutos secos' },
  { value: 'cacahuetes', label: 'Cacahuetes' },
  { value: 'marisco', label: 'Marisco' },
  { value: 'pescado', label: 'Pescado' },
  { value: 'soja', label: 'Soja' },
] as const

/** The diets stored without the health permission (Legal, 2026-12-11). */
export const NO_CONSENT_DIETS = ['vegetariano', 'vegano', 'sin alcohol'] as const

const fold = (t: string) => t.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** «vegetariano», «Vegana», «sin alcohol»: a diet that needs no permission. */
export function isNoConsentDiet(restriction: string): boolean {
  const t = fold(restriction)
  // PRO-1511: «vegan», «vegetarian», «alcohol free» in English too.
  return /^vegetarian([oa]s?|s)?$/.test(t) || /^vegan([oa]s?|s)?$/.test(t) || t === 'sin alcohol' || /^(no alcohol|alcohol[ -]free)$/.test(t)
}

const RELIGION_WORDS = /\b(halal|kosher|musulman\w*|religion|religios\w*|creencias?|muslims?|religious|islam\w*)\b/
const DIET_OF: Array<[RegExp, (typeof NO_CONSENT_DIETS)[number]]> = [
  [/^(somos |soy )?(dieta )?vegan[oa]s?$/, 'vegano'],
  [/^(somos |soy )?(dieta )?vegetarian[oa]s?$/, 'vegetariano'],
  [/^(sin|nada de|no comemos|no como) carne ni pescado$/, 'vegetariano'],
  [/^(sin |nada de |no bebemos |no tomamos )?alcohol$/, 'sin alcohol'],
  // PRO-1511: in English.
  [/^(we ?'?re |we are |i ?'?m |i am )?(a )?vegans?$/, 'vegano'],
  [/^(we ?'?re |we are |i ?'?m |i am )?(a )?vegetarians?$/, 'vegetariano'],
  [/^(no meat or fish|no meat and no fish)$/, 'vegetariano'],
  [/^(no alcohol|alcohol[ -]free|we don ?'?t drink( alcohol)?)$/, 'sin alcohol'],
]
/** Health words that are not a food: they go to the allergies line, never to the dislikes. */
const HEALTH_WORDS = /\b(alergi\w*|alergic\w*|intoleran\w*|celiac\w*|diabet\w*|embaraz\w*|medicacion|medicamento\w*|allerg\w*|coeliac\w*|pregnan\w*|medication)\b/
/** The 14 allergens of the label (Reg. 1169/2011, annex II) and their usual words. */
const ALLERGEN_PRESET: Array<[RegExp, string | null]> = [
  [/\b(gluten|trigo|wheat)\b/, 'sin gluten'],
  [/\b(lactosa|lactose)\b/, 'sin lactosa'],
  // PRO-1511: «milk», «dairy» are the milk allergy (PRO-312), not «sin lactosa».
  [/\b(leche|lacteos?|milk|dairy)\b/, 'leche (alergia)'],
  [/\b(huevos?|eggs?)\b/, 'huevo'],
  [/\b(frutos? secos?|nuez|nueces|almendras?|avellanas?|pistachos?|anacardos?|(tree )?nuts?|walnuts?|almonds?|hazelnuts?|pistachios?|cashews?|pecans?)\b/, 'frutos secos'],
  [/\b(cacahuetes?|mani|peanuts?)\b/, 'cacahuetes'],
  [/\b(mariscos?|gambas?|langostinos?|crustaceos?|moluscos?|mejillon(es)?|almejas?|calamar(es)?|pulpo|shellfish|seafood|prawns?|shrimps?|crustaceans?|molluscs?|mollusks?|mussels?|clams?|squid|octopus|lobsters?|crabs?)\b/, 'marisco'],
  [/\b(pescados?|fish)\b/, 'pescado'],
  // Not «soy» alone: Spanish «I am».
  [/\b(soja|soya|soybeans?)\b/, 'soja'],
  [/\b(apio|mostaza|sesamo|sulfitos?|altramuz|altramuces|celery|mustard|sesame|sulphites?|sulfites?|lupins?)\b/, null],
]

export type DislikeKind =
  | { kind: 'dislike' }
  /** A diet of «En casa somos…» (no permission): its chip is marked instead. */
  | { kind: 'diet'; diet: (typeof NO_CONSENT_DIETS)[number] }
  /** Halal, kosher, «por religión»…: the halal line, never a dislike. */
  | { kind: 'religion' }
  /** An allergen or a health word: «¿Es alergia o intolerancia?» first. `preset`: the chip it marks, if any. */
  | { kind: 'allergy'; preset: string | null }

/**
 * What was typed in «¿Y algo que no os guste nada?» (Legal, 2026-12-11): a
 * dislike is saved with no permission, but nothing of health may get in that
 * way. A diet marks its chip, a religious diet opens the halal line, and an
 * allergen or a health word asks «¿Es alergia o intolerancia?» before
 * anything is kept.
 */
export function dislikeKind(text: string): DislikeKind {
  const t = fold(text).replace(/[.!¡]+$/g, '').trim()
  if (!t) return { kind: 'dislike' }
  if (RELIGION_WORDS.test(t)) return { kind: 'religion' }
  for (const [re, diet] of DIET_OF) if (re.test(t)) return { kind: 'diet', diet }
  for (const [re, preset] of ALLERGEN_PRESET) if (re.test(t)) return { kind: 'allergy', preset }
  if (HEALTH_WORDS.test(t)) return { kind: 'allergy', preset: null }
  return { kind: 'dislike' }
}

/** Does storing this restriction need the health permission? Not a no-permission diet nor halal (its own). */
export function needsHealthConsent(restriction: string): boolean {
  return !isNoConsentDiet(restriction) && !RELIGION_WORDS.test(fold(restriction))
}

/** After a «nada»: someone who doesn't eat something after all. */
const BUT_SOMETHING =
  /\b(no (come|comen|comemos|como|toma|toman|tomamos|tomo|le gustan?|les gustan?|nos gustan?|me gustan?|puede|pueden|soporta|soportan)|tampoco|excepto|salvo|menos|pero|alergi\w*|intoleran\w*|celiac\w*)\b/

/**
 * «nada», «ninguna», «no tengo» — or «nada. como d todo, el crio tb», as a
 * test household wrote (2026-10-22) — say there is none: not a restriction.
 * «nada de cerdo» and «no como cerdo» are one. Neither is «nada d alergias.
 * la abuela no come higado ni ver y el peque las acelgas tampoco» (PRO-1263):
 * after the «nada», what someone doesn't eat. Shared by the allergies box
 * (web) and the API's reading of it (PRO-347, `restrictionReader`).
 */
export function saysNone(text: string): boolean {
  const t = text.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (/^nada d(e)?\b(?! (alergias?|intolerancias?|restricciones)\b)/.test(t)) return false
  const none = /^(nada|ningun[ao]?s?)\b( d(e)?)?( (alergias?|intolerancias?|restricciones)( ni (alergias?|intolerancias?))?)?/.exec(t)
  if (none) {
    // «nada, no tengo alergias» says it twice.
    const rest = t.slice(none[0].length).replace(/\bno (tengo|tenemos|hay)( ningun[ao]?)? (alergias?|intolerancias?)( ni (alergias?|intolerancias?))?/g, '')
    return !BUT_SOMETHING.test(rest)
  }
  return (
    /^no( tengo)?( ningun[ao]?)?( (alergias?|intolerancias?)( ni (alergias?|intolerancias?))?)?[.!]*$/.test(t) ||
    /^sin (alergias?|intolerancias?|restricciones)[.!]*$/.test(t)
  )
}

/**
 * Restrictions shown and saved by /profile (PRO-64): the union of the
 * account's (`users.restrictions`, written by onboarding) and the settings
 * blob's (`user_settings.template.preferences.restrictions`). Trimmed,
 * lowercased like the profile chips, deduped, first source first.
 */
export function unionRestrictions(
  ...lists: ReadonlyArray<readonly unknown[] | null | undefined>
): string[] {
  const out: string[] = []
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const raw of list) {
      if (typeof raw !== 'string') continue
      const r = raw.trim().toLowerCase()
      if (r && !out.includes(r)) out.push(r)
    }
  }
  return out
}
