/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): the catalogue drafts the
 * «revisora» says yes or no to from her iPad, with the labels the kitchen uses
 * to classify them — and, after them, the recipes already published, which
 * she goes over once (D-1065).
 */
import { z } from 'zod'
import { DIFFICULTIES, MEALS, SEASONS, type Difficulty, type Meal, type Season } from '../constants/enums.js'
import { FREQUENCY_LEVELS, type RecipeFrequency } from './recipe.js'

/** Why she says no — what Cocina and the catador learn from. */
export const MESA_NO_REASONS = ['complicada', 'no_casera', 'mal_escrita', 'le_falta', 'no_gustaria', 'repetida'] as const
export type MesaNoReason = (typeof MESA_NO_REASONS)[number]

export const MESA_NO_REASON_LABEL: Record<MesaNoReason, string> = {
  complicada: 'Es muy complicada',
  no_casera: 'No es casera',
  mal_escrita: 'No me fío de cómo está escrita',
  le_falta: 'Le falta algo',
  no_gustaria: 'En casa no gustaría',
  repetida: 'Ya hay otra igual',
}

export const mesaNoSchema = z
  .object({
    motivo: z.enum(MESA_NO_REASONS),
    nota: z.string().trim().max(500).optional(),
    /** Only for a published recipe (D-1065): true = take it out of the catalogue for good; else Cocina fixes it. */
    retirar: z.boolean().optional(),
  })
  .strict()
export type MesaNoInput = z.infer<typeof mesaNoSchema>

const fit = z.enum(['mid', 'perfect'])

/** The classification she can change by touch. At least one field. */
export const mesaTagsPatchSchema = z
  .object({
    mealFit: z.record(z.enum(MEALS), fit).refine((m) => Object.keys(m).length > 0, 'Al menos una comida.').optional(),
    seasonFit: z.record(z.enum(SEASONS), fit).refine((m) => Object.keys(m).length > 0, 'Al menos una temporada.').optional(),
    frequency: z.enum(FREQUENCY_LEVELS).optional(),
    difficulty: z.enum(DIFFICULTIES).optional(),
    freezable: z.boolean().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Manda al menos una etiqueta.')
export type MesaTagsPatch = z.infer<typeof mesaTagsPatchSchema>

/**
 * D-1065: her verdict on a published recipe, kept as an internal tag (the
 * reason, the note and the date stay in `admin_audit_log`). «Está bien» and
 * «Hay que mirarla» take it out of her queue; Cocina's fix of the recipe
 * (`PATCH /admin/catalog-recipes/:id`) drops the second, so it comes back.
 * «Quitarla» adds `RETIRED_RECIPE_TAG` plus `MESA_RETIRED_TAG` (so only her
 * own retirement can be undone from the mesa).
 */
export const MESA_OK_TAG = 'mesa_bien'
export const MESA_FIX_TAG = 'mesa_mirar'
export const MESA_RETIRED_TAG = 'mesa_retirada'

/** A draft that waits for her yes, or a recipe already published that she goes over. */
export type MesaRecipeKind = 'nueva' | 'publicada'

export interface MesaRecipe {
  id: string
  kind: MesaRecipeKind
  name: string
  imageUrl: string | null
  mealFit: Partial<Record<Meal, 'mid' | 'perfect'>>
  seasonFit: Partial<Record<Season, 'mid' | 'perfect'>>
  /** Null = «normal». */
  frequency: RecipeFrequency | null
  difficulty: Difficulty
  /** «Entrante» / «Principal» / «Postre», or null. */
  course: string | null
  activeTime: number | null
  totalTime: number | null
  freezable: boolean | null
  fridgeDays: number | null
  tags: string[]
  allergens: string[]
  kcal: number | null
  credit: string | null
  batch: string
  /** The catador's opinion, when the batch brought it. */
  catador: { verdict: string; why: string | null } | null
}

export interface MesaQueue {
  /** How many wait for her in all: the drafts plus the published recipes she hasn't gone over. */
  total: number
  /** D-1065: of the published recipes (not retired), how many she has gone over. */
  repaso: { hechas: number; total: number }
  /** The drafts first, then the published ones, the most used in households' menus first. */
  recetas: MesaRecipe[]
}
