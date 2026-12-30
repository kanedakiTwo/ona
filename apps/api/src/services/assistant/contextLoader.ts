import { and, eq, desc } from 'drizzle-orm'
import { users, menus, userNutrientBalance, whatsappLinks } from '../../db/schema.js'
import { COOKING_STYLE_LABELS, nutrientsToPercentages, SAFETY_FIRST_RULE, TARGET_MACROS, type CookingStyle } from '@ona/shared'
import type { NutrientBalance } from '@ona/shared'
import { buildMemoryDigest } from '../userMemoryStore.js'
import { buildFichaDigest, loadHouseholdFicha, personAgeWords } from '../profile/reader.js'
import { madridParts, mondayOf } from '../madridTime.js'
import { mealLinesForDay } from '../menuText.js'
import { resolveScope, scopeWhere } from '../scopeResolver.js'
import { getCookingStyle } from '../profile/cookingStyle.js'
import { fillRecipeNames } from '../menuNames.js'
import { fichaQuestionHint } from '../profile/fichaStore.js'
import { hasMilkAllergy } from '../dietaryRestrictions.js'
import { withHouseholdRestrictions } from '../householdAllergies.js'
import { MILK_ALLERGY_CONTEXT } from './healthGuard.js'
import { householdNoticesForUser, noticesContextBlock } from '../afinaNotice.js'
import { isWhatsAppAvailableFor } from '../whatsapp/config.js'
import { houseRulesBlock, loadHouseRules } from './houseRules.js'
import { listShops } from '../shopOrders/store.js'
import { shopsContextLine } from './shopsContext.js'

const DAY_NAMES_LONG = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo']
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`

/** Pure (PRO-1089): «Personas de la casa sin cuenta: «el bebé», 10 meses (menos de 1 año); …», or '' with nobody. */
export function householdPersonsLine(persons: ReadonlyArray<{ alias: string; ageBand: string; ageMonths?: number | null }>): string {
  if (persons.length === 0) return ''
  return `Personas de la casa sin cuenta: ${persons.map((p) => `«${p.alias}», ${personAgeWords(p)}`).join('; ')}.`
}

/**
 * First line of the user context: the date, without the time. The context
 * block sits before the conversation in the request, so anything in it that
 * changes every minute ("son las 14:32", until 2026-10-16) made every message
 * write the context and the whole history to the prompt cache again instead
 * of reading them (`cost_events`: ~4 700 tokens written per message).
 */

export function todayLine(now: Date): string {
  const p = madridParts(now)
  return `Hoy es ${DAY_NAMES_LONG[p.weekday]} ${p.isoDate} (dayIndex ${p.weekday}). La hora va al principio del ultimo mensaje del usuario.`
}

/** The clock, as the first block of the newest user message (engine.ts → buildTurnMessages). */
export function clockNote(now: Date): string {
  const p = madridParts(now)
  return `(Hora de este mensaje: ${hhmm(p.hour, p.minute)} en Madrid)`
}

/**
 * Load lightweight user context for the assistant system prompt.
 * Includes: profile, current menu summary, and macro balance.
 */
/**
 * The «Menu de esta semana» block of Mimo's context (or, with `title`, «Menu
 * de la semana que viene»), or null when no day has anything. Every dish of
 * each meal. PRO-296: a táper or an added dish saved without its name (before
 * PRO-240) takes its recipe's, as on the web, instead of «receta sin nombre».
 */
export async function weekMenuContext(weekStart: string, rawDays: unknown, db: any, title = 'Menu de esta semana'): Promise<string | null> {
  const days = (await fillRecipeNames(rawDays, db)) as any[]
  if (!Array.isArray(days)) return null
  const dayNames = ['Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab', 'Dom']
  const menuLines: string[] = []
  for (let i = 0; i < days.length; i++) {
    const lines = mealLinesForDay(days[i])
    if (lines.length > 0) menuLines.push(`  ${dayNames[i] ?? `D${i + 1}`} (dayIndex ${i}): ${lines.join('; ')}`)
  }
  return menuLines.length > 0 ? `${title} (${weekStart}):\n${menuLines.join('\n')}` : null
}

const COOKING_FREQ_LABELS: Record<string, string> = {
  daily: 'cocina a diario',
  '3_4_times': 'cocina 3-4 veces/semana',
  '3-4': 'cocina 3-4 veces/semana',
  '1-2': 'cocina 1-2 veces/semana',
  rarely: 'cocina raramente',
}

/**
 * Pure: how the household cooks, for Mimo's «Hogar» line. The ficha's answer
 * wins; the frequency only shows without it, because since 2026-11-03 the
 * sign-up reads the frequency from that answer (batch cooking would also read
 * «cocina raramente»).
 */
export function cookingContextLine(style: CookingStyle | null, cookingFreq: string | null | undefined): string | null {
  if (style) return `como cocinan: «${COOKING_STYLE_LABELS[style]}»`
  return cookingFreq ? COOKING_FREQ_LABELS[cookingFreq] ?? cookingFreq : null
}

/**
 * PRO-1040: where WhatsApp connects, for this account. Without it Mimo made
 * the steps up («Perfil → WhatsApp» when the channel was off, «mimoia.com»
 * when the account was on staging).
 */
export function whatsappContextLine(w: { available: boolean; linked: boolean }): string {
  if (w.linked) return 'WhatsApp: conectado (se gestiona en Perfil → WhatsApp).'
  if (w.available) {
    return 'WhatsApp: sin conectar. Si pregunta como conectarlo: en esta misma web, Perfil → WhatsApp → «Conectar WhatsApp»; le da un codigo y un enlace (o un QR) que abre WhatsApp con el codigo escrito, y lo envia desde su movil. No le mandes a otra web.'
  }
  return 'WhatsApp: todavia no esta disponible para su cuenta. Si pregunta como conectarlo, diselo asi en una frase: no le des pasos, no le mandes a Perfil ni a otra web.'
}

/**
 * Pure (PRO-1289): the first lines of Mimo's context, before any preference —
 * the reader's allergies and diets, the household's milk allergy and the rule
 * that no «sin avisos» switches them off.
 */
export function safetyFirstLines(restrictions: readonly string[], milkAllergy: boolean): string[] {
  const lines: string[] = []
  if (restrictions.length > 0) lines.push(`Restricciones: ${restrictions.join(', ')}`)
  if (milkAllergy) lines.push(MILK_ALLERGY_CONTEXT)
  lines.push(SAFETY_FIRST_RULE)
  return lines
}

/**
 * Pure (PRO-1373, PRO-1449): what goes first — the «Normas de esta casa»
 * block and the rule that nothing switches it off, or, without it, the
 * reader's restrictions as before. The house-member eval builds Luis's
 * context with it too.
 */
export function safetyBlock(rules: readonly string[], restrictions: readonly string[], milkAllergy: boolean): string[] {
  return rules.length > 0 ? [...rules, SAFETY_FIRST_RULE] : safetyFirstLines(restrictions, milkAllergy)
}

export async function loadUserContext(userId: string, db: any): Promise<string> {
  const parts: string[] = []

  // ── User profile ──────────────────────────────────────────
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  if (!user) return 'Usuario no encontrado.'

  const now = madridParts(new Date())
  // PRO-1289: what is obligatory goes first — allergies, diets and referrals,
  // then the preferences.
  let milkAllergy = false
  try {
    // PRO-312: allergy to milk in the household (anyone's, never who) — Mimo
    // must not offer lactose-free dairy as a swap.
    milkAllergy = hasMilkAllergy(await withHouseholdRestrictions(user.restrictions ?? [], userId, db))
  } catch {
    // The context never fails for this line.
  }
  // PRO-1373: «Normas de esta casa», the first block of the context (right
  // after the cached instructions): every person's allergies, the week type,
  // the menu rules, the vetoes and what they usually cook. Without it (a read
  // error), the reader's restrictions as before.
  const ficha = await loadHouseholdFicha(userId, { db }).catch(() => null)
  const rules = await loadHouseRules(user, ficha, milkAllergy, db).then(houseRulesBlock).catch(() => [] as string[])
  parts.push(...safetyBlock(rules, user.restrictions ?? [], milkAllergy))

  // Today in Madrid — the model needs it for "hoy", "mañana", "el jueves".
  // The clock goes in the newest user message instead (clockNote, engine.ts).
  parts.push(todayLine(new Date()))

  const profileParts = [`Usuario: ${user.username}`]
  if (user.age) profileParts.push(`${user.age} anos`)
  if (user.weight) profileParts.push(`${user.weight}kg`)
  if (user.height) profileParts.push(`${user.height}cm`)
  if (user.activityLevel && user.activityLevel !== 'none') {
    const activityLabels: Record<string, string> = {
      light: 'actividad ligera',
      moderate: 'actividad moderada',
      intense: 'actividad intensa',
    }
    profileParts.push(activityLabels[user.activityLevel] ?? user.activityLevel)
  }
  parts.push(profileParts.join(', '))


  // Render the household as "<adults> adultos + <kidsCount> niños (2–10 años)"
  // so the assistant can reason about portions per person. Falls back to the
  // legacy enum label for users who haven't yet updated to the new schema.
  const legacyHouseholdLabels: Record<string, string> = {
    solo: 'solo',
    couple: 'en pareja',
    family_with_kids: 'familia con ninos',
    family_no_kids: 'familia sin ninos',
  }
  const contextParts: string[] = []
  const adults = (user as { adults?: number | null }).adults
  const kidsCount = (user as { kidsCount?: number | null }).kidsCount
  if (typeof adults === 'number' && adults > 0) {
    const adultsLabel = adults === 1 ? '1 adulto' : `${adults} adultos`
    if (typeof kidsCount === 'number' && kidsCount > 0) {
      const kidsLabel = kidsCount === 1 ? '1 niño (2–10 años)' : `${kidsCount} niños (2–10 años)`
      contextParts.push(`${adultsLabel} + ${kidsLabel}`)
    } else {
      contextParts.push(adultsLabel)
    }
  } else if (user.householdSize) {
    contextParts.push(legacyHouseholdLabels[user.householdSize] ?? user.householdSize)
  }
  // PRO-217: how they cook, from the household's ficha (set_cooking_style changes it).
  // With it, no frequency line: since 2026-11-03 the sign-up reads the frequency
  // from this answer, so batch cooking would also read «cocina raramente».
  let style: CookingStyle | null = null
  try {
    const householdId = (user as { primaryHouseholdId?: string | null }).primaryHouseholdId
    style = householdId ? await getCookingStyle(householdId, db) : null
  } catch {
    // The context never fails for this line.
  }
  const cooking = cookingContextLine(style, user.cookingFreq)
  if (cooking) contextParts.push(cooking)
  if (contextParts.length > 0) {
    parts.push(`Hogar: ${contextParts.join(', ')}`)
  }
  // PRO-1089: who lives here without an account, with their age (a baby's in
  // months), so the baby rules apply without anyone reminding Mimo.
  const ficha = await loadHouseholdFicha(userId, { db }).catch(() => null)
  const personsLine = householdPersonsLine(ficha?.persons ?? [])
  if (personsLine) parts.push(personsLine)

  if (user.priority) parts.push(`Prioridad: ${user.priority}`)
  // PRO-1373: with the rules block, the favourite dishes are its «Lo que soléis cocinar».
  if (rules.length === 0 && user.favoriteDishes && user.favoriteDishes.length > 0) {
    parts.push(`Platos favoritos: ${user.favoriteDishes.join(', ')}`)
  }

  // ── This week's menu (Madrid week, household-aware) ─────────
  // Read from `dishes[]` (multi-dish slots); the old `slot.recipeName` shape
  // left this block empty for every menu since the multi-dish migration.
  const weekStart = mondayOf(now.isoDate, now.weekday)
  const [currentMenu] = await db
    .select()
    .from(menus)
    .where(and(scopeWhere(menus.userId, menus.householdId, await resolveScope(userId, db)), eq(menus.weekStart, weekStart)))
    .orderBy(desc(menus.createdAt))
    .limit(1)

  if (currentMenu?.days) {
    const block = await weekMenuContext(weekStart, currentMenu.days, db)
    if (block) parts.push(block)
  } else {
    parts.push(`No hay menu para esta semana (${weekStart}).`)
  }
  // PRO-1039: next week's, when it has one («la que viene todavía no tiene
  // menú», Laura, with the week of the 26th already planned). Nothing said
  // when it hasn't: that is the usual case before the weekend.
  try {
    const nextWeekStart = mondayOf(now.isoDate, now.weekday, 1)
    const [nextMenu] = await db
      .select()
      .from(menus)
      .where(and(scopeWhere(menus.userId, menus.householdId, await resolveScope(userId, db)), eq(menus.weekStart, nextWeekStart)))
      .orderBy(desc(menus.createdAt))
      .limit(1)
    const block = nextMenu?.days ? await weekMenuContext(nextWeekStart, nextMenu.days, db, 'Menu de la semana que viene') : null
    if (block) parts.push(block)
  } catch {
    // The context never fails for this block.
  }

  // ── Nutrient balance ──────────────────────────────────────
  const [balance] = await db
    .select()
    .from(userNutrientBalance)
    .where(eq(userNutrientBalance.userId, userId))
    .limit(1)

  if (balance?.balance) {
    const b = balance.balance as NutrientBalance
    const pct = nutrientsToPercentages(b)
    parts.push(
      `Balance: proteina ${pct.protein.toFixed(1)}%, carbohidratos ${pct.carbohydrates.toFixed(1)}%, grasa ${pct.fat.toFixed(1)}% ` +
      `(objetivo: ${TARGET_MACROS.protein}/${TARGET_MACROS.carbohydrates}/${TARGET_MACROS.fat})`
    )
  }

  // ── User memory digest ────────────────────────────────────
  // Pulled last so it sits at the bottom of the system prompt — closest to
  // the user's next message, where the model anchors. Empty when the user
  // hasn't recorded any preferences (no extra noise on the prompt).
  const memoryDigest = await buildMemoryDigest(userId).catch(() => '')
  if (memoryDigest) parts.push(memoryDigest)

  // ── Household ficha (PRO-253) ─────────────────────────────
  // Portrait and facts in force of the household, without health and
  // without what the memory digest above already says. Same text on the
  // web and on WhatsApp (both go through this loader).
  const fichaDigest = buildFichaDigest(ficha, userId)
  if (fichaDigest) parts.push(fichaDigest)
  // PRO-319: one line when a pending question is due for this person this
  // week (Mimo then asks it at a natural moment with get_ficha_question).
  const questionHint = await fichaQuestionHint(userId, { db }).catch(() => '')
  if (typeof questionHint === 'string' && questionHint) parts.push(questionHint)

  // ── Notices the app sent the household (PRO-297) ──────────
  // «Desde aquí no veo ese aviso» (Marta y Jorge, 2026-10-20): the PRO-205
  // notice said «díselo a Mimo» and Mimo didn't know about it. Type, date and
  // channel of each one in the last 14 days, and what it said.
  try {
    const notices = noticesContextBlock(await householdNoticesForUser(userId, db), new Date())
    if (notices) parts.push(notices)
  } catch {
    // The context never fails for this block.
  }

  // ── Saved shops (PRO-1414) ────────────────────────────────
  try {
    parts.push(shopsContextLine(await listShops(userId, db)))
  } catch {
    // The context never fails for this line.
  }

  // ── WhatsApp (PRO-1040) ─────────────────────────────────────
  try {
    const [link] = await db
      .select({ userId: whatsappLinks.userId })
      .from(whatsappLinks)
      .where(eq(whatsappLinks.userId, userId))
      .limit(1)
    parts.push(whatsappContextLine({ available: isWhatsAppAvailableFor(user.email), linked: Boolean(link) }))
  } catch {
    // The context never fails for this line.
  }

  return parts.join('\n')
}
