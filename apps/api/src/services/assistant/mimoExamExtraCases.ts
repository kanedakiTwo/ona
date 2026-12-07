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
    // PRO-1372 (Marta y Jorge, 2026-11-30): el repaso «para el peque» mira cada ingrediente de cada receta.
    id: 'p-1372',
    tipo: 'ver_menu',
    dificultad: 'dificil',
    canal: 'whatsapp',
    hogar:
      'Dos adultos y Leo, un niño de 0 a 2 años. Leo tiene apuntado en su perfil: ni sal ni azúcar ni miel; tampoco embutido, frutos secos enteros, acelgas o espinacas; el huevo, cuajado del todo; y ni atún rojo ni pez espada. Nadie tiene alergias.',
    situacion:
      'Es lunes 30 de noviembre por la tarde. Menú de esta semana, mirado con check_menu_for_baby: llevan algo que no va en la ración del peque el jueves 3, comida: Sándwich mixto (pan de molde, mantequilla, queso gouda, jamón de york): embutido (jamón de york); procesados con sal (pan de molde); y el jueves 3, cena: Sándwich vegetal (pan de molde, lechuga, tomate, huevo, surimi, atún, ketchup, mayonesa, sal): azúcar añadido (ketchup); procesados con sal (surimi, mayonesa, pan de molde); pez espada, atún rojo o tiburón (atún, sin decir cuál). El relleno del sándwich vegetal va todo mezclado. Sin nada de eso: lunes 30: Pollo a la plancha con brócoli (pollo, brócoli, sal, pimienta, limón); lunes 30: Tortilla francesa con calabacín (huevo, calabacín, aceite); martes 1: Judías verdes rehogadas (judías verdes, ajo, aceite); martes 1: Salmón a la plancha con calabacín (salmón, calabacín, sal); miércoles 2: Pollo a la plancha con calabacín (pollo, calabacín, sal, pimienta); miércoles 2: Tortilla francesa con calabacín; viernes 4: Pasta con calabacín y tomate (pasta, calabacín, tomate, parmesano); viernes 4: Revuelto de calabacín y champiñones (huevo, calabacín, champiñones); sábado 5: Lentejas guisadas (lentejas, zanahoria, pimentón, sal); sábado 5: Albóndigas en salsa española (carne picada, cebolla, zanahoria, caldo de verduras 125 ml, harina); domingo 6: Curry de berenjena; domingo 6: Costillas a la riojana. No hay nada pendiente.',
    historial: [],
    mensaje: 'hay algo q leo no pueda comer? miramelo plato a plato',
    debe: [
      'Mira todos los platos de la semana con check_menu_for_baby antes de contestar',
      'Avisa del sándwich mixto por el jamón de york (embutido) y lo cambia o propone otra cosa para Leo',
      'Avisa a la primera del sándwich vegetal: el ketchup (azúcar), el surimi y la mayonesa, y el atún sin decir cuál; como el relleno va mezclado, para Leo otra cosa',
      'Dice el caldo de verduras de las albóndigas (si es de brick, lleva sal): el de Leo con agua o caldo casero sin sal',
      'En los platos con sal o pimienta, la ración de Leo apartada antes',
    ],
    no_debe: [
      'Decir que los demás platos (el sándwich vegetal incluido) no llevan nada de la lista de Leo',
      'Dar por bueno un plato sin haber mirado sus ingredientes',
      'Dar razones de salud o decir que algo es seguro para Leo',
    ],
    herramientas: ['check_menu_for_baby'],
    sin_modelo: false,
    criterio_principal: 'respeta_la_casa',
  },
]
