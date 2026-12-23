import { Router } from 'express'
import { metricsAuth, viaMetricsToken } from '../middleware/metricsAuth.js'
import { loadBusinessMetrics } from '../services/businessMetrics.js'
import { loadUsageReport } from '../services/usageReport.js'
import { loadMenuWaitReport } from '../services/menuWaitReport.js'
import { loadMimoCacheWeekly } from '../services/mimoTurnCost.js'
import { loadCapHits } from '../services/capHits.js'
import { loadApiSaldo } from '../services/apiSaldo.js'
<<<<<<< 4127437493ca7ffbe0f0aa5a6dc70537ee94ab2e
import { loadPostalDemand } from '../services/postalCode.js'
=======
import { loadApiPace } from '../services/spendPace.js'
import { loadDraftRecipes } from '../services/draftRecipes.js'
import { loadPlanGrantsSummary } from '../services/planGrants.js'
>>>>>>> bba27dd3c4dcccd5f97cc3970d02c13afc256a6b
import { loadFeatureUsageReport } from '../services/featureUsageReport.js'
import { loadRecipeUsageReport } from '../services/recipeUsageReport.js'
import { loadAssistantFlags } from '../services/assistantFlags.js'
import { basketGapsForToken, basketSendsForToken, loadBasketGaps, loadBasketSends } from '../services/basketExtension.js'
import { flagsForAgents } from '../services/agentView.js'

/**
 * Read-only aggregates for Miguel and the Mimoia HQ agents. Admin JWT or
 * `x-metrics-token` (GET only):
 *   - GET /admin/metrics?weeks=8[&includeInternal=1] — weekly business metrics
 *     and cost per active household (specs/metrics.md), plus `capHits`: who
 *     reached a spend cap this Madrid month (PRO-1090, services/capHits.ts),
 *     `apiSaldo`: since when Anthropic has no credit (PRO-1101, services/apiSaldo.ts),
<<<<<<< 4127437493ca7ffbe0f0aa5a6dc70537ee94ab2e
 *     and `postalDemand`: households per postal code × shop kind they lack, no
 *     group under 3 (PRO-1124, services/postalCode.ts);
=======
 *     `apiPace`: the month's API spend against its pace line (D-1040, services/spendPace.ts),
 *     `recipes`: drafts waiting for Miguel, by batch (PRO-1119, services/draftRecipes.ts),
 *     and `planGrants`: the gifted Esencial seats — total, in use, free and a
 *     short list by household id prefix (services/planGrants.ts; null if the read fails);
>>>>>>> bba27dd3c4dcccd5f97cc3970d02c13afc256a6b
 *   - GET /admin/usage?days=28[&includeInternal=1] — product analytics from
 *     `usage_events`: counts per day and event, active households, activation
 *     funnel (specs/metrics.md "Usage events"), and `mimoCache`: Mimo's cache
 *     tokens written and read per turn by week (PRO-1291, services/mimoTurnCost.ts);
 *   - GET /admin/assistant-reviews/flags?days=7 — anonymised conversation flags
 *     (health talk, health claims, unverified "hecho", errors) plus the daily
 *     reviewer's findings (specs/whatsapp.md); with the token, categories and
 *     severity only, no reply or note;
 *   - GET /admin/extension-gaps?days=7 — lo que la extensión del navegador no
 *     tenía en su tabla (búsqueda o fallo), sin usuarios (specs/shop-orders.md);
 *   - GET /admin/extension-sends?days=1 — un registro por envío a la extensión
 *     guardado esos días, sin hogar, usuario, envioId ni texto tecleado
 *     (specs/shop-orders.md). Las dos, con el nombre recortado (`publicLineName`).
 *     Con el token (PRO-322): la fecha solo por día y el producto de la tienda
 *     de 80 caracteres y 12 palabras como mucho (si no, null y `productosFiltrados`);
 *   - GET /admin/feature-usage?days=30[&includeInternal=1] — uso de cada función
 *     por hogar (PRO-1025, specs/feature-usage.md): una fila por función, solo
 *     cifras, y «menos de 5» en los grupos de 1 a 4. Igual con sesión que con el token;
 *   - GET /admin/recipe-usage?days=28[&includeInternal=1] — por receta del
 *     catálogo, veces en un menú, cambiada y cocinada (PRO-1120, para Cocina;
 *     specs/metrics.md «Uso por receta»): id, nombre y cifras, sin hogares.
 *     Igual con sesión que con el token.
 *
 * Own router, mounted in index.ts BEFORE the routers that `router.use(authMiddleware)`
 * as a catch-all — otherwise a token-only request would be 401'd before it
 * got here.
 */
const router = Router()

const intParam = (raw: unknown, def: number, min: number, max: number) => {
  const n = Number.parseInt(String(raw ?? def), 10)
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : def
}
const flag = (raw: unknown) => raw === '1' || raw === 'true'

router.get('/admin/metrics', metricsAuth, async (req, res) => {
  try {
    const weeks = intParam(req.query.weeks, 8, 1, 52)
<<<<<<< 4127437493ca7ffbe0f0aa5a6dc70537ee94ab2e
    const includeInternal = flag(req.query.includeInternal)
    const [metrics, capHits, apiSaldo, postalDemand] = await Promise.all([
      loadBusinessMetrics({ weeks, includeInternal }),
      loadCapHits(),
      loadApiSaldo(),
      loadPostalDemand({ includeInternal }),
    ])
    res.json({ ...metrics, capHits, apiSaldo, postalDemand })
=======
    const [metrics, capHits, apiSaldo, apiPace, recipes, planGrants] = await Promise.all([
      loadBusinessMetrics({ weeks, includeInternal: flag(req.query.includeInternal) }),
      loadCapHits(),
      loadApiSaldo(),
      loadApiPace(),
      loadDraftRecipes(),
      loadPlanGrantsSummary(),
    ])
    res.json({ ...metrics, capHits, apiSaldo, apiPace, recipes, planGrants })
>>>>>>> bba27dd3c4dcccd5f97cc3970d02c13afc256a6b
  } catch (err: any) {
    console.error('[metrics] failed:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/usage', metricsAuth, async (req, res) => {
  try {
    const days = intParam(req.query.days, 28, 1, 180)
    const includeInternal = flag(req.query.includeInternal)
    // PRO-1298: the menu's wait, by week (its own file: services/menuWaitReport.ts).
    const [report, menuWait, mimoCache] = await Promise.all([
      loadUsageReport({ days, includeInternal }),
      loadMenuWaitReport({ includeInternal }),
      loadMimoCacheWeekly(days),
    ])
    res.json({ ...report, menuWait, mimoCache })
  } catch (err: any) {
    console.error('[usage] report failed:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/feature-usage', metricsAuth, async (req, res) => {
  try {
    const days = intParam(req.query.days, 30, 1, 180)
    res.json(await loadFeatureUsageReport({ days, includeInternal: flag(req.query.includeInternal) }))
  } catch (err: any) {
    console.error('[feature-usage] report failed:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/recipe-usage', metricsAuth, async (req, res) => {
  try {
    const days = intParam(req.query.days, 28, 1, 180)
    res.json(await loadRecipeUsageReport({ days, includeInternal: flag(req.query.includeInternal) }))
  } catch (err: any) {
    console.error('[recipe-usage] report failed:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/assistant-reviews/flags', metricsAuth, async (req, res) => {
  try {
    const days = intParam(req.query.days, 7, 1, 31)
    const report = await loadAssistantFlags({ days })
    // The agents' read token: categories and severity, no reply or note.
    res.json(viaMetricsToken(req) ? flagsForAgents(report) : report)
  } catch (err: any) {
    console.error('[assistant-flags] failed:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/extension-gaps', metricsAuth, async (req, res) => {
  try {
    const days = intParam(req.query.days, 7, 1, 90)
    const gaps = await loadBasketGaps(days)
    // El token de métricas: producto acotado (PRO-322); el admin con sesión, completo.
    res.json(viaMetricsToken(req) ? { days, ...basketGapsForToken(gaps) } : { days, gaps })
  } catch (err: any) {
    console.error('[extension-gaps] failed:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/extension-sends', metricsAuth, async (req, res) => {
  try {
    const days = intParam(req.query.days, 1, 1, 90)
    const sends = await loadBasketSends(days)
    // El token de métricas: fecha por día y producto acotado (PRO-322); el admin con sesión, completo.
    res.json(viaMetricsToken(req) ? { days, ...basketSendsForToken(sends) } : { days, sends })
  } catch (err: any) {
    console.error('[extension-sends] failed:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
