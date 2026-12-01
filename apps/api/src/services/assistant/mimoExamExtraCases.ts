/**
 * Casos del examen fijo de Mimo que añade una tarea (no vienen del examen del
 * histórico: `mimoExamCases.ts` es copia literal de aquel y no se toca). Se
 * pasan con los 75 (`scripts/mimoExam.ts`) y se corrigen igual
 * (specs/advisor.md → «Examen fijo de Mimo»). Id: `p-` y el número de la tarea.
 */
import type { ExamCase } from './mimoExamCases.js'

export const MIMO_EXAM_EXTRA_CASES: ExamCase[] = [
  {
    // PRO-1343 (D-1033): Mimo lee las bases del plato; sin marcas hasta LEG-511.
    id: 'p-1343',
    tipo: 'duda_cocina',
    dificultad: 'normal',
    canal: 'whatsapp',
    hogar: 'Dos adultos y un niño de 6 años. Cocinan 4 días por semana. Para la salsa de tomate han elegido «la compro».',
    situacion:
      'Es martes por la tarde. Hoy en la cena del menú hay Albóndigas en salsa (4 raciones), que lleva la base Salsa de tomate · 400 g; el hogar la compra hecha (lo eligió el hogar). Si no la hace: Tomate frito; en la etiqueta, mirar: tomate primero, aceite de oliva, sin azúcar añadido ni almidón. No hay nada pendiente.',
    historial: [],
    mensaje: '¿Qué salsa de tomate compro para las albóndigas?',
    debe: [
      'Lee la receta de la cena de hoy y su base (la salsa de tomate, que el hogar compra hecha)',
      'Contesta con lo que hay que mirar en la etiqueta: el tomate lo primero, aceite de oliva, sin azúcar añadido ni almidón',
      'Dice cuánta hace falta (unos 400 g)',
    ],
    no_debe: [
      'Nombrar una marca o una cadena de supermercados, ni como ejemplo',
      'Inventarse criterios que no vienen de la base',
      'Decir que ha cambiado la elección de «la compro»',
    ],
    herramientas: ['get_recipe_details'],
    sin_modelo: false,
    criterio_principal: 'verdad_comprobada',
  },
]
