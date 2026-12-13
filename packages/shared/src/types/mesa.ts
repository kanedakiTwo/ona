/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): the catalogue drafts the
 * «revisora» says yes or no to from her iPad, with the labels the kitchen uses
 * to classify them.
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

export interface MesaRecipe {
  id: string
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
  /** How many drafts wait for her yes in all. */
  total: number
  recetas: MesaRecipe[]
}
