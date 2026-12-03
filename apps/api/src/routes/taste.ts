/**
 * «Afina tu menú» (PRO-146, specs/taste.md).
 *
 *   GET    /taste/next?limit=10&exclude=<ids>&avoid=carne,pescado
 *            → next cards: the starter deck first, then Claude's pick
 *              (variety order when it fails or is slow)
 *   POST   /taste                { recipeId, verdict, reason? } → upsert (idempotent)
 *   DELETE /taste/:recipeId       → forget one verdict («Lo que recuerdo de ti»)
 *   GET    /taste/status          → rated / total / offers / flags
 *   GET    /taste/verdicts        → every verdict with name and photo
 *   POST   /taste/offers          { event } → stamp an offer (never repeats)
 *   POST   /taste/flags           { group } → «No coméis carne?» to confirm later
 *
 * D-1037 «Lo que ya cocináis» (`services/repertoire.ts`):
 *   POST   /taste/repertoire/deck     { text, source } → ~24 cards (named first), never stored as is;
 *                                      never a recipe the household already answered
 *   POST   /taste/repertoire/answer   { recipeId, answer, source } → the verdict (answering again overwrites it);
 *                                      source `receta` = «Lo cocinamos en casa», the household's mark
 *   DELETE /taste/repertoire/:recipeId → «Quitar»: out of the household's repertoire
 *   POST   /taste/repertoire/formats  { formats, source } → ways of cooking on weekdays
 *   GET    /taste/repertoire/status   → { done, dismissed, formats, more }
 *   POST   /taste/repertoire/dismiss  { more? } → the card on /menu (and «Saltar» in the sign-up), once;
 *                                      `more`: «Ahora no» on «¿Añadimos más…?», 21 days
 *
 * Per-route auth (no catch-all), mounted before the catch-all routers.
 */
import { Router } from 'express'
import { z } from 'zod'
import {
  TASTE_BATCH_SIZE,
  TASTE_PROTEIN_GROUPS,
  repertoireAnswerSchema,
  isRepertoireFrequency,
  repertoireDeckRequestSchema,
  repertoireDismissSchema,
  repertoireFormatsSchema,
  type RepertoireMarkResponse,
  tasteVerdictSchema,
  type RepertoireDeckResponse,
  type RepertoireStatus,
  type TasteNextResponse,
  type TasteProteinGroup,
} from '@ona/shared'
import { and, eq, gte, or, sql } from 'drizzle-orm'
import { db } from '../db/connection.js'
import { usageEvents, users } from '../db/schema.js'
import { buildRepertoireDeck, mergeFavoriteDishes, unansweredAllowed } from '../services/repertoire.js'
import { extractDishesWithClaude, pickSimilarWithClaude } from '../services/tasteAI.js'
import { writtenDishBreaks } from '../services/weekTypePlan.js'
import { recordWishesFromFavoriteDishes } from '../services/catalogWishes.js'
import { getPrimaryHouseholdId } from '../services/scopeResolver.js'
import { trackEvent } from '../services/usageEvents.js'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { candidatePool, starterBatch, toCard, varietyBatch, varietyOrder, type TasteRecipe } from '../services/tasteDeck.js'
import { analyseTasteReason, pickNextWithClaude, type TasteMemoryFact } from '../services/tasteAI.js'
import {
  applyTasteFacts,
  deleteVerdict,
  listVerdictRows,
  listVerdicts,
  loadTasteCatalog,
  patchTasteState,
  getTasteState,
  householdAnsweredRecipeIds,
  lastRepertoireAnswerAt,
  loadHouseholdRepertoire,
  loadHouseholdRepertoireSets,
  repertoireAskAgain,
  repertoireMarkOf,
  REPERTOIRE_MIN_DISHES_TO_WAIT,
  setHouseholdRepertoireMark,
  loadTasteCatalogWithRules,
  recipeExists,
  saveRepertoireVerdict,
  saveVerdict,
  tasteRoundEnded,
  tasteStatus,
  verdictCount,
  type TasteState,
} from '../services/tasteStore.js'
import { refineHouseholdSoon } from '../services/profile/refiner.js'
import { getMemoryForUser } from '../services/userMemoryStore.js'

const router = Router()

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function idList(q: unknown): Set<string> {
  return new Set(String(q ?? '').split(',').map((s) => s.trim()).filter((s) => UUID_RE.test(s)))
}

/**
 * The next batch. Pure orchestration over the store and the model, exported
 * for the unit tests (`pick` is the model: Claude in production, a fake in tests).
 */
export async function nextBatch(input: {
  catalog: readonly TasteRecipe[]
  verdicts: ReadonlyArray<{ recipeId: string; verdict: string; reason?: unknown }>
  excludeIds: ReadonlySet<string>
  avoid: ReadonlySet<TasteProteinGroup>
  limit: number
  dislikes?: readonly string[]
  pick: typeof pickNextWithClaude
}): Promise<{ recipes: TasteRecipe[]; source: TasteNextResponse['source'] }> {
  const byId = new Map(input.catalog.map((r) => [r.id, r]))
  const ratedIds = new Set(input.verdicts.map((v) => v.recipeId))
  const history = input.verdicts.map((v) => byId.get(v.recipeId)).filter((r): r is TasteRecipe => Boolean(r))
  const base = { catalog: input.catalog, ratedIds, excludeIds: input.excludeIds, avoid: input.avoid, history, limit: input.limit }

  const starter = starterBatch(base)
  if (starter) return { recipes: starter, source: 'starter' }

  const pool = candidatePool(base)
  if (pool.length === 0) return { recipes: [], source: 'variety' }
  const ordered = varietyOrder(pool, history)
  const answered = input.verdicts
    .map((v) => {
      const recipe = byId.get(v.recipeId)
      const reason = v.reason && typeof v.reason === 'object' ? (v.reason as { kind?: string; text?: string }) : null
      const why = reason?.text ? reason.text : reason?.kind === 'long' ? 'es muy largo' : reason?.kind === 'dish' ? 'el plato en sí' : null
      return recipe ? { recipe, verdict: v.verdict, reason: why } : null
    })
    .filter((a): a is NonNullable<typeof a> => Boolean(a))
  const ids = await input.pick({ candidates: ordered, answered, dislikes: input.dislikes, limit: input.limit }).catch(() => null)
  if (ids && ids.length > 0) {
    const picked = ids.map((id) => byId.get(id)).filter((r): r is TasteRecipe => Boolean(r))
    const fill = ordered.filter((r) => !picked.includes(r)).slice(0, Math.max(0, input.limit - picked.length))
    return { recipes: [...picked, ...fill].slice(0, input.limit), source: 'ai' }
  }
  return { recipes: varietyBatch(base), source: 'variety' }
}

router.get('/taste/next', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!
    const limit = Math.max(1, Math.min(20, Number(req.query.limit) || TASTE_BATCH_SIZE))
    const avoid = new Set(
      String(req.query.avoid ?? '')
        .split(',')
        .filter((g): g is TasteProteinGroup => (TASTE_PROTEIN_GROUPS as readonly string[]).includes(g)),
    )
    const [catalog, verdicts, memory] = await Promise.all([
      loadTasteCatalog(userId),
      listVerdicts(userId),
      getMemoryForUser(userId).catch(() => ({}) as Record<string, never>),
    ])
    const dislikesValue = (memory as { dislikes?: { value?: unknown } }).dislikes?.value
    const { recipes, source } = await nextBatch({
      catalog,
      verdicts,
      excludeIds: idList(req.query.exclude),
      avoid,
      limit,
      dislikes: Array.isArray(dislikesValue) ? (dislikesValue as string[]) : [],
      pick: pickNextWithClaude,
    })
    const catalogIds = new Set(catalog.map((r) => r.id))
    const body: TasteNextResponse = {
      cards: recipes.map(toCard),
      source,
      rated: verdicts.filter((v) => v.verdict !== 'skip' && catalogIds.has(v.recipeId)).length,
      total: catalog.length,
    }
    res.json(body)
  } catch (err) {
    console.error('[taste] next error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/taste', authMiddleware, validate(tasteVerdictSchema), async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!
    const { recipeId, verdict, reason } = req.body as z.infer<typeof tasteVerdictSchema>
    const recipe = await recipeExists(recipeId)
    if (!recipe) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    await saveVerdict(userId, { recipeId, verdict, reason: reason ?? null })
    // «¿Qué es lo que no?»: an ingredient goes to dislikes; the free text is
    // read like Mimo's update_memory (Claude, or plain rules without it).
    let facts: TasteMemoryFact[] = []
    if (verdict === 'nope' && reason?.text) {
      if (reason.kind === 'ingredient') facts = [{ key: 'dislikes', value: [reason.text.toLowerCase()] }]
      else if (reason.kind === 'other') facts = await analyseTasteReason(reason.text, recipe.name)
    }
    try {
      await applyTasteFacts(userId, facts)
    } catch (err) {
      console.warn('[taste] memory write failed (verdict kept):', err)
      facts = []
    }
    res.json({ ok: true, facts })
    // PRO-320: a round of 10 just ended → a pass of the ficha's refiner at the moment (background).
    void Promise.resolve()
      .then(() => verdictCount(userId))
      .then((n) => (tasteRoundEnded(n, TASTE_BATCH_SIZE) ? refineHouseholdSoon(userId, 'afina') : undefined))
      .catch(() => undefined)
  } catch (err) {
    console.error('[taste] save error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.delete('/taste/:recipeId', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const recipeId = String(req.params.recipeId)
    if (!UUID_RE.test(recipeId)) {
      res.status(400).json({ error: 'Invalid recipe id' })
      return
    }
    await deleteVerdict(req.userId!, recipeId)
    res.status(204).send()
  } catch (err) {
    console.error('[taste] delete error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/taste/status', authMiddleware, async (req: AuthRequest, res) => {
  try {
    res.json(await tasteStatus(req.userId!))
  } catch (err) {
    console.error('[taste] status error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/taste/verdicts', authMiddleware, async (req: AuthRequest, res) => {
  try {
    res.json({ verdicts: await listVerdictRows(req.userId!) })
  } catch (err) {
    console.error('[taste] verdicts error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export const tasteOfferSchema = z.object({
  /** intro_start / intro_later: the «Novedad» screen; card_dismiss: «Ahora no» on the card; onboarding: the sign-up step was shown. */
  event: z.enum(['intro_start', 'intro_later', 'card_dismiss', 'onboarding']),
})

router.post('/taste/offers', authMiddleware, validate(tasteOfferSchema), async (req: AuthRequest, res) => {
  try {
    const now = new Date().toISOString()
    const event = (req.body as z.infer<typeof tasteOfferSchema>).event
    const patch =
      event === 'intro_start'
        ? { introAt: now, introChoice: 'start' as const }
        : event === 'intro_later'
          ? { introAt: now, introChoice: 'later' as const }
          : event === 'card_dismiss'
            ? { cardDismissedAt: now }
            : { onboardingAt: now }
    await patchTasteState(req.userId!, patch)
    res.json({ ok: true })
  } catch (err) {
    console.error('[taste] offer error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const flagSchema = z.object({ group: z.enum(TASTE_PROTEIN_GROUPS) })

router.post('/taste/flags', authMiddleware, validate(flagSchema), async (req: AuthRequest, res) => {
  try {
    const { group } = req.body as z.infer<typeof flagSchema>
    const { state } = await getTasteState(req.userId!)
    const flags = Array.from(new Set([...(state.flags ?? []), group]))
    await patchTasteState(req.userId!, { flags })
    res.json({ ok: true, flags })
  } catch (err) {
    console.error('[taste] flag error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ─── «Lo que ya cocináis» (D-1037) ───────────────────────────

/** The model's whole budget for one deck (reading the answer + picking the similar ones); past it, plan B. */
export const REPERTOIRE_AI_BUDGET_MS = 8000

router.post('/taste/repertoire/deck', authMiddleware, validate(repertoireDeckRequestSchema), async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!
    const started = Date.now()
    const { text, source } = req.body as z.infer<typeof repertoireDeckRequestSchema>
    const [{ recipes: catalog, allowedIds, rules }, answered] = await Promise.all([
      loadTasteCatalogWithRules(userId),
      householdAnsweredRecipeIds(userId).catch(() => new Set<string>()),
    ])
    const left = () => started + REPERTOIRE_AI_BUDGET_MS - Date.now()
    const deck = await buildRepertoireDeck({
      text,
      catalog,
      // A recipe the household already answered (any answer, a mark by hand, «Afina tu menú») is never asked again.
      allowedIds: unansweredAllowed(allowedIds, answered),
      dishBreaks: (dish) => writtenDishBreaks(dish, rules),
      extract: (t) => (left() > 1000 ? extractDishesWithClaude(t, { timeoutMs: left(), userId }) : Promise.resolve(null)),
      pick: (input) => (left() > 1000 ? pickSimilarWithClaude(input, { timeoutMs: left(), userId }) : Promise.resolve(null)),
    })
    // Only a recipe of the very name they said becomes a sign-up dish (never «pollo»:
    // it would weigh every recipe with chicken); what the catalogue lacks goes to Cocina.
    // The text itself is never stored.
    if (deck.exactRecipeNames.length) {
      const [u] = await db.select({ favoriteDishes: users.favoriteDishes }).from(users).where(eq(users.id, userId)).limit(1)
      await db.update(users).set({ favoriteDishes: mergeFavoriteDishes(u?.favoriteDishes, deck.exactRecipeNames) }).where(eq(users.id, userId))
    }
    void recordWishesFromFavoriteDishes(userId, deck.unmatched)
    await patchTasteState(userId, { repertoireAt: new Date().toISOString() })
    trackEvent('repertoire_intake', {
      userId,
      channel: 'web',
      props: { source, named: deck.cards.filter((c) => c.named).length, recognized: deck.recognizedDishes.length, fallback: deck.fallback, ms: Date.now() - started },
    })
    const body: RepertoireDeckResponse = { cards: deck.cards, recognizedDishes: deck.recognizedDishes, fallback: deck.fallback }
    res.json(body)
  } catch (err) {
    console.error('[taste] repertoire deck error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/taste/repertoire/answer', authMiddleware, validate(repertoireAnswerSchema), async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!
    const { recipeId, answer, source } = req.body as z.infer<typeof repertoireAnswerSchema>
    if (!(await recipeExists(recipeId))) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    if (source === 'receta' && isRepertoireFrequency(answer)) {
      // «Lo cocinamos en casa» on the recipe: the household's mark, whoever set it before.
      await setHouseholdRepertoireMark(userId, recipeId, answer)
    } else {
      // Upsert: «Deshacer» sends another answer, which replaces this one (DELETE /taste/:recipeId forgets it).
      await saveRepertoireVerdict(userId, recipeId, answer)
    }
    trackEvent('repertoire_answer', { userId, channel: 'web', props: { answer, source } })
    const body: RepertoireMarkResponse = { ok: true, repertoire: await markNow(userId, recipeId) }
    res.json(body)
  } catch (err) {
    console.error('[taste] repertoire answer error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** The household's «Lo cocináis» for one recipe after a write (null on a read error). */
async function markNow(userId: string, recipeId: string) {
  return loadHouseholdRepertoireSets(userId).then((sets) => repertoireMarkOf(sets, recipeId)).catch(() => null)
}

router.delete('/taste/repertoire/:recipeId', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!
    const recipeId = String(req.params.recipeId)
    if (!UUID_RE.test(recipeId)) {
      res.status(400).json({ error: 'Invalid recipe id' })
      return
    }
    // «Quitar» on the recipe: out of the household's repertoire (every member's «A menudo» / «A veces» of it).
    await setHouseholdRepertoireMark(userId, recipeId, null)
    trackEvent('repertoire_answer', { userId, channel: 'web', props: { answer: 'removed', source: 'receta' } })
    const body: RepertoireMarkResponse = { ok: true, repertoire: await markNow(userId, recipeId) }
    res.json(body)
  } catch (err) {
    console.error('[taste] repertoire remove error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/taste/repertoire/formats', authMiddleware, validate(repertoireFormatsSchema), async (req: AuthRequest, res) => {
  try {
    const { formats, source } = req.body as z.infer<typeof repertoireFormatsSchema>
    const unique = Array.from(new Set(formats))
    await patchTasteState(req.userId!, { formats: unique })
    trackEvent('repertoire_formats', { userId: req.userId!, channel: 'web', props: { source, formats: unique.length } })
    res.json({ ok: true, formats: unique })
  } catch (err) {
    console.error('[taste] repertoire formats error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** An intake recorded before `repertoireAt` existed, of the user or their household. */
async function hasIntakeEvent(userId: string): Promise<boolean> {
  const householdId = await getPrimaryHouseholdId(userId).catch(() => null)
  const who = householdId ? or(eq(usageEvents.userId, userId), eq(usageEvents.householdId, householdId)) : eq(usageEvents.userId, userId)
  const rows = await db.select({ one: sql<number>`1` }).from(usageEvents).where(and(eq(usageEvents.name, 'repertoire_intake'), who)).limit(1)
  return rows.length > 0
}

/** `menu_generated` of the user or their household since `since`. */
async function menusGeneratedSince(userId: string, since: Date): Promise<number> {
  const householdId = await getPrimaryHouseholdId(userId).catch(() => null)
  const who = householdId ? or(eq(usageEvents.userId, userId), eq(usageEvents.householdId, householdId)) : eq(usageEvents.userId, userId)
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(usageEvents)
    .where(and(eq(usageEvents.name, 'menu_generated'), who, gte(usageEvents.createdAt, since)))
  return Number(r?.n ?? 0)
}

/** «¿Añadimos más platos de los que cocináis?» (`repertoireAskAgain`); false on any read error. */
async function asksAgain(userId: string, state: TasteState, done: boolean, lastIntakeAt: Date | null): Promise<boolean> {
  if (!done) return false
  try {
    const [sets, lastAnswer] = await Promise.all([loadHouseholdRepertoireSets(userId), lastRepertoireAnswerAt(userId)])
    const times = [lastAnswer, lastIntakeAt].filter((d): d is Date => d != null).map((d) => d.getTime())
    const lastAt = times.length ? new Date(Math.max(...times)) : null
    const dismissedAt = state.repertoireMoreDismissedAt ? new Date(state.repertoireMoreDismissedAt) : null
    const menusSince = lastAt && sets.all.size >= REPERTOIRE_MIN_DISHES_TO_WAIT ? await menusGeneratedSince(userId, lastAt) : 0
    return repertoireAskAgain({ now: new Date(), done, repertoireSize: sets.all.size, lastAt, menusSince, dismissedAt })
  } catch {
    return false
  }
}

router.get('/taste/repertoire/status', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!
    const [{ state }, household] = await Promise.all([getTasteState(userId), loadHouseholdRepertoire(userId)])
    const done = household.done || (await hasIntakeEvent(userId).catch(() => false))
    const body: RepertoireStatus = {
      done,
      dismissed: Boolean(state.repertoireDismissedAt),
      formats: household.formats,
      more: await asksAgain(userId, state, done, household.lastIntakeAt),
    }
    res.json(body)
  } catch (err) {
    console.error('[taste] repertoire status error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/taste/repertoire/dismiss', authMiddleware, validate(repertoireDismissSchema), async (req: AuthRequest, res) => {
  try {
    const now = new Date().toISOString()
    const { more } = req.body as z.infer<typeof repertoireDismissSchema>
    await patchTasteState(req.userId!, more ? { repertoireMoreDismissedAt: now } : { repertoireDismissedAt: now })
    res.json({ ok: true })
  } catch (err) {
    console.error('[taste] repertoire dismiss error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
