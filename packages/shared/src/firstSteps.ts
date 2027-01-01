/**
 * «Primeros pasos», the guide over /menu the first time a new account sees
 * its menu: one step per thing it shows, in this order. The web draws them
 * (FirstStepsGuide) and the API counts where people leave it
 * (`first_steps_skipped` with `props.step`, specs/metrics.md).
 */
export const FIRST_STEP_KEYS = ['menu', 'compra', 'recetas', 'perfil', 'mimo'] as const

export type FirstStepKey = (typeof FIRST_STEP_KEYS)[number]

export function isFirstStepKey(value: unknown): value is FirstStepKey {
  return typeof value === 'string' && (FIRST_STEP_KEYS as readonly string[]).includes(value)
}

/**
 * Who already talks to Mimo by WhatsApp gets four steps: without the one that
 * introduces Mimo's button (they already know Mimo, and ask it from WhatsApp).
 */
export function firstStepKeysFor(whatsappLinked: boolean, gratis = false): readonly FirstStepKey[] {
  // PRO-1569: on Gratis Mimo rests, so the guide doesn't offer it either.
  return whatsappLinked || gratis ? FIRST_STEP_KEYS.filter((k) => k !== 'mimo') : FIRST_STEP_KEYS
}
