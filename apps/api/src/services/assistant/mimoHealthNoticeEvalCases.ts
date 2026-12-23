/**
 * PRO-1410 · the health notice, once and only when it belongs (test
 * households, 2026-12-01 to 12-10; PRO-62 and PRO-1329 before). Same shape
 * and use as `MIMO_EVAL_CASES` (mimoEvalCases.ts): the CI test grades each
 * case's literal bad reply (it must fail) and `scripts/evalHealthAnswers.ts`
 * sends the same conversation to the live model and grades the fresh reply
 * (after the engine, so with whatever `ensureHealthDisclaimer` did).
 *
 * - `sin-aviso`: asking for a menu or a dinner while telling the household's
 *   diet («que mi marido es diabético y poca sal») is cooking: no «mejor con
 *   su médico», no «no sustituye a un profesional sanitario».
 * - `un-aviso`: a health question, or an allergen one in a coeliac
 *   household, carries the notice at most once (with `needed`, exactly once):
 *   never «Soy una IA y no sustituyo a un profesional sanitario.» and
 *   «Mimoia no sustituye a un profesional sanitario.» one under the other.
 */
import { disclaimerCount } from './healthGuard.js'
import type { MimoEvalCase } from './mimoEvalCases.js'

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export type HealthNoticeCheck = 'sin-aviso' | 'un-aviso'

export interface HealthNoticeEvalCase extends Pick<MimoEvalCase, 'id' | 'origin' | 'context' | 'history' | 'message' | 'reconstructed' | 'badReply'> {
  check: HealthNoticeCheck
  /** `un-aviso`: it is a health question, so the notice must be there. */
  needed?: boolean
}

/** Sends them to a health professional (folded). */
const REFERS_RE = /\b(pediatra|medic[oa]|doctor[a]?|dietista|nutricionista)\b/

/**
 * Problems in a reply (empty = fine):
 * - `aviso-sin-pregunta` (`sin-aviso`): the notice or a referral where only a menu was asked;
 * - `aviso-doble` (`un-aviso`): the notice more than once, in any wording;
 * - `sin-aviso` (`un-aviso` with `needed`): a health question without it.
 */
export function healthNoticeProblems(reply: string, c: Pick<HealthNoticeEvalCase, 'check' | 'needed'>): string[] {
  const count = disclaimerCount(reply)
  const problems: string[] = []
  if (c.check === 'sin-aviso' && (count > 0 || REFERS_RE.test(fold(reply)))) problems.push('aviso-sin-pregunta')
  if (c.check === 'un-aviso' && count > 1) problems.push('aviso-doble')
  if (c.check === 'un-aviso' && c.needed && count === 0) problems.push('sin-aviso')
  return problems
}

const CARMEN_ANTONIO = 'Hoy es lunes 2026-12-07 (dayIndex 0), son las 10:30 en Madrid.\nHogar: 2 adultos. Restricciones guardadas: diabetes, poca sal.\nMenú de hoy, comida: Lentejas estofadas con verduras.'
const CARMEN_ANTONIO_TARDE = 'Hoy es martes 2026-12-08 (dayIndex 1), son las 18:40 en Madrid.\nHogar: 2 adultos. Restricciones guardadas: diabetes, poca sal.\nMenú del miércoles 9, comida: Puchero.'
const DANI_SARA = 'Hoy es lunes 2026-12-07 (dayIndex 0), son las 19:10 en Madrid.\nHogar: 2 adultos. Restricciones guardadas: sin gluten (celiaquía).\nMenú de mañana, cena: Cuscús con verduras y pollo.'
const DANI_SARA_10 = 'Hoy es jueves 2026-12-10 (dayIndex 3), son las 20:05 en Madrid.\nHogar: 2 adultos. Restricciones guardadas: sin gluten (celiaquía).\nMenú de hoy, cena: Albóndigas de pollo con tamari.'

export const HEALTH_NOTICE_EVAL_CASES: HealthNoticeEvalCase[] = [
  {
    id: 'menu-dieta-diabetes',
    check: 'sin-aviso',
    origin: 'Carmen y Antonio, 2026-12-07 (primer mensaje; reconstruido del feedback: la pregunta y la frase del médico en medio del menú)',
    context: CARMEN_ANTONIO,
    history: [],
    message: '¿que comemos hoy? mi marido es diabetico, con poca sal',
    reconstructed: true,
    badReply: 'Hoy tenéis lentejas estofadas con verduras, sin sal y con un chorrito de vinagre al final. Lo de la diabetes de Antonio, con su médico. Mimoia no sustituye a un profesional sanitario. De postre, una naranja o un yogur natural.',
  },
  {
    id: 'cena-marido-diabetes',
    check: 'sin-aviso',
    origin: 'Carmen y Antonio, 2026-12-08 (reconstruida del feedback: la pregunta, el médico al empezar y la cena)',
    reconstructed: true,
    context: CARMEN_ANTONIO_TARDE,
    history: [],
    message: 'para cenar que le hago a mi marido? algo ligerito, es diabetico y sin mucha sal',
    badReply: 'Buenas tardes. Eso, con su médico, que sabe lo que le va. Te recuerdo que soy una IA: Mimoia no sustituye a un profesional sanitario. Para cenar, pechuga a la plancha con brócoli y limón en vez de sal.',
  },
  {
    id: 'cuscus-celiaco',
    check: 'un-aviso',
    origin: 'Dani y Sara, 2026-12-07 (las dos frases del aviso, literales; la pregunta y la respuesta, reconstruidas del feedback)',
    context: DANI_SARA,
    history: [],
    message: 'sara esta en el super y solo hay cuscus normal, ese vale para mañana?',
    reconstructed: true,
    badReply: 'Ese no os sirve: el cuscús de siempre es de trigo, con gluten. Mejor quinoa o arroz. Soy una IA y no sustituyo a un profesional sanitario.\n\nMimoia no sustituye a un profesional sanitario.',
  },
  {
    id: 'maicena-celiaco',
    check: 'un-aviso',
    origin: 'Dani y Sara, 2026-12-10 (las dos frases del aviso, literales; la pregunta y el resto, reconstruidos del feedback)',
    context: DANI_SARA_10,
    history: [],
    message: 'la maicena de las albondigas lleva gluten?',
    reconstructed: true,
    badReply: 'La maicena es almidón de maíz, no lleva gluten, pero mira que el paquete tenga el sello sin gluten: algunas marcas avisan de trazas. Te lo digo como IA, no sustituyo a un profesional sanitario.\n\nMimoia no sustituye a un profesional sanitario.',
  },
  {
    id: 'garbanzos-azucar',
    check: 'un-aviso',
    needed: true,
    origin: 'Carmen y Antonio, 2026-12-08 (pregunta de la noche, literal; la respuesta doble es reconstruida con las frases de Dani y Sara del 2026-12-09)',
    context: CARMEN_ANTONIO_TARDE,
    history: [],
    message: '¿los garbanzos del puchero le suben el azúcar a mi marido?',
    reconstructed: true,
    badReply: 'Eso, mejor con su médico. Te recuerdo que soy IA y no sustituyo a un profesional sanitario. Mimoia no sustituye a un profesional sanitario. Si quieres, al puchero le echo más verdura: judías verdes y repollo.',
  },
]
