import { env } from '../../config/env.js'
import { answerConsentButton, finishChatTurn, repeatAskButtons } from '../chatAllergies.js'
import { answerDeps, noteSaidByCode } from '../chatAllergySave.js'
import { claimOptInReoffer, markOptInDeclined } from './optInOffer.js'
import { db } from '../../db/connection.js'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { menus, recipes, users } from '../../db/schema.js'
import { getPrimaryHouseholdId, resolveScope, scopeWhere } from '../scopeResolver.js'
import { weekMenuCaption, weekMenuDigest, type WeekMenuInput, type WeekReplyOptions, type WeekView } from '../menuText.js'
import { weekMenuImage } from '../weekImage/index.js'
import { weekRecipeIds, withWorkTimes, type RecipeWorkTimes } from '../weekImage/model.js'
import { madridParts } from '../madridTime.js'
import { generatedWeeksOf } from '../menuWeek.js'
import { SchoolMenuFileError, isHeicUpload, isSchoolMenuMimeType, readSchoolMenu, saveSchoolLunches } from '../schoolMenu.js'
import { currentCostChannel, runWithCostUser } from '../costLedger.js'
import { capHitThisMonth, recordCapHit } from '../capHits.js'
import { madeWithMimoLine, type SchoolLunch } from '@ona/shared'
import { ensureReferralCode } from '../accountReferrals.js'
import { getMemoryForUser } from '../userMemoryStore.js'
import { regionFromMemory } from '../menuHolidays.js'
import { spendCapStatus } from '../spendCap.js'
import { chat } from '../assistant/engine.js'
import { listCodeReply, menuCodeReply, recognizeCodeIntent, runSkillByName } from '../assistant/codeReply.js'
import { checkAdvisorBudget, recordAdvisorUsage } from '../advisorBudget.js'
import { isSttConfigured, transcribeAudio } from '../stt.js'
import { importRecipeFromImage, setRecipeSourceUrl } from '../recipeImport.js'
import { isUserAllowed } from './config.js'
import { isOnFreePlan } from '../accountAccess.js'
import { loadHouseholdRepertoireSets } from '../tasteStore.js'
import * as store from './store.js'
import * as client from './client.js'
<<<<<<< 646488d2398fc97cf995991f2eed07acee1deccf
import { languageForPhone, recordDinnerCheckinAnswer, rememberLanguage, saveOptOutReason, setAvisoKind, writeGuided } from './outbound.js'
=======
import { avisosWerePaused, languageForPhone, recordDinnerCheckinAnswer, saveOptOutReason, setAvisoKind } from './outbound.js'
>>>>>>> b7c23339a7f2c6416cb2fa1fb3b15a77d72d596e
import type { InboundDeps } from './inbound.js'
import { fillRecipeNames } from '../menuNames.js'
import type { InboundMessage } from './webhookParser.js'

/**
 * The week the turn just generated (or the user's latest), read back after
 * the whole turn, scoped to the caller's household like every menu read.
 */
async function loadWeekMenu(userId: string, menuId: string | null): Promise<WeekMenuInput | null> {
  const scope = scopeWhere(menus.userId, menus.householdId, await resolveScope(userId, db))
  const [row] = await db
    .select({ weekStart: menus.weekStart, days: menus.days, skippedDays: menus.skippedDays })
    .from(menus)
    .where(menuId ? and(scope, eq(menus.id, menuId)) : scope)
    .orderBy(desc(menus.createdAt))
    .limit(1)
  if (!row) return null
  // PRO-240: dishes saved without a name are named from their recipe.
  return { weekStart: String(row.weekStart), days: (await fillRecipeNames(row.days, db)) as any, skippedDays: row.skippedDays }
}

/** Options for the week text and caption: the view, and for a generated week its rank. */
async function weekReplyOptions(userId: string, view: WeekView): Promise<WeekReplyOptions> {
  // PRO-1016 (D-132): the week ends with the household's invitation, so a
  // forwarded week brings another home. No code → the week goes out without it.
  const inviteCode = await ensureReferralCode(userId, db).catch((err) => {
    console.warn('[whatsapp] referral code unavailable (no «Hecho con Mimo» line):', err?.message ?? err)
    return null
  })
  const opts: WeekReplyOptions = { today: madridParts(new Date()).isoDate, webUrl: env.WEB_PUBLIC_URL, view, inviteCode }
  if (view !== 'generated') return opts
  try {
    // PRO-226: the holiday line needs the household's region and time limits.
    const memory = await getMemoryForUser(userId).catch(() => null)
    const region = regionFromMemory(memory?.region?.value)
    if (region) Object.assign(opts, { region, timeAvailable: memory?.time_available?.value })
    return { ...opts, generatedWeeks: await generatedWeeksOf(userId) }
  } catch (err) {
    // No count → no snowball line; the week still goes out.
    console.warn('[whatsapp] generated weeks count failed (no snowball line):', err)
    return opts
  }
}

/** PRO-224: read a school menu file, save it for the household and return the days. */
async function readAndSaveSchoolMenu(file: Buffer, mimeType: string, userId: string): Promise<SchoolLunch[]> {
  // A HEIC sent as a document can't be read (PRO-355): Mimo says what to do.
  if (isHeicUpload(mimeType)) throw new SchoolMenuFileError('heic')
  const mime = isSchoolMenuMimeType(mimeType) ? mimeType : 'image/jpeg'
  const today = madridParts(new Date()).isoDate
  const days = await runWithCostUser(userId, () => readSchoolMenu({ data: file, mimeType: mime }, today, userId))
  const householdId = await getPrimaryHouseholdId(userId)
  if (householdId) await saveSchoolLunches(householdId, userId, days)
  return days
}

/** recipe id → `image_url` (the menu JSON doesn't store photos). */
async function recipePhotoUrls(ids: string[]): Promise<Map<string, string | null>> {
  if (ids.length === 0) return new Map()
  const rows = await db.select({ id: recipes.id, imageUrl: recipes.imageUrl }).from(recipes).where(inArray(recipes.id, ids))
  return new Map(rows.map((r) => [r.id, r.imageUrl]))
}

/** recipe id → its minutes of work (`activeTime`, `prepTime`), for the week image. A failed read → no minutes. */
async function recipeWorkTimes(ids: string[]): Promise<Map<string, RecipeWorkTimes>> {
  if (ids.length === 0) return new Map()
  try {
    const rows = await db
      .select({ id: recipes.id, activeTime: recipes.activeTime, prepTime: recipes.prepTime })
      .from(recipes)
      .where(inArray(recipes.id, ids))
    return new Map(rows.map((r) => [r.id, { activeTime: r.activeTime, prepTime: r.prepTime }]))
  } catch (err) {
    console.warn('[week-image] recipe times unavailable, drawing without minutes:', (err as Error)?.message ?? err)
    return new Map()
  }
}

/** Real implementations behind `processInbound`'s deps. */
export function buildInboundDeps(): InboundDeps {
  return {
    webUrl: env.WEB_PUBLIC_URL,
    supportEmail: env.SUPPORT_EMAIL || undefined,
    // Reenfoque (2026-12-11): dishes already said on the web (sign-up dishes
    // or «Lo que ya cocináis»: A menudo / A veces / En fin de semana) → the
    // WhatsApp welcome doesn't ask for three.
    hasSignupDishes: async (userId) => {
      const [row] = await db.select({ dishes: users.favoriteDishes }).from(users).where(eq(users.id, userId)).limit(1)
      if ((row?.dishes ?? []).length > 0) return true
      return (await loadHouseholdRepertoireSets(userId)).all.size > 0
    },
    optIn: {
      markDeclined: (userId) => markOptInDeclined(userId),
      claimReoffer: (userId, now) => claimOptInReoffer(userId, now),
    },
    now: () => new Date(),
    isUserAllowed: (email) => isUserAllowed(email),
    store,
    client,
    chat: (userId, message, history, opts) => chat(userId, message, history, db, opts),
    // The chat's own € budget AND the monthly cap on all paid AI work
    // (spendCap.ts), both before any paid step. Admins are exempt from the cap.
    // PRO-1302: `told` = this month's notice already went (its cap_hits row,
    // PRO-1090), written by `noteCap` when the notice goes out. WhatsApp only:
    // Telegram shares these deps, isn't one of its channels and keeps its
    // notice on every message (`told` absent).
    checkBudget: async (userId) => {
      const telegram = currentCostChannel() === 'telegram'
      const told = async () => (telegram ? undefined : capHitThisMonth(userId))
      const advisor = await checkAdvisorBudget(userId, db)
      if (advisor.exceeded) return { ...advisor, cap: 'asistente' as const, told: await told() }
      const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1)
      if (row?.role === 'admin') return advisor
      const cap = await spendCapStatus(userId)
      if (!cap.exceeded) return advisor
      return { exceeded: true, budgetMicros: Math.round(cap.capEur * 1_000_000), spentMicros: Math.round(cap.spentEur * 1_000_000), cap: 'ia' as const, told: await told() }
    },
    noteCap: async (userId, hit) =>
      currentCostChannel() === 'telegram'
        ? false
        : recordCapHit({ userId, cap: hit.cap, spentEur: hit.spentMicros / 1_000_000, capEur: hit.budgetMicros / 1_000_000, channel: 'whatsapp' }),
    recordUsage: (userId, usage, opts) => recordAdvisorUsage(userId, usage, db, undefined, opts),
    // PRO-1292: the menu read by the code, with the same tools as Mimo;
    // PRO-1302: and the shopping list.
    codeReply: async (userId, text) => {
      const intent = recognizeCodeIntent(text)
      if (intent?.kind === 'ver_lista') {
        const response = await listCodeReply({ userId, db, channel: 'whatsapp' })
        return response ? { kind: intent.kind, response } : null
      }
      if (intent?.kind !== 'ver_menu') return null
      const response = await menuCodeReply(intent, { userId, db, channel: 'whatsapp' })
      return response ? { kind: intent.kind, response } : null
    },
    // 18-nov: a tapped «¿hiciste la cena?» button, recorded without the model.
    recordDinnerCheckin: (userId, answer, checkinAt) => recordDinnerCheckinAnswer(userId, answer, checkinAt),
    // PRO-1576: «No la hice» through Mimo's own tool, as Mimo would mark it.
    markMealEaten: (userId, params) => runSkillByName('mark_meal_eaten', params, { userId, db, channel: 'whatsapp' }),
    language: languageForPhone,
<<<<<<< 646488d2398fc97cf995991f2eed07acee1deccf
    rememberLanguage,
=======
    // PRO-1305: the allergies said in the chat (chatAllergies.ts).
    chatAllergies: {
      beforeTurn: (userId, text) => noteSaidByCode(userId, text),
      answerButton: (userId, button, tap, send) => answerConsentButton(userId, button, { channel: 'whatsapp', ...tap }, answerDeps(userId, 'whatsapp', send)),
      repeatButtons: (userId, lang) => repeatAskButtons(userId, lang),
      finishTurn: (outbox, lang, send) => finishChatTurn(outbox, { lang, send }),
    },
>>>>>>> b7c23339a7f2c6416cb2fa1fb3b15a77d72d596e
    setAvisoKind,
    avisosWerePaused: (phone, wamid) => avisosWerePaused(phone, wamid),
    saveOptOutReason,
    isPaused: (userId) => isOnFreePlan(userId),
    // The week the turn generated or read (or the user's latest), read back
    // after the whole turn, scoped to the caller's household like every menu read.
    menuDigest: async (userId, menuId, view, lang) => {
      const menu = await loadWeekMenu(userId, menuId)
      if (!menu) return null
      return weekMenuDigest(menu, { ...(await weekReplyOptions(userId, view)), lang })
    },
    // The same week as a picture + short caption (2026-10-15). Throws → inbound
    // sends the digest text above instead; null = nothing to draw.
    menuImage: async (userId, menuId, view, lang) => {
      const menu = await loadWeekMenu(userId, menuId)
      if (!menu) return null
      // PRO-1300: the picture and its caption in the household's language.
      const opts = { ...(await weekReplyOptions(userId, view)), lang }
      const t0 = Date.now()
      const madeWith = opts.inviteCode ? madeWithMimoLine(env.WEB_PUBLIC_URL, opts.inviteCode) : null
<<<<<<< 646488d2398fc97cf995991f2eed07acee1deccf
      const jpeg = await weekMenuImage(menu, { today: opts.today, webUrl: env.WEB_PUBLIC_URL, madeWith, lang, photoUrls: recipePhotoUrls })
=======
      // The dishes' minutes of work, as /menu hydrates them (the stored menu has none).
      const timed = withWorkTimes(menu, await recipeWorkTimes(weekRecipeIds(menu)))
      const jpeg = await weekMenuImage(timed, { today: opts.today, webUrl: env.WEB_PUBLIC_URL, madeWith, photoUrls: recipePhotoUrls })
>>>>>>> b7c23339a7f2c6416cb2fa1fb3b15a77d72d596e
      if (!jpeg) return null
      console.log(`[whatsapp] week image drawn in ${Date.now() - t0} ms (${Math.round(jpeg.length / 1024)} KB)`)
      return { jpeg, caption: weekMenuCaption(menu, opts) }
    },
    transcribe: isSttConfigured() ? transcribeAudio : undefined,
    importRecipeFromImage: env.ANTHROPIC_API_KEY ? importRecipeFromImage : undefined,
    setRecipeSource: setRecipeSourceUrl,
    // PRO-224: the school menu (photo or PDF), read and saved for the household.
    readSchoolMenu: env.ANTHROPIC_API_KEY ? readAndSaveSchoolMenu : undefined,
  }
}

/** What we store for an inbound row before processing fills in the real text. */
export function initialInboundBody(msg: InboundMessage): string | null {
  switch (msg.kind) {
    case 'text':
    case 'interactive':
      return msg.text
    case 'audio':
      return '[nota de voz]'
    case 'image':
      return msg.text ? `[foto] ${msg.text}` : '[foto]'
    case 'document':
      return msg.text ? `[pdf] ${msg.text}` : '[pdf]'
    default:
      if (msg.rawType === 'reaction') return msg.text ? `[reacción ${msg.text}]` : '[reacción quitada]'
      return `[${msg.rawType}]`
  }
}
