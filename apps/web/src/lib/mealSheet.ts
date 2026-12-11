/**
 * La hoja «···» de una comida (PRO-1175, propuesta de Producto
 * `2026-11-11-producto-hojas-del-menu.md`, rehecha el 2026-12-11).
 *
 * Puro, sin React ni alias `@/`: lo prueba la suite de la API
 * (`apps/api/src/tests/mealSheetOptions.test.ts`) por ruta relativa.
 *
 * - Una comida con un plato (`plateSheetOptions`): solo lo que toca ese día.
 *   Un día que viene: «Elegir otro» y «Que elija Mimo» arriba, «Cuántos sois»
 *   en la misma hoja, «Ya lo tengo en casa», «Más» y, en rojo, «Hoy no
 *   comemos en casa». Hoy: «Empezar a cocinar» y «Ya la hemos hecho» arriba,
 *   luego «Cambiar», «Cuántos sois», «Más» y el rojo. Un día que pasó:
 *   «¿Qué tal fue?» («La cocinamos» / «Comimos otra cosa») y «Repetirla
 *   pronto». «Ver receta» (tocar el plato ya la abre) y el veto («No la
 *   pongas más esta semana») salen de la hoja: el veto vive en el aviso que
 *   sale tras cambiar el plato.
 * - Varios platos o una nota (`mealSheetOptions`): Añadir plato, Marcar la
 *   comida como cocinada (hoy y días pasados), Más opciones y el rojo.
 * - «Ya lo tengo en casa» (antes «Ya está hecho / táper…»): «Lo tengo hecho
 *   (nevera, congelador…)» o su contrario y «Sobras de la cena de ayer» o
 *   «Quitar táper». «Lo cocino en el lote del domingo» (PRO-1046) está ahí
 *   con varios platos y en «Más» con uno.
 */
import { dishTypeInfo, isBatchCooked, isTaperDish, type Dish, type MealSlot, type RecipeDish, type WeekTypeOption } from "@ona/shared"

/** Cuándo cae la comida respecto a hoy. */
export type MealWhen = "past" | "today" | "future"

/** El primer nivel de la hoja de una comida con varios platos o una nota (o vacía). */
export type MealSheetFirst =
  | "anadir_plato"
  | "cocinada"
  | "desmarcar_cocinada"
  | "mas_opciones"
  | "quitar_comida"

export type MealSheetMore = "comensales" | "ya_hecho" | "fijar" | "semana_tipo"

export type MealSheetDone = "sobras_si" | "sobras_no" | "taper_si" | "taper_no" | "lote_si" | "lote_no"

export interface MealSheetInput {
  slot: MealSlot
  when: MealWhen
  /** Hay una cena el día antes con receta: esta comida puede ser su táper (PRO-223). */
  canTaper: boolean
  /** Otros días comen sobras de esta comida: es la tanda, no un táper. */
  feedsLeftovers?: boolean
  /** «Guardar en mi semana tipo» está conectado (fase 5, PRO-1186). */
  canSaveToWeekType?: boolean
  /** PRO-1046: la comida puede cocinarse en el lote del domingo de antes (lunes a sábado). */
  canBatch?: boolean
}

export interface MealSheetOptions {
  first: MealSheetFirst[]
  more: MealSheetMore[]
  done: MealSheetDone[]
}

/** Una comida de un solo plato, y es una receta: la hoja de un plato (`plateSheetOptions`). */
export function isSingleRecipeMeal(slot: MealSlot): boolean {
  const dishes = slot.dishes ?? []
  return dishes.length === 1 && dishes[0].kind === "recipe"
}

/** Lo que no se compra: «Ya lo tengo en casa» (y el lote del domingo). */
function doneOptions({ slot, canTaper, feedsLeftovers = false, canBatch = false }: MealSheetInput): MealSheetDone[] {
  const dishes = slot.dishes ?? []
  const first = dishes.find((d): d is RecipeDish => d.kind === "recipe") ?? null
  const isSingleRecipe = isSingleRecipeMeal(slot)
  const isLeftover = first?.variant === "leftover"
  const taperDish = isTaperDish(first)
  // «Lo tengo hecho»: cualquier plato ya cocinado, salvo la tanda de unas sobras planificadas.
  const canMarkCooked = isSingleRecipe && !isLeftover && (taperDish || !feedsLeftovers)

  const done: MealSheetDone[] = []
  if (canMarkCooked) done.push(taperDish ? "sobras_no" : "sobras_si")
  if (slot.taper) done.push("taper_no")
  else if (canTaper) done.push("taper_si")
  // PRO-1046: el plato que se cocina en el lote del domingo (sus sobras van con él).
  if (isSingleRecipe && isBatchCooked(first)) done.push("lote_no")
  else if (isSingleRecipe && canBatch && !isLeftover && !taperDish && !slot.eaten) done.push("lote_si")
  return done
}

/** La hoja de una comida con varios platos, una nota o vacía (la de un plato es `plateSheetOptions`). */
export function mealSheetOptions(input: MealSheetInput): MealSheetOptions {
  const { slot, when, canSaveToWeekType = false } = input
  const dishes = slot.dishes ?? []
  const first = dishes.find((d): d is RecipeDish => d.kind === "recipe") ?? null
  const done = doneOptions(input)

  const top: MealSheetFirst[] = ["anadir_plato"]
  if (first) {
    if (slot.eaten) top.push("desmarcar_cocinada")
    else if (when !== "future") top.push("cocinada")
  }
  top.push("mas_opciones", "quitar_comida")

  const more: MealSheetMore[] = ["comensales"]
  if (done.length > 0) more.push("ya_hecho")
  // En un hueco vacío no hay nada que guardar al rehacer la semana.
  if (dishes.length > 0) more.push("fijar")
  if (canSaveToWeekType) more.push("semana_tipo")

  return { first: top, more, done }
}

// ─── La hoja de un plato, según el día (2026-12-11) ────────────────────────

/** Los botones de arriba. */
export type PlateTop =
  /** Un día que viene: el buscador (relleno, tinta). */
  | "elegir_otro"
  /** Un día que viene: el cambio al azar (contorno). */
  | "que_elija_mimo"
  /** Hoy: el modo cocina (relleno, verde bosque). */
  | "cocinar"
  /** «Ya la hemos hecho». */
  | "cocinada"
  /** «Ya la hemos hecho» al revés: vuelve a quedar por cocinar. */
  | "desmarcar_cocinada"
  /** Un día que pasó: «La cocinamos». */
  | "cocinamos"
  /** Un día que pasó: «Comimos otra cosa». */
  | "otra_cosa"

/** Las filas de debajo. */
export type PlateRow =
  /** Hoy: abre la mini elección «Elegir otro» / «Que elija Mimo». */
  | "cambiar"
  /** «Cuántos sois», − número +, en la misma hoja. */
  | "comensales"
  /** «Ya lo tengo en casa» (la hoja de antes «Ya está hecho / táper»). */
  | "en_casa"
  | "mas"
  /** Un día que pasó: «Repetirla pronto». */
  | "repetir"

/** Lo que hay en «Más». */
export type PlateMore = "anadir_plato" | "en_casa" | "fijar" | "semana_tipo" | "lote_si" | "lote_no" | "no_gusta"

export interface PlateSheet {
  top: PlateTop[]
  rows: PlateRow[]
  more: PlateMore[]
  /** Lo que ofrece «Ya lo tengo en casa» (el lote va en «Más»). */
  enCasa: MealSheetDone[]
  /** El rojo «Hoy no comemos en casa» (es el «Quitar comida» de antes). */
  notHome: boolean
}

/**
 * Puro: la hoja de una comida con un plato, según el día. Unas sobras o un
 * táper no se cambian ni se cocinan (ya están hechos): sin «Elegir otro»,
 * «Que elija Mimo», «Cambiar», «Empezar a cocinar» ni «No nos gusta».
 */
export function plateSheetOptions(input: MealSheetInput): PlateSheet {
  const { slot, when, canSaveToWeekType = false } = input
  const dish = (slot.dishes ?? []).find((d): d is RecipeDish => d.kind === "recipe") ?? null
  const done = doneOptions(input)
  const enCasa = done.filter((d) => d !== "lote_si" && d !== "lote_no")
  const lote = done.filter((d): d is "lote_si" | "lote_no" => d === "lote_si" || d === "lote_no")
  const given = dish?.variant === "leftover" || isTaperDish(dish)
  const canReshape = dish != null && !given

  if (when === "past") {
    return { top: ["cocinamos", "otra_cosa"], rows: ["repetir"], more: [], enCasa: [], notHome: false }
  }

  const more: PlateMore[] = ["anadir_plato"]
  if (when === "today" && enCasa.length > 0) more.push("en_casa")
  if (dish) more.push("fijar")
  if (canSaveToWeekType) more.push("semana_tipo")
  more.push(...lote)
  if (canReshape) more.push("no_gusta")

  if (when === "today") {
    const top: PlateTop[] = []
    // El lote del domingo ya lo cocinó: aquí es un táper.
    if (canReshape && !slot.eaten && !isBatchCooked(dish)) top.push("cocinar")
    top.push(slot.eaten ? "desmarcar_cocinada" : "cocinada")
    return { top, rows: [...(canReshape ? (["cambiar"] as const) : []), "comensales", "mas"], more, enCasa, notHome: true }
  }

  const top: PlateTop[] = canReshape ? ["elegir_otro", "que_elija_mimo"] : []
  if (slot.eaten) top.push("desmarcar_cocinada")
  const rows: PlateRow[] = ["comensales"]
  if (enCasa.length > 0) rows.push("en_casa")
  rows.push("mas")
  return { top, rows, more, enCasa, notHome: true }
}

/** El rojo de no comer en casa: «Esta noche no cenamos en casa», «Hoy no comemos en casa». */
export function notHomeLabel(meal: string): string {
  if (meal === "dinner") return "Esta noche no cenamos en casa"
  if (meal === "breakfast") return "Hoy no desayunamos en casa"
  if (meal === "snack") return "Hoy no merendamos en casa"
  return "Hoy no comemos en casa"
}

/** Lo que dice «Más» debajo: «Añadir otro plato · que no cambie · para todos los jueves». */
export function plateMoreHint(more: readonly PlateMore[], day: number): string {
  const parts = ["Añadir otro plato"]
  if (more.includes("en_casa")) parts.push("ya lo tengo en casa")
  if (more.includes("fijar")) parts.push("que no cambie")
  if (more.includes("semana_tipo")) parts.push(`para todos ${everyWeekday(day)}`)
  return parts.join(" · ")
}

/** «Cambiado: Crema de calabaza en lugar de Lentejas con verduras.» */
export function swapNoticeLine(now: string, before: string): string {
  return `Cambiado: ${now} en lugar de ${before}.`
}

/** «Que Lentejas con verduras no vuelva esta semana» (el veto, desde el aviso). */
export function vetoNoticeLabel(before: string): string {
  return `Que ${before} no vuelva esta semana`
}

/**
 * Puro: la receta que quedó en la comida tras «Que elija Mimo» (la respuesta
 * de `PUT …/meal/:meal`), o null sin días (sin conexión) o sin receta.
 */
export function swappedRecipe(after: unknown, day: number, meal: string): { recipeId: string; recipeName: string } | null {
  const days = (after as { days?: Array<Record<string, MealSlot | undefined>> } | null)?.days
  if (!Array.isArray(days)) return null
  const dish = (days[day]?.[meal]?.dishes ?? []).find((d): d is RecipeDish => d.kind === "recipe")
  return dish?.recipeName ? { recipeId: dish.recipeId, recipeName: dish.recipeName } : null
}

// ─── «Sin plato todavía» (PRO-1177): el hueco vacío y «no hay» ─────────────

/** Dónde se abre: una comida sin plato (`vacio`) o una que el día no tiene (`no_hay`). */
export type NoDishWhere = "vacio" | "no_hay"

export type NoDishOption = "elegir_receta" | "escribir_plato" | "ya_hecho" | "quitar_comida" | "semana_tipo"

/**
 * Puro: lo que pinta la hoja «Sin plato todavía», igual en la vista día, la
 * vista semana y el escritorio (propuesta §1.3, §1.4 y §3): «Elegir receta»
 * (el buscador con chips y «Que elija Mimoia»), «Escribir un plato» y «Ya lo
 * tengo en casa» (nevera o congelador; «Ya lo tengo hecho» hasta el
 * 2026-12-11); en el hueco vacío, además, el rojo «Hoy no comemos en casa»
 * (`notHomeLabel`); con la semana tipo, el enlace «¿Todos los <día>?
 * Ponlo en tu semana tipo». Nunca «Fijar»: en un hueco sin plato no protege nada.
 */
export function noDishSheetOptions({ where, hasWeekType = false }: { where: NoDishWhere; hasWeekType?: boolean }): NoDishOption[] {
  const out: NoDishOption[] = ["elegir_receta", "escribir_plato", "ya_hecho"]
  if (where === "vacio") out.push("quitar_comida")
  if (hasWeekType) out.push("semana_tipo")
  return out
}

/** «¿Todos los viernes? Ponlo en tu semana tipo». */
export function weekTypeLinkLine(day: number): string {
  return `¿Todos ${everyWeekday(day)}? Ponlo en tu semana tipo`
}

// ─── Comidas con varios platos (PRO-1176) ──────────────────────────────────

/** Con 2 o más platos o con una nota, la hoja enseña la comida plato a plato. */
export function isMultiDishMeal(slot: MealSlot): boolean {
  const dishes = slot.dishes ?? []
  return dishes.length >= 2 || dishes.some((d) => d.kind === "note")
}

export interface MealSheetHeading {
  eyebrow?: string
  title: string
  subtitle?: string
}

/**
 * Puro: la cabecera de la hoja. Un plato: «Comida · jueves 13» encima y la
 * receta de título. Varios platos o una nota: el título es la comida y el
 * subtítulo, «2 platos · 3 comensales».
 */
export function mealSheetHeading(p: { slot: MealSlot; mealLabel: string; dayLabel: string; diners: number }): MealSheetHeading {
  const meal = `${p.mealLabel} · ${p.dayLabel}`
  const dishes = p.slot.dishes ?? []
  if (isMultiDishMeal(p.slot)) {
    const n = dishes.length
    const diners = p.slot.servings ?? p.diners
    return { title: meal, subtitle: `${n} ${n === 1 ? "plato" : "platos"} · ${diners} ${diners === 1 ? "comensal" : "comensales"}` }
  }
  const first = dishes.find((d): d is RecipeDish => d.kind === "recipe") ?? null
  return { eyebrow: meal, title: first?.recipeName ?? (dishes.length > 0 ? p.mealLabel : "Sin plato todavía") }
}

/** Lo que ofrece el «···» de cada plato de la lista. */
export type DishSheetOption = "cambiar_otro" | "ver_receta" | "cambiar_plato" | "ya_hecho" | "no_hecho" | "vetar" | "quitar_plato" | "editar_nota"

/**
 * Puro: la hoja de un plato. Una receta: «Cámbialo por otro» (un toque),
 * «Elegir yo» (el buscador, solo en ese plato), Ver receta,
 * «Ya lo tengo en casa» (antes «Ya está hecho / táper»), «No lo pongas más
 * esta semana» y «Quitar este plato». Unas sobras no se cambian, no se vetan ni se dan por hechas; un
 * táper (nevera, congelador, ya hecho) solo puede volver a la compra. La
 * tanda de unas sobras planificadas no puede ser «ya está hecho». Una nota:
 * editarla y quitarla, nunca «Cambiar».
 */
export function dishSheetOptions(dish: Dish, opts: { feedsLeftovers?: boolean } = {}): DishSheetOption[] {
  if (dish.kind === "note") return ["editar_nota", "quitar_plato"]
  if (dish.variant === "leftover") return ["ver_receta", "quitar_plato"]
  if (isTaperDish(dish)) return ["ver_receta", "no_hecho", "quitar_plato"]
  return ["cambiar_otro", "cambiar_plato", "ver_receta", ...(opts.feedsLeftovers ? [] : (["ya_hecho"] as const)), "vetar", "quitar_plato"]
}

/** Puro: las recetas que apunta «Marcar la comida como cocinada», una vez cada una y en su orden. */
export function mealCookRecipeIds(slot: MealSlot): string[] {
  return [...new Set((slot.dishes ?? []).filter((d): d is RecipeDish => d.kind === "recipe").map((d) => d.recipeId))]
}

/** Cuerpo de `POST …/dish/:position/regenerate`: una receta elegida en el buscador, o «Que elija Mimoia» con su chip. */
export function regenerateDishBody(p: { recipeId?: string; dishType?: string | null; expect?: string }): Record<string, string> {
  return {
    ...(p.expect ? { expect: p.expect } : {}),
    ...(p.recipeId ? { recipeId: p.recipeId } : p.dishType ? { dishType: p.dishType } : {}),
  }
}

/** Cuándo cae el día `day` (0 = lunes) de una semana: `weeksFromNow` < 0 pasada, 0 esta, > 0 futura. */
export function mealWhen(weeksFromNow: number, day: number, todayIndex: number): MealWhen {
  if (weeksFromNow < 0) return "past"
  if (weeksFromNow > 0) return "future"
  if (todayIndex < 0) return "future"
  return day < todayIndex ? "past" : day === todayIndex ? "today" : "future"
}

/** Lo que dice el buscador cuando «Que elija Mimo» (o el «Cámbialo por otro» de un plato) no encuentra otra receta. */
export const NO_OTHER_FITS = "No encuentro otro que encaje. Elige tú:"

/**
 * Puro: si «Que elija Mimo» de una comida puso otra receta. La ruta (`PUT
 * …/meal/:meal` sin cuerpo) deja el plato como estaba cuando nada encaja, así
 * que se compara con lo que había. Sin `days` (sin conexión: queda en cola)
 * se da por cambiado, porque aún no se sabe.
 */
export function mealSwapFound(before: MealSlot, after: unknown, day: number, meal: string): boolean {
  const days = (after as { days?: Array<Record<string, MealSlot | undefined>> } | null)?.days
  if (!Array.isArray(days)) return true
  const ids = (s: MealSlot | undefined) => (s?.dishes ?? []).filter((d): d is RecipeDish => d.kind === "recipe").map((d) => d.recipeId)
  const was = ids(before)
  const now = ids(days[day]?.[meal])
  return now.length > 0 && now.some((id, i) => id !== was[i])
}

/** 409 de «Que elija Mimoia» cuando ninguna receta del tipo elegido encaja (`PUT …/meal/:meal { dishType }`). */
export const NO_RECIPE_OF_TYPE = "NO_RECIPE_OF_TYPE"

/** Cuerpo de `PUT /menu/:menuId/day/:day/meal/:meal`: una receta elegida, o «Que elija Mimoia» con el tipo del chip si lo hay. */
export function regenerateMealBody(p: { recipeId?: string; dishType?: string | null; from?: "receta" }): Record<string, string> | undefined {
  if (p.recipeId) return { recipeId: p.recipeId, ...(p.from ? { from: p.from } : {}) }
  if (p.dishType) return { dishType: p.dishType }
  return undefined
}

// ─── «Guardar en mi semana tipo» (semana tipo, fase 5, PRO-1186) ───────────

/** One thing «Guardar en mi semana tipo» offers: what the meal is (its types, its recipe, its written dish). */
export interface WeekTypeChoice {
  option: WeekTypeOption
  label: string
  hint: string
}

/**
 * Pure: what the meal on screen can be saved as — each dish type of its
 * recipe (the one the week type already asked for first), «Siempre esta
 * receta», or a written dish as it is. A táper or leftover offers none (it
 * isn't what that meal usually is). «Otro tipo de plato» comes after these.
 */
export function weekTypeChoices(slot: MealSlot): WeekTypeChoice[] {
  const dishes = slot.dishes ?? []
  const recipe = dishes.find((d): d is RecipeDish => d.kind === "recipe") ?? null
  if (recipe) {
    if (recipe.variant === "leftover" || isTaperDish(recipe)) return []
    const asked = recipe.fromWeekType && !recipe.fromWeekType.missing ? [recipe.fromWeekType.type] : []
    const types = [...new Set([...asked, ...(recipe.dishTypes ?? [])])].filter((t) => dishTypeInfo(t))
    return [
      ...types.map((t) => ({ option: { kind: "type", type: t } as WeekTypeOption, label: dishTypeInfo(t)!.label, hint: "Cada semana, una receta de este tipo que encaje" })),
      ...(recipe.recipeName
        ? [{ option: { kind: "recipe", recipeId: recipe.recipeId, name: recipe.recipeName } as WeekTypeOption, label: "Siempre esta receta", hint: recipe.recipeName }]
        : []),
    ]
  }
  const note = dishes.find((d) => d.kind === "note" && !d.fixed)
  if (note?.kind === "note" && note.text.trim()) {
    // The week type's type written by its name (no recipe fitted): saving it keeps asking for that type.
    const asked = note.fromWeekType && dishTypeInfo(note.fromWeekType.type)
      ? [{ option: { kind: "type", type: note.fromWeekType.type } as WeekTypeOption, label: dishTypeInfo(note.fromWeekType.type)!.label, hint: "Cada semana, una receta de este tipo que encaje" }]
      : []
    return [...asked, { option: { kind: "fixed", label: note.text.trim().slice(0, 60), items: [] }, label: `Siempre «${note.text.trim()}»`, hint: "Escrito, sin receta" }]
  }
  return []
}

const WEEKDAYS_PLURAL = ["los lunes", "los martes", "los miércoles", "los jueves", "los viernes", "los sábados", "los domingos"]

/** «los jueves», «los sábados». */
export function everyWeekday(day: number): string {
  return WEEKDAYS_PLURAL[day] ?? ""
}

/** What the server did with the meal on screen (`POST …/meal/:meal/week-type`). */
export type WeekTypeApplied = "mark" | "changed" | "kept" | "missing"

/** Pure: the line that says it was saved, and what happened to this week. */
export function weekTypeSavedLine(p: { day: number; mealLabel: string; label: string; applied: WeekTypeApplied }): string {
  const saved = `Guardado en tu semana tipo: ${everyWeekday(p.day)}, ${p.mealLabel.toLowerCase()}, «${p.label}».`
  if (p.applied === "kept") return `${saved} Esta semana se queda como está.`
  if (p.applied === "missing") return `${saved} Esta semana ninguna receta de ese tipo encaja aquí: se queda como está.`
  return saved
}
