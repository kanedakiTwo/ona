import type { CookTodayResult } from '../cookToday.js'
import {
  AISLES,
  ALERT_KINDS,
  ALERT_LABELS,
  ALERT_OPT_IN_KINDS,
  HOUSEHOLD_INVITE_TTL_DAYS,
  capitalize,
  familyInviteShareText,
  consentCoversReligiousDiet,
  formatQty,
  householdInvitePath,
  inviteHouseholdShareText,
  isAlertKind,
  isReligiousDiet,
  householdToDiners,
  plantillaEdits,
  plantillaFromWeekType,
  prettyName,
  whatsappShareHref,
  type AlertKind,
  type PlantillaView,
  type WeekTypeDays,
  type AlertsOverview,
  type ShoppingItem,
  listBuyAs,
} from '@ona/shared'
import type { SkillContext, SkillDefinition, SkillResult } from './types.js'
import { appApiFor, AppApiError, type AppApi } from './appApi.js'
import { householdDinersOf, rationsWith, servingsForRations } from './mealServings.js'
import type { DayMenu } from '@ona/shared'
import { addDays, madridParts, madridWeekStart, mondayOf } from '../madridTime.js'
import { DAY_PROP, dateLabel, isMenuDayError, menuDayOf, resolveMenuDay, type MenuDay } from './menuDay.js'
import { env } from '../../config/env.js'
import { HEALTH_CONSENT_SKILL_REPLY, RELIGION_CONSENT_SKILL_REPLY, saidAllergyReply, whatsappHealthReply } from '../healthConsent.js'
import { deleteChatAllergies, noteChatAllergies } from '../chatAllergySave.js'
import { createDishRecipe, NEW_RECIPE_PROP, NOTE_THEN_RECIPE_HINT } from './dishRecipe.js'
import { restrictionConflicts } from './restrictionConflicts.js'
import { repeatNote } from './weekRepeats.js'
import { compileRestrictions, violatesRestrictions } from '../dietaryRestrictions.js'
import { withHouseholdRestrictions } from '../householdAllergies.js'
import { PROACTIVE_KINDS, PROACTIVE_LABELS, type ProactiveKind } from '../whatsapp/proactive.js'

/**
 * UI-parity skills: everything the web app can do, reachable from chat
 * (WhatsApp first). Each one calls the same REST endpoint the UI calls, as
 * the user (appApi.ts), so behaviour, validation and permissions are identical.
 *
 * Conventions: `day` = the user's words or a date, resolved on the Madrid
 * calendar by menuDay.ts (legacy dayIndex 0 = lunes … 6 = domingo, with
 * `nextWeek: true` for next week); meal ∈ breakfast | lunch | snack | dinner.
 * Every menu change edits the menu of the resolved week (never "the latest
 * menu") and its summary repeats the day with its date (PRO-63). Summaries are
 * plain facts the model relays; lookups that find nothing return a summary
 * saying nothing changed (never a silent no-op).
 */

const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'] as const
const MEAL_ES: Record<string, string> = { breakfast: 'desayuno', lunch: 'comida', snack: 'merienda', dinner: 'cena' }

const api = (ctx: SkillContext): AppApi =>
  ctx.api ?? appApiFor(ctx.userId, { channel: ctx.channel === 'whatsapp' ? 'whatsapp' : 'web' })
const text = (summary: string, data: unknown = null): SkillResult => ({ data, summary, uiHint: 'text' })
const menuDone = (summary: string, data: unknown = null): SkillResult => ({ data, summary, uiHint: 'menu' })

export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Articles/prepositions that shouldn't count when matching ("las lentejas"). */
const STOPWORDS = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'con', 'sin', 'mi', 'mis', 'tu', 'tus', 'y', 'o', 'en', 'para', 'por'])

/**
 * Everyday words → how recipes in the catalogue are actually named
 * ("filete de vaca" → ternera / entrecot / solomillo).
 */
const FOOD_SYNONYMS: Record<string, string[]> = {
  vaca: ['ternera', 'buey', 'entrecot', 'solomillo'],
  buey: ['ternera', 'entrecot', 'solomillo'],
  filete: ['entrecot', 'solomillo', 'ternera', 'pechuga', 'lomo'],
  bistec: ['ternera', 'entrecot'],
  chuleton: ['ternera', 'entrecot'],
  carne: ['ternera', 'cerdo', 'pollo', 'cordero', 'carne'],
  cerdo: ['lomo', 'secreto', 'costilla', 'cerdo'],
  pescado: ['merluza', 'salmon', 'bacalao', 'dorada', 'lubina', 'atun'],
  marisco: ['gambas', 'langostinos', 'mejillones', 'calamar'],
  pasta: ['espaguetis', 'macarrones', 'lasana', 'pasta'],
}

/** Significant search words for a free-text dish name, expanded with synonyms. */
export function searchWords(name: string): string[] {
  const words = normalize(name).split(' ').filter((w) => w.length > 3 && !STOPWORDS.has(w))
  const out = new Set<string>()
  for (const w of words) {
    out.add(w)
    for (const syn of FOOD_SYNONYMS[w] ?? []) out.add(syn)
  }
  return [...out]
}

/** Best fuzzy name match (exact > prefix > contains > token overlap), or null. */
export function bestMatch<T>(items: readonly T[], query: string, nameOf: (t: T) => string): T | null {
  const q = normalize(query)
    .split(' ')
    .filter((w, i, all) => !(STOPWORDS.has(w) && all.length > 1))
    .join(' ')
  if (!q) return null
  const qTokens = new Set(q.split(' ').filter((t) => t.length > 2))
  let best: T | null = null
  let bestScore = 0
  for (const item of items) {
    const n = normalize(nameOf(item) ?? '')
    if (!n) continue
    let score = 0
    if (n === q) score = 100
    // «tomates cherry» is «Tomate cherry», not «Tomate» (PRO-1039).
    else if (sameWords(productWords(n), q.split(' '))) score = 95
    else if (n.startsWith(q)) score = 85
    else if (n.includes(q)) score = 70
    else if (q.includes(n)) score = 55
    else if (qTokens.size > 0) {
      const nTokens = n.split(' ')
      const hits = [...qTokens].filter((t) => nTokens.some((w) => w.startsWith(t) || t.startsWith(w))).length
      score = Math.round((hits / qTokens.size) * 50)
    }
    if (score > bestScore) {
      best = item
      bestScore = score
    }
  }
  return bestScore >= 30 ? best : null
}

const mealError = (meal: unknown): string | null =>
  meal !== undefined && !MEALS.includes(meal as any) ? 'meal debe ser breakfast, lunch, snack o dinner. No he cambiado nada.' : null

/** The menu day a tool call means (`day` words/date, or legacy dayIndex + nextWeek). */
const target = (day: unknown, dayIndex: unknown, nextWeek: unknown): MenuDay | { error: string } =>
  resolveMenuDay({ day, dayIndex, nextWeek })

/** "la cena del sábado 17 de octubre" / "el sábado 17 de octubre". */
const where = (t: MenuDay, meal?: string) => (meal ? `la ${MEAL_ES[meal]} del ${t.label}` : `el ${t.label}`)
/** What every successful menu change hands back: the real day, date and meal it touched. */
const changed = (t: MenuDay, meal?: string, extra: Record<string, unknown> = {}) => ({
  weekStart: t.weekStart,
  date: t.isoDate,
  dayIndex: t.dayIndex,
  ...(meal ? { meal } : {}),
  ...extra,
})

interface MenuDoc {
  id: string
  days: Array<Record<string, { dishes?: Array<{ kind: string; recipeId?: string; recipeName?: string; text?: string }>; servings?: number | null } | undefined>>
  skippedDays?: number[] | null
}

/** PRO-349: a dish on a «sin cocinar» day reactivates it (the route does it); the summary says so. */
const reactivatedNote = (menu: MenuDoc, t: MenuDay) =>
  menu.skippedDays?.includes(t.dayIndex) ? ` El ${t.label} estaba marcado sin cocinar: ya vuelve a estar activo.` : ''

/** The menu of the week starting `weekStart` (default: this Madrid week). */
async function loadMenu(ctx: SkillContext, weekStart: string = madridWeekStart()): Promise<MenuDoc | null> {
  try {
    return await api(ctx)<MenuDoc>('GET', `/menu/${ctx.userId}/${weekStart}`)
  } catch (err) {
    if (err instanceof AppApiError && err.status === 404) return null
    throw err
  }
}
const NO_MENU = (weekStart: string) =>
  text(`No hay menú para la semana del ${dateLabel(weekStart)}; no he cambiado nada. Puedes generarlo con generate_weekly_menu.`)
const slotPath = (menuId: string, day: number, meal: string) => `/menu/${menuId}/day/${day}/meal/${meal}`

/**
 * A dish the user named that isn't in their recipes nor the catalogue goes on
 * the menu as a note with their own words ("pizza casera" → "Pizza casera"):
 * the menu never blocks on a missing recipe.
 */
export function dishNoteText(name: unknown): string {
  const t = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
  return t.charAt(0).toLocaleUpperCase('es') + t.slice(1)
}

/**
 * Resolve a recipe the user named. With `menuFirst`, "las lentejas" means the
 * lentils in THIS week's menu before any catalogue recipe with that word.
 * `approximate` = nothing matched the name itself, only one of its words
 * ("filete de vaca" → "Entrecot a la plancha").
 */
async function findRecipe(
  ctx: SkillContext,
  name: string,
  opts: { menuFirst?: boolean } = {},
): Promise<{ id: string; name: string; approximate?: boolean } | null> {
  if (opts.menuFirst) {
    const menu = await loadMenu(ctx).catch(() => null)
    const dishes = (menu?.days ?? [])
      .flatMap((d) => Object.values(d ?? {}))
      .flatMap((sl) => sl?.dishes ?? [])
      .filter((d) => d.kind === 'recipe' && d.recipeId)
    const hit = bestMatch(dishes, name, (d) => d.recipeName ?? '')
    if (hit) return { id: hit.recipeId!, name: hit.recipeName ?? name }
  }
  const cards = await api(ctx)<Array<{ id: string; name: string }>>(
    'GET',
    `/recipes?search=${encodeURIComponent(name)}&perPage=30`,
  )
  let hit = bestMatch(cards ?? [], name, (c) => c.name)
  let approximate = false
  if (!hit) {
    // "filete de vaca" → try significant words and their culinary synonyms.
    for (const w of searchWords(name).slice(0, 6)) {
      const more = await api(ctx)<Array<{ id: string; name: string }>>('GET', `/recipes?search=${encodeURIComponent(w)}&perPage=30`)
      hit = bestMatch(more ?? [], name, (c) => c.name) ?? (more?.[0] ?? null)
      if (hit) {
        approximate = true
        break
      }
    }
  }
  return hit ? { id: hit.id, name: hit.name, approximate } : null
}

const dayMealProps = {
  day: DAY_PROP,
  dayIndex: { type: 'number', description: 'Solo si no usas day: 0=lunes … 6=domingo de esta semana (con nextWeek, de la que viene)' },
  meal: { type: 'string', enum: [...MEALS], description: 'breakfast (desayuno), lunch (comida), snack (merienda), dinner (cena)' },
  nextWeek: { type: 'boolean', description: 'true si se refiere a la semana que viene' },
}

// ─── Menu ────────────────────────────────────────────────────────

const setMealNote: SkillDefinition = {
  name: 'set_meal_note',
  description:
    'Pone una nota libre en una comida del menu en lugar de (o junto a) los platos, cuando el usuario pide apuntar algo ("apunta que el jueves viene la abuela") o cuenta lo que improvisan para hoy en casa en vez de lo del menu ("esta noche pedimos pizza"; si ya lo han comido, mark_meal_eaten con dish): sin crear receta. Por defecto sustituye los platos de esa comida por la nota. Si no comen en casa ("el viernes no comemos en casa", "cenamos fuera", "comemos en casa de Paqui") no la uses: clear_meal quita esa comida y set_day_skipped el dia entero.',
  parameters: {
    type: 'object',
    properties: {
      ...dayMealProps,
      text: { type: 'string', description: 'Texto corto de la nota (max 120)' },
      keepDishes: { type: 'boolean', description: 'true para añadir la nota sin quitar los platos existentes' },
    },
    required: ['meal', 'text'],
  },
  async handler(p, ctx) {
    const t = target(p.day, p.dayIndex, p.nextWeek)
    if (isMenuDayError(t)) return text(t.error)
    const bad = mealError(p.meal)
    if (bad) return text(bad)
    const menu = await loadMenu(ctx, t.weekStart)
    if (!menu) return NO_MENU(t.weekStart)
    const path = slotPath(menu.id, t.dayIndex, p.meal)
    const dishes = menu.days[t.dayIndex]?.[p.meal]?.dishes ?? []
    const had = dishes.length > 0
    if (!p.keepDishes && had) await api(ctx)('DELETE', path)
    await api(ctx)('POST', `${path}/dish`, { kind: 'note', text: String(p.text).slice(0, 120) })
    // PRO-1293: name what it took off, so Mimo can offer it on another day.
    const names = dishes.map((d) => d.recipeName ?? d.text).filter(Boolean).map((n) => `"${n}"`).join(', ')
    return menuDone(
      `Hecho: ${where(t, p.meal)} queda como "${p.text}"${!p.keepDishes && had ? ` (he quitado ${names || 'los platos que había'})` : ''}.${reactivatedNote(menu, t)}`,
      changed(t, p.meal, { menuId: menu.id, note: String(p.text).slice(0, 120) }),
    )
  },
}

/**
 * PRO-1293: «al final cenamos tortilla» — the meal is marked eaten with what
 * they said as a note (no recipe is created). The dishes it replaces were not
 * made: the summary names them so Mimo can offer another day for them.
 */
export async function markEatenAsNote(
  ctx: SkillContext,
  p: { day?: unknown; dayIndex?: unknown; meal: string; dish: string },
): Promise<SkillResult> {
  const t = target(p.day, p.dayIndex, undefined)
  if (isMenuDayError(t)) return text(t.error)
  const bad = mealError(p.meal)
  if (bad) return text(bad)
  const menu = await loadMenu(ctx, t.weekStart)
  if (!menu) return NO_MENU(t.weekStart)
  const note = dishNoteText(p.dish)
  const path = slotPath(menu.id, t.dayIndex, p.meal)
  const dishes = menu.days[t.dayIndex]?.[p.meal]?.dishes ?? []
  const replaced = dishes
    .map((d) => d.recipeName ?? d.text ?? '')
    .filter((n) => n && normalize(n) !== normalize(note))
  if (dishes.length > 0) await api(ctx)('DELETE', path)
  await api(ctx)('POST', `${path}/dish`, { kind: 'note', text: note })
  await api(ctx)('PATCH', path, { eaten: true })
  const notMade = replaced.length
    ? ` Lo que habia en el menu (${replaced.map((n) => `"${n}"`).join(', ')}) no se ha hecho: ofrece, en una sola pregunta, ponerlo otro dia.`
    : ''
  return menuDone(
    `Hecho: ${where(t, p.meal)} queda como "${note}", marcada como comida.${notMade}${reactivatedNote(menu, t)}`,
    changed(t, p.meal, { menuId: menu.id, note, eaten: true, replaced }),
  )
}

const clearMeal: SkillDefinition = {
  name: 'clear_meal',
  description: 'Vacia una comida del menu (quita todos sus platos y notas, y sus ingredientes salen de la lista de la compra). Usala tambien cuando esa comida no comen en casa ("el viernes no comemos en casa", "cenamos fuera", "comemos en casa de Paqui"); si es el dia entero, set_day_skipped.',
  parameters: { type: 'object', properties: dayMealProps, required: ['meal'] },
  async handler(p, ctx) {
    const t = target(p.day, p.dayIndex, p.nextWeek)
    if (isMenuDayError(t)) return text(t.error)
    const bad = mealError(p.meal)
    if (bad) return text(bad)
    const menu = await loadMenu(ctx, t.weekStart)
    if (!menu) return NO_MENU(t.weekStart)
    await api(ctx)('DELETE', slotPath(menu.id, t.dayIndex, p.meal))
    return menuDone(`Hecho: he vaciado ${where(t, p.meal)}.`, changed(t, p.meal))
  },
}

const setDaySkipped: SkillDefinition = {
  name: 'set_day_skipped',
  description:
    'Marca un dia entero como "sin cocinar" (vacia sus comidas no bloqueadas y la regeneracion semanal lo respeta) o lo vuelve a activar. Ej: "el domingo no cocino", "el sabado comemos fuera todo el dia".',
  parameters: {
    type: 'object',
    properties: {
      day: dayMealProps.day,
      dayIndex: dayMealProps.dayIndex,
      skipped: { type: 'boolean', description: 'true = sin cocinar; false = volver a planificar ese dia' },
      nextWeek: dayMealProps.nextWeek,
    },
    required: [],
  },
  async handler(p, ctx) {
    const t = target(p.day, p.dayIndex, p.nextWeek)
    if (isMenuDayError(t)) return text(t.error)
    const menu = await loadMenu(ctx, t.weekStart)
    if (!menu) return NO_MENU(t.weekStart)
    const skip = p.skipped !== false
    await api(ctx)(skip ? 'POST' : 'DELETE', `/menu/${menu.id}/day/${t.dayIndex}/skip`)
    return menuDone(
      skip
        ? `Hecho: ${where(t)} queda sin cocinar.`
        : `Hecho: ${where(t)} vuelve a estar planificable (vacio hasta que añadas o regeneres).`,
      changed(t, undefined, { skipped: skip }),
    )
  },
}

/** add_dish with a recipe that breaks an allergy or diet: nothing added, the model asks first (PRO-1476). */
function restricted(recipe: { id: string; name: string }, conflicts: string[], created: boolean): SkillResult {
  return {
    data: { recipeId: recipe.id, recipeName: recipe.name, conflicts },
    summary: `No he añadido nada: ${created ? `he guardado "${recipe.name}" como receta del hogar, pero ` : `"${recipe.name}" `}no es compatible con sus restricciones (${conflicts.join(', ')}). Avisale y pregunta si aun asi lo quiere; si lo confirma, vuelve a llamar a add_dish con recipeId "${recipe.id}" y confirmRestriction: true.`,
    uiHint: 'text',
  }
}

const addDish: SkillDefinition = {
  name: 'add_dish',
  description:
    'Añade un plato mas a una comida sin quitar los que ya hay (ej. "añade una ensalada a la comida del lunes"). Con recipeName busca esa receta en sus recetas y el catalogo; si no existe y mandas newRecipe (version sencilla estimada), la crea como receta del hogar y la añade, para que sus ingredientes lleguen a la lista de la compra; sin newRecipe, lo añade como nota con su nombre y te dice lo mas parecido que hay. Sin nombre añade uno aleatorio compatible.',
  parameters: {
    type: 'object',
    properties: {
      ...dayMealProps,
      recipeName: { type: 'string' },
      recipeId: { type: 'string' },
      newRecipe: NEW_RECIPE_PROP,
      confirmRestriction: {
        type: 'boolean',
        description: 'Solo true si el usuario ya ha confirmado que quiere ese plato aunque choque con su alergia/dieta (la herramienta te lo habrá avisado).',
      },
    },
    required: ['meal'],
  },
  async handler(p, ctx) {
    const t = target(p.day, p.dayIndex, p.nextWeek)
    if (isMenuDayError(t)) return text(t.error)
    const bad = mealError(p.meal)
    if (bad) return text(bad)
    const menu = await loadMenu(ctx, t.weekStart)
    if (!menu) return NO_MENU(t.weekStart)
    const path = slotPath(menu.id, t.dayIndex, p.meal)
    if (!p.recipeId && !p.recipeName) {
      await api(ctx)('POST', `${path}/dish/random`)
      return menuDone(`Hecho: he añadido un plato aleatorio a ${where(t, p.meal)}.${reactivatedNote(menu, t)}`, changed(t, p.meal))
    }
    const recipe = p.recipeId ? { id: p.recipeId, name: p.recipeName ?? 'la receta' } : await findRecipe(ctx, p.recipeName)
    if (!p.recipeId && (!recipe || ('approximate' in recipe && recipe.approximate))) {
      // PRO-74: a household recipe (ingredients reach the list); note as fallback.
      const created = await createDishRecipe(ctx.userId, p.recipeName, p.newRecipe)
      // PRO-1476: a recipe Mimo just created goes through the same check as a named one.
      const createdConflicts = created && !p.confirmRestriction ? await restrictionConflicts(ctx, created.id) : []
      if (created && createdConflicts.length > 0) return restricted(created, createdConflicts, true)
      if (created) {
        // A note left by an earlier call for the same dish is replaced, not doubled.
        const dishes = menu.days[t.dayIndex]?.[p.meal]?.dishes ?? []
        const notePos = dishes.findIndex((d) => d.kind === 'note' && normalize(d.text ?? '') === normalize(dishNoteText(p.recipeName)))
        if (notePos >= 0) await api(ctx)('DELETE', `${path}/dish/${notePos}`)
        await api(ctx)('POST', `${path}/dish`, { kind: 'recipe', recipeId: created.id })
        return menuDone(
          `Hecho: "${created.name}" no estaba en sus recetas ni en el catalogo; la he creado como receta del hogar (raciones e ingredientes estimados; se puede revisar en la app) y la he añadido a ${where(t, p.meal)}. Sus ingredientes ya salen en la lista de la compra.${reactivatedNote(menu, t)}${repeatNote(menu.days, t.weekStart, t.dayIndex, p.meal, { recipeId: created.id, name: created.name })}`,
          changed(t, p.meal, { recipeId: created.id, recipeName: created.name }),
        )
      }
      const note = dishNoteText(p.recipeName)
      await api(ctx)('POST', `${path}/dish`, { kind: 'note', text: note })
      const closest = recipe ? ` Lo mas parecido que si hay es "${recipe.name}".` : ''
      return menuDone(
        `Hecho: he añadido "${note}" a ${where(t, p.meal)} como nota, porque no esta en sus recetas ni en el catalogo.${reactivatedNote(menu, t)}${repeatNote(menu.days, t.weekStart, t.dayIndex, p.meal, { name: note })}${closest} ${NOTE_THEN_RECIPE_HINT}${recipe ? ` Si prefiere "${recipe.name}", ofrecele cambiar la nota por esa receta.` : ''}`,
        changed(t, p.meal, { note }),
      )
    }
    if (!recipe) return text(`No encontre la receta "${p.recipeId}"; no he añadido nada.`)
    // Allergies / diet are never skipped silently (as swap_meal): only with the user's confirmation.
    const conflicts = p.confirmRestriction ? [] : await restrictionConflicts(ctx, recipe.id)
    if (conflicts.length > 0) return restricted(recipe, conflicts, false)
    await api(ctx)('POST', `${path}/dish`, { kind: 'recipe', recipeId: recipe.id })
    return menuDone(
      `Hecho: he añadido "${recipe.name}" a ${where(t, p.meal)}.${reactivatedNote(menu, t)}${repeatNote(menu.days, t.weekStart, t.dayIndex, p.meal, { recipeId: recipe.id, name: recipe.name })}`,
      changed(t, p.meal, { recipeId: recipe.id, recipeName: recipe.name }),
    )
  },
}

const removeDish: SkillDefinition = {
  name: 'remove_dish',
  description: 'Quita un plato concreto (o una nota) de una comida que tiene varios, por su nombre.',
  parameters: {
    type: 'object',
    properties: { ...dayMealProps, dishName: { type: 'string', description: 'Nombre del plato o texto de la nota' } },
    required: ['meal', 'dishName'],
  },
  async handler(p, ctx) {
    const t = target(p.day, p.dayIndex, p.nextWeek)
    if (isMenuDayError(t)) return text(t.error)
    const bad = mealError(p.meal)
    if (bad) return text(bad)
    const menu = await loadMenu(ctx, t.weekStart)
    if (!menu) return NO_MENU(t.weekStart)
    const dishes = (menu.days[t.dayIndex]?.[p.meal]?.dishes ?? []).map((d, i) => ({ ...d, i }))
    const hit = bestMatch(dishes, p.dishName, (d) => d.recipeName ?? d.text ?? '')
    if (!hit) return text(`No hay ningun plato parecido a "${p.dishName}" en ${where(t, p.meal)}; no he quitado nada.`)
    await api(ctx)('DELETE', `${slotPath(menu.id, t.dayIndex, p.meal)}/dish/${hit.i}`)
    return menuDone(`Hecho: he quitado "${hit.recipeName ?? hit.text}" de ${where(t, p.meal)}.`, changed(t, p.meal))
  },
}

const setMealServings: SkillDefinition = {
  name: 'set_meal_servings',
  description:
    'Cambia cuantos comensales hay en una comida concreta (ej. "el viernes somos 6 a cenar"). Ajusta las cantidades de la lista de la compra. servings null vuelve al valor por defecto del hogar. Si dice raciones en total contando los taperes o las sobras de esa comida ("ponla para 2 raciones, una es el taper de mañana"), pasa rations (2) y no servings: los taperes ya suman su racion. Dile las raciones en total que te devuelvo.',
  parameters: {
    type: 'object',
    properties: {
      ...dayMealProps,
      servings: { type: ['number', 'null'], description: 'Numero de comensales de esa comida, o null' },
      rations: { type: 'number', description: 'Raciones en total que se cocinan, con sus taperes y sobras; en vez de servings' },
    },
    required: ['meal'],
  },
  async handler(p, ctx) {
    const t = target(p.day, p.dayIndex, p.nextWeek)
    if (isMenuDayError(t)) return text(t.error)
    const bad = mealError(p.meal)
    if (bad) return text(bad)
    const menu = await loadMenu(ctx, t.weekStart)
    if (!menu) return NO_MENU(t.weekStart)
    const days = menu.days as unknown as DayMenu[]
    const household = await householdDinersOf(ctx)
    const rations = typeof p.rations === 'number' && p.rations >= 1 ? Math.round(p.rations) : null
    if (rations == null && p.servings === undefined) return text('Falta servings (comensales, o null) o rations (raciones en total); no he cambiado nada.')
    let servings: number | null = p.servings ?? null
    if (rations != null) {
      const found = servingsForRations(days, t.dayIndex, p.meal, rations, household)
      if ('min' in found) {
        return text(
          `No he cambiado nada: de ${where(t, p.meal)} salen ya sus taperes y sobras, y como minimo son ${found.min} raciones en total. Si quiere ${rations}, quita antes un taper o unas sobras.`,
        )
      }
      servings = found.servings
    }
    await api(ctx)('PATCH', slotPath(menu.id, t.dayIndex, p.meal), { servings })
    // PRO-1525: say the rations the recipe opens at, tápers and leftovers included.
    const diners = servings ?? household
    const total = rationsWith(days, t.dayIndex, p.meal, servings, household)
    const extra = total > diners ? `; con sus taperes y sobras, se cocinan ${total} raciones en total (${diners} para ese dia y ${total - diners} para guardar)` : ''
    return menuDone(
      rations != null
        ? `Hecho: ${where(t, p.meal)} queda en ${total} raciones en total${total > diners ? `: ${diners} para ese dia y ${total - diners} para taperes y sobras` : ''}.`
        : servings == null
          ? `Hecho: ${where(t, p.meal)} vuelve a los comensales por defecto${extra}.`
          : `Hecho: ${where(t, p.meal)} queda para ${servings} personas${extra}.`,
      changed(t, p.meal, { servings, rations: total }),
    )
  },
}

const lockMeal: SkillDefinition = {
  name: 'lock_meal',
  description: 'Bloquea (o desbloquea) una comida para que no cambie al regenerar el menu ("deja fijo el cocido del domingo").',
  parameters: { type: 'object', properties: { ...dayMealProps, locked: { type: 'boolean' } }, required: ['meal'] },
  async handler(p, ctx) {
    const t = target(p.day, p.dayIndex, p.nextWeek)
    if (isMenuDayError(t)) return text(t.error)
    const bad = mealError(p.meal)
    if (bad) return text(bad)
    const menu = await loadMenu(ctx, t.weekStart)
    if (!menu) return NO_MENU(t.weekStart)
    const locked = p.locked !== false
    await api(ctx)('PUT', `${slotPath(menu.id, t.dayIndex, p.meal)}/lock`, { locked })
    return menuDone(`Hecho: ${where(t, p.meal)} ${locked ? 'queda bloqueada' : 'queda desbloqueada'}.`, changed(t, p.meal, { locked }))
  },
}

/**
 * Two days of one menu (move / leftovers): each given as words/date (string)
 * or a legacy dayIndex (number). Both must fall in the same week — the API
 * edits one menu at a time.
 */
function twoDays(a: unknown, b: unknown, nextWeek: unknown): [MenuDay, MenuDay] | { error: string } {
  const pick = (x: unknown) => target(typeof x === 'string' ? x : undefined, typeof x === 'number' ? x : undefined, nextWeek)
  const from = pick(a)
  if (isMenuDayError(from)) return from
  const to = pick(b)
  if (isMenuDayError(to)) return to
  if (from.weekStart !== to.weekStart) {
    return { error: `${from.label} y ${to.label} son de semanas distintas; no he cambiado nada. Solo puedo mover comidas dentro de la misma semana.` }
  }
  return [from, to]
}
const dayOrIndex = { type: ['string', 'number'], description: 'El día ("el lunes", "mañana", AAAA-MM-DD) o 0=lunes … 6=domingo' }

const moveMeal: SkillDefinition = {
  name: 'move_meal',
  description:
    'Mueve o intercambia comidas del menu ("cambia la cena del lunes por la del martes", "pasa la comida del jueves al viernes"). Si el destino tiene platos, se intercambian. Los dos dias tienen que ser de la misma semana.',
  parameters: {
    type: 'object',
    properties: {
      fromDay: dayOrIndex,
      fromMeal: dayMealProps.meal,
      toDay: dayOrIndex,
      toMeal: dayMealProps.meal,
      nextWeek: dayMealProps.nextWeek,
    },
    required: ['fromDay', 'fromMeal', 'toDay', 'toMeal'],
  },
  async handler(p, ctx) {
    const days = twoDays(p.fromDay, p.toDay, p.nextWeek)
    if (!Array.isArray(days)) return text(days.error)
    const [from, to] = days
    const bad = mealError(p.fromMeal) ?? mealError(p.toMeal)
    if (bad) return text(bad)
    const menu = await loadMenu(ctx, from.weekStart)
    if (!menu) return NO_MENU(from.weekStart)
    await api(ctx)('POST', `/menu/${menu.id}/move-slot`, { fromDay: from.dayIndex, fromMeal: p.fromMeal, toDay: to.dayIndex, toMeal: p.toMeal })
    return menuDone(
      `Hecho: he movido ${where(from, p.fromMeal)} a ${where(to, p.toMeal)} (si habia algo, se han intercambiado).`,
      { weekStart: from.weekStart, from: changed(from, p.fromMeal), to: changed(to, p.toMeal) },
    )
  },
}

/**
 * PRO-113: vetoing with Mimo also changes the dishes already on the menu, like
 * «Vetar esta receta» on the web (PRO-72). Each appearance from today on (all
 * of them for a future week) is regenerated by the matcher, which already
 * skips the vetoed recipe; a táper of it follows its source as sobras of the
 * new dish (a locked meal too, PRO-1175). Left as they are: freezer tápers, leftovers of a
 * dish already cooked, and meals with no other recipe that fits. Before, it
 * only blocked the recipe for regenerations and Mimo said «vetado de toda la
 * semana» while it stayed on the menu (reviewer, 2026-10-10).
 */
const banRecipe: SkillDefinition = {
  name: 'ban_recipe_this_week',
  description:
    'Veta (o desveta) una receta para el resto de la semana ("no quiero mas lentejas esta semana"): no vuelve a salir y cada vez que ya esta en el menu, de hoy en adelante, la cambio por otra receta. Te devuelvo que ha quedado en cada comida: diselo al usuario.',
  parameters: {
    type: 'object',
    properties: { recipeName: { type: 'string' }, banned: { type: 'boolean' }, nextWeek: dayMealProps.nextWeek },
    required: ['recipeName'],
  },
  async handler(p, ctx) {
    const weekStart = madridWeekStart(new Date(), p.nextWeek === true ? 1 : 0)
    const menu = await loadMenu(ctx, weekStart)
    if (!menu) return NO_MENU(weekStart)
    const inMenu = menu.days
      .flatMap((d) => Object.values(d ?? {}))
      .flatMap((s) => s?.dishes ?? [])
      .filter((d) => d.kind === 'recipe' && d.recipeId)
    const hit = bestMatch(inMenu, p.recipeName, (d) => d.recipeName ?? '')
    const recipe = hit ? { id: hit.recipeId!, name: hit.recipeName ?? p.recipeName } : await findRecipe(ctx, p.recipeName)
    if (!recipe) return text(`No encontre "${p.recipeName}"; no he vetado nada.`)
    const week = `la semana del ${dateLabel(weekStart)}`
    if (p.banned === false) {
      await api(ctx)('DELETE', `/menu/${menu.id}/ban/${recipe.id}`)
      return text(`Hecho: "${recipe.name}" vuelve a poder salir ${week}.`, { weekStart, recipeId: recipe.id })
    }
    await api(ctx)('POST', `/menu/${menu.id}/ban`, { recipeId: recipe.id })
    const { changes, kept } = await replaceBannedDishes(ctx, menu, weekStart, recipe.id)
    const data = { weekStart, recipeId: recipe.id, changes }
    const keptLine = kept.length ? ` Sin cambiar: ${kept.join('; ')}.` : ''
    if (changes.length === 0) {
      return text(`Hecho: "${recipe.name}" no volvera a salir ${week}. No estaba en el menu de hoy en adelante.${keptLine}`, data)
    }
    const lines = changes.map((c) => `- ${c.label}: ${c.leftover ? `sobras de "${c.recipeName}"` : `"${c.recipeName}"`}`)
    return menuDone(
      `Hecho: "${recipe.name}" no volvera a salir ${week} y la he cambiado en el menu:\n${lines.join('\n')}${keptLine}`,
      data,
    )
  },
}

type DishRef = { kind: string; recipeId?: string; recipeName?: string; variant?: string; leftoverOf?: { day: number; meal: string } | null }

/** The appearances of a vetoed recipe, replaced in the saved menu (see banRecipe). */
async function replaceBannedDishes(
  ctx: SkillContext,
  menu: MenuDoc,
  weekStart: string,
  recipeId: string,
): Promise<{ changes: { date: string; dayIndex: number; meal: string; label: string; recipeName: string; leftover?: boolean }[]; kept: string[] }> {
  const thisWeek = madridWeekStart()
  const firstDay = weekStart === thisWeek ? madridParts(new Date()).weekday : weekStart < thisWeek ? 7 : 0
  const changes: { date: string; dayIndex: number; meal: string; label: string; recipeName: string; leftover?: boolean }[] = []
  const kept: string[] = []
  const replaced = new Map<string, string>() // `${day}|${meal}` of a regenerated source → its new recipe name
  const label = (d: number, meal: string) => {
    const t = menuDayOf(weekStart, d)
    return `${t.label.charAt(0).toLocaleUpperCase('es')}${t.label.slice(1)}, ${MEAL_ES[meal] ?? meal}`
  }
  const slotsFrom = () => {
    const out: { d: number; meal: string; dishes: DishRef[]; servings?: number | null }[] = []
    for (let d = firstDay; d < 7; d++) {
      const day = menu.days[d] ?? {}
      for (const meal of [...MEALS.filter((m) => m in day), ...Object.keys(day).filter((m) => !(MEALS as readonly string[]).includes(m))]) {
        const slot = day[meal]
        if (slot?.dishes?.length) out.push({ d, meal, dishes: slot.dishes as DishRef[], servings: slot.servings })
      }
    }
    return out
  }
  const regenerate = async (d: number, meal: string, pos: number): Promise<string | null> => {
    try {
      const r = await api(ctx)<{ dish?: { recipeName?: string } }>('POST', `${slotPath(menu.id, d, meal)}/dish/${pos}/regenerate`)
      return r?.dish?.recipeName ?? null
    } catch (err) {
      if (err instanceof AppApiError && err.status === 409) return null
      throw err
    }
  }

  // 1. Dishes cooked that day.
  for (const { d, meal, dishes } of slotsFrom()) {
    for (let pos = 0; pos < dishes.length; pos++) {
      const dish = dishes[pos]
      if (dish.kind !== 'recipe' || dish.recipeId !== recipeId || dish.variant === 'leftover') continue
      if (dish.variant === 'freezer') { kept.push(`${label(d, meal)} (es un taper del congelador)`); continue }
      if (dish.variant === 'fridge') { kept.push(`${label(d, meal)} (es un taper de la nevera)`); continue }
      if (dish.variant === 'cooked') { kept.push(`${label(d, meal)} (son sobras de otro dia)`); continue }
      // A locked meal is changed too (PRO-1175): the lock only keeps it when the week is redone.
      const name = await regenerate(d, meal, pos)
      if (!name) { kept.push(`${label(d, meal)} (no hay otra receta que encaje)`); continue }
      replaced.set(`${d}|${meal}`, name)
      changes.push({ date: menuDayOf(weekStart, d).isoDate, dayIndex: d, meal, label: label(d, meal), recipeName: name })
    }
  }
  // 2. Tápers of it: they follow their source when it changed.
  for (const { d, meal, dishes, servings } of slotsFrom()) {
    for (let pos = 0; pos < dishes.length; pos++) {
      const dish = dishes[pos]
      if (dish.kind !== 'recipe' || dish.recipeId !== recipeId || dish.variant !== 'leftover') continue
      const src = dish.leftoverOf
      const newSource = src ? replaced.get(`${src.day}|${src.meal}`) : undefined
      if (!src || !newSource) { kept.push(`${label(d, meal)} (son sobras ya cocinadas)`); continue }
      if (dishes.length === 1) {
        await api(ctx)('DELETE', slotPath(menu.id, d, meal))
        await api(ctx)('POST', `/menu/${menu.id}/day/${d}/leftover`, { sourceDay: src.day, sourceMeal: src.meal, targetMeal: meal })
        if (typeof servings === 'number') await api(ctx)('PATCH', slotPath(menu.id, d, meal), { servings })
        changes.push({ date: menuDayOf(weekStart, d).isoDate, dayIndex: d, meal, label: label(d, meal), recipeName: newSource, leftover: true })
        continue
      }
      const name = await regenerate(d, meal, pos)
      if (!name) { kept.push(`${label(d, meal)} (no hay otra receta que encaje)`); continue }
      changes.push({ date: menuDayOf(weekStart, d).isoDate, dayIndex: d, meal, label: label(d, meal), recipeName: name })
    }
  }
  return { changes, kept }
}

const setLeftovers: SkillDefinition = {
  name: 'set_leftovers',
  description:
    'Planifica sobras: una comida reutiliza la receta de otra ("el martes comemos las sobras del cocido del lunes"). Sustituye lo que hubiera en la comida destino. Los dos dias tienen que ser de la misma semana.',
  parameters: {
    type: 'object',
    properties: {
      sourceDay: dayOrIndex,
      sourceMeal: dayMealProps.meal,
      targetDay: dayOrIndex,
      targetMeal: dayMealProps.meal,
      nextWeek: dayMealProps.nextWeek,
    },
    required: ['sourceDay', 'sourceMeal', 'targetDay', 'targetMeal'],
  },
  async handler(p, ctx) {
    const days = twoDays(p.sourceDay, p.targetDay, p.nextWeek)
    if (!Array.isArray(days)) return text(days.error)
    const [source, dest] = days
    const bad = mealError(p.sourceMeal) ?? mealError(p.targetMeal)
    if (bad) return text(bad)
    const menu = await loadMenu(ctx, source.weekStart)
    if (!menu) return NO_MENU(source.weekStart)
    if ((menu.days[dest.dayIndex]?.[p.targetMeal]?.dishes ?? []).length > 0) {
      await api(ctx)('DELETE', slotPath(menu.id, dest.dayIndex, p.targetMeal))
    }
    await api(ctx)('POST', `/menu/${menu.id}/day/${dest.dayIndex}/leftover`, {
      sourceDay: source.dayIndex,
      sourceMeal: p.sourceMeal,
      targetMeal: p.targetMeal,
    })
    return menuDone(
      `Hecho: ${where(dest, p.targetMeal)} son sobras de ${where(source, p.sourceMeal)}.`,
      { weekStart: source.weekStart, source: changed(source, p.sourceMeal), target: changed(dest, p.targetMeal) },
    )
  },
}

// PRO-82: a táper from the freezer is a dish linked to its recipe that never
// adds to the shopping list (`variant: 'freezer'`), whatever week it was
// cooked in. PRO-240: the same in the fridge (`variant: 'fridge'`,
// «Táper de la nevera»); Mimo picks by what the household says.
// PRO-276: «lo tengo hecho» / «me sobró» (`place: 'hecho'`) is `variant:
// 'cooked'` («Sobras de otro día»), linked only to a recipe whose name says
// nothing the household didn't: «crema de puerros» never becomes «Crema de
// puerros con jamón» (the reviewer, 2026-10-18). Otherwise a note «Hecho en
// casa: …», which buys nothing either.

/**
 * Whether a recipe called `recipeName` is the dish the household named, with
 * no words of more: every significant word of the recipe is in what they said
 * (articles and prepositions aside, singular = plural, no accents). Pure.
 * «crema de puerros» → «Crema de puerros» yes, «Crema de puerros con jamón» no.
 */
export function namesSameDish(said: string, recipeName: string): boolean {
  const words = (s: string) => normalize(s).replace(/[^a-z0-9ñ ]/g, ' ').split(' ').filter((w) => w && !STOPWORDS.has(w))
  const saidWords = words(said)
  const recipeWords = words(recipeName)
  if (saidWords.length === 0 || recipeWords.length === 0) return false
  return recipeWords.every((w) => saidWords.some((x) => sameWord(x, w)))
}

/** «crema de puerros hecha» → «crema de puerros»: the dish, without saying it's made. */
export const cookedDishName = (name: unknown): string =>
  String(name ?? '').replace(/\b(ya\s+)?(hech[oa]s?|preparad[oa]s?|que (me|nos) sobr[oó])\b/gi, ' ').replace(/\s+/g, ' ').trim()

const PLACE_VARIANT = { congelador: 'freezer', nevera: 'fridge', hecho: 'cooked' } as const
const PLACE_LABEL = { freezer: 'del congelador', fridge: 'taper de la nevera', cooked: 'ya hecho (sobras de otro dia)' } as const

const addFreezerDish: SkillDefinition = {
  name: 'add_freezer_dish',
  description:
    'Pone en una comida un plato que el hogar YA TIENE COCINADO: un taper ("esta noche comemos taper de lentejas", "el jueves tiramos de las albondigas congeladas", "hemos hecho batch y lo tenemos en tapers") o algo que ya tiene hecho o le sobro ("tengo crema de puerros hecha, ponla el jueves", "me sobro cocido", "lo tengo hecho"). NO suma nada a la lista de la compra (tampoco las sobras que salgan del mismo plato) y no ofrece "Empezar a cocinar". place: "nevera" si dice que lo guarda en la nevera (o es para estos dias), "congelador" si esta congelado, "hecho" si dice que lo tiene hecho, preparado o que le sobro sin decir donde; si no dice nada, congelador. Con "hecho" solo se enlaza a una receta que se llame igual, sin palabras de mas; si no, queda como nota "Hecho en casa: ...". Pasa recipeName con sus palabras. Por defecto sustituye lo que hubiera en esa comida. Para sobras de otra comida de la misma semana usa set_leftovers; para algo que hay que cocinar, add_dish o swap_meal.',
  parameters: {
    type: 'object',
    properties: {
      ...dayMealProps,
      recipeName: { type: 'string', description: 'El plato, con las palabras del hogar, sin "taper de" ni "hecho" (ej. "lentejas", "crema de puerros")' },
      recipeId: { type: 'string' },
      place: { type: 'string', enum: ['congelador', 'nevera', 'hecho'], description: 'Donde esta o "hecho" (ya lo tiene hecho). Por defecto congelador.' },
      keepDishes: { type: 'boolean', description: 'true para añadirlo sin quitar los platos de esa comida' },
    },
    required: ['meal', 'recipeName'],
  },
  async handler(p, ctx) {
    const t = target(p.day, p.dayIndex, p.nextWeek)
    if (isMenuDayError(t)) return text(t.error)
    const bad = mealError(p.meal)
    if (bad) return text(bad)
    const menu = await loadMenu(ctx, t.weekStart)
    if (!menu) return NO_MENU(t.weekStart)
    const path = slotPath(menu.id, t.dayIndex, p.meal)
    const had = (menu.days[t.dayIndex]?.[p.meal]?.dishes ?? []).length > 0
    const cooked = p.place === 'hecho'
    let recipe: { id: string; name: string; approximate?: boolean } | null
    if (cooked) {
      // Only the same dish: a recipe id from the model counts when its name matches too.
      const said = cookedDishName(p.recipeName)
      const byId = p.recipeId ? await api(ctx)<{ id?: string; name?: string } | null>('GET', `/recipes/${encodeURIComponent(p.recipeId)}`).catch(() => null) : null
      if (byId?.id && byId.name) {
        recipe = namesSameDish(said, byId.name) ? { id: byId.id, name: byId.name } : null
      } else {
        // Of their recipes and the catalogue, the one named the most like what they said.
        const cards = said.trim() ? await api(ctx)<Array<{ id: string; name: string }>>('GET', `/recipes?search=${encodeURIComponent(said)}&perPage=30`) : []
        const same = (cards ?? []).filter((c) => namesSameDish(said, c.name))
        same.sort((a, b) => normalize(b.name).length - normalize(a.name).length)
        recipe = same[0] ? { id: same[0].id, name: same[0].name } : null
      }
    } else {
      recipe = p.recipeId ? { id: p.recipeId, name: p.recipeName ?? 'la receta' } : await findRecipe(ctx, p.recipeName)
    }
    if (!p.keepDishes && had) await api(ctx)('DELETE', path)
    const removed = !p.keepDishes && had ? ' (he quitado lo que había)' : ''
    if (!recipe) {
      // Not in their recipes nor the catalogue (or, already made, not the same
      // dish): a note, which never buys anything.
      const note = `${cooked ? 'Hecho en casa' : 'Táper'}: ${dishNoteText(cooked ? cookedDishName(p.recipeName) || p.recipeName : p.recipeName)}`.slice(0, 120)
      await api(ctx)('POST', `${path}/dish`, { kind: 'note', text: note })
      const why = cooked
        ? 'No hay una receta que se llame igual, asi que va como nota.'
        : 'No esta en sus recetas ni en el catalogo, asi que va como nota.'
      return menuDone(
        `Hecho: ${where(t, p.meal)} queda como "${note}"${removed}; no suma nada a la compra. ${why}${reactivatedNote(menu, t)}`,
        changed(t, p.meal, { menuId: menu.id, note }),
      )
    }
    const place = (['congelador', 'nevera', 'hecho'] as const).includes(p.place) ? (p.place as keyof typeof PLACE_VARIANT) : 'congelador'
    const variant = PLACE_VARIANT[place]
    await api(ctx)('POST', `${path}/dish`, { kind: 'recipe', recipeId: recipe.id, variant })
    const approx = 'approximate' in recipe && recipe.approximate ? ` Es la receta mas parecida a "${p.recipeName}" que hay.` : ''
    return menuDone(
      `Hecho: ${where(t, p.meal)} es "${recipe.name}", ${PLACE_LABEL[variant]}${removed}; no suma nada a la lista de la compra.${approx}${reactivatedNote(menu, t)}`,
      changed(t, p.meal, { menuId: menu.id, recipeId: recipe.id, recipeName: recipe.name, variant }),
    )
  },
}

// ─── Shopping list ───────────────────────────────────────────────

type ListItem = Pick<ShoppingItem, 'id' | 'name'> &
  Partial<Pick<ShoppingItem, 'ingredientId' | 'quantity' | 'unit' | 'aisle' | 'checked' | 'inStock' | 'kind' | 'haveQuantity' | 'skipped' | 'menuQuantity' | 'amountText' | 'manualParts' | 'manualExtra' | 'weeks'>>
interface ListDoc { id: string; items: ListItem[] }
// The rolling list /shopping shows (today → next Sunday): menu items, staples
// and manual items, with their checked / inStock state.
const currentList = (ctx: SkillContext) => api(ctx)<ListDoc>('GET', '/shopping-list')

const pending = (i: ListItem) => !i.checked && !i.inStock && !i.skipped
/** A line the recipes of the menu put on the list (not typed by hand, not a staple). */
const fromMenu = (i: ListItem) => i.kind !== 'manual' && i.kind !== 'staple' && !!i.ingredientId

/** "Tomate (1 kg)", "Huevos (12 unidades)", "Leche" (1 unidad says nothing). */
export function itemLabel(i: ListItem): string {
  // PRO-1092: a hand line joined into this one is said, so Mimo knows where it went.
  if (i.manualParts?.length) {
    const label = itemLabel({ ...i, manualParts: undefined, manualExtra: undefined })
    return i.manualExtra ? `${label} + ${i.manualExtra} (apuntado a mano)` : `${label} (incluye lo apuntado a mano)`
  }
  const name = prettyName(i.name)
  if (i.amountText) return `${name} (${i.amountText})`
  // Part of it already bought or at home for an earlier menu (PRO-199): say only the rest.
  if (i.quantity && i.unit && i.haveQuantity && i.haveQuantity > 0) {
    return `${name} (faltan ${formatQty(Math.max(0, i.quantity - i.haveQuantity), i.unit)}; ya tienes ${formatQty(i.haveQuantity, i.unit)})`
  }
  // PRO-1307: «1 unidad» was left out, so Mimo read «brócoli, puerro» with no amount.
  // Only a line typed by hand (no amount is stored as 1 u) goes without one.
  if (!i.quantity || !i.unit || (!i.ingredientId && i.unit === 'u' && i.quantity === 1)) return name
  // Garlic in heads, mushrooms in trays (PRO-1307): «Ajo (4 cabezas, 35 dientes)».
  const buyAs = i.ingredientId ? listBuyAs(i.name, i.quantity, i.unit) : null
  if (buyAs) return `${name} (${buyAs.pieces}, ${buyAs.counted ?? formatQty(i.quantity, i.unit)})`
  return `${name} (${formatQty(i.quantity, i.unit)})`
}

/** "huevo" = "huevos", "limon" = "limones". */
function sameWord(a: string, b: string): boolean {
  return a === b || `${a}s` === b || `${b}s` === a || `${a}es` === b || `${b}es` === a
}
/** Same words in the same order, singular or plural. */
function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((w, i) => sameWord(w, b[i]))
}
function productWords(name: string): string[] {
  const words = normalize(name).split(' ')
  return words.filter((w) => !(STOPWORDS.has(w) && words.length > 1))
}
/**
 * The list row the user means when they ask to add `name` again: same words,
 * or a list name that starts with what they said ("leche" → "Leche entera"),
 * exact first. Never the other way round: with "Leche" on the list, "leche de
 * coco" is a new product. Stricter than bestMatch.
 */
export function findSameProduct<T extends ListItem>(items: readonly T[], name: string): T | null {
  const q = productWords(name)
  if (q.length === 0) return null
  const startsWith = (long: string[], short: string[]) =>
    short.length <= long.length && short.every((w, i) => sameWord(w, long[i]))
  let prefixHit: T | null = null
  for (const item of items) {
    const n = productWords(item.name)
    if (n.length === q.length && startsWith(n, q)) return item
    if (!prefixHit && startsWith(n, q)) prefixHit = item
  }
  return prefixHit
}

/** Words of a line name that tell products apart: «sin» and «con» count («caldo de pollo sin sal»). */
const LINE_FILLER = new Set([...STOPWORDS].filter((w) => w !== 'sin' && w !== 'con'))
function lineWords(name: string): string[] {
  const words = normalize(name).split(' ')
  return words.filter((w) => !(LINE_FILLER.has(w) && words.length > 1))
}

/**
 * The one line of the list the household means (PRO-1050), for the tools
 * that change or remove it by its id: the same name first; otherwise the
 * only line whose name has every word asked («los cherry» → «Tomate
 * cherry»). Never a line whose name is only part of what was asked: «caldo
 * de pollo» is not «Pollo». Before, bestMatch dropped «de» and «sin» and took
 * «Pollo» for «caldo de pollo sin sal» (Marta y Jorge, 2026-10-25 → 11-17).
 * Several lines with those words → `ambiguous`, to ask which.
 */
export function findListLine<T extends Pick<ListItem, 'name'>>(
  items: readonly T[],
  query: string,
): { line: T } | { ambiguous: T[] } | null {
  const q = lineWords(query)
  if (q.length === 0 || !q[0]) return null
  const full = normalize(query)
  const exact = items.find((i) => normalize(i.name) === full)
  if (exact) return { line: exact }
  const has = (words: string[], w: string) => words.some((x) => sameWord(x, w))
  const same = items.find((i) => {
    const n = lineWords(i.name)
    return n.length === q.length && n.every((w, k) => sameWord(w, q[k]))
  })
  if (same) return { line: same }
  const wider = items.filter((i) => {
    const n = lineWords(i.name)
    return q.every((w) => has(n, w))
  })
  if (wider.length === 1) return { line: wider[0] }
  if (wider.length > 1) return { ambiguous: wider }
  return null
}

/** «Hay varias: Leche entera, Leche de coco. ¿Cuál?» */
export const whichLine = (asked: string, lines: Array<Pick<ListItem, 'name'>>) =>
  `Hay varias líneas con "${asked}": ${lines.slice(0, 6).map((l) => capitalize(prettyName(l.name))).join(', ')}. ¿Cuál?`

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** Monday `YYYY-MM-DD` of the week of an ISO date. */
const mondayOfDate = (iso: string) => mondayOf(iso, (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7)
/** «Esta semana», «La que viene» or «Semana del 7 dic», as /shopping labels a line (lineWeekLabel). */
function weekName(monday: string, thisMonday: string): string {
  if (monday === thisMonday) return 'Esta semana'
  if (monday === addDays(thisMonday, 7)) return 'La que viene'
  const [, m, d] = monday.split('-').map(Number)
  return `Semana del ${d} ${MONTHS_SHORT[m - 1]}`
}
/** The weeks (Mondays) a menu line is for, from its `weeks` (PRO-270); none for manual lines and staples. */
const lineWeeks = (i: ListItem): string[] =>
  Object.entries(i.weeks ?? {})
    .filter(([, q]) => q > 0)
    .map(([w]) => w)
    .sort()

/**
 * What get_shopping_list tells Mimo (PRO-1039): the same list /shopping shows,
 * every pending line (manual ones too: a cap of 60 left «Pan de barra ·
 * MANUAL» out), each under the week it's for, a line of both weeks with what
 * each one asks («44 huevos» were 19 + 25), and the names of what is bought
 * or at home. With `week`, only that week's lines and amounts, like the
 * «Esta semana» / «La que viene» chips (plus the lines that have no week).
 */
export function shoppingListSummary(items: readonly ListItem[], today: string, week?: 'esta' | 'que_viene'): string {
  if (items.length === 0) return 'La lista de la compra está vacía: no hay menú para estos días ni nada apuntado a mano.'
  const thisMonday = mondayOfDate(today)
  const wanted = week === 'esta' ? thisMonday : week === 'que_viene' ? addDays(thisMonday, 7) : null
  const names = (list: ListItem[]) => list.map((i) => prettyName(i.name)).join(', ')
  const bought = items.filter((i) => i.checked)
  const atHome = items.filter((i) => i.inStock && !i.checked && !i.skipped)
  const skipped = items.filter((i) => i.skipped)
  const extra = [
    bought.length ? `Ya comprado (${bought.length}): ${names(bought)}.` : '',
    atHome.length ? `En casa (${atHome.length}): ${names(atHome)}.` : '',
    skipped.length ? `Quitado de esta compra: ${names(skipped)}.` : '',
  ].filter(Boolean).join(' ')
  let missing = items.filter(pending).sort((a, b) => AISLES.indexOf(a.aisle ?? 'otros') - AISLES.indexOf(b.aisle ?? 'otros'))
  if (wanted) missing = missing.filter((i) => lineWeeks(i).length === 0 || lineWeeks(i).includes(wanted))
  const scope = wanted ? ` para ${weekName(wanted, thisMonday).toLowerCase()}` : ''
  if (missing.length === 0) return `${wanted ? `No te falta nada${scope}.` : 'Ya lo tienes todo.'} ${extra}`.trim()

  // Weeks in order, then the lines of both weeks, then the ones without a week.
  const groups = new Map<string, { order: string; labels: string[] }>()
  const put = (group: string, label: string, order = group) => {
    const g = groups.get(group) ?? { order, labels: [] }
    groups.set(group, { ...g, labels: [...g.labels, label] })
  }
  for (const i of missing) {
    const ws = lineWeeks(i)
    const amount = (w: string) => (i.unit ? formatQty(i.weeks![w], i.unit) : String(i.weeks![w]))
    if (ws.length === 0) put('A mano o básicos (sin semana)', itemLabel(i), '9')
    else if (wanted) put(weekName(wanted, thisMonday), ws.length > 1 ? `${prettyName(i.name)} (${amount(wanted)}; la línea de /shopping junta las dos semanas: ${itemLabel(i)})` : itemLabel(i), wanted)
    else if (ws.length === 1) put(weekName(ws[0], thisMonday), itemLabel(i), ws[0])
    else put('Para las dos semanas', `${itemLabel(i)} [${ws.map((w) => `${amount(w)} ${weekName(w, thisMonday).toLowerCase()}`).join(', ')}]`, '8')
  }
  const head = `Te faltan ${missing.length} cosas${scope}`
  const sorted = [...groups].sort(([, a], [, b]) => a.order.localeCompare(b.order))
  const body =
    sorted.length === 1 && !wanted
      ? `${head}: ${sorted[0][1].labels.join(', ')}.`
      : `${head}. ${sorted.map(([g, { labels }]) => `${g}: ${labels.join(', ')}.`).join(' ')}`
  return `${body} ${extra}`.trim()
}

const getShoppingList: SkillDefinition = {
  name: 'get_shopping_list',
  description:
    'Lee la lista de la compra (la misma que /shopping: lo que pide el menu de hoy al domingo que viene, los basicos y lo añadido a mano) y dice que falta por comprar, cada cosa con su semana ("Esta semana", "La que viene", o las dos con lo de cada una), y los nombres de lo ya comprado y de lo que hay en casa. Con week, solo lo de esa semana (como los atajos de /shopping). Usala para "que me falta", "que tengo que comprar", "lee la lista", "que he comprado ya", "hazme la lista de la compra", "mandame la lista".',
  parameters: {
    type: 'object',
    properties: {
      week: { type: 'string', enum: ['esta', 'que_viene'], description: 'Solo si pregunta por una semana: "esta" o "que_viene". Sin week, las dos.' },
    },
    required: [],
  },
  async handler(p, ctx) {
    const list = await currentList(ctx)
    const items = list.items ?? []
    const data = { listId: list.id, items }
    const week = p?.week === 'esta' || p?.week === 'que_viene' ? p.week : undefined
    const summary = shoppingListSummary(items, madridParts(new Date()).isoDate, week)
    // PRO-380: Mimo handing out the whole list counts like «Mandar la lista» (a resolved week).
    if (summary.startsWith('Te faltan')) await api(ctx)('POST', '/usage/list-shared', { channel: ctx.channel === 'whatsapp' ? 'whatsapp' : 'web' }).catch(() => {})
    return { data, summary, uiHint: 'shopping_list' }
  },
}

/** Free-form quantity → what the list accepts (g, ml, u, cda, cdita). */
export function toBuyable(quantity?: number, unit?: string): { quantity?: number; unit?: string; suffix?: string } {
  if (quantity == null || !(quantity > 0)) return {}
  const u = normalize(unit ?? '')
  if (!u || ['u', 'ud', 'uds', 'unidad', 'unidades', 'pieza', 'piezas'].includes(u)) return { quantity, unit: 'u' }
  if (['g', 'gr', 'gramo', 'gramos'].includes(u)) return { quantity, unit: 'g' }
  if (['kg', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].includes(u)) return { quantity: quantity * 1000, unit: 'g' }
  if (['ml', 'mililitro', 'mililitros'].includes(u)) return { quantity, unit: 'ml' }
  if (['l', 'litro', 'litros'].includes(u)) return { quantity: quantity * 1000, unit: 'ml' }
  if (['cda', 'cucharada', 'cucharadas'].includes(u)) return { quantity, unit: 'cda' }
  if (['cdita', 'cucharadita', 'cucharaditas'].includes(u)) return { quantity, unit: 'cdita' }
  return { suffix: `${quantity} ${unit}` } // "2 paquetes" → kept in the name
}

/**
 * Pure (PRO-1449): the items that break an allergy or a diet of the house
 * (anyone's, without saying whose), each with the rules it breaks.
 */
export function itemsBreakingHouseRules(names: readonly string[], restrictions: readonly string[]): { name: string; rules: string[] }[] {
  if (!restrictions.length) return []
  const compiled = restrictions.map((r) => ({ r, rules: compileRestrictions([r]) }))
  const out: { name: string; rules: string[] }[] = []
  for (const name of names) {
    const item = { ingredients: [{ ingredientName: name }] }
    const rules = compiled.filter((c) => violatesRestrictions(item, c.rules)).map((c) => c.r)
    if (rules.length) out.push({ name, rules })
  }
  return out
}

/** PRO-1449: everyone's allergies and diets (said in the chat and not saved too); a read error checks nothing. */
async function houseRestrictionsFor(ctx: SkillContext): Promise<string[]> {
  if (!ctx.db) return []
  return withHouseholdRestrictions([], ctx.userId, ctx.db).catch(() => [] as string[])
}

const addShoppingItems: SkillDefinition = {
  name: 'add_shopping_items',
  description:
    'Añade uno o varios productos a la lista de la compra ("apunta leche y dos barras de pan"). Si ya estaba pendiente no lo duplica; si estaba marcado como comprado o "en casa", lo vuelve a poner pendiente. Lo que choca con una alergia o dieta de la casa no lo añade: dile cuál y propón otra cosa.',
  parameters: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { name: { type: 'string' }, quantity: { type: 'number' }, unit: { type: 'string' } },
          required: ['name'],
        },
      },
      confirmedDespiteHouseRules: {
        type: 'boolean',
        description: 'Solo si, avisado de que choca con lo que la casa no come, el usuario insiste en que lo quiere igualmente.',
      },
    },
    required: ['items'],
  },
  async handler(p, ctx) {
    const wanted = ((p.items ?? []) as { name?: unknown }[]).slice(0, 30)
    // PRO-1449: what someone of the house can't eat doesn't reach the list without a warning.
    const breaking = p.confirmedDespiteHouseRules === true ? [] : itemsBreakingHouseRules(wanted.map((it) => String(it.name ?? '')), await houseRestrictionsFor(ctx))
    const refused = new Set(breaking.map((b) => b.name))
    const list = await currentList(ctx)
    const items = [...(list.items ?? [])]
    const added: string[] = []
    const back: string[] = []
    const already: string[] = []
    for (const it of wanted as { name?: unknown; quantity?: number; unit?: string }[]) {
      if (refused.has(String(it.name ?? ''))) continue
      // Voice users repeat themselves: "apunta leche" with Leche entera still
      // pending is a no-op, and with it bought it means "we need it again".
      const same = findSameProduct(items, String(it.name ?? ''))
      if (same) {
        if (same.skipped) {
          await api(ctx)('PUT', `/shopping-list/${list.id}/item/${same.id}/edit`, { skipped: false })
          same.skipped = false
          back.push(prettyName(same.name))
          continue
        }
        if (pending(same)) {
          already.push(prettyName(same.name))
          continue
        }
        if (same.checked) await api(ctx)('PUT', `/shopping-list/${list.id}/item/${same.id}/check`)
        if (same.inStock) await api(ctx)('PUT', `/shopping-list/${list.id}/item/${same.id}/stock`)
        same.checked = false
        same.inStock = false
        back.push(prettyName(same.name))
        continue
      }
      const b = toBuyable(it.quantity, it.unit)
      const name = String(it.name).slice(0, 80)
      await api(ctx)('POST', `/shopping-list/${list.id}/items`, {
        name,
        // «2 paquetes» stays as the household said it, not in the name (PRO-175).
        ...(b.suffix ? { amountText: b.suffix.slice(0, 30) } : {}),
        ...(b.quantity ? { quantity: b.quantity } : {}),
        ...(b.unit ? { unit: b.unit } : {}),
      })
      added.push(name)
      items.push({ id: `new-${added.length}`, name })
    }
    const parts: string[] = []
    if (added.length) parts.push(`añadido a la lista: ${added.join(', ')}.`)
    if (back.length) parts.push(`vuelve a estar pendiente (estaba comprado, en casa o quitado): ${back.join(', ')}.`)
    const changed = parts.length > 0
    if (already.length) parts.push(`${changed ? 'Ya estaba' : 'No he cambiado nada, ya estaba'} en la lista: ${already.join(', ')}.`)
    const sentences = parts.map((s, i) => (i === 0 ? s : capitalize(s)))
    let summary = changed ? `Hecho: ${sentences.join(' ')}` : sentences.join(' ') || (breaking.length ? '' : 'No me has dicho qué añadir.')
    if (breaking.length) {
      const why = breaking.map((b) => `${b.name} (${b.rules.join(', ')})`).join('; ')
      summary = `${summary ? `${summary} ` : ''}NO añadido, choca con lo que la casa no come: ${why}. Díselo sin decir de quién es ni por qué y propón otra cosa; si aun así lo quiere, vuelve a llamar con confirmedDespiteHouseRules.`
    }
    return { data: { listId: list.id }, summary, uiHint: 'shopping_list' }
  },
}

const removeShoppingItems: SkillDefinition = {
  name: 'remove_shopping_items',
  description:
    'Quita productos de la lista de la compra ("quita la patata", "esta semana no compro pan"). Lo añadido a mano se borra; lo que viene del menu queda quitado de esta compra («No lo compro esta semana») y se puede volver a poner con add_shopping_items. No es lo mismo que marcarlo como comprado (check_shopping_item) ni "en casa" (mark_in_stock).',
  parameters: { type: 'object', properties: { names: { type: 'array', items: { type: 'string' } } }, required: ['names'] },
  async handler(p, ctx) {
    const list = await currentList(ctx)
    const removed: string[] = []
    const missing: string[] = []
    const staples: string[] = []
    const which: string[] = []
    let items = [...(list.items ?? [])].filter((i) => !i.skipped)
    for (const name of p.names ?? []) {
      const found = findListLine(items, String(name ?? ''))
      if (!found) {
        missing.push(name)
        continue
      }
      if ('ambiguous' in found) {
        which.push(whichLine(name, found.ambiguous))
        continue
      }
      const hit = found.line
      items = items.filter((i) => i.id !== hit.id)
      if (hit.kind === 'staple') {
        staples.push(prettyName(hit.name))
        continue
      }
      // A menu line can't be deleted (the next rebuild brings it back): it is left out of this shopping (PRO-175).
      if (fromMenu(hit)) await api(ctx)('PUT', `/shopping-list/${list.id}/item/${hit.id}/edit`, { skipped: true })
      else await api(ctx)('DELETE', `/shopping-list/${list.id}/item/${hit.id}`)
      removed.push(prettyName(hit.name))
    }
    const parts = []
    if (removed.length) parts.push(`Quitado de la lista: ${removed.join(', ')}.`)
    if (staples.length) parts.push(`${staples.join(', ')} ${staples.length === 1 ? 'es uno de tus básicos' : 'son de tus básicos'}: si quieres, lo pauso (manage_staples).`)
    if (missing.length) parts.push(`No estaban en la lista: ${missing.join(', ')}.`)
    parts.push(...which)
    return { data: null, summary: parts.join(' '), uiHint: 'shopping_list' }
  },
}

/** «Pon 2 kilos de patatas», «yogures, 8», «pañales, 2 paquetes» (PRO-175). */
const changeShoppingItemAmount: SkillDefinition = {
  name: 'change_shopping_item_amount',
  description:
    'Cambia la cantidad que se compra de un producto de la lista ("de patatas pon 2 kilos", "los yogures, 8", "pañales, 2 paquetes"). En lo que viene del menu la cantidad va en la unidad de la linea (g, ml, unidades…); en lo añadido a mano vale cualquier cantidad ("2 paquetes"). Sin quantity vuelve a la cantidad del menu.',
  parameters: {
    type: 'object',
    properties: { name: { type: 'string' }, quantity: { type: 'number' }, unit: { type: 'string' } },
    required: ['name'],
  },
  async handler(p, ctx) {
    const list = await currentList(ctx)
    const found = findListLine(list.items ?? [], String(p.name ?? ''))
    if (!found) return text(`"${p.name}" no está en la lista; no he cambiado nada.`)
    if ('ambiguous' in found) return text(whichLine(String(p.name), found.ambiguous))
    const hit = found.line
    const name = prettyName(hit.name)
    const b = toBuyable(p.quantity, p.unit)
    if (hit.kind === 'staple') return text(`${name} es uno de tus básicos: su cantidad se cambia en tus básicos (manage_staples).`)
    if (!fromMenu(hit)) {
      if (b.suffix) await api(ctx)('PATCH', `/shopping-list/${list.id}/item/${hit.id}`, { amountText: b.suffix.slice(0, 30) })
      else if (b.quantity) await api(ctx)('PATCH', `/shopping-list/${list.id}/item/${hit.id}`, { quantity: b.quantity, unit: b.unit })
      else return text(`¿Cuánto ${name.toLowerCase()} pongo?`)
      return { data: { listId: list.id }, summary: `Hecho: ${name}, ${b.suffix ?? formatQty(b.quantity!, b.unit as ShoppingItem['unit'])}.`, uiHint: 'shopping_list' }
    }
    if (p.quantity == null) {
      await api(ctx)('PUT', `/shopping-list/${list.id}/item/${hit.id}/edit`, { quantity: null })
      return { data: { listId: list.id }, summary: `Hecho: ${name} vuelve a lo que pide el menú.`, uiHint: 'shopping_list' }
    }
    if (!b.quantity || !hit.unit || b.unit !== hit.unit) {
      return text(`En ${name} la cantidad va en ${hit.unit === 'u' ? 'unidades' : hit.unit} (ahora ${formatQty(hit.quantity ?? 0, hit.unit ?? 'u')}). ¿Cuánto pongo?`)
    }
    await api(ctx)('PUT', `/shopping-list/${list.id}/item/${hit.id}/edit`, { quantity: b.quantity })
    return { data: { listId: list.id }, summary: `Hecho: ${name}, ${formatQty(b.quantity, hit.unit)} (el menú pedía ${formatQty(hit.menuQuantity ?? hit.quantity ?? 0, hit.unit)}).`, uiHint: 'shopping_list' }
  },
}

const regenerateShoppingList: SkillDefinition = {
  name: 'regenerate_shopping_list',
  description:
    'Rehace la lista de la compra a partir del menu actual (util despues de cambiar platos). Conserva lo añadido a mano y los basicos.',
  parameters: { type: 'object', properties: {}, required: [] },
  async handler(_p, ctx) {
    const list = await currentList(ctx)
    const next = await api(ctx)<ListDoc>('POST', `/shopping-list/${list.id}/regenerate`)
    return { data: { listId: list.id }, summary: `Hecho: lista de la compra rehecha (${next?.items?.length ?? 0} productos).`, uiHint: 'shopping_list' }
  },
}

const manageStaples: SkillDefinition = {
  name: 'manage_staples',
  description:
    'Gestiona los basicos del hogar (productos que se añaden solos a cada lista nueva: pan, leche, cafe…). action: add, remove, pause (no comprar temporalmente), resume, list.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['add', 'remove', 'pause', 'resume', 'list'] },
      name: { type: 'string' },
      quantity: { type: 'number' },
      unit: { type: 'string' },
    },
    required: ['action'],
  },
  async handler(p, ctx) {
    const rows = await api(ctx)<Array<{ id: string; name: string; active: boolean }>>('GET', '/staples')
    if (p.action === 'list') {
      return text(rows.length ? `Basicos: ${rows.map((r) => `${r.name}${r.active ? '' : ' (pausado)'}`).join(', ')}.` : 'No hay basicos todavia.')
    }
    if (!p.name) return text('Falta el nombre del basico.')
    if (p.action === 'add') {
      const b = toBuyable(p.quantity, p.unit)
      await api(ctx)('POST', '/staples', { name: String(p.name).slice(0, 80), ...(b.quantity ? { quantity: b.quantity, unit: b.unit } : {}) })
      return text(`Hecho: "${p.name}" añadido a los basicos; saldra en cada lista nueva.`)
    }
    const hit = bestMatch(rows, p.name, (r) => r.name)
    if (!hit) return text(`"${p.name}" no esta en los basicos; no he cambiado nada.`)
    if (p.action === 'remove') {
      await api(ctx)('DELETE', `/staples/${hit.id}`)
      return text(`Hecho: "${hit.name}" ya no es un basico.`)
    }
    await api(ctx)('PATCH', `/staples/${hit.id}`, { active: p.action === 'resume' })
    return text(`Hecho: "${hit.name}" ${p.action === 'resume' ? 'vuelve a añadirse' : 'queda en pausa'}.`)
  },
}

// ─── Pantry ──────────────────────────────────────────────────────

interface PantryRow { id: string; name: string; quantity: number; unit: string; expiresAt?: string | null }

// Reading the pantry is get_pantry_stock (skills.ts): pantry + list flags in one answer.

/** PRO-1294: how many products one update_pantry / mark_in_stock call takes. */
export const PANTRY_BATCH_MAX = 100

/** PRO-1294: a name worth writing down (a voice note can leave «eh» or «…»). */
export const pantryNameOk = (name: unknown): boolean =>
  typeof name === 'string' && (normalize(name).match(/[a-zñ]/g) ?? []).length >= 2

/**
 * PRO-1294: the reply to a list of products — how many went in, where, and
 * the doubts («no he reconocido X e Y»), never one line per product nor a
 * technical error. The list is the household's dictation, so the reply stays short.
 */
export function pantryBatchSummary(done: { location?: string; removed?: boolean }[], doubts: string[]): string {
  const added = done.filter((d) => !d.removed)
  const removed = done.length - added.length
  const where = (['nevera', 'congelador'] as const)
    .map((l) => [l, added.filter((d) => d.location === l).length] as const)
    .filter(([, n]) => n > 0)
    .map(([l, n]) => `${n} en ${l === 'nevera' ? 'la nevera' : 'el congelador'}`)
  const parts: string[] = []
  if (added.length) parts.push(`${added.length} ${added.length === 1 ? 'producto apuntado' : 'productos apuntados'} en la despensa${where.length ? ` (${where.join(', ')})` : ''}`)
  if (removed) parts.push(`${removed} ${removed === 1 ? 'quitado' : 'quitados'}`)
  const quoted = doubts.map((d) => `"${d}"`)
  const doubtLine = quoted.length
    ? `Dudas: no he reconocido ${quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(', ')} y ${quoted[quoted.length - 1]}`}; pregúntale qué es${quoted.length === 1 ? '' : ' cada uno'}, como una duda, sin hablar de fallos.`
    : ''
  if (!parts.length) return `No he apuntado nada. ${doubtLine}`.trim()
  return `Hecho: ${parts.join(' y ')}.${doubtLine ? ` ${doubtLine}` : ''} Resúmeselo en una línea, sin recitar la lista.`
}

const PANTRY_LOCATIONS = ['nevera', 'congelador', 'despensa']

type PantryChange = { action?: string; name?: string; quantity?: number; unit?: string; expiresAt?: string; location?: string }

/** One product of update_pantry against the rows read once; keeps `rows` up to date for the next one. */
async function applyPantryChange(p: PantryChange, rows: PantryRow[], ctx: SkillContext): Promise<{ ok: boolean; line: string; location?: string; removed?: boolean }> {
  const name = String(p.name ?? '').trim()
  const hit = bestMatch(rows, name, (r) => r.name)
  const b = toBuyable(p.quantity, p.unit)
  const exp = typeof p.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.expiresAt) ? p.expiresAt : undefined
  // PRO-228: where it is; a move restarts its date in the new place.
  const location = p.location && PANTRY_LOCATIONS.includes(p.location) ? p.location : undefined
  if (p.action === 'remove') {
    if (!hit) return { ok: false, line: `"${name}" no estaba en la despensa.` }
    // PRO-1550 (Familia Ruiz): «quita los 500 g de tomate de la comida» took
    // the whole 2,2 kg out of the house. With an amount, only that comes out.
    if (b.quantity != null) {
      const used = b.unit === hit.unit ? b.quantity : (b.unit === 'g' && hit.unit === 'kg') || (b.unit === 'ml' && hit.unit === 'l') ? b.quantity / 1000 : null
      if (used == null) return { ok: false, line: `"${hit.name}" está apuntado en ${hit.unit} y no he podido restar ${p.quantity}${p.unit ? ` ${p.unit}` : ''}; no he cambiado nada.` }
      const left = Math.round((hit.quantity - used) * 1000) / 1000
      if (left > 0) {
        await api(ctx)('PATCH', `/pantry/${hit.id}`, { quantity: left })
        hit.quantity = left
        return { ok: true, removed: true, line: `Hecho: quedan ${left} ${hit.unit} de "${hit.name}" en la despensa.` }
      }
    }
    await api(ctx)('DELETE', `/pantry/${hit.id}`)
    if (rows.includes(hit)) rows.splice(rows.indexOf(hit), 1)
    return { ok: true, removed: true, line: `Hecho: "${hit.name}" fuera de la despensa.` }
  }
  if (hit && (p.action === 'set' || p.action === 'add')) {
    const quantity = b.quantity == null ? undefined : p.action === 'add' && hit.unit === b.unit ? hit.quantity + b.quantity : b.quantity
    const patch = {
      ...(quantity != null ? { quantity } : {}),
      ...(b.unit ? { unit: b.unit } : {}),
      ...(exp ? { expiresAt: exp } : {}),
      ...(location ? { location } : {}),
    }
    if (Object.keys(patch).length) await api(ctx)('PATCH', `/pantry/${hit.id}`, patch)
    if (quantity != null) hit.quantity = quantity
    if (b.unit) hit.unit = b.unit
    return { ok: true, location, line: `Hecho: "${hit.name}" actualizado en la despensa${quantity != null ? ` (${quantity} ${b.unit ?? hit.unit})` : ''}${location ? ` (${location})` : ''}.` }
  }
  const created = await api(ctx)<PantryRow | undefined>('POST', '/pantry', {
    name: String(b.suffix ? `${name} (${b.suffix})` : name).slice(0, 80),
    ...(b.quantity != null ? { quantity: b.quantity, unit: b.unit } : {}),
    ...(exp ? { expiresAt: exp } : {}),
    ...(location ? { location } : {}),
  })
  // Two «leche» in one dictation go to one row.
  if (created?.id && created.name) rows.push(created)
  return { ok: true, location, line: `Hecho: "${name}" añadido a la despensa${location && location !== 'despensa' ? ` (${location})` : ''}.` }
}

const updatePantry: SkillDefinition = {
  name: 'update_pantry',
  description:
    'Actualiza la despensa real: action add ("he comprado 1 kg de arroz"), set (fija la cantidad), remove ("se acabo el aceite"; con quantity solo resta esa cantidad: "he usado 500 g de tomate"). Un plato cocinado o comido no va aqui: es log_cooked, que descuenta lo de la receta. expiresAt opcional YYYY-MM-DD. location: donde esta (nevera, congelador o despensa), p. ej. "he congelado 4 pechugas" → congelador; con set y solo location lo cambia de sitio. Varios productos ("tengo en la nevera leche, huevos, yogures…", la despensa dictada) van en UNA sola llamada con items (hasta 100), nunca una llamada por producto; cada item hereda action y location si no los lleva. Devuelve cuantos ha apuntado y las dudas: lo que no ha reconocido se lo preguntas al usuario.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['add', 'set', 'remove'] },
      name: { type: 'string', description: 'Un solo producto; para varios, items' },
      quantity: { type: 'number' },
      unit: { type: 'string' },
      expiresAt: { type: 'string', description: 'YYYY-MM-DD' },
      location: { type: 'string', enum: ['nevera', 'congelador', 'despensa'] },
      items: {
        type: 'array',
        maxItems: PANTRY_BATCH_MAX,
        description: 'Varios productos en una llamada',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            action: { type: 'string', enum: ['add', 'set', 'remove'] },
            quantity: { type: 'number' },
            unit: { type: 'string' },
            expiresAt: { type: 'string', description: 'YYYY-MM-DD' },
            location: { type: 'string', enum: ['nevera', 'congelador', 'despensa'] },
          },
          required: ['name'],
        },
      },
    },
    required: ['action'],
  },
  async handler(p, ctx) {
    const rows = await api(ctx)<PantryRow[]>('GET', '/pantry')
    if (!Array.isArray(p.items) || p.items.length === 0) {
      if (!pantryNameOk(p.name)) return text('Falta el nombre del producto; no he cambiado nada.')
      return text((await applyPantryChange(p, rows, ctx)).line)
    }
    // PRO-1294: the whole dictation in one call; a product it can't place is a doubt, not an error.
    const done: { location?: string; removed?: boolean }[] = []
    const doubts: string[] = []
    for (const raw of (p.items as PantryChange[]).slice(0, PANTRY_BATCH_MAX)) {
      const item = { action: p.action, location: p.location, ...raw }
      const name = String(item.name ?? '').trim()
      if (!pantryNameOk(name)) {
        if (name) doubts.push(name.slice(0, 40))
        continue
      }
      try {
        const r = await applyPantryChange(item, rows, ctx)
        if (r.ok) done.push(r)
        else doubts.push(name.slice(0, 40))
      } catch (err) {
        console.warn('[update_pantry] item failed:', name, (err as Error)?.message ?? err)
        doubts.push(name.slice(0, 40))
      }
    }
    return text(pantryBatchSummary(done, doubts), { added: done.filter((d) => !d.removed).length, removed: done.filter((d) => d.removed).length, doubts })
  },
}

// ─── Recipes ─────────────────────────────────────────────────────

const logCooked: SkillDefinition = {
  name: 'log_cooked',
  description:
    'Apunta que el usuario ha cocinado una receta ("hoy he hecho la lasaña", "la cena de ayer la hice", "quita de casa lo de la comida"). Descuenta de la despensa solo lo que lleva la receta, por las raciones de esa comida; nunca lo hagas a mano con update_pantry. Pasa day (o dayIndex) + meal si se refiere a una comida del menu, o recipeName.',
  parameters: {
    type: 'object',
    properties: {
      recipeName: { type: 'string' },
      day: dayMealProps.day,
      dayIndex: dayMealProps.dayIndex,
      meal: dayMealProps.meal,
      servings: { type: 'number', description: 'Raciones cocinadas, si lo dice' },
      notes: { type: 'string' },
    },
    required: [],
  },
  async handler(p, ctx) {
    let recipe: { id: string; name: string } | null = null
    let menuId: string | undefined
    let slot: MenuDay | null = null
    if ((typeof p.dayIndex === 'number' || typeof p.day === 'string') && p.meal) {
      const t = target(p.day, p.dayIndex, undefined)
      if (!isMenuDayError(t)) {
        const menu = await loadMenu(ctx, t.weekStart)
        const dish = menu?.days[t.dayIndex]?.[p.meal]?.dishes?.find((d) => d.kind === 'recipe' && d.recipeId)
        if (dish) {
          recipe = { id: dish.recipeId!, name: dish.recipeName ?? 'la receta' }
          menuId = menu!.id
          slot = t
        }
      }
    }
    if (!recipe && p.recipeName) recipe = await findRecipe(ctx, p.recipeName, { menuFirst: true })
    if (!recipe) return text('No se que receta has cocinado; no he apuntado nada.')
    const res = await api(ctx)<{ pantry?: { updatedRowIds?: string[] } }>('POST', '/cook-logs', {
      recipeId: recipe.id,
      ...(menuId && slot ? { menuId, dayIndex: slot.dayIndex, meal: p.meal } : {}),
      ...(typeof p.servings === 'number' ? { servings: p.servings } : {}),
      ...(p.notes ? { notes: String(p.notes).slice(0, 500) } : {}),
    })
    const pantry = res?.pantry?.updatedRowIds?.length ?? 0
    return text(`Hecho: apuntado que has cocinado "${recipe.name}"${pantry ? ` (despensa actualizada: ${pantry} ingredientes)` : ''}.`, { recipeId: recipe.id })
  },
}

const updateRecipeNotes: SkillDefinition = {
  name: 'update_recipe_notes',
  description:
    'Valora o anota una receta para el hogar: rating 1-5 estrellas, notas ("le va bien un toque de comino"), sustituciones, etiquetas propias, y minServings: "las lentejas siempre las hago para 6 y congelo" → minServings 6 (la compra comprara al menos para 6 cada vez; 0 lo quita). Las notas se añaden a las existentes salvo notesMode=replace. Si el hogar tiene su propia copia de la receta, la nota va a su copia. Si hay dos recetas con el mismo nombre, no guarda nada y te da las dos: pregunta cual y vuelve a llamar con recipeId. Una cantidad o un ingrediente nuevo no van en la nota (la lista y la nutricion no la leen): eso es change_recipe_ingredients.',
  parameters: {
    type: 'object',
    properties: {
      recipeName: { type: 'string' },
      recipeId: { type: 'string', description: 'Solo cuando esta herramienta te ha dado varias recetas con el mismo nombre y la persona ha elegido una.' },
      rating: { type: 'number', description: '1 a 5' },
      notes: { type: 'string' },
      notesMode: { type: 'string', enum: ['append', 'replace'] },
      substitutions: { type: 'string' },
      tags: { type: 'array', items: { type: 'string' } },
      minServings: { type: 'number', description: 'Raciones minimas que siempre cocina (1-24); 0 para quitarlo.' },
    },
    required: ['recipeName'],
  },
  async handler(p, ctx) {
    const target = await recipeForNotes(ctx, p.recipeName, typeof p.recipeId === 'string' ? p.recipeId : undefined)
    if (target.kind === 'none') return text(`No encontre "${p.recipeName}"; no he anotado nada.`)
    if (target.kind === 'ambiguous') {
      const list = target.candidates.map((c) => `"${c.name}" (${c.label}, recipeId ${c.id})`).join('; ')
      return text(`No he guardado nada: hay ${target.candidates.length} recetas que se llaman asi: ${list}. Preguntale en cual la guarda y vuelve a llamar con su recipeId.`, { candidates: target.candidates })
    }
    const recipe = target.recipe
    const current = await api(ctx)<{ notes?: string | null; customTags?: string[] | null } | null>('GET', `/recipes/${recipe.id}/notes`).catch(() => null)
    const body: Record<string, unknown> = {}
    if (typeof p.rating === 'number') body.rating = Math.max(1, Math.min(5, Math.round(p.rating)))
    if (p.notes) body.notes = p.notesMode === 'replace' || !current?.notes ? p.notes : `${current.notes}\n${p.notes}`
    if (p.substitutions) body.substitutions = p.substitutions
    if (Array.isArray(p.tags) && p.tags.length) body.customTags = [...(current?.customTags ?? []), ...p.tags]
    if (typeof p.minServings === 'number') body.minServings = p.minServings >= 1 ? Math.min(24, Math.round(p.minServings)) : null
    if (Object.keys(body).length === 0) return text('No me has dicho que anotar; no he cambiado nada.')
    await api(ctx)('PUT', `/recipes/${recipe.id}/notes`, body)
    const what = [
      body.rating ? `${body.rating} estrellas` : null,
      p.notes ? 'nota' : null,
      p.substitutions ? 'sustituciones' : null,
      p.tags?.length ? `etiquetas ${p.tags.join(', ')}` : null,
      'minServings' in body ? (body.minServings ? `siempre para al menos ${body.minServings}` : 'sin minimo de raciones') : null,
    ].filter(Boolean)
    // PRO-299: say exactly where it went (the prompt makes Mimo repeat it).
    return {
      data: { recipeId: recipe.id, recipeName: recipe.name, owner: recipe.owner },
      summary: `Hecho: guardado en "${recipe.name}" (${recipe.label}) — ${what.join(', ')}. Al confirmarlo nombra esta receta tal cual, "${recipe.name}" (${recipe.label}).`,
      uiHint: 'recipe',
    }
  },
}

type NotesOwner = 'household' | 'catalog' | 'other'
const OWNER_LABEL: Record<NotesOwner, string> = { household: 'su receta', catalog: 'receta del catalogo de Mimoia', other: 'receta de otra persona' }
interface NotesRecipe { id: string; name: string; owner: NotesOwner; label: string }

/**
 * PRO-299 · where a note goes. Carmen y Antonio have their own copy of
 * «Lentejas guisadas»; the catalogue's lentils were in the menu and won
 * (`findRecipe(..., { menuFirst: true })`), so the note landed on the
 * catalogue recipe while Mimo said «tus lentejas». Now:
 *   1. their own recipe with that name wins (a copy, or one they wrote);
 *   2. else the menu/catalogue match — and if they have a copy of it, the copy;
 *   3. two different recipes with the same name, none theirs → ask.
 */
export async function recipeForNotes(
  ctx: SkillContext,
  name: string,
  recipeId?: string,
): Promise<{ kind: 'one'; recipe: NotesRecipe } | { kind: 'ambiguous'; candidates: NotesRecipe[] } | { kind: 'none' }> {
  const own = (await api(ctx)<{ own?: Array<{ id: string; name: string; copiedFromRecipeId?: string | null }> }>('GET', `/user/${ctx.userId}/recipes`).catch(() => null))?.own ?? []
  const mine = (r: { id: string; name: string }): NotesRecipe => ({ id: r.id, name: r.name, owner: 'household', label: OWNER_LABEL.household })
  const classify = async (r: { id: string; name: string; authorId?: string | null }): Promise<NotesRecipe> => {
    const ownHit = own.find((o) => o.id === r.id)
    if (ownHit) return mine(ownHit)
    let authorId = r.authorId
    if (authorId === undefined) {
      const detail = await api(ctx)<{ authorId?: string | null } | null>('GET', `/recipes/${r.id}`).catch(() => null)
      authorId = detail?.authorId ?? null
    }
    const owner: NotesOwner = authorId ? 'other' : 'catalog'
    return { id: r.id, name: r.name, owner, label: OWNER_LABEL[owner] }
  }

  if (recipeId) {
    const ownHit = own.find((o) => o.id === recipeId)
    if (ownHit) return { kind: 'one', recipe: mine(ownHit) }
    const detail = await api(ctx)<{ id?: string; name?: string; authorId?: string | null } | null>('GET', `/recipes/${recipeId}`).catch(() => null)
    if (detail?.id && detail.name) return { kind: 'one', recipe: await classify({ id: detail.id, name: detail.name, authorId: detail.authorId ?? null }) }
    return { kind: 'none' }
  }

  const ownHit = bestMatch(own, name, (r) => r.name)
  if (ownHit) return { kind: 'one', recipe: mine(ownHit) }

  const found = await findRecipe(ctx, name, { menuFirst: true })
  if (!found) return { kind: 'none' }
  const copy = own.find((o) => o.copiedFromRecipeId === found.id)
  if (copy) return { kind: 'one', recipe: mine(copy) }

  // Same name, different recipes (in the menu or the catalogue)?
  const same = new Map<string, { id: string; name: string; authorId?: string | null }>([[found.id, { id: found.id, name: found.name }]])
  const menu = await loadMenu(ctx).catch(() => null)
  for (const d of (menu?.days ?? []).flatMap((day) => Object.values(day ?? {})).flatMap((sl) => sl?.dishes ?? [])) {
    if (d.kind === 'recipe' && d.recipeId && d.recipeName && normalize(d.recipeName) === normalize(found.name) && !same.has(d.recipeId)) {
      same.set(d.recipeId, { id: d.recipeId, name: d.recipeName })
    }
  }
  const cards = await api(ctx)<Array<{ id: string; name: string; authorId?: string | null }>>('GET', `/recipes?search=${encodeURIComponent(found.name)}&perPage=30`).catch(() => [])
  for (const c of Array.isArray(cards) ? cards : []) {
    if (c?.id && c.name && normalize(c.name) === normalize(found.name)) same.set(c.id, { ...same.get(c.id), ...c })
  }
  if (same.size > 1) return { kind: 'ambiguous', candidates: await Promise.all([...same.values()].map(classify)) }
  return { kind: 'one', recipe: await classify(same.get(found.id)!) }
}

const myRecipes = async (ctx: SkillContext) =>
  (await api(ctx)<{ own?: Array<{ id: string; name: string }> }>('GET', `/user/${ctx.userId}/recipes`))?.own ?? []

const deleteRecipe: SkillDefinition = {
  name: 'delete_recipe',
  description: 'Borra una receta PROPIA del usuario. Es irreversible: pide confirmacion antes con [[opciones: Sí | No]] y solo llamala tras un "si".',
  parameters: { type: 'object', properties: { recipeName: { type: 'string' } }, required: ['recipeName'] },
  async handler(p, ctx) {
    const hit = bestMatch(await myRecipes(ctx), p.recipeName, (r) => r.name)
    if (!hit) return text(`No tienes ninguna receta propia parecida a "${p.recipeName}"; no he borrado nada.`)
    await api(ctx)('DELETE', `/recipes/${hit.id}`)
    return text(`Hecho: receta "${hit.name}" borrada.`)
  },
}

const manageCookbook: SkillDefinition = {
  name: 'manage_cookbook',
  description:
    'Gestiona recetarios del hogar ("Recetas de mi madre"): action list, create, rename, delete, add_recipe, remove_recipe.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['list', 'create', 'rename', 'delete', 'add_recipe', 'remove_recipe'] },
      cookbookName: { type: 'string' },
      newName: { type: 'string' },
      recipeName: { type: 'string' },
      emoji: { type: 'string' },
    },
    required: ['action'],
  },
  async handler(p, ctx) {
    const books = await api(ctx)<Array<{ id: string; name: string; recipeCount?: number }>>('GET', '/cookbooks')
    if (p.action === 'list') return text(books.length ? `Recetarios: ${books.map((b) => b.name).join(', ')}.` : 'No hay recetarios.')
    if (!p.cookbookName) return text('Falta el nombre del recetario.')
    if (p.action === 'create') {
      await api(ctx)('POST', '/cookbooks', { name: p.cookbookName, ...(p.emoji ? { emoji: p.emoji } : {}) })
      return text(`Hecho: recetario "${p.cookbookName}" creado.`)
    }
    let book = bestMatch(books, p.cookbookName, (b) => b.name)
    if (!book && p.action === 'add_recipe') {
      book = await api(ctx)('POST', '/cookbooks', { name: p.cookbookName })
    }
    if (!book) return text(`No hay ningun recetario parecido a "${p.cookbookName}".`)
    if (p.action === 'rename') {
      await api(ctx)('PATCH', `/cookbooks/${book.id}`, { name: p.newName })
      return text(`Hecho: "${book.name}" ahora se llama "${p.newName}".`)
    }
    if (p.action === 'delete') {
      await api(ctx)('DELETE', `/cookbooks/${book.id}`)
      return text(`Hecho: recetario "${book.name}" borrado (las recetas no se borran).`)
    }
    if (!p.recipeName) return text('Falta el nombre de la receta.')
    const recipe = await findRecipe(ctx, p.recipeName, { menuFirst: true })
    if (!recipe) return text(`No encontre "${p.recipeName}".`)
    await api(ctx)(p.action === 'add_recipe' ? 'POST' : 'DELETE', `/cookbooks/${book.id}/recipes/${recipe.id}`)
    return text(`Hecho: "${recipe.name}" ${p.action === 'add_recipe' ? 'añadida a' : 'quitada de'} "${book.name}".`)
  },
}

const regenerateRecipeImage: SkillDefinition = {
  name: 'regenerate_recipe_image',
  description: 'Genera una foto nueva con IA para una receta propia (cuenta para el limite mensual de imagenes).',
  parameters: { type: 'object', properties: { recipeName: { type: 'string' } }, required: ['recipeName'] },
  async handler(p, ctx) {
    const hit = bestMatch(await myRecipes(ctx), p.recipeName, (r) => r.name)
    if (!hit) return text(`Solo puedo regenerar la foto de recetas tuyas y no encuentro "${p.recipeName}".`)
    await api(ctx)('POST', `/recipes/${hit.id}/regenerate-image`)
    return { data: { recipeId: hit.id }, summary: `Hecho: foto nueva para "${hit.name}".`, uiHint: 'recipe' }
  },
}

// ─── Profile, weekly template, household ─────────────────────────

const updateProfile: SkillDefinition = {
  name: 'update_profile',
  description:
    'Actualiza el perfil: restricciones alimentarias del perfil (addRestrictions / removeRestrictions, ej. "sin gluten", "vegetariano", "sin alcohol"; lo que el menu debe evitar siempre va aqui, no en notes: "cocinamos siempre sin alcohol" → addRestrictions ["sin alcohol"]), prioridad (quick, varied, healthy, cheap), sexo, edad, peso (kg), altura (cm), actividad (none, light, moderate, high). Para gustos y disgustos usa update_memory.',
  parameters: {
    type: 'object',
    properties: {
      addRestrictions: { type: 'array', items: { type: 'string' } },
      removeRestrictions: { type: 'array', items: { type: 'string' } },
      priority: { type: 'string', enum: ['quick', 'varied', 'healthy', 'cheap'] },
      sex: { type: 'string', enum: ['male', 'female'] },
      age: { type: 'number' },
      weight: { type: 'number' },
      height: { type: 'number' },
      activityLevel: { type: 'string', enum: ['none', 'light', 'moderate', 'high'] },
    },
    required: [],
  },
  async handler(p, ctx) {
    // PRO-1305 (D-1025): allergies said in the chat (web or WhatsApp) go
    // through the chat's permission: saved with the code's notice, or the
    // one-time question; removing deletes them. The rest goes on below.
    const added = p.addRestrictions?.length ? await noteChatAllergies(ctx, p.addRestrictions) : null
    const removed = p.removeRestrictions?.length ? await deleteChatAllergies(ctx, p.removeRestrictions) : null
    if (added !== null || removed !== null) {
      const allergyNote = [added, removed].filter(Boolean).join(' ')
      const rest = { ...p, addRestrictions: added === null ? p.addRestrictions : undefined, removeRestrictions: removed === null ? p.removeRestrictions : undefined }
      const more = ['priority', 'sex', 'age', 'weight', 'height', 'activityLevel'].some((k) => rest[k] != null) || !!rest.addRestrictions?.length || !!rest.removeRestrictions?.length
      if (!more) return text(allergyNote)
      const out = await updateProfileFields(rest, ctx)
      return { ...out, summary: `${allergyNote} ${out.summary}` }
    }
    return updateProfileFields(p, ctx)
  },
}

async function updateProfileFields(p: any, ctx: SkillContext): Promise<SkillResult> {
  {
    // Over WhatsApp health data is never stored (PRO-24): only `priority` goes through.
    // PRO-1305: allergies, intolerances and food not eaten for health do (above); physical data and a religious diet still don't.
    if (ctx.channel === 'whatsapp') {
      const health = ['sex', 'age', 'weight', 'height', 'activityLevel'].some((k) => p[k] != null) ||
        !!p.addRestrictions?.length || !!p.removeRestrictions?.length
      if (health) {
        // PRO-1041: an allergy said here goes to the web link, already marked.
        const reply = p.addRestrictions?.length ? saidAllergyReply(p.addRestrictions, 'whatsapp') : whatsappHealthReply(ctx)
        if (!p.priority) return text(reply)
        await api(ctx)('PUT', `/user/${ctx.userId}`, { priority: p.priority })
        return text(`Hecho: perfil actualizado (priority: ${p.priority}). ${reply}`)
      }
    }
    const body: Record<string, unknown> = {}
    for (const k of ['priority', 'sex', 'age', 'weight', 'height', 'activityLevel'] as const) {
      if (p[k] !== undefined && p[k] !== null) body[k] = p[k]
    }
    if (p.addRestrictions?.length || p.removeRestrictions?.length) {
      const user = await api(ctx)<{ restrictions?: string[] }>('GET', `/user/${ctx.userId}`)
      const current = user?.restrictions ?? []
      const next = current.filter((r) => !(p.removeRestrictions ?? []).some((x: string) => bestMatch([r], x, (y) => y)))
      for (const r of p.addRestrictions ?? []) if (!next.some((x) => normalize(x) === normalize(r))) next.push(r)
      body.restrictions = next
    }
    if (Object.keys(body).length === 0) return text('No me has dicho que cambiar del perfil.')
    // Sex, age, weight, height, activity and restrictions are health data:
    // only with the art. 9 consent in force (PRO-21).
    const health = ['sex', 'age', 'weight', 'height', 'activityLevel', 'restrictions'].filter((k) => k in body)
    let religionNote = ''
    if (health.length > 0) {
      const consent = await api(ctx)<{ active?: boolean; version?: string | null }>('GET', `/user/${ctx.userId}/health-consent`)
      if (!consent?.active) {
        for (const k of health) delete body[k]
        if (Object.keys(body).length === 0) return text(p.addRestrictions?.length ? saidAllergyReply(p.addRestrictions, ctx.channel) : HEALTH_CONSENT_SKILL_REPLY)
      } else if (Array.isArray(body.restrictions) && !consentCoversReligiousDiet(consent.version)) {
        // «halal» under a v1 consent: the current text first, in the profile (Legal, E-19).
        const kept = (body.restrictions as string[]).filter((r) => !isReligiousDiet(r))
        if (kept.length < (body.restrictions as string[]).length) {
          body.restrictions = kept
          religionNote = ` ${RELIGION_CONSENT_SKILL_REPLY}`
        }
      }
    }
    await api(ctx)('PUT', `/user/${ctx.userId}`, body)
    return text(`Hecho: perfil actualizado (${Object.entries(body).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') || 'ninguna' : v}`).join('; ')}).${religionNote}`)
  }
}

const TEMPLATE_DAYS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo']
const TEMPLATE_MEAL: Record<string, string> = { breakfast: 'desayuno', lunch: 'almuerzo', snack: 'merienda', dinner: 'cena' }

/** Pure: apply a diners change to the profile's weekly template blob. */
export function applyTemplateChange(
  template: Record<string, any> | null | undefined,
  change: { days: number[]; meal: string; diners?: number; dishes?: 1 | 2 | 3 },
): Record<string, any> {
  const blob = { ...(template && typeof template === 'object' && !Array.isArray(template) ? template : {}) }
  if (change.diners !== undefined) {
    const mt: Record<string, Record<string, number>> = { ...(blob.mealTemplate ?? {}) }
    for (const d of change.days) {
      const key = TEMPLATE_DAYS[d]
      mt[key] = { ...(mt[key] ?? {}), [TEMPLATE_MEAL[change.meal]]: Math.max(0, Math.round(change.diners)) }
    }
    blob.mealTemplate = mt
  }
  if (change.dishes !== undefined) blob.mealDishCounts = { ...(blob.mealDishCounts ?? {}), [change.meal]: change.dishes }
  return blob
}

const updateWeeklyTemplate: SkillDefinition = {
  name: 'update_weekly_template',
  description:
    'Cambia en la semana tipo del hogar los comensales de una comida en varios dias a la vez (diners; 0 = esa comida no se planifica, ej. "entre semana no comemos en casa") y/o cuantos platos lleva esa comida (dishes 1-3, ej. "quiero primero y segundo en la comida"). Afecta a los proximos menus. Para lo que se come un dia y una comida (un plato, un tipo, turnos, "cada dos semanas") o para quitar una comida de un dia ("quita el desayuno del domingo"), usa set_week_type_slot.',
  parameters: {
    type: 'object',
    properties: {
      days: { type: 'array', items: { type: 'number' }, description: 'Indices 0-6; vacio o ausente = todos los dias' },
      meal: { type: 'string', enum: [...MEALS] },
      diners: { type: 'number' },
      dishes: { type: 'number', enum: [1, 2, 3] },
    },
    required: ['meal'],
  },
  async handler(p, ctx) {
    if (!MEALS.includes(p.meal)) return text('meal debe ser breakfast, lunch, snack o dinner.')
    if (p.diners === undefined && p.dishes === undefined) return text('Dime comensales (diners) o numero de platos (dishes).')
    const days: number[] = Array.isArray(p.days) && p.days.length ? p.days.filter((d: number) => d >= 0 && d <= 6) : [0, 1, 2, 3, 4, 5, 6]
    // «Semana tipo» (D-182): the household's usual week, only the slots that change.
    const weekType = await api(ctx)<{ days: WeekTypeDays }>('GET', '/households/me/week-type')
    // A slot without its own diners is for the whole household (not a fixed 2).
    const me = await api(ctx)<{ adults?: number; kidsCount?: number }>('GET', `/user/${ctx.userId}`).catch(() => null)
    const before = plantillaFromWeekType(weekType.days, householdToDiners(me?.adults ?? 2, me?.kidsCount ?? 0))
    const after = { ...before, ...applyTemplateChange(before, { days, meal: p.meal, diners: p.diners, dishes: p.dishes }) } as PlantillaView
    for (const e of plantillaEdits(weekType.days, before, after, madridWeekStart())) {
      await api(ctx)('PUT', `/households/me/week-type/${e.day}/${e.meal}`, e.slot)
    }
    const dayLabel = days.length === 7 ? 'todos los dias' : days.map((d) => DAY_NAMES[d]).join(', ')
    const parts = [
      p.diners !== undefined ? (p.diners === 0 ? `sin ${MEAL_ES[p.meal]} (${dayLabel})` : `${p.diners} comensales en la ${MEAL_ES[p.meal]} (${dayLabel})`) : null,
      p.dishes !== undefined ? `${p.dishes} plato(s) en la ${MEAL_ES[p.meal]}` : null,
    ].filter(Boolean)
    return text(`Hecho: plantilla semanal actualizada: ${parts.join('; ')}. Se aplica a los proximos menus.`)
  },
}

const inviteToHousehold: SkillDefinition = {
  name: 'invite_to_household',
  description: 'Crea un enlace de invitacion para que otra persona se una al hogar (comparten menu, lista y despensa). Devuelve el mensaje ya escrito con el enlace para reenviarlo por WhatsApp. Usala tambien cuando el usuario diga que si a tu oferta de mandarle el menu y la lista a su pareja o a quien vive con el.',
  parameters: { type: 'object', properties: { role: { type: 'string', enum: ['member', 'child'] } }, required: [] },
  async handler(p, ctx) {
    // PRO-260/263: prepared by Mimo and handed over in this reply (counts as sent).
    const inv = await api(ctx)<{ token: string; expiresAt?: string }>('POST', '/households/me/invites', {
      role: p.role === 'child' ? 'child' : 'member',
      source: 'mimo',
      shared: true,
    })
    const url = `${env.WEB_PUBLIC_URL}${householdInvitePath(inv.token)}`
    const message = familyInviteShareText(url)
    const wa = whatsappShareHref(message)
    const how =
      ctx.channel === 'whatsapp'
        ? 'Dale el mensaje tal cual, en un bloque aparte, para que lo reenvie a esa persona.'
        : `Dale el mensaje tal cual y este enlace para mandarlo por WhatsApp de un toque: ${wa}`
    return text(
      `Hecho: invitacion al hogar (caduca en ${HOUSEHOLD_INVITE_TTL_DAYS} dias, sirve una vez). Mensaje para reenviar:\n${message}\n${how}`,
      { url, message, whatsappHref: wa },
    )
  },
}

/** PRO-163 (D-051): the same «Invitar a otro hogar» as the button, in the chat and on WhatsApp. */
const shareInviteLink: SkillDefinition = {
  name: 'share_invite_link',
  description:
    'Da el enlace personal del usuario para invitar a OTRO hogar (amigos o familia que viven en otra casa) a probar Mimoia, con el mensaje listo para reenviar. No sirve para unir a alguien a su propio hogar: para eso es invite_to_household.',
  parameters: { type: 'object', properties: {}, required: [] },
  async handler(_p, ctx) {
    const { link } = await api(ctx)<{ code: string; link: string }>('GET', '/referrals/me')
    await api(ctx)('POST', '/usage/invite-shared', { channel: ctx.channel === 'whatsapp' ? 'whatsapp' : 'web' }).catch(() => {})
    const message = inviteHouseholdShareText(link)
    return text(`Hecho: su enlace para invitar a otro hogar es ${link}. Dale este mensaje tal cual para que lo reenvie: «${message}»`, { link, message })
  },
}

const setWhatsappNotifications: SkillDefinition = {
  name: 'set_whatsapp_notifications',
  description:
    'Activa o desactiva los avisos que Mimo manda por WhatsApp sin que el usuario escriba. kind: all (todos), daily_brief (resumen de la mañana con el menú del día: apagado salvo que lo pida, p. ej. "mándame el menú cada mañana"), weekly_nudge (propuesta de menu del domingo), prep_alerts (descongelar, remojo…), cooking_reminder (empezar a cocinar), dinner_checkin ("¿hiciste la cena?"), shopping_reminder (recordatorio de la compra). Ej: "no me mandes el resumen de la mañana". Cambia lo mismo que Perfil → Ajustes → Avisos; para ver por donde llega cada aviso usa get_alerts.',
  parameters: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['all', ...PROACTIVE_KINDS] },
      enabled: { type: 'boolean' },
    },
    required: ['kind', 'enabled'],
  },
  async handler(p, ctx) {
    const enabled = p.enabled !== false
    if (p.kind === 'all') {
      await api(ctx)('PATCH', '/whatsapp/link', { notify: enabled })
      return text(`Hecho: avisos por WhatsApp ${enabled ? 'activados' : 'desactivados'}.`)
    }
    if (!PROACTIVE_KINDS.includes(p.kind)) return text('Tipo de aviso desconocido.')
    const body: Record<string, unknown> = { prefs: { [p.kind]: enabled } }
    if (enabled) body.notify = true // turning one kind on implies the master switch
    await api(ctx)('PATCH', '/whatsapp/link', body)
    return text(`Hecho: ${PROACTIVE_LABELS[p.kind as ProactiveKind]} ${enabled ? 'activado' : 'desactivado'}.`)
  },
}

/** The «Avisos» list as Mimo reads it (PRO-237): one line per kind. */
export function describeAlerts(o: AlertsOverview): string {
  const where: Record<string, string> = { whatsapp: 'por WhatsApp', telegram: 'por Telegram', push: 'como notificación del móvil', email: 'por correo', app: 'en su menú de la app', off: 'no llega' }
  const lines = o.kinds.map((k) => {
    if (!k.on) return `- ${k.title} (${k.kind}): apagado`
    const tail = k.channel === 'off' ? `no llega${k.note ? ` (${k.note})` : ''}` : `${where[k.channel]}${k.fallback ? ` (si ${k.channel === 'telegram' ? 'Telegram' : 'WhatsApp'} falla, notificación del móvil)` : ''}`
    return `- ${k.title} (${k.kind}): encendido, ${tail}`
  })
  const wa = o.whatsapp.linked ? (o.whatsapp.notify ? 'WhatsApp conectado con avisos.' : 'WhatsApp conectado, avisos apagados.') : 'WhatsApp sin conectar.'
  const push = o.push.subscribed ? 'Notificaciones del móvil activadas.' : 'Notificaciones del móvil sin activar.'
  // PRO-313: only when the channel is on.
  const tg = o.telegram?.available
    ? o.telegram.linked
      ? o.telegram.notify
        ? ' Telegram conectado: los avisos llegan por Telegram, no por WhatsApp.'
        : ' Telegram conectado, sin avisos (se encienden en Perfil o escribiendo ALTA en Telegram).'
      : ' Telegram sin conectar (se conecta desde Perfil).'
    : ''
  // PRO-1301: the two times the household can change (set_alert_time).
  const times = o.times
    ? `\nHoras (se cambian con set_alert_time): menu del dia a las ${o.times.daily_brief.time}${o.times.daily_brief.custom ? '' : ' (la de siempre)'}; "¿hiciste la cena?" a las ${o.times.dinner_checkin.time}${o.times.dinner_checkin.custom ? '' : ' (la de siempre)'}.`
    : ''
  return `${wa}${tg} ${push}\n${lines.join('\n')}${times}\nPor correo solo llega lo de la cuenta (bienvenida, contraseña, invitaciones, la prueba y el aviso antes del primer cobro) y, si lo pidió, el menú de los viernes. Todo esto se ve y se cambia en Perfil → Ajustes → Avisos.`
}

const getAlerts: SkillDefinition = {
  name: 'get_alerts',
  description:
    'Lista los avisos de Mimo (menu del dia, empezar a cocinar, congelador/remojo, "¿hiciste la cena?", compra, la semana hecha cada jueves, domingo, repaso del congelador), si estan encendidos y por donde llegan (WhatsApp, notificacion del movil, en el menu de la app o no llegan). Usala cuando pregunte "¿que avisos tengo?", "¿por donde me avisas?".',
  parameters: { type: 'object', properties: {}, required: [] },
  async handler(_p, ctx) {
    const o = await api(ctx)<AlertsOverview>('GET', '/notifications/prefs')
    return text(describeAlerts(o), o as unknown as Record<string, unknown>)
  },
}

const setAlerts: SkillDefinition = {
  name: 'set_alerts',
  description:
    'Enciende o apaga avisos de Mimo, igual que el interruptor de Perfil → Ajustes → Avisos (en todos los canales). kind: all (todos), daily_brief (menu del dia por la mañana), weekly_nudge (propuesta de menu del domingo), prep_alerts (descongelar, remojo…), cooking_reminder (empezar a cocinar), dinner_checkin ("¿hiciste la cena?"), shopping_reminder (recordatorio de la compra), weekly_autoplan (los jueves Mimo deja lista la semana proxima; "no me hagas la semana tu" lo apaga, y entonces vuelve la pregunta del domingo), freezer_review (repaso del congelador, una vez al mes). El menu del dia esta apagado salvo que lo pida ("mandame el menu cada mañana"); kind=all encendido no lo enciende. Ej: "no me mandes el resumen de la mañana". kind=all no es un interruptor general aparte: enciende o apaga cada tipo uno a uno (con WhatsApp conectado tambien cambia "Avisos por WhatsApp"), y la respuesta lista como queda cada tipo; di ese estado tal cual, sin suponer otro.',
  parameters: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['all', ...ALERT_KINDS] },
      enabled: { type: 'boolean' },
    },
    required: ['kind', 'enabled'],
  },
  async handler(p, ctx) {
    const enabled = p.enabled !== false
    if (p.kind !== 'all' && !isAlertKind(p.kind)) return text('Tipo de aviso desconocido.')
    // PRO-215: «all on» never turns on the opt-in morning menu; it is asked for by name.
    const kinds = p.kind === 'all' ? ALERT_KINDS.filter((k) => !enabled || !ALERT_OPT_IN_KINDS.has(k)) : [p.kind as AlertKind]
    const o = await api(ctx)<AlertsOverview>('PATCH', '/notifications/prefs', { prefs: Object.fromEntries(kinds.map((k) => [k, enabled])) })
    if (p.kind === 'all' && o.whatsapp.linked) await api(ctx)('PATCH', '/whatsapp/link', { notify: enabled })
    const what = p.kind === 'all' ? 'todos los avisos' : ALERT_LABELS[p.kind as AlertKind].title
    const row = o.kinds.find((k) => k.kind === kinds[0])
    const caveat = enabled && row && row.channel === 'off' && row.note ? ` Ojo: ahora no te llegaria: ${row.note}` : ''
    if (p.kind !== 'all') return text(`Hecho: ${what} ${enabled ? 'encendido' : 'apagado'}.${caveat} Se ve en Perfil → Ajustes → Avisos.`)
    // PRO-1385: «todos» flips each kind; say how each one ended up, so Mimo does not guess.
    const final = o.kinds.map((k) => ({ kind: k.kind, title: k.title, on: k.on }))
    const lines = final.map((k) => `- ${k.title} (${k.kind}): ${k.on ? 'encendido' : `apagado${enabled && ALERT_OPT_IN_KINDS.has(k.kind) ? ' (solo se enciende si lo pide por su nombre)' : ''}`}`)
    return text(
      `Hecho: ${enabled ? 'encendidos' : 'apagados'} los avisos uno a uno. Asi queda cada uno:\n${lines.join('\n')}\nSe ve en Perfil → Ajustes → Avisos.`,
      { kinds: final },
    )
  },
}

/**
 * PRO-230 (D-069): «hoy cocina Pablo, mándale la receta». No UI: only here.
 */
const setCookToday: SkillDefinition = {
  name: 'set_cook_today',
  description:
    'Cuando el usuario dice que otra persona de su hogar cocina un dia ("hoy cocina Pablo, mandale la receta", "el jueves cocina Ana"): manda a esa persona por WhatsApp la receta de ese dia con los preparativos pendientes, y desde entonces los avisos de preparacion de ese dia le llegan a ella y no al usuario. name: el nombre que dice el usuario. day: sus palabras ("hoy" por defecto). meal: solo si lo dice (por defecto la cena, o la comida si no hay cena). Si esa persona no tiene WhatsApp conectado, devuelve un enlace para que el usuario se la reenvie.',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      day: DAY_PROP,
      meal: { type: 'string', enum: ['breakfast', 'lunch', 'snack', 'dinner'] },
    },
    required: ['name'],
  },
  async handler(p, ctx) {
    const r = await api(ctx)<CookTodayResult>('POST', '/households/me/cook-today', {
      name: String(p.name ?? ''),
      ...(typeof p.day === 'string' && p.day ? { day: p.day } : {}),
      ...(p.meal ? { meal: p.meal } : {}),
    })
    if (r.status === 'error') return text(`No hecho: ${r.message}`)
    if (r.status === 'sent') return text(`Hecho: le he mandado a ${r.cook} por WhatsApp la receta y los preparativos; los avisos de preparación de ese día le llegan a ${r.cook}.`, { cook: r.cook })
    const why =
      r.reason === 'no_whatsapp'
        ? `${r.cook} no tiene WhatsApp conectado con Mimoia`
        : r.reason === 'avisos_off'
          ? `${r.cook} tiene apagados los avisos de Mimo por WhatsApp`
          : `ahora no puedo escribir a ${r.cook} por WhatsApp (lleva más de un día sin escribirme)`
    return text(
      `No enviado: ${why}. Los avisos de ese día te siguen llegando a ti. Dale al usuario este enlace para reenviársela tal cual: ${r.forwardUrl}`,
      { cook: r.cook, forwardUrl: r.forwardUrl },
    )
  },
}

/**
 * Beta feedback (specs/feedback.md): what the user wants to tell the team
 * about Mimoia itself goes, verbatim, to the same box as the app's «Opinión»
 * button. Not for recipe notes or food preferences.
 */
const leaveFeedback: SkillDefinition = {
  name: 'leave_feedback',
  description:
    'Guarda una opinion del usuario sobre Mimoia para el equipo: una sugerencia, algo que no funciona, algo que le sobra o le falta, una queja o una felicitacion. Usala cuando diga "quiero dejar una sugerencia", "esto no funciona", "deberiais…", "me encantaria que…", "decidle al equipo…". Guarda su texto tal cual (sin resumirlo); si lo ha contado en varios mensajes, juntalos. No la uses para notas de recetas ni gustos de comida (eso va a la memoria).',
  parameters: {
    type: 'object',
    properties: { text: { type: 'string', description: 'Lo que el usuario quiere decir al equipo, con sus palabras.' } },
    required: ['text'],
  },
  async handler(p, ctx) {
    const t = String(p.text ?? '').trim()
    if (t.length < 2) return text('Falta el texto de la opinion: preguntale que quiere contarnos.')
    await api(ctx)('POST', '/feedback', { text: t.slice(0, 2000), channel: ctx.channel === 'whatsapp' ? 'whatsapp' : 'chat' })
    return text('Hecho: opinion guardada para el equipo. Dale las gracias en una linea (el equipo la lee) y sigue.')
  },
}

/**
 * The Sean Ellis survey (PRO-334, specs/feedback.md; D-051): when the user
 * answers «si mañana Mimoia dejara de existir, ¿cómo te sentirías?» talking
 * to Mimo (web chat, voice, WhatsApp), the same `POST /sean-ellis` as the
 * /menu card. Once per person; only whoever was asked.
 */
const answerSeanEllis: SkillDefinition = {
  name: 'answer_sean_ellis',
  description:
    'Guarda la respuesta a la encuesta de Mimoia "si mañana Mimoia dejara de existir, ¿como te sentirias?" (la tarjeta del menu o la pregunta de Mimo por WhatsApp). Usala solo cuando el usuario conteste a esa pregunta: muy decepcionado/a = muy, algo = algo, nada (no le resulta tan util) = nada, ya no la uso = ya_no. Si da un motivo, va en why con sus palabras. No la uses para otras opiniones (eso es leave_feedback).',
  parameters: {
    type: 'object',
    properties: {
      answer: { type: 'string', enum: ['muy', 'algo', 'nada', 'ya_no'], description: 'Su respuesta.' },
      why: { type: 'string', description: 'El porque, con sus palabras (opcional).' },
    },
    required: ['answer'],
  },
  async handler(p, ctx) {
    const why = typeof p.why === 'string' ? p.why.trim().slice(0, 2000) : ''
    const channel = ctx.channel === 'whatsapp' ? 'whatsapp' : 'chat'
    try {
      const r = await api(ctx)<{ saved: boolean }>('POST', '/sean-ellis', { answer: p.answer, channel, ...(why ? { why } : {}) })
      if (!r.saved) return text('Ya estaba guardada su respuesta a esta encuesta: no se cuenta dos veces. Dale las gracias en una linea y sigue.')
      return text('Hecho: respuesta guardada para el equipo. Dale las gracias en una linea y sigue.')
    } catch (err) {
      if (err instanceof AppApiError && err.status === 409) {
        return text('No guardada: a este usuario no se le ha hecho esta encuesta. Si quiere contarnos algo, usa leave_feedback.')
      }
      if (err instanceof AppApiError && err.status === 400) return text('Falta la respuesta: preguntale cual de las cuatro opciones encaja.')
      throw err
    }
  },
}

export const appSkills: SkillDefinition[] = [
  setMealNote,
  clearMeal,
  setDaySkipped,
  addDish,
  removeDish,
  setMealServings,
  lockMeal,
  moveMeal,
  banRecipe,
  setLeftovers,
  addFreezerDish,
  getShoppingList,
  addShoppingItems,
  removeShoppingItems,
  changeShoppingItemAmount,
  regenerateShoppingList,
  manageStaples,
  updatePantry,
  logCooked,
  updateRecipeNotes,
  deleteRecipe,
  manageCookbook,
  regenerateRecipeImage,
  updateProfile,
  updateWeeklyTemplate,
  inviteToHousehold,
  shareInviteLink,
  setWhatsappNotifications,
  getAlerts,
  setAlerts,
  leaveFeedback,
  answerSeanEllis,
  setCookToday,
]
