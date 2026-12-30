/**
 * What the /register form says when something is wrong (PRO-1505, specs/auth.md):
 * always in Spanish, under the field that fails, never the API's «Validation failed».
 *
 * The limits come from `registerSchema` (`@ona/shared`), the same one the API
 * checks, so the form and the API never disagree.
 */
import { registerSchema } from "@ona/shared"

export type RegisterField = "username" | "email" | "password"
export type RegisterFieldErrors = Partial<Record<RegisterField, string>>

const FIELDS: RegisterField[] = ["username", "email", "password"]

const fieldsSchema = registerSchema.pick({ username: true, email: true, password: true })

function minLength(field: RegisterField): number {
  return (fieldsSchema.shape[field] as { minLength?: number | null }).minLength ?? 0
}

function maxLength(field: RegisterField): number | null {
  return (fieldsSchema.shape[field] as { maxLength?: number | null }).maxLength ?? null
}

/** «Al menos 6 caracteres», said under the password before anyone types. */
export const REGISTER_PASSWORD_HINT = `Al menos ${chars(minLength("password"))}.`

function chars(n: number): string {
  return n === 1 ? "1 carácter" : `${n} caracteres`
}

/** The message for one field, or undefined when it is fine. */
function fieldProblem(field: RegisterField, value: string): string | undefined {
  const v = field === "email" ? value.trim() : value
  if (!fieldsSchema.shape[field].safeParse(v).success) {
    if (field === "email") {
      return v.includes("@") ? "Ese correo no parece completo. Revisa lo que va detrás de la @." : "Ese correo no parece completo: le falta la @."
    }
    const min = minLength(field)
    const max = maxLength(field)
    if (max != null && v.length > max) {
      return field === "username" ? `Tu nombre puede tener como mucho ${chars(max)}.` : `La contraseña puede tener como mucho ${chars(max)}.`
    }
    const missing = Math.max(min - v.length, 0)
    const subject = field === "username" ? "Tu nombre" : "La contraseña"
    return `${subject} necesita al menos ${chars(min)}${missing > 0 ? `: te ${missing === 1 ? "falta" : "faltan"} ${missing}` : ""}.`
  }
  return undefined
}

/** Checked before sending: one Spanish message per field that would fail. */
export function registerFieldErrors(values: Record<RegisterField, string>): RegisterFieldErrors {
  const errors: RegisterFieldErrors = {}
  for (const field of FIELDS) {
    const problem = fieldProblem(field, values[field])
    if (problem) errors[field] = problem
  }
  return errors
}

/** Generic Spanish message for a field the API rejected when the form found nothing wrong. */
const FIELD_FALLBACK: Record<RegisterField, string> = {
  username: "Revisa tu nombre: así no nos vale.",
  email: "Revisa el correo: así no nos vale.",
  password: "Revisa la contraseña: así no nos vale.",
}

export const NETWORK = "No hemos podido conectar con Mimoia. Mira que tengas internet y vuelve a intentarlo."
export const SERVER = "Algo ha fallado de nuestro lado. Vuelve a intentarlo en un momento."
const AGE = "Para usar Mimoia tienes que tener 14 años o más."
const GENERIC = "No hemos podido crear tu cuenta. Revisa los datos y vuelve a intentarlo."

/** English texts that must never reach the screen. */
export function looksInternal(message: string): boolean {
  return /^(validation failed|request failed|internal server error|failed to fetch|load failed|networkerror)/i.test(message.trim())
}

export interface RegisterErrorView {
  /** Messages pinned under each field. */
  fields: RegisterFieldErrors
  /** A message for the top of the form, or null when the fields say it all. */
  message: string | null
}

/**
 * Turns whatever `register()` threw into what the form shows, in Spanish.
 * Duck-typed (`status`, `body`) so it doesn't need the browser's `ApiError`.
 */
export function registerErrorView(err: unknown, values: Record<RegisterField, string>): RegisterErrorView {
  const status = typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : null
  const message = err instanceof Error ? err.message : ""

  // fetch itself failed: no connection (Safari «Load failed», Chrome «Failed to fetch»).
  if (status == null) return { fields: {}, message: NETWORK }

  if (status === 400) {
    const body = (err as { body?: { details?: unknown } }).body
    const details = body?.details && typeof body.details === "object" ? (body.details as Record<string, unknown>) : {}
    const local = registerFieldErrors(values)
    const fields: RegisterFieldErrors = {}
    for (const field of FIELDS) {
      if (field in details) fields[field] = local[field] ?? FIELD_FALLBACK[field]
    }
    if (Object.keys(fields).length > 0) return { fields, message: null }
    if ("ageConfirmed" in details) return { fields: {}, message: AGE }
    return { fields: {}, message: GENERIC }
  }

  const code = (err as { code?: unknown }).code
  if (code === "USERNAME_TAKEN") return { fields: { username: message || "Ese nombre ya lo usa otra persona. Prueba con otro." }, message: null }
  if (status >= 500) return { fields: {}, message: SERVER }
  // 429 (demasiados intentos), 403/410 (invitación): the API already says it in Spanish.
  return { fields: {}, message: message && !looksInternal(message) ? message : GENERIC }
}
