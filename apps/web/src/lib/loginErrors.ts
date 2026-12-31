/**
 * What the /login form says when it can't let someone in (PRO-1553, specs/auth.md):
 * always in Spanish, never the API's «Invalid credentials». Same map as the
 * sign-up (PRO-1505, `registerErrors.ts`) for no connection and our own failures.
 *
 * A wrong user and a wrong password say the same thing: the form never tells
 * whether an email has an account.
 */
import { NETWORK, SERVER, looksInternal } from "./registerErrors"

export const LOGIN_WRONG = "El usuario o la contraseña no son correctos. Revísalos o pulsa «¿Has olvidado la contraseña?»."
const EMPTY = "Escribe tu usuario o email y tu contraseña."
const TOO_MANY = "Demasiados intentos de inicio de sesión. Espera unos minutos."
const GENERIC = "No hemos podido entrar en tu cuenta. Vuelve a intentarlo en un momento."

/**
 * Turns whatever `login()` threw into the message on top of the form, in Spanish.
 * Duck-typed (`status`) so it doesn't need the browser's `ApiError`.
 */
export function loginErrorMessage(err: unknown): string {
  const status = typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : null
  const message = err instanceof Error ? err.message : ""

  // fetch itself failed: no connection (Safari «Load failed», Chrome «Failed to fetch»).
  if (status == null) return NETWORK
  if (status === 401) return LOGIN_WRONG
  if (status === 400) return EMPTY
  if (status === 429) return message && !looksInternal(message) ? message : TOO_MANY
  if (status >= 500) return SERVER
  // 403 (cuenta suspendida): the API already says it in Spanish.
  return message && !looksInternal(message) && !/invalid credentials/i.test(message) ? message : GENERIC
}
