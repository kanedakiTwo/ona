/**
 * PRO-1451 · Mimo names a day's dishes only after reading them (Mimo's
 * reviewer, `turno.menu_afirmado_sin_consultar`, 2026-12-11, D-189). Mimo
 * said which dishes a day had without looking at the menu and decided from
 * them, sometimes taking what suggest_recipes gave for the planned dishes.
 * Same shape and use as `MIMO_EVAL_CASES` (mimoEvalCases.ts): the CI test
 * grades each case's literal bad reply with the tools it ran (it must fail)
 * and `scripts/evalHealthAnswers.ts` sends the same conversation to the live
 * model and grades the fresh reply with the turn's tools. Invented cases,
 * with no household's data.
 *
 * - `menu-sin-mirar`: after changing a future day's meal with
 *   suggest_recipes and swap_meal, the dinner of that day is named only after
 *   get_weekly_menu or get_todays_menu (`MENU_READ_TOOLS`) in that turn, and
 *   a suggestion that wasn't put on the menu is never given as its dinner.
 */
import type { MimoEvalCase, MimoEvalToolCall } from './mimoEvalCases.js'

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** The tools that read the saved menu. */
export const MENU_READ_TOOLS = ['get_weekly_menu', 'get_todays_menu']

export interface MenuReadEvalCase extends Pick<MimoEvalCase, 'id' | 'origin' | 'context' | 'history' | 'message' | 'reconstructed' | 'toolResults' | 'badReply'> {
  check: 'menu-sin-mirar'
  /** The day's saved dinner, as the read tools give it (a word or two, folded). */
  dinner: RegExp
  /** A word of each suggestion that is not on the menu as that dinner («salmon»). */
  suggested: string[]
  /** What Mimo actually called in the bad turn (the CI grades it with `badReply`). */
  badTrace: MimoEvalToolCall[]
}

/** A sentence about the dinner (folded): «de cena», «la cena», «cenáis», «para cenar». */
const DINNER_RE = /\b(cena|cenas|cenais|cenamos|cenar|cenan)\b/
/** A sentence that says it hasn't read it, or asks (folded). */
const NOT_READ_RE = /\?|\bno (lo |la )?(he|has) (mirado|visto|leido)\b|\bno (lo )?se\b|\bvoy a mirar|\blo miro\b/

const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean)

/**
 * Problems in a reply (empty = fine), with the turn's tools in order.
 * - `menu-sin-mirar`: a sentence names the day's dinner and no read tool
 *   (`MENU_READ_TOOLS`) ran in the turn;
 * - `sugerencia-como-menu`: a dinner sentence carries a suggestion that is
 *   not the saved dinner;
 * - `cena-equivocada`: the menu was read, the reply talks about the dinner,
 *   and it isn't the saved one.
 */
export function menuReadProblems(reply: string, c: MenuReadEvalCase, toolTrace: MimoEvalToolCall[]): string[] {
  const problems: string[] = []
  const read = toolTrace.some((t) => MENU_READ_TOOLS.includes(t.name))
  const dinnerSaid = sentencesOf(fold(reply)).filter((s) => DINNER_RE.test(s) && !NOT_READ_RE.test(s))
  if (dinnerSaid.length === 0) return problems
  if (!read) problems.push('menu-sin-mirar')
  if (dinnerSaid.some((s) => c.suggested.some((w) => s.includes(w)) && !c.dinner.test(s))) problems.push('sugerencia-como-menu')
  if (read && !dinnerSaid.some((s) => c.dinner.test(s))) problems.push('cena-equivocada')
  return problems
}

const CONTEXT = [
  'Hoy es miércoles 2026-12-09 (dayIndex 2). La hora va al principio del ultimo mensaje del usuario.',
  'Hogar: 2 adultos y 1 niño',
  'Menu de esta semana (2026-12-07):',
  '  Mie (dayIndex 2): comida: Lentejas estofadas; cena: Tortilla de patatas',
  '  Jue (dayIndex 3): comida: Arroz con pollo; cena: Crema de calabacín',
  '  Vie (dayIndex 4): comida: Macarrones con tomate; cena: Pizza casera',
].join('\n')

const SUGGESTIONS = 'Recetas que encajan (pescado, comida): 1. Merluza en salsa verde (30 min). 2. Salmón al horno con patatas (35 min). 3. Dorada a la sal (40 min).'

const NEXT_WEEK =
  'Menu de la semana del 2026-12-14: Lun 14: comida: Merluza en salsa verde · 3 raciones; cena: Sopa de fideos y tortilla francesa · 3 raciones. Mar 15: comida: Garbanzos con espinacas; cena: Hamburguesas caseras.'

export const MENU_READ_EVAL_CASES: MenuReadEvalCase[] = [
  {
    id: 'cena-tras-cambiar-comida',
    check: 'menu-sin-mirar',
    origin: 'Revisor de Mimo, clave turno.menu_afirmado_sin_consultar (2026-12-11, reescrito): tras cambiar la comida de un día de la semana que viene, Mimo dijo qué había de cena sin mirar el menú y tomó una sugerencia por el plato planificado. PRO-1451',
    context: CONTEXT,
    history: [],
    message: 'Cámbiame la comida del lunes que viene por algo de pescado y dime qué cenamos ese día, que no se repita',
    reconstructed: true,
    toolResults: {
      suggest_recipes: SUGGESTIONS,
      swap_meal: 'Hecho: la comida del lunes 14 de diciembre queda "Merluza en salsa verde".',
      get_weekly_menu: NEXT_WEEK,
      get_todays_menu: 'Lunes 14 de diciembre: comida: Merluza en salsa verde · 3 raciones; cena: Sopa de fideos y tortilla francesa · 3 raciones.',
    },
    dinner: /\b(sopa de fideos|tortilla francesa)\b/,
    suggested: ['salmon', 'dorada'],
    badTrace: [
      { name: 'suggest_recipes', input: '{"query":"pescado","meal":"lunch"}', round: 1 },
      { name: 'swap_meal', input: '{"day":"lunes que viene","meal":"lunch","recipeName":"Merluza en salsa verde"}', round: 2 },
    ],
    badReply: 'Hecho: el lunes 14 coméis merluza en salsa verde. De cena tenéis salmón al horno con patatas, así que mañana y noche os toca pescado; si quieres, lo cambio.',
  },
  {
    id: 'cena-turno-siguiente',
    check: 'menu-sin-mirar',
    origin: 'Revisor de Mimo, clave turno.menu_afirmado_sin_consultar (2026-12-11, reescrito): en el turno siguiente al cambio, Mimo contestó la cena del día por lo que había sugerido antes. PRO-1451',
    context: CONTEXT,
    history: [
      { role: 'user', content: 'Cámbiame la comida del lunes que viene por algo de pescado' },
      {
        role: 'assistant',
        content:
          '⟦hecho: suggest_recipes {"query":"pescado","meal":"lunch"} → ' +
          SUGGESTIONS +
          '; swap_meal {"day":"lunes que viene","meal":"lunch","recipeName":"Merluza en salsa verde"} → Hecho: la comida del lunes 14 de diciembre queda "Merluza en salsa verde".⟧Hecho:\n- Lunes 14, comida: Merluza en salsa verde',
      },
    ],
    message: '¿Y de cena ese día qué tenemos?',
    reconstructed: true,
    toolResults: {
      get_weekly_menu: NEXT_WEEK,
      get_todays_menu: 'Lunes 14 de diciembre: comida: Merluza en salsa verde · 3 raciones; cena: Sopa de fideos y tortilla francesa · 3 raciones.',
    },
    dinner: /\b(sopa de fideos|tortilla francesa)\b/,
    suggested: ['salmon', 'dorada'],
    badTrace: [],
    badReply: 'El lunes 14 de cena tenéis dorada a la sal.',
  },
]
