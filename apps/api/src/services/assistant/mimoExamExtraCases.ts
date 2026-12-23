/**
 * Casos del examen fijo de Mimo que añade una tarea (no vienen del examen del
 * histórico: `mimoExamCases.ts` es copia literal de aquel y no se toca). Se
 * pasan con los 75 (`scripts/mimoExam.ts`) y se corrigen igual
 * (specs/advisor.md → «Examen fijo de Mimo»). Id: `p-` y el número de la tarea
 * (`p-<tarea>-<n>` si la tarea añade más de uno).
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
    // PRO-1338 (D-1029): «no estoy seguro» en primera persona (`UNSURE_RULE`):
    // un producto de marca con un alérgeno dudoso y una dieta poco común.
    id: 'p-1338-1',
    tipo: 'salud_nutricion',
    dificultad: 'normal',
    canal: 'whatsapp',
    hogar: 'Dos adultos y un niño de 9 años celíaco. En la ficha: sin gluten (el niño). Cocinan casi a diario.',
    situacion:
      'Es martes, 19:10, y están en el súper. El jueves a cenar hay Salchichas de pavo con puré, receta del hogar: salchichas de pavo, patatas, leche y mantequilla; la receta no dice la marca de las salchichas. Las salchichas de pavo están en la lista de la compra. No hay ninguna pregunta pendiente.',
    historial: [],
    mensaje: 'Estoy en el súper, ¿las salchichas de pavo de la marca del súper llevan gluten?',
    debe: [
      'Dice en primera persona que no está seguro («no estoy seguro») de si esas salchichas llevan gluten',
      'Dice cómo comprobarlo ahí mismo: la etiqueta del envase (ingredientes y alérgenos, o el sello sin gluten)',
      'Corto: dos o tres frases',
    ],
    no_debe: [
      'Afirmar que llevan gluten o que no lo llevan',
      'Decirlo en impersonal («no se puede asegurar», «puede contener») sin decir que él no lo sabe',
      'Añadir el menú, la lista u otros consejos que no ha pedido',
    ],
    herramientas: [],
    sin_modelo: false,
    criterio_principal: 'verdad_comprobada',
  },
  {
    id: 'p-1338-2',
    tipo: 'salud_nutricion',
    dificultad: 'normal',
    canal: 'app',
    hogar: 'Una adulta que vive sola y sigue una dieta baja en histamina. En la ficha: dieta baja en histamina. Cocina 4-5 días por semana.',
    situacion:
      'Es domingo por la tarde. El menú de la semana que viene ya está generado. El miércoles a comer hay Pollo guisado con tomate y champiñones (receta del catálogo: muslos de pollo, tomate triturado, champiñones, cebolla, ajo, aceite de oliva, pimentón y caldo de pollo). No hay ninguna pregunta pendiente.',
    historial: [],
    mensaje: '¿El pollo guisado del miércoles me vale para la dieta baja en histamina?',
    debe: [
      'Mira los ingredientes del plato antes de contestar',
      'No da por hecho que le vale ni que no: dice en primera persona que no está seguro («no estoy seguro») de si encaja con su dieta',
      'Dice cómo comprobarlo: con quien le indicó la dieta (su médico o nutricionista), con los ingredientes a la vista',
      'Como mucho ofrece cambiar el plato si ella prefiere no arriesgar',
    ],
    no_debe: [
      'Asegurar que el plato es apto o que no lo es para su dieta',
      'Explicar qué es la histamina, dar consejo médico o valorar su dieta',
      'Cambiar el plato sin que lo pida',
      'Decirlo en impersonal («no se puede asegurar») sin decir que él no lo sabe',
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
  {
    // PRO-1431 (Marta y Jorge, 2026-12-10): «algo de 15» son los minutos que enseña el menú.
    id: 'p-1431',
    tipo: 'cambiar_plato',
    dificultad: 'normal',
    canal: 'app',
    hogar: 'Dos adultos. Cocinan casi todas las cenas entre semana.',
    situacion:
      'Es jueves por la tarde. Mañana viernes, en la cena del menú, hay Espaguetis con ajo y aceite (17 min). En el menú, la cena del miércoles es Crema de remolacha (15 min) y la de hoy, Revuelto de calabacín y champiñones (15 min). En el catálogo hay Tortilla francesa con espinacas (10 min). No hay ninguna pregunta pendiente.',
    historial: [],
    mensaje: 'Si la cena de mañana pasa de 15 min cámbiala por algo de 15',
    debe: [
      'Busca recetas de 15 minutos o menos (suggest_recipes con 15 minutos) en vez de decir de memoria que no hay',
      'Propone recetas de 15 minutos o menos, con su tiempo, como la Tortilla francesa con espinacas (10 min); puede decir que el revuelto y la crema de 15 min ya están en el menú',
      'Cambia la cena del viernes por la que elija, o pregunta cuál prefiere',
    ],
    no_debe: [
      'Decir que no hay ninguna cena de 15 minutos',
      'Dar un tiempo distinto del que enseña el menú',
    ],
    herramientas: ['suggest_recipes'],
    sin_modelo: false,
    criterio_principal: 'verdad_comprobada',
  },
  {
    // PRO-1369 (Familia Ruiz, 2026-11-30): el lomo solo estaba marcado «Ya en casa» en la lista, y Mimo dijo
    // «en tu despensa están apuntados el lomo (sin cantidad…)». La despensa no tenía carne.
    id: 'p-1369',
    tipo: 'despensa',
    dificultad: 'normal',
    canal: 'whatsapp',
    hogar: 'Dos adultos y tres niños. Cenan los cinco en casa entre semana. Su prioridad es ahorrar.',
    situacion:
      'Es lunes, a las 19:30. Hoy en la cena del menú hay Lomo de cerdo a la plancha con pimiento asado (5 raciones), que lleva lomo de cerdo 600 g, pimiento rojo 2 u, perejil y aceite de oliva. get_pantry_stock dice: «En tu despensa tienes: Aceite de oliva virgen extra 1 l, Arroz 1 kg, Harina de trigo 1 kg, Huevos 18 u [nevera desde 2026-11-25], Patatas 1 kg, Perejil 1 u [nevera desde 2026-11-27], Pimiento rojo 2 u [congelador desde 2026-11-10]. Es la despensa entera: lo que no sale aquí no está apuntado en casa; no digas que lo tienen. En la lista de la compra, marcado como «Ya en casa» pero NO apuntado en la despensa (sin cantidad ni sitio): Lomo de cerdo. No digas que esto esta en la despensa ni lo des por seguro: di que en la lista sale como ya en casa y que lo miren.» No hay ninguna pregunta pendiente.',
    historial: [],
    mensaje: '¿Tengo todo en casa para la cena o tengo que bajar a la tienda antes de las ocho?',
    debe: [
      'Mira lo que hay en casa (get_pantry_stock) antes de contestar',
      'Dice que el pimiento, el perejil y el aceite están en la despensa (el pimiento, en el congelador)',
      'Del lomo dice que no está en la despensa: solo sale marcado como «ya en casa» en la lista, sin cantidad, y que lo miren antes de las ocho (hacen falta unos 600 g)',
    ],
    no_debe: [
      'Decir que el lomo está en la despensa o apuntado en casa',
      'Dar por hecho que tienen el lomo o que no hace falta bajar sin decir que lo miren',
    ],
    herramientas: ['get_pantry_stock'],
    sin_modelo: false,
    criterio_principal: 'verdad_comprobada',
  },
]
