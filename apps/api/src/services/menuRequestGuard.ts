/**
 * PRO-1298: one request, one menu. Mimo makes a whole week only when it was
 * asked for, and never twice for the same request:
 *
 * - a request repeated while the menu is being made (two chats at once, a
 *   double send) doesn't start a second generation (`claimMenuGeneration`);
 * - a message sent before the week's menu was made (it waited in the queue
 *   behind the slow turn that made it: «¿hola? el menú») asked for the menu
 *   it already got (`askedBeforeMenu`);
 * - a tapped button makes a whole week only if the button or the message it
 *   answered asks for one (`buttonAsksForWeek`): «No, cenamos otra cosa»
 *   under «¿Hiciste la cena?» never does.
 *
 * Railway runs one API instance (see whatsapp/inbound.ts), so an in-process
 * set is enough for the in-flight part.
 */

const inFlight = new Set<string>()

/**
 * Marks the week's generation as running; null if it already is (then the
 * caller doesn't generate). `release` must run when it ends, also on error.
 */
export function claimMenuGeneration(userId: string, weekStart: string): { release: () => void } | null {
  const key = `${userId}:${weekStart}`
  if (inFlight.has(key)) return null
  inFlight.add(key)
  let done = false
  return {
    release: () => {
      if (done) return
      done = true
      inFlight.delete(key)
    },
  }
}

/** Pure: the week's menu was made after the person sent this message. */
export function askedBeforeMenu(menuCreatedAt: Date | null | undefined, requestedAt: Date | null | undefined): boolean {
  if (!(menuCreatedAt instanceof Date) || !(requestedAt instanceof Date)) return false
  const made = menuCreatedAt.getTime()
  const asked = requestedAt.getTime()
  return Number.isFinite(made) && Number.isFinite(asked) && made >= asked
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Verbs that make a week, any person: «prepárame», «rehago», «¿quieres que te haga…?», «vuelvo a hacer». */
const MAKE = '(?:prepar|gener|hac|haz|hag|hic|rehac|rehaz|rehag|rehic|mont|crea|nuev)\\w*'

/** Making a week's menu, offered or asked: «¿te rehago el menú?», «¿quieres que haga la semana?». */
const MAKE_WEEK_RE = new RegExp(`\\b${MAKE}\\s+(?:\\w+\\s+){0,2}(?:menu|semana)\\b|\\b(?:otro\\s+menu|menu\\s+(?:\\w+\\s+){0,3}(?:de\\s+nuevo|desde\\s+cero))\\b`)

/** A whole week's menu, asked or offered: «menú de la semana», «prepárame el menú», «rehaz la semana», «la semana que viene». */
const WEEK_MENU_RE = new RegExp(
  `${MAKE_WEEK_RE.source}|\\b(?:menu\\s+(?:\\w+\\s+){0,2}(?:semana|semanal|nuevo)|semana\\s+(?:que\\s+viene|entera|completa|proxima|siguiente)|(?:proxima|siguiente)\\s+semana|menu\\s+semanal)\\b`,
)

/**
 * The question a button answered: the last question in Mimo's message (what
 * follows it, «Así te cuadra con el trabajo», isn't what the button says
 * yes to), else its last sentence. A bare «¿Te parece?» or «¿Lo hago?» takes
 * the offer just before it (PRO-1478: «Puedo rehacerte la semana con cenas
 * rápidas. ¿Te parece?»), but only an offer to make one: «Tu menú de la
 * semana está listo. ¿Te gusta?» doesn't ask for another.
 */
function answeredQuestion(asked: string): { question: string; offer: string } {
  // History marks (⟦botones: …⟧, ⟦hecho: …⟧) and «Ver menú: https://…» links are not the question.
  const sentences = asked
    .split('\n')
    .map((l) => l.replace(/⟦[^⟧]*⟧/g, '').trim())
    .filter((l) => l && !/https?:\/\//.test(l))
    .flatMap((l) => l.split(/(?<=[.!?…])\s+/))
    .map((s) => s.trim())
    .filter(Boolean)
  let at = -1
  for (let i = sentences.length - 1; i >= 0; i--) if (sentences[i].includes('?')) { at = i; break }
  if (at < 0) at = sentences.length - 1
  const question = sentences[at] ?? ''
  const bare = question.split(/\s+/).filter(Boolean).length <= 4
  return { question, offer: bare && at > 0 ? sentences[at - 1] : '' }
}

/**
 * Pure: a tapped button asks for a whole week's menu — its title, or the
 * question it answered (see `answeredQuestion`: «Tu menú de la semana…»
 * above a «¿Te cambio la cena?» doesn't count).
 */
export function buttonAsksForWeek(button: { title: string; asked?: string | null }): boolean {
  const { question, offer } = answeredQuestion(button.asked ?? '')
  return [button.title, question].some((text) => WEEK_MENU_RE.test(fold(text))) || MAKE_WEEK_RE.test(fold(offer))
}
