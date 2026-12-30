/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): the catalogue drafts the
 * «revisora» says yes or no to from her iPad. Her yes is Miguel's «Publicar»
 * of /admin (`publishCatalogDraft`); her no is «Descartar» plus her reason.
 *
 * What never reaches her: a draft with an allergen doubt or an audit issue
 * (Miguel's, from «Recetas pendientes»), and one already judged.
 *
 * D-1065: after the drafts, the recipes already published, the most used in
 * households' menus first, each once. Her verdict is an internal tag
 * (`MESA_OK_TAG` «Está bien», `MESA_FIX_TAG` «Hay que mirarla», which
 * Cocina's fix drops so it comes back; «Quitarla» = the retirement of
 * PRO-140, `RETIRED_RECIPE_TAG`: gone from the catalogue and new menus, kept
 * where a household already has it).
 *
 * Every change runs in one transaction with its `admin_audit_log` row.
 */
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import {
  COURSE_LABELS,
  MESA_FIX_TAG,
  MESA_OK_TAG,
  MESA_RETIRED_TAG,
  RETIRED_RECIPE_TAG,
  mesaNoMotivos,
  type Course,
  type MesaNoInput,
  type MesaQueue,
  type MesaRecipe,
  type MesaTagsPatch,
} from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { recipes, type CatalogSourceInfo } from '../db/schema.js'
import { record } from './auditLog.js'
import { catalogSourceCredit } from './catalogImport.js'
import { publishCatalogDraft, type DraftActionResult } from './catalogReview.js'
import { DRAFT, PUBLISHED } from './recipeVisibility.js'
import { loadRecipeUsageReport } from './recipeUsageReport.js'

type Db = typeof defaultDb

/** At most this many per sitting (D-1045: «de 10 en 10»). */
export const MESA_PAGE = 10

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/**
 * Pure: does this catalogue draft wait for her yes? Not judged yet, no
 * allergen doubt, no audit issue, and no fix of hers held for Miguel
 * (`MESA_FIX_TAG`, «Arreglar»: back once the recipe is fixed).
 */
export function inMesaQueue(source: Partial<CatalogSourceInfo> | null | undefined, internalTags?: readonly string[] | null): boolean {
  const s = source ?? {}
  if ((internalTags ?? []).includes(MESA_FIX_TAG)) return false
  if (typeof s.reviewOk === 'boolean') return false
  if (s.allergenDoubt) return false
  return !(Array.isArray(s.auditIssues) && s.auditIssues.length > 0)
}

/** Tags that take a published recipe out of her once-over. */
const DONE_TAGS = [MESA_OK_TAG, MESA_FIX_TAG, RETIRED_RECIPE_TAG] as const

/** Pure: is this published catalogue recipe still waiting for her once-over (D-1065)? */
export function inPublishedReview(internalTags: readonly string[] | null | undefined): boolean {
  const tags = internalTags ?? []
  return !DONE_TAGS.some((t) => tags.includes(t))
}

const tagsOf = sql`coalesce(${recipes.internalTags}, ARRAY[]::text[])`

/** SQL twin of `inPublishedReview` (published catalogue recipes only). */
function publishedReviewWhere() {
  return and(
    isNull(recipes.authorId),
    eq(recipes.status, PUBLISHED),
    sql`NOT (${tagsOf} && ARRAY[${MESA_OK_TAG}, ${MESA_FIX_TAG}, ${RETIRED_RECIPE_TAG}]::text[])`,
  )
}

/** Pure: the tags with `add` in and `drop` out, in their order. */
export function withTags(tags: readonly string[] | null | undefined, add: readonly string[], drop: readonly string[] = []): string[] {
  const out = (tags ?? []).filter((t) => !drop.includes(t))
  for (const t of add) if (!out.includes(t)) out.push(t)
  return out
}

/** SQL twin of `inMesaQueue` (catalogue drafts only). */
function queueWhere() {
  return and(
    isNull(recipes.authorId),
    eq(recipes.status, DRAFT),
    sql`NOT (coalesce(${recipes.catalogSource}, '{}'::jsonb) ? 'reviewOk')`,
    sql`coalesce((${recipes.catalogSource}->>'allergenDoubt')::boolean, false) = false`,
    sql`jsonb_array_length(coalesce(${recipes.catalogSource}->'auditIssues', '[]'::jsonb)) = 0`,
    sql`NOT (${tagsOf} @> ARRAY[${MESA_FIX_TAG}]::text[])`,
  )
}

export interface MesaRow {
  id: string
  name: string
  status: string
  imageUrl: string | null
  meals: string[] | null
  seasons: string[] | null
  mealFit: unknown
  seasonFit: unknown
  frequency: string | null
  difficulty: string | null
  course: string | null
  activeTime: number | null
  totalTime: number | null
  freezable: boolean | null
  fridgeDays: number | null
  tags: string[] | null
  allergens: string[] | null
  nutritionPerServing: { kcal?: number } | null
  importBatch: string | null
  catalogSource: Partial<CatalogSourceInfo> | null
}

type FitMap = Record<string, 'mid' | 'perfect'>

/** The stored fit map, else every listed entry «perfect» (what the matcher reads). */
function fitOf(map: unknown, list: string[] | null): FitMap {
  if (map && typeof map === 'object' && Object.keys(map).length > 0) return map as FitMap
  return Object.fromEntries((list ?? []).map((k) => [k, 'perfect' as const]))
}

/** Pure: one draft as her card shows it. */
export function mesaRecipeView(r: MesaRow): MesaRecipe {
  const s = r.catalogSource ?? {}
  const catador = s.catador && text(s.catador.verdict) ? { verdict: text(s.catador.verdict)!, why: text(s.catador.why) } : null
  const kcal = r.nutritionPerServing?.kcal
  return {
    id: r.id,
    kind: r.status === PUBLISHED ? 'publicada' : 'nueva',
    name: r.name,
    imageUrl: r.imageUrl,
    mealFit: fitOf(r.mealFit, r.meals) as MesaRecipe['mealFit'],
    seasonFit: fitOf(r.seasonFit, r.seasons) as MesaRecipe['seasonFit'],
    frequency: (r.frequency as MesaRecipe['frequency']) ?? null,
    difficulty: (r.difficulty ?? 'medium') as MesaRecipe['difficulty'],
    course: r.course ? COURSE_LABELS[r.course as Course] ?? null : null,
    activeTime: r.activeTime,
    totalTime: r.totalTime,
    freezable: r.freezable,
    fridgeDays: r.fridgeDays,
    tags: r.tags ?? [],
    allergens: r.allergens ?? [],
    kcal: typeof kcal === 'number' ? Math.round(kcal) : null,
    credit: catalogSourceCredit(s),
    batch: r.importBatch ?? text(s.batch) ?? 'sin-tanda',
    catador,
  }
}

const COLUMNS = {
  id: recipes.id,
  name: recipes.name,
  status: recipes.status,
  imageUrl: recipes.imageUrl,
  meals: recipes.meals,
  seasons: recipes.seasons,
  mealFit: recipes.mealFit,
  seasonFit: recipes.seasonFit,
  frequency: recipes.frequency,
  difficulty: recipes.difficulty,
  course: recipes.course,
  activeTime: recipes.activeTime,
  totalTime: recipes.totalTime,
  freezable: recipes.freezable,
  fridgeDays: recipes.fridgeDays,
  tags: recipes.tags,
  allergens: recipes.allergens,
  nutritionPerServing: recipes.nutritionPerServing,
  importBatch: recipes.importBatch,
  catalogSource: recipes.catalogSource,
}

/**
 * «Revisarla» from the catalogue (17-dic): one recipe she opened herself, as
 * her card, if it still waits for her answer (a catalogue draft in her queue,
 * or a published one she hasn't answered); else null.
 */
export async function loadQueuedCard(id: string, db: Db = defaultDb): Promise<MesaRecipe | null> {
  const [row] = await db
    .select({ ...COLUMNS, internalTags: recipes.internalTags })
    .from(recipes)
    .where(and(eq(recipes.id, id), isNull(recipes.authorId)))
  if (!row) return null
  const queued =
    row.status === DRAFT
      ? inMesaQueue(row.catalogSource as Partial<CatalogSourceInfo> | null, row.internalTags)
      : row.status === PUBLISHED && inPublishedReview(row.internalTags)
  return queued ? mesaRecipeView(row as MesaRow) : null
}

/** One recipe as her card shows it, as it is now (after «Arreglar»), or null. */
export async function loadMesaCard(id: string, db: Db = defaultDb): Promise<MesaRecipe | null> {
  const [row] = await db.select(COLUMNS).from(recipes).where(eq(recipes.id, id))
  return row ? mesaRecipeView(row as MesaRow) : null
}

/**
 * Pure (D-1065): which published recipes fill the rest of her sitting — the
 * most used first (times in a menu plus times cooked), then the oldest.
 */
export function pickPublished(
  candidates: ReadonlyArray<{ id: string; createdAt: Date | string | null }>,
  use: ReadonlyMap<string, number>,
  n: number,
): string[] {
  if (n <= 0) return []
  const at = (c: { createdAt: Date | string | null }) => (c.createdAt ? new Date(c.createdAt).getTime() : 0)
  return [...candidates]
    .sort((a, b) => (use.get(b.id) ?? 0) - (use.get(a.id) ?? 0) || at(a) - at(b) || a.id.localeCompare(b.id))
    .slice(0, n)
    .map((c) => c.id)
}

/** How much each catalogue recipe was used in the last 90 days: in a menu plus cooked. */
export async function recentRecipeUse(db: Db = defaultDb): Promise<Map<string, number>> {
  const report = await loadRecipeUsageReport({ days: 90 }, db)
  return new Map(report.recipes.map((r) => [r.recipeId, r.inMenu + r.cooked]))
}

/**
 * Her next sitting: the drafts that wait for her yes (the oldest first), then
 * the published recipes she hasn't gone over (D-1065); how many wait in all
 * and how far her once-over of the catalogue is.
 */
export async function loadMesaQueue(
  db: Db = defaultDb,
  limit = MESA_PAGE,
  use: () => Promise<Map<string, number>> = () => recentRecipeUse(db),
): Promise<MesaQueue> {
  const count = async (where: ReturnType<typeof and>) => Number((await db.select({ n: sql<number>`count(*)::int` }).from(recipes).where(where))[0].n)
  const notRetired = sql`NOT (${RETIRED_RECIPE_TAG} = ANY(${tagsOf}))`
  const catalogue = and(isNull(recipes.authorId), eq(recipes.status, PUBLISHED), notRetired)
  const [drafts, pending, published, done] = await Promise.all([
    count(queueWhere()),
    count(publishedReviewWhere()),
    count(catalogue),
    count(and(catalogue, sql`${tagsOf} && ARRAY[${MESA_OK_TAG}, ${MESA_FIX_TAG}]::text[]`)),
  ])
  const rows = await db
    .select(COLUMNS)
    .from(recipes)
    .where(queueWhere())
    .orderBy(asc(recipes.createdAt), asc(recipes.id))
    .limit(limit)
  const recetas = rows.map((r) => mesaRecipeView(r as MesaRow))
  const room = limit - recetas.length
  if (room > 0 && pending > 0) {
    const candidates = await db.select({ id: recipes.id, createdAt: recipes.createdAt }).from(recipes).where(publishedReviewWhere())
    let usage = new Map<string, number>()
    try {
      usage = await use()
    } catch (err) {
      // Without the usage the order falls back to the oldest first: her sitting still opens.
      console.error('[mesa] recipe usage failed (oldest first):', (err as Error)?.message ?? err)
    }
    const ids = pickPublished(candidates, usage, room)
    if (ids.length > 0) {
      const byId = new Map((await db.select(COLUMNS).from(recipes).where(inArray(recipes.id, ids))).map((r) => [r.id, r]))
      for (const id of ids) {
        const r = byId.get(id)
        if (r) recetas.push(mesaRecipeView(r as MesaRow))
      }
    }
  }
  return { total: drafts + pending, repaso: { hechas: done, total: published }, recetas }
}

export type MesaActionResult = { ok: true; id: string; name: string } | { ok: false; code: 'NOT_FOUND' }

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** A catalogue recipe still in her queue (a draft waiting for her yes, or a published one she hasn't gone over), locked for the change. */
async function lockQueued(tx: Tx, id: string) {
  const [row] = await tx
    .select({ id: recipes.id, name: recipes.name, status: recipes.status, importBatch: recipes.importBatch, catalogSource: recipes.catalogSource, internalTags: recipes.internalTags })
    .from(recipes)
    .where(and(eq(recipes.id, id), isNull(recipes.authorId)))
    .for('update')
  if (!row) return null
  const queued = row.status === DRAFT ? inMesaQueue(row.catalogSource, row.internalTags) : row.status === PUBLISHED && inPublishedReview(row.internalTags)
  if (!queued) return null
  return { ...row, kind: row.status === DRAFT ? ('nueva' as const) : ('publicada' as const), source: (row.catalogSource ?? {}) as Partial<CatalogSourceInfo> }
}

/** Her verdict on a published recipe (D-1065): its tags, and the audit row with her reason. */
async function reviewPublished(
  tx: Tx,
  row: { id: string; name: string; internalTags: string[] | null },
  verdict: 'bien' | 'mirar' | 'retirar',
  reviewerId: string,
  reason?: { motivos: string[]; nota: string | null },
) {
  const add = verdict === 'bien' ? [MESA_OK_TAG] : verdict === 'mirar' ? [MESA_FIX_TAG] : [RETIRED_RECIPE_TAG, MESA_RETIRED_TAG]
  await tx.update(recipes).set({ internalTags: withTags(row.internalTags, add) }).where(eq(recipes.id, row.id))
  await record({
    adminId: reviewerId,
    action: 'catalog_recipe.review',
    targetType: 'recipe',
    targetId: row.id,
    payload: { name: row.name, by: 'mesa', verdict, ...(reason ? { reason: reason.motivos[0], reasons: reason.motivos, note: reason.nota } : {}) },
  }, tx)
}

/**
 * Her «No»: a draft never goes out, and her reason stays on it. A published
 * recipe (D-1065) goes to Cocina to be fixed, or, with `retirar`, out of the
 * catalogue for good (kept where a household already has it).
 */
export async function rejectFromMesa(id: string, input: MesaNoInput, reviewerId: string, db: Db = defaultDb): Promise<MesaActionResult> {
  return db.transaction(async (tx) => {
    const row = await lockQueued(tx, id)
    if (!row) return { ok: false, code: 'NOT_FOUND' } as const
    const motivos = mesaNoMotivos(input)
    if (row.kind === 'publicada') {
      await reviewPublished(tx, row, input.retirar ? 'retirar' : 'mirar', reviewerId, { motivos, nota: text(input.nota) })
      return { ok: true, id, name: row.name } as const
    }
    const at = new Date().toISOString()
    const rejection = { reason: motivos[0], reasons: motivos, note: text(input.nota), by: 'revisora', at }
    const catalogSource = { ...row.source, reviewOk: false, reviewedAt: at, rejection } as CatalogSourceInfo
    await tx.update(recipes).set({ catalogSource }).where(eq(recipes.id, id))
    await record({ adminId: reviewerId, action: 'catalog_draft.discard', targetType: 'recipe', targetId: id, payload: { name: row.name, batch: row.importBatch, by: 'mesa', reason: motivos[0], reasons: motivos, note: rejection.note } }, tx)
    return { ok: true, id, name: row.name } as const
  })
}

/** «Deshacer» right after her «No»: back in the queue. Only a no she gave. */
export async function undoMesaNo(id: string, reviewerId: string, db: Db = defaultDb): Promise<MesaActionResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: recipes.id, name: recipes.name, status: recipes.status, catalogSource: recipes.catalogSource, internalTags: recipes.internalTags })
      .from(recipes)
      .where(and(eq(recipes.id, id), isNull(recipes.authorId)))
      .for('update')
    if (row?.status === PUBLISHED) {
      // Her «Quitarla» (only hers: one retired by Cocina or Miguel has no MESA_RETIRED_TAG) or her «Hay que mirarla».
      const tags = row.internalTags ?? []
      const drop = tags.includes(MESA_RETIRED_TAG) ? [RETIRED_RECIPE_TAG, MESA_RETIRED_TAG] : tags.includes(MESA_FIX_TAG) ? [MESA_FIX_TAG] : null
      if (!drop) return { ok: false, code: 'NOT_FOUND' } as const
      await tx.update(recipes).set({ internalTags: withTags(tags, [], drop) }).where(eq(recipes.id, id))
      await record({ adminId: reviewerId, action: 'catalog_recipe.review_undo', targetType: 'recipe', targetId: id, payload: { name: row.name, by: 'mesa', undone: drop.includes(RETIRED_RECIPE_TAG) ? 'retirar' : 'mirar' } }, tx)
      return { ok: true, id, name: row.name } as const
    }
    if (row && row.status !== DRAFT) return { ok: false, code: 'NOT_FOUND' } as const
    const source = (row?.catalogSource ?? {}) as Partial<CatalogSourceInfo>
    if (!row || source.reviewOk !== false || source.rejection?.by !== 'revisora') return { ok: false, code: 'NOT_FOUND' } as const
    const { reviewOk: _ok, reviewedAt: _at, rejection, ...rest } = source
    await tx.update(recipes).set({ catalogSource: rest as CatalogSourceInfo }).where(eq(recipes.id, id))
    await record({ adminId: reviewerId, action: 'catalog_draft.restore', targetType: 'recipe', targetId: id, payload: { name: row.name, by: 'mesa', reason: rejection?.reason ?? null } }, tx)
    return { ok: true, id, name: row.name } as const
  })
}

/**
 * Pure: the columns a tags patch writes. A fit map also rewrites its list
 * (`meals` / `seasons`), which the public catalogue reads.
 */
export function tagColumns(patch: MesaTagsPatch): Record<string, unknown> {
  const set: Record<string, unknown> = {}
  if (patch.mealFit) {
    set.mealFit = patch.mealFit
    set.meals = Object.keys(patch.mealFit)
  }
  if (patch.seasonFit) {
    set.seasonFit = patch.seasonFit
    set.seasons = Object.keys(patch.seasonFit)
  }
  if (patch.frequency !== undefined) set.frequency = patch.frequency === 'normal' ? null : patch.frequency
  if (patch.difficulty !== undefined) set.difficulty = patch.difficulty
  if (patch.freezable !== undefined) set.freezable = patch.freezable
  return set
}

export type MesaTagsResult = { ok: true; recipe: MesaRecipe } | { ok: false; code: 'NOT_FOUND' }

/** Her touch on a label: only the classification of a recipe still in her queue (a draft, or a published one she is going over). */
export async function patchMesaTags(id: string, patch: MesaTagsPatch, reviewerId: string, db: Db = defaultDb): Promise<MesaTagsResult> {
  return db.transaction(async (tx) => {
    const row = await lockQueued(tx, id)
    if (!row) return { ok: false, code: 'NOT_FOUND' } as const
    const set = tagColumns(patch)
    await tx.update(recipes).set({ ...set, updatedAt: new Date() }).where(eq(recipes.id, id))
    await record({ adminId: reviewerId, action: 'catalog_draft.tags', targetType: 'recipe', targetId: id, payload: { name: row.name, by: 'mesa', kind: row.kind, after: patch } }, tx)
    const [fresh] = await tx.select(COLUMNS).from(recipes).where(eq(recipes.id, id))
    return { ok: true, recipe: mesaRecipeView(fresh as MesaRow) } as const
  })
}

/**
 * Her «Sí, vale»: Miguel's «Publicar» of /admin (`publishCatalogDraft`) — her
 * OK and the recipe out, or out once its photo is made. Only a draft still
 * in her queue: never one with an allergen doubt or an audit issue. On a
 * published recipe she is going over (D-1065), «Está bien»: it stays as it
 * is and never comes back to her.
 */
export async function approveFromMesa(
  id: string,
  reviewerId: string,
  db: Db = defaultDb,
  publish: (id: string, adminId: string) => Promise<DraftActionResult> = (i, a) => publishCatalogDraft(i, a, db),
): Promise<DraftActionResult> {
  const [row] = await db
    .select({ status: recipes.status, catalogSource: recipes.catalogSource, internalTags: recipes.internalTags })
    .from(recipes)
    .where(and(eq(recipes.id, id), isNull(recipes.authorId)))
  if (row?.status === PUBLISHED) {
    return db.transaction(async (tx) => {
      const locked = await lockQueued(tx, id)
      if (!locked || locked.kind !== 'publicada') return { ok: false, code: 'NOT_FOUND' } as const
      await reviewPublished(tx, locked, 'bien', reviewerId)
      return { ok: true, id, name: locked.name, batch: locked.importBatch ?? 'catalogo', waitingPhoto: false } as const
    })
  }
  if (!row || row.status !== DRAFT || !inMesaQueue(row.catalogSource, row.internalTags)) return { ok: false, code: 'NOT_FOUND' }
  return publish(id, reviewerId)
}
