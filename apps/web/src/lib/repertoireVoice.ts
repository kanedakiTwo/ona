/**
 * How long the microphone of «¿Qué soléis cocinar en casa?» waits (the
 * sign-up and /repertorio). People list their dishes with pauses to think,
 * so it waits far longer than a chat turn with Mimo; «Te escucho. Pulsa para
 * terminar.» ends it sooner. Pure, so the API's vitest suite checks it
 * (repertoireVoice.test.ts).
 */
export const REPERTOIRE_RECORDER = {
  /** Silence after they have spoken that ends the recording. */
  silenceMs: 7000,
  /** Nobody has said anything yet. */
  noSpeechMs: 20_000,
  /** Hard cap on one recording. */
  maxMs: 120_000,
} as const
