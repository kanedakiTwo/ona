import { Router } from 'express'
import { and, eq, ilike, sql } from 'drizzle-orm'
import { db } from '../db/connection.js'
import {
  recipeIngredients,
  recipes,
  users,
  userSettings,
} from '../db/schema.js'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { MAX_RESTRICTIONS, updateProfileSchema, onboardingSchema, onboardingDraftSchema } from '@ona/shared'
import { env } from '../config/env.js'
import bcrypt from 'bcryptjs'
import { AdminAccountDeletionError, deleteAccount } from '../services/accountDeletion.js'
import { cancelSubscriptionsPaidBy } from '../services/billing.js'
import { onboardingStatus, saveOnboarding } from '../services/onboarding.js'
import { alignHouseholdMemory } from '../services/userMemoryStore.js'
import { analyzeOnboardingIntoMemory, FIRST_MENU_WAIT_MS, trackOnboardingAnalysis, type OnboardingAnalysisResult } from '../services/onboardingMemoryAnalysis.js'
import { refineHouseholdSoon } from '../services/profile/refiner.js'
import { householdRestrictionsBefore, reviewHouseholdMenusSafely } from '../services/menuRestrictionsReview.js'
import { readRestrictionTexts } from '../services/restrictionReader.js'
import {
  getHealthConsent,
  grantHealthConsent,
  assertReligionConsent,
  hasHealthConsent,
  healthConsentCoversReligion,
  ReligionConsentRequiredError,
  stripHealthFromTemplate,
  withoutUncoveredReligiousDiets,
  filterHealthProfileFields,
  grantPhysicalConsent,
  grantReligionConsent,
  loadConsentScope,
  withdrawHealthConsent,
  withdrawPhysicalConsent,
  withdrawReligionConsent,
} from '../services/healthConsent.js'

const router = Router()

// All routes require auth
router.use(authMiddleware)

// DELETE /user/:id — "Borrar mi cuenta" (own account only). Body
// `{ password }`: a stolen session alone can't erase an account. See
// services/accountDeletion.ts for what is removed vs handed over.
router.delete('/user/:id', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const [row] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, req.userId!)).limit(1)
    if (!row) {
      res.status(404).json({ error: 'User not found' })
      return
    }
    if (!password || !(await bcrypt.compare(password, row.passwordHash))) {
      res.status(401).json({ error: 'La contraseña no es correcta.', code: 'WRONG_PASSWORD' })
      return
    }
    try {
      await cancelSubscriptionsPaidBy(req.userId!)
    } catch (err) {
      console.error('Delete account: cancelling the subscription failed', err)
      res.status(502).json({
        error: 'No hemos podido cancelar tu suscripción, así que no hemos borrado la cuenta. Inténtalo en un momento.',
        code: 'SUBSCRIPTION_CANCEL_FAILED',
      })
      return
    }
    const summary = await deleteAccount(req.userId!)
    res.json({ deleted: true, ...summary })
  } catch (err) {
    if (err instanceof AdminAccountDeletionError) {
      res.status(409).json({ error: err.message, code: 'ADMIN_ACCOUNT' })
      return
    }
    console.error('Delete account error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /user/:id — own profile only (email, weight, restrictions…).
router.get('/user/:id', async (req: AuthRequest, res) => {
  try {
    if (String(req.params.id) !== req.userId) {
      res.status(403).json({ error: 'No tienes acceso al perfil de otro usuario.' })
      return
    }
    const [user] = await db
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        sex: users.sex,
        age: users.age,
        weight: users.weight,
        height: users.height,
        activityLevel: users.activityLevel,
        householdSize: users.householdSize,
        adults: users.adults,
        kidsCount: users.kidsCount,
        cookingFreq: users.cookingFreq,
        restrictions: users.restrictions,
        favoriteDishes: users.favoriteDishes,
        priority: users.priority,
        onboardingDone: users.onboardingDone,
        firstStepsPending: users.firstStepsPending,
        emailConfirmedAt: users.emailConfirmedAt,
        healthConsentAt: users.healthConsentAt,
        healthConsentVersion: users.healthConsentVersion,
        healthConsentWithdrawnAt: users.healthConsentWithdrawnAt,
        imageGenMonthKey: users.imageGenMonthKey,
        imageGenCount: users.imageGenCount,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, String(req.params.id)))
      .limit(1)

    if (!user) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    // Surface the AI-image quota in a stable shape. The raw count is only
    // meaningful when paired with the current month — return 0 when the
    // stored key is from a previous month (the next regen will reset it).
    const monthKey = new Date().toISOString().slice(0, 7)
    const used = user.imageGenMonthKey === monthKey ? (user.imageGenCount ?? 0) : 0
    const { imageGenMonthKey: _omit1, imageGenCount: _omit2, emailConfirmedAt, ...rest } = user
    // PRO-178: whether /menu sends the account back to the sign-up, and
    // where the sign-up in progress was left.
    const status = await onboardingStatus(user.id)

    res.json({
      ...rest,
      onboardingRequired: status?.onboardingRequired ?? !user.onboardingDone,
      // PRO-1042: the sign-up still to do, offered apart when a menu is already there.
      onboardingPending: status?.onboardingPending ?? !user.onboardingDone,
      hasMenu: status?.hasMenu ?? false,
      // Correo comprobado (specs/auth.md): /menu's soft notice with «Reenviar» while false.
      emailConfirmed: emailConfirmedAt != null,
      onboardingDraft: status?.onboardingDraft ?? null,
      imageGenQuota: { used, limit: env.IMAGE_GEN_MONTHLY_LIMIT, monthKey },
    })
  } catch (err) {
    console.error('Get user error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// PUT /user/:id
router.put('/user/:id', validate(updateProfileSchema), async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    // Health fields only with the art. 9 consent in force (PRO-21); since 2026-12-11 each
    // with its own scope (the physical data, «halal»), and the diets that need none always.
    const body = filterHealthProfileFields(req.body, await loadConsentScope(req.userId!))
    if (Object.keys(body).length === 0 && Object.keys(req.body ?? {}).length > 0) {
      res.status(403).json({
        error: 'Para guardar datos de salud necesitas dar tu consentimiento en tu perfil.',
        code: 'HEALTH_CONSENT_REQUIRED',
      })
      return
    }
    // «halal» under a v1 consent: the current text first (Legal, E-19).
    try {
      await assertReligionConsent(req.userId!, body.restrictions)
    } catch (e) {
      if (!(e instanceof ReligionConsentRequiredError)) throw e
      res.status(403).json({ error: e.message, code: e.code })
      return
    }

    // Restrictions saved: a former «No tengo ninguna» (PRO-347) no longer holds.
    const noneCleared = Array.isArray(body.restrictions) && body.restrictions.length > 0 ? { allergiesNoneAt: null } : {}
    // PRO-1067: what the household had, so the review knows what was just saved.
    const restrictionsBefore = 'restrictions' in body ? await householdRestrictionsBefore(req.params.id) : null
    const [updated] = await db
      .update(users)
      .set({ ...body, ...noneCleared })
      .where(eq(users.id, req.params.id))
      .returning({
        id: users.id,
        username: users.username,
        email: users.email,
        sex: users.sex,
        age: users.age,
        weight: users.weight,
        height: users.height,
        activityLevel: users.activityLevel,
        householdSize: users.householdSize,
        adults: users.adults,
        kidsCount: users.kidsCount,
        cookingFreq: users.cookingFreq,
        restrictions: users.restrictions,
        favoriteDishes: users.favoriteDishes,
        priority: users.priority,
        onboardingDone: users.onboardingDone,
        createdAt: users.createdAt,
      })

    if (!updated) {
      res.status(404).json({ error: 'User not found' })
      return
    }
    if ('adults' in body || 'kidsCount' in body) {
      await alignHouseholdMemory(updated.id, updated).catch((err) => console.error('Align household memory error:', err))
    }
    // PRO-364: the household's saved menus from today on drop what no longer fits.
    if ('restrictions' in body) await reviewHouseholdMenusSafely(updated.id, restrictionsBefore)

    res.json(updated)
  } catch (err) {
    console.error('Update user error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// PUT /user/:id/onboarding-draft — the web sign-up in progress (PRO-178):
// step + answers, saved on every «Siguiente». Ignored once onboarded.
router.put('/user/:id/onboarding-draft', validate(onboardingDraftSchema), async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    const [row] = await db
      .update(users)
      .set({ onboardingDraft: req.body })
      .where(and(eq(users.id, req.params.id), sql`${users.onboardingDone} IS NOT TRUE`))
      .returning({ id: users.id })
    res.json({ saved: Boolean(row) })
  } catch (err) {
    console.error('Onboarding draft error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** The analysis's result when it ends within `ms`; null when late or failed. */
async function settleWithin(work: Promise<OnboardingAnalysisResult>, ms: number): Promise<OnboardingAnalysisResult | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms)
  })
  try {
    return await Promise.race([work.catch(() => null), late])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// POST /user/:id/onboarding
router.post('/user/:id/onboarding', validate(onboardingSchema), async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    const { adults, kidsCount, cookingFreq, favoriteDishes, priority, healthConsent, restrictions, weekdayCooking, cookMinutes, leaveCooking, dislikes, cookingNote, cookingStyle, freezesMeatFish, shopper } = req.body
    // Allergies / restrictions are health data: stored only with the
    // separate consent box ticked (RGPD art. 9, PRO-21) — see saveOnboarding.
    const updated = await saveOnboarding(req.params.id, {
      adults, kidsCount, cookingFreq, favoriteDishes, priority, healthConsent, restrictions, weekdayCooking, cookMinutes, leaveCooking, dislikes, cookingNote, cookingStyle, freezesMeatFish, shopper, via: 'web',
    })

    if (!updated) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    // PRO-138: the AI reads the answers (and the free «tu caso» text) into the
    // memory and, since PRO-242, the weekly template's diners, in the
    // background. The first POST /menu/generate waits for it at most 15 s.
    const userId = req.params.id
    const analysis = trackOnboardingAnalysis(
      userId,
      analyzeOnboardingIntoMemory(userId, {
        adults, kidsCount, cookingFreq, cookingStyle, favoriteDishes, priority, weekdayCooking, cookMinutes, leaveCooking, cookingNote,
      }),
    )
    analysis.catch((err) => console.warn('[onboarding-analysis] failed:', err?.message ?? err))
    // PRO-320: then a pass of the ficha's refiner at the moment (not at night),
    // registered the same way so the first menu waits for it too (≤ 15 s).
    void trackOnboardingAnalysis(userId, refineHouseholdSoon(userId, 'onboarding', analysis))

    // «Semana tipo» fase 4 (D-182): with «tu caso» written, the answer waits
    // for that read (at most FIRST_MENU_WAIT_MS, which the first menu waited
    // anyway) and brings what went into the week type, for «Así lo he
    // entendido». Late or failed → the sign-up goes on as before.
    const understood = typeof cookingNote === 'string' && cookingNote.trim() ? await settleWithin(analysis, FIRST_MENU_WAIT_MS) : null
    res.json(understood?.weekType ? { ...updated, weekTypeUnderstood: understood.weekType } : updated)
  } catch (err) {
    console.error('Onboarding error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /user/:id/first-steps — the «Primeros pasos» guide on /menu was
// finished or skipped (PRO-07): it never shows again, on any device.
router.post('/user/:id/first-steps', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    const [row] = await db
      .update(users)
      .set({ firstStepsPending: false })
      .where(eq(users.id, req.params.id))
      .returning({ firstStepsPending: users.firstStepsPending })
    if (!row) {
      res.status(404).json({ error: 'User not found' })
      return
    }
    res.json(row)
  } catch (err) {
    console.error('First steps error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /user/:id/health-consent — RGPD art. 9 consent state (PRO-21).
router.get('/user/:id/health-consent', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    const state = await getHealthConsent(req.params.id)
    if (!state) {
      res.status(404).json({ error: 'User not found' })
      return
    }
    res.json(state)
  } catch (err) {
    console.error('Get health consent error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /user/:id/health-consent — body `{ consent: boolean }`. `true` records
// the consent (date + version); `false` records the withdrawal and deletes
// every copy of the health data.
router.post('/user/:id/health-consent', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    if (typeof req.body?.consent !== 'boolean') {
      res.status(400).json({ error: 'Body must be { consent: boolean }' })
      return
    }
    if (req.body.consent) {
      const restrictionsBefore = await householdRestrictionsBefore(req.params.id)
      // `short`: the sign-up's one line (v4, 2026-12-11); else the full text (v3).
      await grantHealthConsent(req.params.id, { short: req.body.short === true })
      // PRO-364: with the consent, the restrictions it lets in count for the saved menus.
      await reviewHouseholdMenusSafely(req.params.id, restrictionsBefore)
    } else await withdrawHealthConsent(req.params.id)
    res.json(await getHealthConsent(req.params.id))
  } catch (err) {
    console.error('Set health consent error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /user/:id/religion-consent — body `{ consent: boolean }` (2026-12-11):
// «halal»'s own permission, from its line in the sign-up (and Perfil's «Retirar»).
router.post('/user/:id/religion-consent', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    if (typeof req.body?.consent !== 'boolean') {
      res.status(400).json({ error: 'Body must be { consent: boolean }' })
      return
    }
    if (req.body.consent) await grantReligionConsent(req.params.id)
    else await withdrawReligionConsent(req.params.id)
    res.json(await getHealthConsent(req.params.id))
  } catch (err) {
    console.error('Set religion consent error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /user/:id/physical-consent — body `{ consent: boolean }` (2026-12-11): the
// physical data's own permission, in Perfil, for whoever's health one is v4.
router.post('/user/:id/physical-consent', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    if (typeof req.body?.consent !== 'boolean') {
      res.status(400).json({ error: 'Body must be { consent: boolean }' })
      return
    }
    if (req.body.consent) await grantPhysicalConsent(req.params.id)
    else await withdrawPhysicalConsent(req.params.id)
    res.json(await getHealthConsent(req.params.id))
  } catch (err) {
    console.error('Set physical consent error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /user/:id/allergies-none — «No tengo ninguna» on «Tus alergias y tu
// dieta» (PRO-347). Saying there are none stores no health data, so it needs
// no consent; /menu stops asking (`allergiesAnswered`).
router.post('/user/:id/allergies-none', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    const [row] = await db
      .update(users)
      .set({ allergiesNoneAt: new Date() })
      .where(eq(users.id, req.params.id))
      .returning({ allergiesNoneAt: users.allergiesNoneAt })
    if (!row) {
      res.status(404).json({ error: 'User not found' })
      return
    }
    res.json(row)
  } catch (err) {
    console.error('Allergies none error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /user/:id/restrictions/read — body `{ texts: string[] }`: the free
// texts of the allergies box read as Mimo reads them (PRO-347), nothing
// saved. Health data: only with the consent in force. As many as one person
// can keep (PRO-1570: a baby with nine, plus «sin picante», got a 400).
router.post('/user/:id/restrictions/read', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    const texts = req.body?.texts
    if (!Array.isArray(texts) || texts.length > MAX_RESTRICTIONS || !texts.every((t) => typeof t === 'string' && t.length <= 200)) {
      res.status(400).json({ error: `Body must be { texts: string[] } (at most ${MAX_RESTRICTIONS}, 200 characters each)` })
      return
    }
    if (!(await hasHealthConsent(req.userId!))) {
      res.status(403).json({
        error: 'Para guardar datos de salud necesitas dar tu consentimiento en tu perfil.',
        code: 'HEALTH_CONSENT_REQUIRED',
      })
      return
    }
    res.json({ readings: await readRestrictionTexts(req.userId!, texts) })
  } catch (err) {
    console.error('Read restrictions error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /user/:id/settings
router.get('/user/:id/settings', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    const [settings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, req.params.id))
      .limit(1)

    res.json(settings ?? { userId: req.params.id, template: [] })
  } catch (err) {
    console.error('Get settings error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** The old plantilla's keys of `user_settings.template` (D-182: now in the week type). */
const LEGACY_PLANTILLA_KEYS = ['mealTemplate', 'meal_template', 'mealDishCounts', 'fixedMeals', 'taperDays'] as const

// PUT /user/:id/settings
router.put('/user/:id/settings', async (req: AuthRequest, res) => {
  try {
    if (req.userId !== req.params.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    const template = (await hasHealthConsent(req.params.id))
      ? withoutUncoveredReligiousDiets(req.body.template, await healthConsentCoversReligion(req.params.id))
      : stripHealthFromTemplate(req.body.template)
    const [existing] = await db
      .select({ id: userSettings.id, template: userSettings.template })
      .from(userSettings)
      .where(eq(userSettings.userId, req.params.id))
      .limit(1)
    // «Semana tipo» (D-182): meals, diners, dishes, fixed meals and tápers
    // live in the household's week type (PUT /households/me/week-type/…). The
    // old keys are kept as they were stored (they only feed its migration),
    // whatever this save sends, so saving the profile never changes the week.
    if (template && typeof template === 'object' && !Array.isArray(template)) {
      const stored = existing?.template && typeof existing.template === 'object' && !Array.isArray(existing.template) ? (existing.template as Record<string, unknown>) : {}
      for (const key of LEGACY_PLANTILLA_KEYS) {
        if (key in stored) (template as Record<string, unknown>)[key] = stored[key]
        else delete (template as Record<string, unknown>)[key]
      }
    }

    let result
    if (existing) {
      [result] = await db
        .update(userSettings)
        .set({ template })
        .where(eq(userSettings.userId, req.params.id))
        .returning()
    } else {
      [result] = await db
        .insert(userSettings)
        .values({ userId: req.params.id, template })
        .returning()
    }

    res.json(result)
  } catch (err) {
    console.error('Update settings error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /user/:id/recipes-curator/gaps
//
// Surfaces every recipe the user authored, plus a per-recipe set of "status
// pills" the UI uses to flag missing data. This powers the "Mis recetas"
// tab inside `/profile` so users can spot recipes that need a touch-up
// (no nutrition computed yet, ingredients auto-added by the importer, etc.).
//
// The marker `note ILIKE '%añadido automáticamente%'` is the same string
// the article importer writes when it had to invent a recipe_ingredients
// row from a free-text reference — flagging that lets the user correct
// quantities or units before the row pollutes future shopping lists.
router.get('/user/:id/recipes-curator/gaps', async (req: AuthRequest, res) => {
  try {
    const userId = String(req.params.id)
    if (req.userId !== userId) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    const owned = await db
      .select({
        id: recipes.id,
        name: recipes.name,
        imageUrl: recipes.imageUrl,
        servings: recipes.servings,
        totalTime: recipes.totalTime,
        equipment: recipes.equipment,
        allergens: recipes.allergens,
        nutritionPerServing: recipes.nutritionPerServing,
        updatedAt: recipes.updatedAt,
      })
      .from(recipes)
      .where(eq(recipes.authorId, userId))

    if (owned.length === 0) {
      res.json({
        recipes: [],
        counts: { total: 0, sinNutricion: 0, ingredientesPendientesRevision: 0 },
      })
      return
    }

    // Find auto-added ingredient rows for the recipes we just read. We
    // pull every flagged row (the table is small) and filter to the
    // user's recipe ids in memory — keeps the SQL portable.
    const autoMarker = '%añadido automáticamente%'
    const recipeIds = new Set(owned.map((r) => r.id))
    const flagged = await db
      .selectDistinct({ recipeId: recipeIngredients.recipeId })
      .from(recipeIngredients)
      .where(ilike(recipeIngredients.note, autoMarker))
    const flaggedSet = new Set(
      flagged.filter((f) => recipeIds.has(f.recipeId)).map((f) => f.recipeId),
    )

    let sinNutricion = 0
    let ingredientesPendientesRevision = 0

    const out = owned.map((r) => {
      const npp = r.nutritionPerServing as { kcal?: number | null } | null
      const kcal = npp?.kcal ?? null
      const equipment = (r.equipment as string[] | null) ?? []
      const allergens = (r.allergens as string[] | null) ?? []
      const totalTime = r.totalTime
      const hasAuto = flaggedSet.has(r.id)

      const statusPills: string[] = []
      if (kcal == null || kcal === 0) {
        statusPills.push('sin nutrición')
        sinNutricion++
      }
      if (hasAuto) {
        statusPills.push('ingredientes auto-añadidos')
        ingredientesPendientesRevision++
      }
      if (equipment.length === 0) statusPills.push('sin equipo')
      if (totalTime == null || totalTime === 0) statusPills.push('sin tiempo')

      return {
        id: r.id,
        name: r.name,
        imageUrl: r.imageUrl,
        servings: r.servings,
        kcal: kcal == null || kcal === 0 ? null : kcal,
        allergens,
        totalTime,
        updatedAt: r.updatedAt,
        statusPills,
      }
    })

    // Newest first by updatedAt so users see what they just edited.
    out.sort((a, b) => {
      const at = a.updatedAt ? new Date(a.updatedAt).getTime() : 0
      const bt = b.updatedAt ? new Date(b.updatedAt).getTime() : 0
      return bt - at
    })

    res.json({
      recipes: out,
      counts: {
        total: out.length,
        sinNutricion,
        ingredientesPendientesRevision,
      },
    })
  } catch (err) {
    console.error('GET /user/:id/recipes-curator/gaps error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
