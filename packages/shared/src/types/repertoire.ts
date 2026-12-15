/**
 * «Lo que ya cocináis» (D-1037, 2026-11-30): the sign-up (and a one-time card
 * on /menu for households that signed up before it) asks, in the household's
 * own words or by voice, what they usually cook at home. From that answer the
 * API builds a deck of ~24 catalogue recipes (the dishes they named, matched,
 * then similar everyday ones), shown in the swipe cards with the question
 * «¿Cocináis algo parecido a esto?». The answers feed the menu: their
 * repertoire is ~90 % of the week, plus one close new idea.
 *
 * Contract shared by the API (`/taste/repertoire/*`) and the web.
 */
import { z } from 'zod'
import type { TasteCard } from './taste.js'

/**
 * Where an answer comes from: the sign-up (`alta`), the one-time card on
 * /menu (`menu`), «¿Añadimos más platos de los que cocináis?» (`mas`, the
 * deck again without the open question), the recipe's «Lo cocinamos en casa»
 * (`receta`) or Perfil → «Afina tu menú» (`perfil`).
 */
export const REPERTOIRE_SOURCES = ['alta', 'menu', 'mas', 'receta', 'perfil'] as const
export type RepertoireSource = (typeof REPERTOIRE_SOURCES)[number]

/**
 * The six answers of a card, in button order (four until 2026-12-03, when
 * Miguel added «Mejor en fin de semana» and split «Nunca, pero me apetece»
 * into «podría comerlo a menudo» / «me apetece de vez en cuando»). `want`
 * keeps its key: answers saved before mean «podría comerlo a menudo».
 */
export const REPERTOIRE_ANSWERS = ['often', 'sometimes', 'weekend', 'want', 'wantSometimes', 'notForUs'] as const
export type RepertoireAnswer = (typeof REPERTOIRE_ANSWERS)[number]

export const REPERTOIRE_ANSWER_LABELS: Record<RepertoireAnswer, string> = {
  often: 'A menudo',
  sometimes: 'A veces',
  weekend: 'Mejor en fin de semana',
  want: 'No, pero podría comerlo a menudo',
  wantSometimes: 'No, pero me apetece de vez en cuando',
  notForUs: 'No es para nosotros',
}

/**
 * The four answers a card shows since the prueba de cero (2026-12-11): «A
 * menudo · A veces · Me apetece probarlo · No es para nosotros». «Mejor en
 * fin de semana» went: the menu deduces it from each day's time (a dish that
 * doesn't fit a weekday's time goes to the weekend). «Me apetece probarlo» is
 * `wantSometimes`: a new dish now and then, not two weeks running. The other
 * keys stay valid for answers saved before.
 */
export const REPERTOIRE_CARD_ANSWERS = ['often', 'sometimes', 'wantSometimes', 'notForUs'] as const satisfies readonly RepertoireAnswer[]

export const REPERTOIRE_CARD_LABELS: Record<(typeof REPERTOIRE_CARD_ANSWERS)[number], string> = {
  often: 'A menudo',
  sometimes: 'A veces',
  wantSometimes: 'Me apetece probarlo',
  notForUs: 'No es para nosotros',
}

/**
 * How an answer is stored as a verdict (`recipe_verdicts`), so the menu
 * generator reads it with no new values: «A menudo», «A veces» and «Mejor en
 * fin de semana» are the repertoire (love; the last one on Saturday and
 * Sunday); the two «No, pero…» are candidates for the new idea (like; «de
 * vez en cuando» not two weeks running); «No es para nosotros» is a no for
 * that recipe (nope).
 */
export const REPERTOIRE_ANSWER_VERDICT = {
  often: 'love',
  sometimes: 'love',
  weekend: 'love',
  want: 'like',
  wantSometimes: 'like',
  notForUs: 'nope',
} as const satisfies Record<RepertoireAnswer, 'love' | 'like' | 'nope'>

/** The answers that make a recipe part of the household's repertoire («Lo cocináis»). */
export type RepertoireFrequency = Extract<RepertoireAnswer, 'often' | 'sometimes' | 'weekend'>
export const REPERTOIRE_FREQUENCIES = ['often', 'sometimes', 'weekend'] as const satisfies readonly RepertoireFrequency[]

/** Pure: is this answer one that puts the recipe in the repertoire? */
export function isRepertoireFrequency(a: unknown): a is RepertoireFrequency {
  return (REPERTOIRE_FREQUENCIES as readonly unknown[]).includes(a)
}

/**
 * The answer is also kept on the verdict (`recipe_verdicts.reason`, audit of
 * 2026-11-30): only «A menudo», «A veces» and «Mejor en fin de semana» given on these cards are the
 * household's repertoire (the ~90 % of the week); an old «Me encanta» of
 * «Afina tu menú» is not.
 */
export const REPERTOIRE_REASON_KIND = 'repertoire' as const
export interface RepertoireVerdictReason {
  kind: typeof REPERTOIRE_REASON_KIND
  answer: RepertoireAnswer
}

/**
 * Pure: the repertoire answer a verdict keeps on its reason, or null when the
 * verdict isn't one (an «Afina tu menú» verdict). Perfil shows and changes
 * these with their own labels, so a change never drops the repertoire.
 */
export function repertoireAnswerOf(reason: unknown): RepertoireAnswer | null {
  if (!reason || typeof reason !== 'object') return null
  const r = reason as { kind?: unknown; answer?: unknown }
  return r.kind === REPERTOIRE_REASON_KIND && (REPERTOIRE_ANSWERS as readonly unknown[]).includes(r.answer) ? (r.answer as RepertoireAnswer) : null
}

/** Ways of cooking on weekdays («¿Cómo cocináis entre semana?»), multi-choice. */
export const COOKING_FORMATS = [
  'plancha_verdura',
  'horno',
  'legumbre',
  'pasta_arroz',
  'huevos',
  'guiso',
  'crema_sopa',
  'cena_fria',
] as const
export type CookingFormat = (typeof COOKING_FORMATS)[number]

export const COOKING_FORMAT_LABELS: Record<CookingFormat, string> = {
  plancha_verdura: 'Plancha con verdura',
  horno: 'Al horno',
  legumbre: 'Legumbres',
  pasta_arroz: 'Pasta o arroz',
  huevos: 'Huevos y tortillas',
  guiso: 'Guisos',
  crema_sopa: 'Cremas y sopas',
  cena_fria: 'Cena fría (ensalada, sándwich)',
}

/** POST /taste/repertoire/deck */
export const repertoireDeckRequestSchema = z.object({
  /** What they usually cook, typed or transcribed (never stored as is). */
  text: z.string().trim().max(2000),
  source: z.enum(REPERTOIRE_SOURCES),
})
export type RepertoireDeckRequest = z.infer<typeof repertoireDeckRequestSchema>

export interface RepertoireCard extends TasteCard {
  /** True when this card is a dish they named (shown first). */
  named: boolean
  /** The dish as they said it, when `named` («las lentejas de mi madre» → «lentejas»). */
  saidAs: string | null
}

export interface RepertoireDeckResponse {
  /** Up to 24, never something the household can't eat. Named ones first. */
  cards: RepertoireCard[]
  /** Dish names understood from the answer (also saved as favourite dishes). */
  recognizedDishes: string[]
  /** True when the answer was empty or vague and the deck is the default one. */
  fallback: boolean
}

/** POST /taste/repertoire/answer */
export const repertoireAnswerSchema = z.object({
  recipeId: z.string().uuid(),
  answer: z.enum(REPERTOIRE_ANSWERS),
  source: z.enum(REPERTOIRE_SOURCES),
})
export type RepertoireAnswerInput = z.infer<typeof repertoireAnswerSchema>

/** POST /taste/repertoire/formats */
export const repertoireFormatsSchema = z.object({
  formats: z.array(z.enum(COOKING_FORMATS)).max(COOKING_FORMATS.length),
  source: z.enum(REPERTOIRE_SOURCES),
})
export type RepertoireFormatsInput = z.infer<typeof repertoireFormatsSchema>

/** GET /taste/repertoire/status */
export interface RepertoireStatus {
  /** The household already went through the intake (in the sign-up or from /menu). */
  done: boolean
  /** The one-time card on /menu was dismissed. */
  dismissed: boolean
  /** Ways of cooking they picked. */
  formats: CookingFormat[]
  /**
   * «¿Añadimos más platos de los que cocináis?»: the card on /menu offers the
   * deck again (`repertoireAskAgain`): with fewer than 4 repertoire dishes,
   * the day after the last answer; else after 21 days and 2 menus generated;
   * «Ahora no» puts it off 21 days.
   */
  more: boolean
}

/** POST /taste/repertoire/answer and DELETE /taste/repertoire/:recipeId: the household's mark now. */
export interface RepertoireMarkResponse {
  ok: true
  /** «Lo cocináis»: often / sometimes / weekend, or null when it isn't in the household's repertoire. */
  repertoire: RepertoireFrequency | null
}

/** POST /taste/repertoire/dismiss: `more` = «Ahora no» on «¿Añadimos más…?» (21 days); without it, the one-time card. */
export const repertoireDismissSchema = z.object({ more: z.boolean().optional() }).default({})
