/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): the catalogue drafts the
 * «revisora» says yes or no to from her iPad. Her yes is Miguel's «Publicar»
 * of /admin (`publishCatalogDraft`); her no is «Descartar» plus her reason.
 *
 * What never reaches her: a draft with an allergen doubt or an audit issue
 * (Miguel's, from «Recetas pendientes»), and one already judged.
 *
 * Every change runs in one transaction with its `admin_audit_log` row.
 */
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { COURSE_LABELS, type Course, type MesaNoInput, type MesaQueue, type MesaRecipe, type MesaTagsPatch } from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { recipes, type CatalogSourceInfo } from '../db/schema.js'
import { record } from './auditLog.js'
import { catalogSourceCredit } from './catalogImport.js'
import { publishCatalogDraft, type DraftActionResult } from './catalogReview.js'
import { DRAFT } from './recipeVisibility.js'

type Db = typeof defaultDb

/** At most this many per sitting (D-1045: «de 10 en 10»). */
export const MESA_PAGE = 10

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/**
 * Pure: does this catalogue draft wait for her yes? Not judged yet, no
 * allergen doubt, no audit issue.
 */
export function inMesaQueue(source: Partial<CatalogSourceInfo> | null | undefined): boolean {
  const s = source ?? {}
  if (typeof s.reviewOk === 'boolean') return false
  if (s.allergenDoubt) return false
  return !(Array.isArray(s.auditIssues) && s.auditIssues.length > 0)
}

/** SQL twin of `inMesaQueue` (catalogue drafts only). */
function queueWhere() {
  return and(
    isNull(recipes.authorId),
    eq(recipes.status, DRAFT),
    sql`NOT (coalesce(${recipes.catalogSource}, '{}'::jsonb) ? 'reviewOk')`,
    sql`coalesce((${recipes.catalogSource}->>'allergenDoubt')::boolean, false) = false`,
    sql`jsonb_array_length(coalesce(${recipes.catalogSource}->'auditIssues', '[]'::jsonb)) = 0`,
  )
}

export interface MesaRow {
  id: string
  name: string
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

/** The next drafts that wait for her yes, the oldest first, and how many in all. */
export async function loadMesaQueue(db: Db = defaultDb, limit = MESA_PAGE): Promise<MesaQueue> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(recipes).where(queueWhere())
  const rows = await db
    .select(COLUMNS)
    .from(recipes)
    .where(queueWhere())
    .orderBy(asc(recipes.createdAt), asc(recipes.id))
    .limit(limit)
  return { total: Number(n), recetas: rows.map((r) => mesaRecipeView(r as MesaRow)) }
}

export type MesaActionResult = { ok: true; id: string; name: string } | { ok: false; code: 'NOT_FOUND' }

/** A draft still in her queue, locked for the change. */
async function lockQueued(tx: Parameters<Parameters<Db['transaction']>[0]>[0], id: string) {
  const [row] = await tx
    .select({ id: recipes.id, name: recipes.name, importBatch: recipes.importBatch, catalogSource: recipes.catalogSource })
    .from(recipes)
    .where(and(eq(recipes.id, id), isNull(recipes.authorId), eq(recipes.status, DRAFT)))
    .for('update')
  if (!row || !inMesaQueue(row.catalogSource)) return null
  return { ...row, source: (row.catalogSource ?? {}) as Partial<CatalogSourceInfo> }
}

/** Her «No»: the draft never goes out, and her reason stays on it. */
export async function rejectFromMesa(id: string, input: MesaNoInput, reviewerId: string, db: Db = defaultDb): Promise<MesaActionResult> {
  return db.transaction(async (tx) => {
    const row = await lockQueued(tx, id)
    if (!row) return { ok: false, code: 'NOT_FOUND' } as const
    const at = new Date().toISOString()
    const rejection = { reason: input.motivo, note: text(input.nota), by: 'revisora', at }
    const catalogSource = { ...row.source, reviewOk: false, reviewedAt: at, rejection } as CatalogSourceInfo
    await tx.update(recipes).set({ catalogSource }).where(eq(recipes.id, id))
    await record({ adminId: reviewerId, action: 'catalog_draft.discard', targetType: 'recipe', targetId: id, payload: { name: row.name, batch: row.importBatch, by: 'mesa', reason: input.motivo, note: rejection.note } }, tx)
    return { ok: true, id, name: row.name } as const
  })
}

/** «Deshacer» right after her «No»: back in the queue. Only a no she gave. */
export async function undoMesaNo(id: string, reviewerId: string, db: Db = defaultDb): Promise<MesaActionResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: recipes.id, name: recipes.name, catalogSource: recipes.catalogSource })
      .from(recipes)
      .where(and(eq(recipes.id, id), isNull(recipes.authorId), eq(recipes.status, DRAFT)))
      .for('update')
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

/** Her touch on a label: only the classification of a draft still in her queue. */
export async function patchMesaTags(id: string, patch: MesaTagsPatch, reviewerId: string, db: Db = defaultDb): Promise<MesaTagsResult> {
  return db.transaction(async (tx) => {
    const row = await lockQueued(tx, id)
    if (!row) return { ok: false, code: 'NOT_FOUND' } as const
    const set = tagColumns(patch)
    await tx.update(recipes).set({ ...set, updatedAt: new Date() }).where(eq(recipes.id, id))
    await record({ adminId: reviewerId, action: 'catalog_draft.tags', targetType: 'recipe', targetId: id, payload: { name: row.name, by: 'mesa', after: patch } }, tx)
    const [fresh] = await tx.select(COLUMNS).from(recipes).where(eq(recipes.id, id))
    return { ok: true, recipe: mesaRecipeView(fresh as MesaRow) } as const
  })
}

/**
 * Her «Sí, vale»: Miguel's «Publicar» of /admin (`publishCatalogDraft`) — her
 * OK and the recipe out, or out once its photo is made. Only a draft still
 * in her queue: never one with an allergen doubt or an audit issue.
 */
export async function approveFromMesa(
  id: string,
  reviewerId: string,
  db: Db = defaultDb,
  publish: (id: string, adminId: string) => Promise<DraftActionResult> = (i, a) => publishCatalogDraft(i, a, db),
): Promise<DraftActionResult> {
  const [row] = await db
    .select({ catalogSource: recipes.catalogSource })
    .from(recipes)
    .where(and(eq(recipes.id, id), isNull(recipes.authorId), eq(recipes.status, DRAFT)))
  if (!row || !inMesaQueue(row.catalogSource)) return { ok: false, code: 'NOT_FOUND' }
  return publish(id, reviewerId)
}
