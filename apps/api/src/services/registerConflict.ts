/**
 * `POST /register` with a username or email that already has an account
 * (PRO-1351). The route only asks once the closed-beta gate has let the
 * person in: without an invitation the answer is the same 403 whether or not
 * the email exists, so nobody can find out which emails have an account.
 * With an invitation, the 409 says which one, in Spanish; the web shows
 * «Entrar» and «¿Has olvidado la contraseña?» for `EMAIL_TAKEN`.
 */

export const REGISTER_EMAIL_TAKEN = {
  code: 'EMAIL_TAKEN',
  error: 'Ya hay una cuenta con este email. Entra con tu contraseña o, si no la recuerdas, pide una nueva.',
} as const

/**
 * Correo comprobado (specs/auth.md): the same mailbox as an account that
 * exists («ana+x@…», or in Gmail «a.na@…», is «ana@…»). Same code, so the web
 * offers «Entrar» and «¿Has olvidado la contraseña?».
 */
export const REGISTER_SAME_MAILBOX = {
  code: 'EMAIL_TAKEN',
  error:
    'Ya hay una cuenta con este correo: con «+algo» (o, en Gmail, con puntos) es el mismo. Entra con el correo de siempre o, si no recuerdas la contraseña, pide una nueva.',
} as const

export const REGISTER_USERNAME_TAKEN = {
  code: 'USERNAME_TAKEN',
  error: 'Ese nombre de usuario ya lo usa otra persona. Prueba con otro.',
} as const

/** Which 409 for the accounts found (the email wins: it is the one with a way out). */
export function registerConflict(
  found: Array<{ username: string; email: string }>,
  wanted: { username: string; email: string },
): typeof REGISTER_EMAIL_TAKEN | typeof REGISTER_USERNAME_TAKEN | null {
  if (found.some((u) => u.email.toLowerCase() === wanted.email)) return REGISTER_EMAIL_TAKEN
  if (found.some((u) => u.username === wanted.username)) return REGISTER_USERNAME_TAKEN
  return null
}
