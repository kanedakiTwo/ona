/**
 * Las hojas «···» del menú y sus opciones (PRO-1174, propuesta
 * `2026-11-11-producto-hojas-del-menu.md` §1): el evento de uso
 * `menu_sheet_action` lleva una hoja (`sheet`) y una opción (`action`) de
 * esta lista cerrada. La web la usa para mandar el evento y la API para
 * validarlo: una opción que no es de su hoja no se guarda.
 *
 * - `comida`: la hoja de una comida con un plato (`MealOptions`).
 * - `comida_varios`: la de una comida con varios platos o con una nota.
 * - `plato`: la hoja del «···» de cada plato de esa lista (PRO-1176).
 * - `vacio`: la de una comida sin plato («Añadir plato» en la tarjeta).
 * - `no_hay`: «El viernes no hay cena» → «Sin plato todavía».
 *   PRO-1177: `vacio` y `no_hay` son la misma hoja, «Sin plato todavía»
 *   (`NoDishSheets`); `vacio` tiene además «Quitar <comida> de este día».
 * - `dia`: el pie del día («Añadir comida», «Este día no cocino» —antes
 *   «Saltar día»—, «Volver a cocinar este día» —antes «Reactivar día»—,
 *   «Levantar veto»).
 * - `semana`: la hoja «···» de la semana (`WeekActionsSheet`).
 * - Hasta PRO-1178 había también `semana_fila`, el menú propio de cada fila
 *   de la vista semana; ahora la fila abre la hoja de la comida y cuenta como ella.
 *
 * Añadir una opción = añadirla aquí, en su hoja (y en specs/feature-usage.md).
 */

/**
 * Las opciones de la hoja de una comida: las comparten `comida` y `comida_varios`.
 * PRO-1175: «Cambiar plato» sigue contando como `elegir_receta` y «Que elija
 * Mimoia» (dentro del buscador) como `cambiar_azar`, para no partir la serie.
 * `mas_opciones` y `ya_hecho` abren sus subhojas.
 */
const MEAL_SHEET_ACTIONS = [
  'ver_receta',
  'elegir_receta',
  'cambiar_azar',
  'mas_opciones',
  'ya_hecho',
  'sobras_si',
  'sobras_no',
  'anadir_plato',
  'fijar',
  'desfijar',
  'vetar',
  'cocinada',
  'desmarcar_cocinada',
  'taper_si',
  'taper_no',
  // PRO-1046: «Lo cocino en el lote del domingo» / «Lo cocino su día».
  'lote_si',
  'lote_no',
  'comensales_menos',
  'comensales_mas',
  'comensales_quitar',
  'quitar_comida',
  // PRO-1186: «Guardar en mi semana tipo» (opens its sheet; the save itself is a `template_changed`).
  'semana_tipo',
] as const

/**
 * PRO-1177 · «Sin plato todavía», la hoja del hueco vacío y de «no hay»:
 * «Elegir receta» (`elegir_receta`; «Que elija Mimoia», dentro, es
 * `cambiar_azar`), «Escribir un plato», «Ya lo tengo hecho» (abre el buscador;
 * la receta elegida cuenta como `congelador` o `taper_nevera`, según el chip),
 * «Quitar <comida> de este día» (solo el hueco vacío) y el enlace a la semana tipo.
 */
const NO_DISH_SHEET_ACTIONS = [
  'elegir_receta',
  'cambiar_azar',
  'escribir_plato',
  'ya_hecho',
  'congelador',
  'taper_nevera',
  'quitar_comida',
  'semana_tipo',
] as const

/**
 * La hoja de una comida con un plato, rehecha según el día (2026-12-11): lo
 * de antes sigue contando igual («Elegir otro» es `elegir_receta`, «Que elija
 * Mimo» `cambiar_azar`, «Ya lo tengo en casa» `ya_hecho`, «Más» `mas_opciones`,
 * el rojo «Hoy no comemos en casa» `quitar_comida`, «Ya la hemos hecho»
 * `cocinada`); lo nuevo:
 * - `cambiar`: hoy, la fila «Cambiar» que abre «Elegir otro» / «Que elija Mimo».
 * - `cocinar`: hoy, «Empezar a cocinar» (el modo cocina).
 * - `cocinamos` / `otra_cosa`: un día pasado, «¿Qué tal fue?».
 * - `repetir`: un día pasado, «Repetirla pronto» (las estrellas de «Repetir a menudo»).
 * - `no_gusta`: en «Más», «No nos gusta esta receta» (el «No es para nosotros» del hogar).
 * - `deshacer` / `veto_aviso`: el aviso tras cambiar el plato, «Deshacer» y
 *   «Que <antiguo> no vuelva esta semana» (el veto de la semana).
 */
const PLATE_SHEET_ACTIONS = ['cambiar', 'cocinar', 'cocinamos', 'otra_cosa', 'repetir', 'no_gusta', 'deshacer', 'veto_aviso'] as const

export const MENU_SHEET_ACTIONS = {
  comida: [...MEAL_SHEET_ACTIONS, ...PLATE_SHEET_ACTIONS],
  comida_varios: [...MEAL_SHEET_ACTIONS, 'ordenar_platos'],
  // PRO-1176: el «···» de cada plato. «Cambiar este plato» cuenta como `elegir_receta` y su «Que elija Mimoia», como `cambiar_azar`.
  plato: ['ver_receta', 'elegir_receta', 'cambiar_azar', 'sobras_si', 'sobras_no', 'vetar', 'quitar_plato', 'editar_nota'],
  vacio: NO_DISH_SHEET_ACTIONS,
  no_hay: NO_DISH_SHEET_ACTIONS,
  // PRO-1177: «Añadir comida» → la comida → «Sin plato todavía» (`no_hay`); ya no lleva sus tápers sueltos.
  dia: ['anadir_comida', 'saltar_dia', 'reactivar_dia', 'levantar_veto'],
  // PRO-1179: no ‹ › nor «Volver a esta semana» (the header has them);
  // `rehacer` opens «Rehacer la semana…», where `regenerar` is «Con mi semana
  // tipo», `favoritas` «Solo con mis favoritas» and `vaciar` «Vaciarla y
  // rellenar a mano». `semana_tipo` is also the desktop header button.
  semana: [
    'semana_tipo',
    'vista_semana',
    'vista_dia',
    'compartir',
    'imprimir',
    'historial',
    'rehacer',
    'regenerar',
    'favoritas',
    'vaciar',
  ],
} as const satisfies Record<string, readonly string[]>

export type MenuSheetName = keyof typeof MENU_SHEET_ACTIONS
export type MenuSheetAction = (typeof MENU_SHEET_ACTIONS)[MenuSheetName][number]

export const MENU_SHEETS = Object.keys(MENU_SHEET_ACTIONS) as MenuSheetName[]

/** Puro: si `action` es una opción de la hoja `sheet`. */
export function isMenuSheetAction(sheet: unknown, action: unknown): sheet is MenuSheetName {
  if (typeof sheet !== 'string' || typeof action !== 'string') return false
  if (!Object.prototype.hasOwnProperty.call(MENU_SHEET_ACTIONS, sheet)) return false
  return (MENU_SHEET_ACTIONS[sheet as MenuSheetName] as readonly string[]).includes(action)
}
