/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md) — the pure parts:
 *   - which catalogue drafts wait for her yes (never an allergen doubt, an
 *     audit issue or one already judged);
 *   - her card: the labels the kitchen uses, the catador when the batch
 *     brought it;
 *   - what a label change writes (a fit map rewrites its list too);
 *   - the bodies the routes accept;
 *   - the «revisora» role from REVIEWER_EMAILS, without admin powers.
 */
import { describe, expect, it, vi } from 'vitest'
import type { NextFunction, Response } from 'express'
import { mesaNoSchema, mesaTagsPatchSchema } from '@ona/shared'
import { inMesaQueue, mesaRecipeView, tagColumns, type MesaRow } from '../services/mesa.js'
import { roleForEmail } from '../services/adminEmails.js'
import { canOpenDrafts, isHiddenDraft } from '../services/recipeVisibility.js'
import { requireAdmin, requireReviewer, type AuthRequest } from '../middleware/auth.js'

describe('inMesaQueue · qué borradores esperan su sí', () => {
  const base = { origin: 'cocina' as const, batch: 't', auditIssues: [], allergenDoubt: false }

  it('a Cocina draft nobody judged', () => {
    expect(inMesaQueue(base)).toBe(true)
  })

  it('never one with an allergen doubt (Miguel’s)', () => {
    expect(inMesaQueue({ ...base, allergenDoubt: true })).toBe(false)
  })

  it('never one the audit holds', () => {
    expect(inMesaQueue({ ...base, auditIssues: ['sin_pasos'] })).toBe(false)
  })

  it('never one already judged, yes or no', () => {
    expect(inMesaQueue({ ...base, reviewOk: true })).toBe(false)
    expect(inMesaQueue({ ...base, reviewOk: false })).toBe(false)
  })
})

const row: MesaRow = {
  id: 'r1',
  name: 'Pollo con tomate',
  imageUrl: null,
  meals: ['lunch', 'dinner'],
  seasons: [],
  mealFit: { lunch: 'perfect', dinner: 'mid' },
  seasonFit: null,
  frequency: null,
  difficulty: 'easy',
  course: 'main',
  activeTime: 18,
  totalTime: 50,
  freezable: true,
  fridgeDays: 3,
  tags: ['guiso'],
  allergens: [],
  nutritionPerServing: { kcal: 409.6 },
  importBatch: 'cocina-14',
  catalogSource: { origin: 'cocina', batch: 'cocina-14', auditIssues: [], allergenDoubt: false, catador: { verdict: 'Sí', why: 'dorar, rehogar y 30 min tapado' } },
}

describe('mesaRecipeView · su tarjeta', () => {
  it('carries the labels the kitchen uses', () => {
    expect(mesaRecipeView(row)).toMatchObject({
      mealFit: { lunch: 'perfect', dinner: 'mid' },
      frequency: null,
      difficulty: 'easy',
      course: 'Principal',
      activeTime: 18,
      totalTime: 50,
      freezable: true,
      fridgeDays: 3,
      tags: ['guiso'],
      kcal: 410,
      batch: 'cocina-14',
      catador: { verdict: 'Sí', why: 'dorar, rehogar y 30 min tapado' },
    })
  })

  it('without a fit map, every listed meal or season counts as «perfect»', () => {
    const v = mesaRecipeView({ ...row, mealFit: null, seasons: ['autumn', 'winter'] })
    expect(v.mealFit).toEqual({ lunch: 'perfect', dinner: 'perfect' })
    expect(v.seasonFit).toEqual({ autumn: 'perfect', winter: 'perfect' })
  })

  it('no catador when the batch did not bring one', () => {
    expect(mesaRecipeView({ ...row, catalogSource: { origin: 'cocina', batch: 'x', auditIssues: [], allergenDoubt: false } }).catador).toBeNull()
  })
})

describe('tagColumns · lo que escribe un toque', () => {
  it('a fit map rewrites its list too', () => {
    expect(tagColumns({ mealFit: { lunch: 'perfect', dinner: 'mid' } })).toEqual({ mealFit: { lunch: 'perfect', dinner: 'mid' }, meals: ['lunch', 'dinner'] })
    expect(tagColumns({ seasonFit: { winter: 'perfect' } })).toEqual({ seasonFit: { winter: 'perfect' }, seasons: ['winter'] })
  })

  it('«normal» frequency is stored as null (the default weight)', () => {
    expect(tagColumns({ frequency: 'normal' })).toEqual({ frequency: null })
    expect(tagColumns({ frequency: 'weekends_only' })).toEqual({ frequency: 'weekends_only' })
  })

  it('only what was sent', () => {
    expect(tagColumns({ freezable: false })).toEqual({ freezable: false })
  })
})

describe('los cuerpos que aceptan las rutas', () => {
  it('«No» needs one of the six reasons', () => {
    expect(mesaNoSchema.safeParse({ motivo: 'no_casera' }).success).toBe(true)
    expect(mesaNoSchema.safeParse({ motivo: 'no_casera', nota: 'lleva nata' }).success).toBe(true)
    expect(mesaNoSchema.safeParse({}).success).toBe(false)
    expect(mesaNoSchema.safeParse({ motivo: 'otra cosa' }).success).toBe(false)
  })

  it('a label change needs at least one label, and no meal left at all is refused', () => {
    expect(mesaTagsPatchSchema.safeParse({}).success).toBe(false)
    expect(mesaTagsPatchSchema.safeParse({ mealFit: {} }).success).toBe(false)
    expect(mesaTagsPatchSchema.safeParse({ mealFit: { brunch: 'perfect' } }).success).toBe(false)
    expect(mesaTagsPatchSchema.safeParse({ difficulty: 'easy' }).success).toBe(true)
  })

  it('nothing outside the classification (no allergens, no name)', () => {
    expect(mesaTagsPatchSchema.safeParse({ allergens: [] }).success).toBe(false)
    expect(mesaTagsPatchSchema.safeParse({ difficulty: 'easy', name: 'x' }).success).toBe(false)
  })
})

describe('el papel de revisora', () => {
  const admins = ['miguel@mimoia.com']
  const reviewers = ['yaya@example.com']

  it('comes from REVIEWER_EMAILS, exact email only', () => {
    expect(roleForEmail('yaya@example.com', admins, reviewers)).toBe('reviewer')
    expect(roleForEmail('Yaya@example.com', admins, reviewers)).toBe('user')
  })

  it('an email in both lists is admin', () => {
    expect(roleForEmail('miguel@mimoia.com', admins, ['miguel@mimoia.com'])).toBe('admin')
  })

  it('opens catalogue drafts by id, like an admin; nobody else does', () => {
    expect(isHiddenDraft({ status: 'draft' }, canOpenDrafts('reviewer'))).toBe(false)
    expect(isHiddenDraft({ status: 'draft' }, canOpenDrafts('admin'))).toBe(false)
    expect(isHiddenDraft({ status: 'draft' }, canOpenDrafts('user'))).toBe(true)
    expect(isHiddenDraft({ status: 'draft' }, canOpenDrafts(undefined))).toBe(true)
  })

  function run(mw: typeof requireAdmin, role: string) {
    const next = vi.fn() as unknown as NextFunction
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response
    mw({ user: { id: 'u', role, suspendedAt: null } } as unknown as AuthRequest, res, next)
    return { next: next as unknown as ReturnType<typeof vi.fn>, res: res as unknown as { status: ReturnType<typeof vi.fn> } }
  }

  it('enters the mesa (and so does an admin); a household user does not', () => {
    expect(run(requireReviewer, 'reviewer').next).toHaveBeenCalled()
    expect(run(requireReviewer, 'admin').next).toHaveBeenCalled()
    const user = run(requireReviewer, 'user')
    expect(user.next).not.toHaveBeenCalled()
    expect(user.res.status).toHaveBeenCalledWith(403)
  })

  it('never enters /admin', () => {
    const r = run(requireAdmin, 'reviewer')
    expect(r.next).not.toHaveBeenCalled()
    expect(r.res.status).toHaveBeenCalledWith(403)
  })
})
