/**
 * What Mimo's chat says when a turn fails (reenfoque, 2026-12-11). It used to
 * show the raw error («No he podido responder: Internal server error», in
 * English). A server failure or no connection says it plainly in Spanish and
 * the detail goes to the console; a refusal the API words for the household
 * (a 4xx with its message, e.g. an attachment that is too big) is shown as is.
 */
export const MIMO_FAILURE_TEXT = "Ahora mismo no puedo contestar. Prueba otra vez en un momento."

export function mimoFailureText(err: unknown): string {
  const e = err as { status?: unknown; message?: unknown } | null | undefined
  const status = typeof e?.status === "number" ? e.status : null
  const message = typeof e?.message === "string" ? e.message.trim() : ""
  // Only an API answer of 400–499 carries words meant for the household.
  if (status != null && status >= 400 && status < 500 && message && !/internal server error/i.test(message)) return message
  return MIMO_FAILURE_TEXT
}
