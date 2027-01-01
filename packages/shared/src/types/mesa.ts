/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): the catalogue drafts the
 * «revisora» says yes or no to from her iPad, with the labels the kitchen uses
 * to classify them — and, after them, the recipes already published, which
 * she goes over once (D-1065).
 */
import { z } from 'zod'
import { DIFFICULTIES, MEALS, SEASONS, UNITS, type Difficulty, type Meal, type Season } from '../constants/enums.js'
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
    /** One or more (17-dic: «muy complicada» and «ya hay otra igual» at once). */
    motivos: z.array(z.enum(MESA_NO_REASONS)).min(1).max(MESA_NO_REASONS.length).optional(),
    /** The single reason older screens send; `motivos` wins when both come. */
    motivo: z.enum(MESA_NO_REASONS).optional(),
    nota: z.string().trim().max(500).optional(),
    /** Only for a published recipe (D-1065): true = take it out of the catalogue for good; else Cocina fixes it. */
    retirar: z.boolean().optional(),
  })
  .strict()
  .refine((v) => !!v.motivo || !!v.motivos?.length, { message: 'motivos' })
export type MesaNoInput = z.infer<typeof mesaNoSchema>

/** Her reasons, in the order of the list, without repeats. */
export function mesaNoMotivos(input: Pick<MesaNoInput, 'motivo' | 'motivos'>): MesaNoReason[] {
  const said = new Set(input.motivos?.length ? input.motivos : input.motivo ? [input.motivo] : [])
  return MESA_NO_REASONS.filter((r) => said.has(r))
}

/** «es muy complicada y ya hay otra igual», for what she reads after saying no. */
export function mesaNoMotivosText(motivos: readonly string[]): string {
  const labels = motivos.map((m) => (m in MESA_NO_REASON_LABEL ? MESA_NO_REASON_LABEL[m as MesaNoReason] : m).toLowerCase())
  return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} y ${labels[labels.length - 1]}` : (labels[0] ?? '')
}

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

// ─── «Arreglar» (D-1065, phase 1 of D-1045) ─────────────────────

/**
 * One concrete change to a recipe, as Mimo proposes it from what she says
 * («menos sal», «son 40 minutos»). Rows are the recipe's ingredient row ids;
 * steps count from 0 in the recipe as it was when proposed. She accepts them
 * one by one; what she accepts is saved at once, the same way as Cocina's
 * fixes. A change that touches the allergens is held for Miguel.
 */
export const MESA_TIME_FIELDS = ['prepTime', 'cookTime', 'activeTime'] as const
export type MesaTimeField = (typeof MESA_TIME_FIELDS)[number]

const minutes = z.number().int().min(0).max(24 * 60)
const qty = z.number().positive().max(100_000)
const unitEnum = z.enum(UNITS)
const stepText = z.string().trim().min(3).max(1200)

export const mesaCambioSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('cantidad'), fila: z.string().uuid(), cantidad: qty, unidad: unitEnum }).strict(),
  z.object({ tipo: z.literal('quitar_ingrediente'), fila: z.string().uuid() }).strict(),
  z.object({ tipo: z.literal('anadir_ingrediente'), ingrediente: z.string().uuid(), nombre: z.string().trim().min(1).max(120), cantidad: qty, unidad: unitEnum }).strict(),
  z.object({ tipo: z.literal('paso'), paso: z.number().int().min(0).max(80), texto: stepText }).strict(),
  z.object({ tipo: z.literal('anadir_paso'), despues: z.number().int().min(-1).max(80), texto: stepText }).strict(),
  z.object({ tipo: z.literal('quitar_paso'), paso: z.number().int().min(0).max(80) }).strict(),
  z.object({ tipo: z.literal('tiempo'), campo: z.enum(MESA_TIME_FIELDS), minutos: minutes.nullable() }).strict(),
])
export type MesaCambio = z.infer<typeof mesaCambioSchema>

/** A proposed change with what she reads: «Sal», «10 g», «5 g». */
export interface MesaCambioVisto {
  cambio: MesaCambio
  /** What it touches: «Sal», «Paso 3», «Tiempo de horno». */
  que: string
  /** Null for something new. */
  antes: string | null
  /** Null for something taken out. */
  despues: string | null
}

export interface MesaPropuesta {
  cambios: MesaCambioVisto[]
  /** What can't be changed here (the photo, «no es casera»), in a sentence, or null. */
  nota: string | null
}

export const mesaArreglarSchema = z.object({ texto: z.string().trim().min(2, 'Dime qué le cambiarías.').max(1000) }).strict()
export type MesaArreglarInput = z.infer<typeof mesaArreglarSchema>

export const mesaGuardarArregloSchema = z
  .object({
    texto: z.string().trim().min(2).max(1000),
    cambios: z.array(mesaCambioSchema).min(1, 'Elige al menos un cambio.').max(20),
  })
  .strict()
export type MesaGuardarArregloInput = z.infer<typeof mesaGuardarArregloSchema>

export interface MesaArreglo {
  /** What was saved (the «que» of each change), already in the recipe. */
  guardados: string[]
  /** Held for Miguel because they change the allergens; the recipe leaves her queue until he sees them. */
  parados: string[]
  /** The card as it is now (null when nothing was saved). */
  recipe: MesaRecipe | null
}
