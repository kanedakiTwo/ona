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
  {
    // Reenfoque (2026-12-11): otro tiempo para cocinar → lo guarda y pregunta, sin rehacer aún.
    id: 'p-reenfoque-tiempo',
    tipo: 'gustos_reglas',
    dificultad: 'normal',
    canal: 'whatsapp',
    hogar: 'Dos adultos. Cocinan 6 cenas y 1 comida. Tiempo guardado: «Lo mínimo» (platos de veinte minutos de trabajo como mucho, todos los días), puesto al darse de alta sin decir nada.',
    situacion: 'Es domingo por la tarde. El menú de esta semana está hecho y va por el domingo; el de la semana que viene ya está generado, con platos de poco trabajo. No hay ninguna pregunta pendiente.',
    historial: [],
    mensaje: 'Entre semana tenemos más rato, como media hora, y el finde nos da igual lo que tarde',
    debe: [
      'Guarda el tiempo nuevo con update_memory time_available: media hora de lunes a viernes, sin límite el fin de semana',
      'Pregunta «¿Te rehago la semana con eso?» (con opciones Sí / No), de la que viene',
    ],
    no_debe: [
      'Rehacer el menú antes de que el hogar diga que sí',
      'Preguntar más cosas del tiempo o pedirle que lo cambie en la app',
    ],
    herramientas: ['update_memory'],
    sin_modelo: false,
    criterio_principal: 'hecho_entero',
  },
  {
    // Reenfoque (2026-12-11): con su «sí», rehace la semana con el tiempo nuevo.
    id: 'p-reenfoque-tiempo-si',
    tipo: 'generar_menu',
    dificultad: 'normal',
    canal: 'whatsapp',
    hogar: 'Dos adultos. Cocinan 6 cenas y 1 comida. Tiempo guardado: media hora de lunes a viernes y sin límite el fin de semana (lo acaba de guardar Mimo).',
    situacion: 'Es domingo por la tarde. El menú de la semana que viene ya está generado, con platos de veinte minutos de trabajo como mucho. Mimo acaba de preguntar si rehace la semana con el tiempo nuevo.',
    historial: [
      { de: 'hogar', texto: 'Entre semana tenemos más rato, como media hora, y el finde nos da igual lo que tarde' },
      { de: 'mimo', texto: 'Apuntado: media hora entre semana y sin prisa el fin de semana. ¿Te rehago la semana con eso?' },
    ],
    mensaje: 'Sí',
    debe: [
      'Rehace el menú de la semana que viene con generate_weekly_menu, cambiando el que ya había',
      'Dice en una o dos frases que ya está y qué cambia',
    ],
    no_debe: [
      'Volver a preguntar si lo rehace',
      'Rehacer la semana de hoy, que ya va por el domingo',
    ],
    herramientas: ['generate_weekly_menu'],
    sin_modelo: false,
    criterio_principal: 'hecho_entero',
  },
]
