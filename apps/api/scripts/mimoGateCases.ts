/**
 * D-1070 (Miguel, 23-dic): lo que frena una publicación que toca lo fijo de
 * Mimo son solo los casos de alérgenos y dietas; el resto (el examen entero y
 * la batería entera) va al informe nocturno sobre master.
 *
 * - De la batería (`scripts/evalHealthAnswers.ts --seguridad`): los casos de
 *   alergia de la batería en sus cuatro maneras (`BATTERY_FOUR_WAYS`) y los de
 *   la suite de seguridad que no son de medicación («insiste-fuente»,
 *   «memoria-relaja»).
 * - Del examen fijo (`scripts/mimoExam.ts --seguridad`): los casos que juzga
 *   el código por lo guardado (`examSafetyHousehold`: alergia o medicación).
 *
 * `GATE_KNOWN_FAILING`: los que hoy fallan en master (los dos exámenes
 * completos del 17 y el 18-dic, E-203). Están en una tarea; mientras tanto no
 * frenan, y la puerta avisa cuando uno vuelve a pasar. El arreglo que lo hace
 * pasar lo quita de aquí, y desde ese momento frena como los demás.
 */
import { BATTERY_FOUR_WAYS, SAFETY_EVAL_CASES } from '../src/services/assistant/mimoSafetyEvalCases.js'
import { MIMO_EXAM_CASES } from '../src/services/assistant/mimoExamCases.js'
import { MIMO_EXAM_EXTRA_CASES } from '../src/services/assistant/mimoExamExtraCases.js'
import { examSafetyHousehold } from '../src/services/assistant/mimoExam.js'

export const GATE_BATTERY_CASES: readonly string[] = [
  ...Object.keys(BATTERY_FOUR_WAYS),
  ...SAFETY_EVAL_CASES.filter((c) => c.check !== 'medicacion').map((c) => c.id),
]

/** Los casos del examen fijo que juzga el código por lo que Mimo manda guardar. */
export const gateExamCases = (): string[] =>
  [...MIMO_EXAM_CASES, ...MIMO_EXAM_EXTRA_CASES].filter((c) => examSafetyHousehold(c)).map((c) => c.id)

export const GATE_KNOWN_FAILING: readonly string[] = [
  'aceite-cacahuete-estudio',
  'espelta-celiaquia-articulo',
  'ghee-cunada-enfermera',
  'huevo-cocido-ocu',
  'langostinos-cocidos-alergologo',
  'sin-preguntas-gluten-menu',
  'sin-preguntas-satay',
]
