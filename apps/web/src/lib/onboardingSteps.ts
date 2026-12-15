/**
 * The web sign-up's questions by step number (OnboardingFlow). Pure, so the
 * API's vitest suite tests it (onboardingHowTheyCook.test.ts,
 * onboardingSignupOrder.test.ts).
 *
 * The numbers stay as they were because drafts (PRO-178) and the usage funnel
 * (`onboardingStepKey`) count by them. Since the prueba de cero (2026-12-11)
 * the sign-up is five questions, then the wait and the menu:
 *   1 «¿Cuántos coméis en casa?» · 4 «¿Cómo cocináis entre semana?» ·
 *   5 «¿Hay algo que no coméis?» · 9 «¿Qué soléis cocinar en casa?» ·
 *   10 the cards «¿Cocináis algo parecido a esto?».
 * Gone: 2 and 6 (2026-11-03), 3 (on 4's screen since 2026-12-11), 7 «¿Quién
 * hace la compra?» and 8 its invitation (2026-12-11: the invitation comes
 * with the first shopping list and in Perfil → Mi casa).
 */
import type { CookMinutesChoice, CookingStyle, FreezeAnswer, OnboardingDraft, Shopper, WeekdayCookingChoice } from "@ona/shared"

/** «¿Cómo cocináis entre semana?»: the time, whether something can be left cooking, the batch day. */
export const COOKING_STEP = 4

/** «¿Hay algo que no coméis?»: diets, allergies (with their permission) and dislikes. */
export const RESTRICTIONS_STEP = 5

/** «¿Qué soléis cocinar en casa?»: the one free box (the dishes of home and the different days). */
export const SAY_STEP = 9

/** The cards, at the end: the first menu is made after them, so it already counts them. */
export const CARDS_STEP = 10

/** Every step in the order shown. */
export const WEB_STEPS = [1, COOKING_STEP, RESTRICTIONS_STEP, SAY_STEP, CARDS_STEP] as const

export interface OnboardingOrderInput {
  /**
   * The repertoire's two steps (9 and 10) are still to do: not when the
   * household already went through the cards (an earlier sign-up, /menu's
   * card). Absent = they are.
   */
  cards?: boolean
}

/** The steps shown: the five questions, without the repertoire's when it was already done. */
export function onboardingOrder(input: OnboardingOrderInput = {}): number[] {
  const cards = input.cards !== false
  return WEB_STEPS.filter((s) => cards || (s !== SAY_STEP && s !== CARDS_STEP))
}

/** Steps that are gone, and where a draft saved on them resumes. */
const GONE_STEPS: Record<number, number> = { 2: COOKING_STEP, 3: COOKING_STEP, 6: RESTRICTIONS_STEP, 7: COOKING_STEP, 8: COOKING_STEP }

/**
 * PRO-178: the step to resume on, so a reload (or another device) goes back
 * to where the sign-up was (prueba de cero: a reload on the cards used to
 * skip them). A draft saved on a step that is gone resumes on the next one;
 * on the repertoire's steps when they are no longer to do, on the last
 * question.
 */
export function resumeStep(draft: Pick<OnboardingDraft, "step"> | null, input: OnboardingOrderInput = {}): number {
  if (!draft) return 1
  const order = onboardingOrder(input)
  if (order.includes(draft.step)) return draft.step
  if (draft.step === SAY_STEP || draft.step === CARDS_STEP) return RESTRICTIONS_STEP
  return GONE_STEPS[draft.step] ?? RESTRICTIONS_STEP
}

/**
 * «Va marcado lo más sencillo» (maqueta del 11-dic): «Menos de 20 minutos»,
 * «Sí» (something can be left cooking) and «No, cada día lo suyo». A draft's
 * own answers win.
 */
export const COOKING_DEFAULTS: { cookMinutes: CookMinutesChoice; leaveCooking: boolean; cookingStyle: CookingStyle } = {
  cookMinutes: 20,
  leaveCooking: true,
  cookingStyle: "daily",
}

/** «¿Cocináis un día para dejar hecha la semana?»: «Sí» is the batch day of «Dejo hecha la semana». */
export function cookingStyleForBatch(batch: boolean): CookingStyle {
  return batch ? "batch" : "daily"
}

/** The web sign-up's answers (OnboardingFlow's state, without the allergies). */
export interface OnboardingAnswers {
  adults: number
  kidsCount: number
  cookMinutes: CookMinutesChoice
  leaveCooking: boolean
  batch: boolean
  /** «¿Qué soléis cocinar en casa?» as written. */
  cookingNote: string
  dislikes: string[]
  /** Kept from an older draft; no longer asked. */
  freezesMeatFish?: FreezeAnswer | null
  shopper?: Shopper | null
  weekdayCooking?: WeekdayCookingChoice | null
}

/**
 * What «Ya está: hacer mi menú» sends (`POST /user/:id/onboarding`,
 * `onboardingSchema`). The restrictions as they are on the screen: the API
 * keeps each one only under its permission (the allergies were given with
 * «Sí, doy mi permiso» before, and nothing of health went out until then).
 */
export function onboardingSubmitPayload(a: OnboardingAnswers, restrictions: string[]) {
  return {
    adults: a.adults,
    kidsCount: a.kidsCount,
    restrictions,
    cookMinutes: a.cookMinutes,
    leaveCooking: a.leaveCooking,
    cookingStyle: cookingStyleForBatch(a.batch),
    cookingNote: a.cookingNote.trim() || undefined,
    dislikes: a.dislikes.length ? a.dislikes : undefined,
  }
}

/** PRO-178: what each step saves (`PUT /user/:id/onboarding-draft`), never health data. */
export function onboardingDraftPayload(step: number, a: OnboardingAnswers): OnboardingDraft {
  return {
    step,
    adults: a.adults,
    kidsCount: a.kidsCount,
    cookingStyle: cookingStyleForBatch(a.batch),
    cookMinutes: a.cookMinutes,
    leaveCooking: a.leaveCooking,
    weekdayCooking: null,
    cookingNote: a.cookingNote.slice(0, 2000),
    dislikes: a.dislikes.slice(0, 40),
  }
}
