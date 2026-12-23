/**
 * Smoke (real API + Postgres) for La mesa de la Yaya (D-1045, specs/mesa-yaya.md):
 *   - the real routes refuse a household JWT (403) and an anonymous call (401);
 *   - the queue holds only unjudged drafts without an allergen doubt or an
 *     audit issue, oldest first, with how many in all;
 *   - «No» keeps her reason on the draft and writes the audit row; «Deshacer»
 *     puts it back; neither touches a draft outside her queue;
 *   - a label change writes the fit map and its list, audited;
 *   - «Sí» never publishes a draft with an allergen doubt; it publishes one in
 *     her queue (audited as `catalog_draft.publish`).
 *   - D-1065: after the drafts, the published recipes, the most used first;
 *     «Está bien» and «Hay que mirarla» take one out of her queue (audited),
 *     «Quitarla» retires it (still opened by id: menus that have it keep it),
 *     «Deshacer» undoes only her own; one retired by Cocina stays retired.
 *
 *   API_URL=… DATABASE_URL=… SMOKE_USER_TOKEN=… SMOKE_USER_ID=… pnpm --filter @ona/api exec vitest run src/tests/mesa.smoke.ts
 */
import { afterAll, describe, expect, it } from 'vitest'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { API_URL, reachable, TOKEN, USER_ID } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { adminAuditLog, recipes, type CatalogSourceInfo } from '../db/schema.js'
import { approveFromMesa, loadMesaQueue, loadQueuedCard, patchMesaTags, rejectFromMesa, undoMesaNo } from '../services/mesa.js'
import { loadMesaFixes } from '../services/catalogReview.js'
import { MESA_FIX_TAG, MESA_OK_TAG, MESA_RETIRED_TAG, RETIRED_RECIPE_TAG } from '@ona/shared'

const tag = `mesa${Date.now().toString(36)}`
const created: string[] = []

/** A draft copy of a published catalogue recipe, with a photo. */
async function insertDraft(name: string, source: Partial<CatalogSourceInfo> = {}): Promise<string> {
  const [src] = await db.select().from(recipes).where(and(isNull(recipes.authorId), eq(recipes.status, 'published'))).orderBy(asc(recipes.name)).limit(1)
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = src
  const [row] = await db
    .insert(recipes)
    .values({
      ...rest,
      name,
      status: 'draft',
      importBatch: tag,
      imageUrl: '/images/recipes/prueba.jpg',
      createdAt: new Date(Date.now() - 10 * 365 * 24 * 3600 * 1000 + created.length * 1000),
      catalogSource: { origin: 'cocina', batch: tag, auditIssues: [], allergenDoubt: false, ...source },
    })
    .returning({ id: recipes.id })
  created.push(row.id)
  return row.id
}

/** A published copy of a catalogue recipe (D-1065), not gone over yet. */
async function insertPublished(name: string, internalTags: string[] = []): Promise<string> {
  const [src] = await db.select().from(recipes).where(and(isNull(recipes.authorId), eq(recipes.status, 'published'))).orderBy(asc(recipes.name)).limit(1)
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = src
  const [row] = await db.insert(recipes).values({ ...rest, name, status: 'published', internalTags, catalogSource: null }).returning({ id: recipes.id })
  created.push(row.id)
  return row.id
}

const sourceOf = async (id: string) => (await db.select().from(recipes).where(eq(recipes.id, id)))[0]
const auditFor = (id: string) => db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id))

afterAll(async () => {
  if (!reachable || !created.length) return
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, created))
  await db.delete(recipes).where(inArray(recipes.id, created))
})

describe.skipIf(!reachable)('La mesa de la Yaya against Postgres', () => {
  it('the routes are for the revisora (or an admin) only', async () => {
    expect((await fetch(`${API_URL}/mesa/recetas`)).status).toBe(401)
    expect((await fetch(`${API_URL}/mesa/recetas`, { headers: { Authorization: `Bearer ${TOKEN}` } })).status).toBe(403)
  })

  it('the queue, «No» with its reason, «Deshacer», a label change and «Sí»', async () => {
    const first = await insertDraft(`Guiso de la mesa ${tag}`)
    const doubt = await insertDraft(`Crema dudosa ${tag}`, { allergenDoubt: true })
    const held = await insertDraft(`Tosta retenida ${tag}`, { auditIssues: ['sin_pasos'] })
    const judged = await insertDraft(`Ensalada ya vista ${tag}`, { reviewOk: true })
    const second = await insertDraft(`Pisto de la mesa ${tag}`)

    const q = await loadMesaQueue(db, 500)
    const mine = q.recetas.filter((r) => created.includes(r.id)).map((r) => r.id)
    expect(mine).toEqual([first, second])
    expect(q.total).toBeGreaterThanOrEqual(2)
    expect(q.recetas.find((r) => r.id === first)).toMatchObject({ batch: tag, name: `Guiso de la mesa ${tag}` })

    // «No», with her reason; then «Deshacer».
    expect(await rejectFromMesa(first, { motivo: 'no_casera', nota: 'lleva nata' }, USER_ID)).toMatchObject({ ok: true })
    const after = await sourceOf(first)
    expect(after.status).toBe('draft')
    expect(after.catalogSource).toMatchObject({ reviewOk: false, rejection: { reason: 'no_casera', note: 'lleva nata', by: 'revisora' } })
    expect((await auditFor(first)).map((a) => a.action)).toContain('catalog_draft.discard')
    expect((await loadMesaQueue(db, 500)).recetas.map((r) => r.id)).not.toContain(first)
    expect(await undoMesaNo(first, USER_ID)).toMatchObject({ ok: true })
    const back = (await sourceOf(first)).catalogSource as Partial<CatalogSourceInfo>
    expect(back.reviewOk).toBeUndefined()
    expect(back.rejection).toBeUndefined()

    // Nothing outside her queue.
    expect(await rejectFromMesa(doubt, { motivo: 'complicada' }, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(await patchMesaTags(held, { difficulty: 'easy' }, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(await undoMesaNo(judged, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })

    // A label change.
    const t = await patchMesaTags(second, { mealFit: { dinner: 'perfect' }, frequency: 'weekends_only' }, USER_ID)
    expect(t).toMatchObject({ ok: true, recipe: { mealFit: { dinner: 'perfect' }, frequency: 'weekends_only' } })
    const s2 = await sourceOf(second)
    expect(s2.meals).toEqual(['dinner'])
    expect((await auditFor(second)).map((a) => a.action)).toContain('catalog_draft.tags')

    // «Sí»: never the allergen doubt; her queue's draft goes out.
    expect(await approveFromMesa(doubt, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect((await sourceOf(doubt)).status).toBe('draft')
    expect(await approveFromMesa(second, USER_ID)).toMatchObject({ ok: true })
    expect((await sourceOf(second)).status).toBe('published')
    expect((await auditFor(second)).map((a) => a.action)).toContain('catalog_draft.publish')
  })

  it('D-1065: the published recipes after the drafts; «Está bien», «Hay que mirarla», «Quitarla» and «Deshacer»', async () => {
    const draft = await insertDraft(`Borrador delante ${tag}`)
    const bien = await insertPublished(`Publicada bien ${tag}`)
    const mirar = await insertPublished(`Publicada mirar ${tag}`)
    const fuera = await insertPublished(`Publicada fuera ${tag}`)
    const deCocina = await insertPublished(`Retirada por Cocina ${tag}`, [RETIRED_RECIPE_TAG])

    // The most used first: with these three on top, they come right after every draft.
    const use = async () => new Map([[bien, 3e6], [mirar, 2e6], [fuera, 1e6]])
    const q = await loadMesaQueue(db, 5000, use)
    const ids = q.recetas.map((r) => r.id)
    const firstPublished = q.recetas.findIndex((r) => r.kind === 'publicada')
    expect(ids.indexOf(draft)).toBeLessThan(firstPublished)
    expect(ids.slice(firstPublished, firstPublished + 3)).toEqual([bien, mirar, fuera])
    expect(ids).not.toContain(deCocina)
    expect(q.repaso.total).toBeGreaterThanOrEqual(3)

    // «Está bien»: stays published, never comes back.
    expect(await approveFromMesa(bien, USER_ID)).toMatchObject({ ok: true })
    const ok = await sourceOf(bien)
    expect([ok.status, ok.internalTags]).toEqual(['published', expect.arrayContaining([MESA_OK_TAG])])
    expect(await approveFromMesa(bien, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })

    // «Hay que mirarla» goes to Cocina with her reason; «Deshacer» takes it back.
    expect(await rejectFromMesa(mirar, { motivo: 'le_falta', nota: 'sin sal' }, USER_ID)).toMatchObject({ ok: true })
    expect((await sourceOf(mirar)).internalTags).toContain(MESA_FIX_TAG)
    expect((await auditFor(mirar)).map((a) => a.payload)).toContainEqual(expect.objectContaining({ verdict: 'mirar', reason: 'le_falta', note: 'sin sal', by: 'mesa' }))
    // Listed for Miguel and Cocina in «Recetas pendientes», with her reason.
    expect((await loadMesaFixes(db)).find((f) => f.id === mirar)).toMatchObject({ name: `Publicada mirar ${tag}`, reason: 'le_falta', note: 'sin sal' })
    expect(await undoMesaNo(mirar, USER_ID)).toMatchObject({ ok: true })
    expect((await sourceOf(mirar)).internalTags).not.toContain(MESA_FIX_TAG)
    expect((await loadMesaFixes(db)).map((f) => f.id)).not.toContain(mirar)

    // «Quitarla»: retired (gone from the catalogue and new menus), still opened by id.
    expect(await rejectFromMesa(fuera, { motivo: 'repetida', retirar: true }, USER_ID)).toMatchObject({ ok: true })
    expect((await sourceOf(fuera)).internalTags).toEqual(expect.arrayContaining([RETIRED_RECIPE_TAG, MESA_RETIRED_TAG]))
    expect((await fetch(`${API_URL}/recipes/${fuera}`)).status).toBe(200)
    expect((await loadMesaQueue(db, 5000, use)).recetas.map((r) => r.id)).not.toContain(fuera)
    expect(await undoMesaNo(fuera, USER_ID)).toMatchObject({ ok: true })
    expect((await sourceOf(fuera)).internalTags).not.toContain(RETIRED_RECIPE_TAG)

    // One retired by Cocina or Miguel is not hers to undo.
    expect(await undoMesaNo(deCocina, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect((await sourceOf(deCocina)).internalTags).toContain(RETIRED_RECIPE_TAG)
    expect((await auditFor(bien)).map((a) => a.action)).toContain('catalog_recipe.review')
  })

  it('17-dic: «No» with several reasons, and «Revisarla» only while it waits for her', async () => {
    const draft = await insertDraft(`Borrador dos motivos ${tag}`)
    const pub = await insertPublished(`Publicada revisarla ${tag}`)

    // «Revisarla» from the catalogue: her card while it waits; gone once she answered.
    expect(await loadQueuedCard(pub, db)).toMatchObject({ id: pub, kind: 'publicada' })
    expect(await loadQueuedCard(draft, db)).toMatchObject({ id: draft, kind: 'nueva' })

    expect(await rejectFromMesa(draft, { motivos: ['repetida', 'complicada'], nota: 'otra de garbanzos' }, USER_ID)).toMatchObject({ ok: true })
    const src = (await sourceOf(draft)).catalogSource as CatalogSourceInfo
    expect(src.rejection).toMatchObject({ reason: 'complicada', reasons: ['complicada', 'repetida'], note: 'otra de garbanzos', by: 'revisora' })
    expect((await auditFor(draft)).map((a) => a.payload)).toContainEqual(expect.objectContaining({ reason: 'complicada', reasons: ['complicada', 'repetida'] }))
    expect(await loadQueuedCard(draft, db)).toBeNull()

    expect(await rejectFromMesa(pub, { motivos: ['complicada', 'no_gustaria'] }, USER_ID)).toMatchObject({ ok: true })
    expect((await loadMesaFixes(db)).find((f) => f.id === pub)).toMatchObject({ reason: 'complicada', reasons: ['complicada', 'no_gustaria'] })
    expect(await loadQueuedCard(pub, db)).toBeNull()
    // Someone's own recipe is never hers to review.
    expect(await loadQueuedCard('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', db)).toBeNull()
  })
})
