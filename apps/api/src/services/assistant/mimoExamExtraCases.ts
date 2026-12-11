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
]
