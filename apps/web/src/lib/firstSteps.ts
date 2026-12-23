/**
 * «Primeros pasos» (FirstStepsGuide): what each step says and lights up.
 * Texts approved by Miguel on 2026-12-11 — change them only with him. Pure
 * (no React), so the API's vitest can check them (firstStepsGuide.test.ts).
 */
import { firstStepKeysFor, type FirstStepKey } from "@ona/shared"

export interface FirstStep {
  key: FirstStepKey
  /** The first selector that is on screen is lit up (fallbacks after the first). */
  targets: readonly string[]
  title: string
  text: string
}

/** Step 1's line; with nothing today, it names the day of the first dish (`firstStepText`). */
const MENU_STEP_REST =
  "pulsa Empezar a cocinar y te lo cuento paso a paso. Si alguno no te apetece, cámbialo o arrástralo a otro día. También puedes imprimirlo y ponerlo en la nevera."

export const FIRST_STEPS: readonly FirstStep[] = [
  {
    key: "menu",
    // From 768 px (iPad, computer) the whole week (PRO-1508); on the phone, the dish on screen, with its «Empezar a cocinar».
    targets: ['[data-first-steps="week"]', '[data-first-steps="dish"]', '[data-first-steps="cook"]'],
    title: "Este es tu menú de la semana",
    text: `El primer plato es el de hoy: ${MENU_STEP_REST}`,
  },
  {
    key: "compra",
    targets: ['[data-first-steps="shopping"]'],
    title: "La lista de la compra se hace sola",
    text: "Sale de tu menú, ordenada por pasillos. Márcala mientras compras o mándasela a quien vaya a comprar.",
  },
  {
    key: "recetas",
    targets: ['[data-first-steps="recipes"]'],
    title: "Tus recetas también caben",
    text: "En Recetas está todo el recetario. Sube las tuyas con una foto o un enlace y saldrán en tu menú.",
  },
  {
    key: "perfil",
    targets: ['[data-first-steps="profile"]'],
    title: "En Perfil, vuestra casa",
    text: "Termina de contarme cómo coméis: vuestra semana tipo, quién come cada día y lo que no os gusta.",
  },
  {
    key: "mimo",
    targets: ['[data-testid="mimo-button"]'],
    title: "Este es Mimo",
    text: "Pídele lo que quieras, escrito o hablado: cámbiame el jueves; los miércoles, una crema.",
  },
]

export const FIRST_STEPS_DONE_LABEL = "Ver mi menú"

/** Who talks to Mimo by WhatsApp: four steps, without Mimo's button (PRO-161). */
export function firstStepsFor(whatsappLinked: boolean): readonly FirstStep[] {
  const keys = firstStepKeysFor(whatsappLinked)
  return FIRST_STEPS.filter((s) => keys.includes(s.key))
}

const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]

/**
 * Step 1's line: «El primer plato es el de hoy: …», or, with nothing today,
 * the day of the dish on screen («… es el del jueves: …»; 0 = Monday).
 */
export function firstStepText(dishIsToday: boolean, dishDay?: number | null): string {
  if (dishIsToday || dishDay == null || !WEEKDAYS[dishDay]) return FIRST_STEPS[0].text
  return `El primer plato es el del ${WEEKDAYS[dishDay]}: ${MENU_STEP_REST}`
}
