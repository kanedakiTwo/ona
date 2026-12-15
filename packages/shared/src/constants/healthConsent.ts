/**
 * Explicit consent for health data (RGPD art. 9.2.a, PRO-21). Allergies,
 * intolerances, restrictions and the physical profile are special-category
 * data: Mimoia only stores them after the user ticks a separate, unticked
 * box. Withdrawing the consent deletes them. A religion-based diet (halal,
 * 2026-10-25) is special-category data too (art. 9.1) and goes with them:
 * v2 of the text names it. v3 (PRO-1305, Legal E-103 §2.1) says that the
 * allergies told to Mimo in the chat are noted down with it, without asking
 * again; whoever has v1 or v2 has that permission too (same purpose).
 */

/** Bump when the consent text changes; stored with every consent. */
export const HEALTH_CONSENT_VERSION = 'salud-v3-2026-11'

const HEALTH_CONSENT_TEXT_V2 =
  'Consiento que Mimoia trate mis datos de salud (alergias, intolerancias, restricciones, edad, sexo, peso, altura y nivel de actividad) y, si la indico, mi dieta por motivos religiosos (como halal), para adaptar mis menús y avisos. Puedo retirarlo cuando quiera desde mi perfil; si lo retiro, se borran esos datos. Más información en la política de privacidad.'

export const HEALTH_CONSENT_TEXT = HEALTH_CONSENT_TEXT_V2.replace(
  ' Puedo retirarlo cuando quiera desde mi perfil;',
  ' También las alergias, intolerancias y cosas que no podemos comer que le cuente a Mimo en el chat, ya sea en la web o por WhatsApp, mías o, si soy su madre, padre o tutor, de los menores que viven en mi casa: Mimo las anota en la ficha de mi casa sin preguntarme de nuevo y me avisa cada vez. Puedo retirarlo cuando quiera desde mi perfil o pidiéndoselo a Mimo;',
)

/**
 * v1 of the text didn't name a diet for religious reasons. Whoever consented
 * under it is asked for the current text the moment they mark one, and until
 * then it isn't saved; their v1 still stands for the rest (Legal, E-19,
 * 2026-10-25).
 */
const VERSIONS_WITHOUT_RELIGION = new Set(['salud-v1-2026-10', 'salud-v4-2026-12'])

export function consentCoversReligiousDiet(version: string | null | undefined): boolean {
  return !!version && !VERSIONS_WITHOUT_RELIGION.has(version)
}

// ─── The sign-up's short lines (Legal, 2026-12-11) ──────────────────

/**
 * v4: the one line under «Alergias e intolerancias» in the sign-up, shown
 * only when the first allergy is tapped, with «Sí, doy mi permiso» / «No,
 * gracias» / «Más información». It covers the allergies and intolerances
 * (and what is told to Mimo in the chat, like v3), not a religious diet
 * (its own line, `RELIGION_CONSENT_*`) nor the physical data (their own
 * permission in Perfil, `PHYSICAL_CONSENT_*`). Whoever gave v1–v3 keeps it.
 */
export const HEALTH_CONSENT_SHORT_VERSION = 'salud-v4-2026-12'

export const HEALTH_CONSENT_LINE =
  'Para guardar vuestras alergias e intolerancias y adaptar tus menús, Mimoia necesita tu permiso: son datos de salud. Puedes retirarlo cuando quieras.'

/** «Más información» of the v4 line, one paragraph each (the last one links /privacidad). */
export const HEALTH_CONSENT_MORE = [
  'Mimoia guarda en la ficha de tu casa las alergias e intolerancias que nos digas: aquí, en tu perfil o al hablar con Mimo en el chat (en la web o por WhatsApp). Las tiene en cuenta en tus menús, en los cambios de plato, en la lista de la compra y en los avisos. Cuando se las cuentas a Mimo en el chat, las apunta sin volver a preguntarte y te avisa cada vez. Lo que simplemente no os gusta (la coliflor, el hígado…) no es un dato de salud: lo guardamos sin este permiso.',
  'Pueden ser tuyas o, si eres su madre, padre o tutor, de los menores de tu casa. Las de otro adulto que no usa Mimoia, solo si está de acuerdo.',
  'Son datos de salud: solo las guardamos con tu permiso y solo para esto. Es opcional: sin él puedes usar Mimoia igual, pero no guardamos alergias, así que revisa los ingredientes de cada receta. Puedes retirarlo cuando quieras en tu perfil o diciéndoselo a Mimo, y entonces las borramos.',
  'Tu edad, sexo, peso, altura y actividad no entran aquí: si quieres que calculemos tus calorías, te pedimos permiso aparte en tu perfil.',
  'Aunque nos des tu permiso, revisa siempre las etiquetas: Mimoia no garantiza que un producto no tenga alérgenos ni trazas.',
] as const

/** After «No, gracias» on the allergies line: the allergies are unmarked. */
export const HEALTH_CONSENT_DECLINED = 'Sin tu permiso no guardamos alergias: revisa los ingredientes de cada receta.'

/** «Halal» has its own line and its own permission (date and version apart from the health one). */
export const RELIGION_CONSENT_VERSION = 'religion-v1-2026-12'

export const RELIGION_CONSENT_LINE =
  'Para guardar que en casa coméis halal (una dieta por motivos religiosos) y quitar de tus menús lo que no coméis, Mimoia necesita tu permiso: es un dato sobre creencias. Puedes retirarlo cuando quieras.'

export const RELIGION_CONSENT_MORE =
  'Lo usamos solo para quitar de tus menús el cerdo, el alcohol y lo que no coméis. Mimoia no certifica que un producto sea halal: búscalo con sello. Es opcional y puedes retirarlo en tu perfil; entonces lo borramos.'

export const RELIGION_CONSENT_DECLINED = 'Sin tu permiso no guardamos “halal”: marca “sin alcohol” o escribe lo que no coméis en el cuadro de abajo.'

/** Age, sex, weight, height and activity: their own permission, in Perfil, when the health one is v4. */
export const PHYSICAL_CONSENT_VERSION = 'salud-fisico-v1-2026-12'

export const PHYSICAL_CONSENT_LINE =
  'Para calcular tus calorías con tu edad, sexo, peso, altura y nivel de actividad, Mimoia necesita tu permiso: son datos de salud. Puedes retirarlo cuando quieras.'

export const PHYSICAL_CONSENT_MORE =
  'Los usamos solo para calcular las calorías y las raciones de tus menús. Es opcional: puedes usar Mimoia sin darlos. Puedes retirarlo cuando quieras en tu perfil, y entonces los borramos.'

/** v1–v3 named the physical data; v4 (the sign-up's short line) doesn't. */
export function consentCoversPhysical(version: string | null | undefined): boolean {
  return !!version && version !== HEALTH_CONSENT_SHORT_VERSION
}

/** A restriction that reveals a religion: «halal», «soy musulmán», «comida kosher». */
export function isReligiousDiet(restriction: string): boolean {
  const n = restriction.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  return /\b(halal|kosher)\b|\bmusulman/.test(n)
}

/** Under the «halal» chip (Legal, E-19): Mimoia leaves things out, it doesn't certify them. */
export const HALAL_HINT = 'Sin cerdo ni alcohol. La carne y los productos, búscalos con sello halal.'

/** Above the box that asks a v1 consent for the current text. */
export const RELIGION_CONSENT_NOTE = 'Para guardar «halal» necesitamos tu permiso con el texto nuevo, que nombra la dieta por motivos religiosos:'

/** Shown once on /menu to users without the consent. */
export const NO_HEALTH_DATA_NOTICE = 'No tenemos tus alergias: revisa los ingredientes de cada receta'

/** `users` columns (and `PUT /user/:id` fields) that hold health data. */
export const HEALTH_PROFILE_FIELDS = ['sex', 'age', 'weight', 'height', 'activityLevel', 'restrictions'] as const

/** `user_memories` keys that hold health data. */
export const HEALTH_MEMORY_KEYS = [
  'physical.sex',
  'physical.age',
  'physical.height_cm',
  'physical.weight_kg',
  'physical.activity_level',
  'restrictions',
] as const

export function isHealthMemoryKey(key: string): boolean {
  return (HEALTH_MEMORY_KEYS as readonly string[]).includes(key)
}

export interface HealthConsentState {
  /** The consent is in force now. */
  active: boolean
  consentAt: string | null
  version: string | null
  withdrawnAt: string | null
  /** The account holds health data (columns or memory). */
  hasHealthData: boolean
  /** Show the one-time "do you consent?" screen (existing users with data). */
  needsPrompt: boolean
  /** «Halal» saved under its own permission (`religion-v1`), in force now. */
  religionActive?: boolean
  /** The physical data may be saved: v1–v3 in force, or their own permission (`salud-fisico-v1`). */
  physicalActive?: boolean
  /** Their own permission (`salud-fisico-v1`) in force, apart from the health one: it has its own «Retirar». */
  physicalOwnActive?: boolean
}

/**
 * Consent is in force when it was given and not withdrawn afterwards (both
 * dates are kept as the record of what the user did).
 */
export function isHealthConsentActive(consentAt: Date | string | null, withdrawnAt: Date | string | null): boolean {
  if (!consentAt) return false
  if (!withdrawnAt) return true
  return new Date(consentAt).getTime() > new Date(withdrawnAt).getTime()
}

/**
 * The one-time screen is for accounts that already hold health data from
 * before the consent existed and never answered: no consent and no withdrawal
 * on record. Answering either way records a date, so it never shows again.
 */
export function needsHealthConsentPrompt(s: {
  hasHealthData: boolean
  consentAt: Date | string | null
  withdrawnAt: Date | string | null
}): boolean {
  return s.hasHealthData && !s.consentAt && !s.withdrawnAt
}
