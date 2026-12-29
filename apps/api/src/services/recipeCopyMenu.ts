/**
 * «Hacer mi versión» desde la web (PRO-1571, hogares de prueba 2026-12-29).
 *
 * Carmen copió la tortilla del miércoles para quitarle la sal y la guardó,
 * pero el menú seguía abriendo la original, con sal. Cuando Mimo copia una
 * receta para cambiarla, los menús de la casa desde esta semana pasan a la
 * copia (`swapRecipeInMenus`); la web no lo hacía.
 *
 * `originalOnMenu` dice en qué comidas de los menús del hogar, desde esta
 * semana, está la receta de la que salió la copia (la ficha de la copia
 * pregunta entonces «¿La pongo en tu menú del miércoles?»), y
 * `moveMenusToCopy` hace el cambio, el mismo que hace Mimo.
 *
 * Spec: ../../../../specs/recipes.md («Hacer mi versión»)
 */
import { and, asc, eq, gte, sql } from 'drizzle-orm'
import type { DayMenu } from '@ona/shared'
import { menus, recipes } from '../db/schema.js'
import { resolveScope, scopeWhere } from './scopeResolver.js'
import { madridWeekStart } from './madridTime.js'
import { swapRecipeInMenus } from './assistant/recipeIngredientEdit.js'
import type { SkillContext } from './assistant/types.js'

type Db = SkillContext['db']

export interface MenuSlotRef {
  weekStart: string
  /** 0 = lunes. */
  day: number
  meal: string
}

export interface OriginalOnMenu {
  originalId: string
  originalName: string
  /** Las comidas, desde esta semana, que aún tienen la original; en orden. */
  slots: MenuSlotRef[]
}

/** La copia del usuario y su original, o null si no es una copia suya. */
async function copyAndOriginal(db: Db, userId: string, copyId: string) {
  const [copy] = await db
    .select({ id: recipes.id, authorId: recipes.authorId, copiedFromRecipeId: recipes.copiedFromRecipeId })
    .from(recipes)
    .where(eq(recipes.id, copyId))
    .limit(1)
  if (!copy || copy.authorId !== userId || !copy.copiedFromRecipeId) return null
  const [original] = await db
    .select({ id: recipes.id, name: recipes.name })
    .from(recipes)
    .where(eq(recipes.id, copy.copiedFromRecipeId))
    .limit(1)
  return original ? { copyId: copy.id, original } : null
}

/**
 * Dónde está la original de `copyId` en los menús del hogar desde esta semana.
 * null si `copyId` no es una copia del usuario; `slots` vacío si no está.
 */
export async function originalOnMenu(db: Db, userId: string, copyId: string, now = new Date()): Promise<OriginalOnMenu | null> {
  const found = await copyAndOriginal(db, userId, copyId)
  if (!found) return null
  const { original } = found
  const rows: Array<{ weekStart: string; days: unknown }> = await db
    .select({ weekStart: menus.weekStart, days: menus.days })
    .from(menus)
    .where(
      and(
        scopeWhere(menus.userId, menus.householdId, await resolveScope(userId, db)),
        gte(menus.weekStart, madridWeekStart(now)),
        sql`${menus.days}::text LIKE ${`%${original.id}%`}`,
      ),
    )
    .orderBy(asc(menus.weekStart))
  const slots: MenuSlotRef[] = []
  for (const row of rows) {
    ;((row.days ?? []) as DayMenu[]).forEach((day, i) => {
      for (const [meal, slot] of Object.entries(day ?? {})) {
        if ((slot?.dishes ?? []).some((d) => d.kind === 'recipe' && d.recipeId === original.id)) {
          slots.push({ weekStart: String(row.weekStart), day: i, meal })
        }
      }
    })
  }
  return { originalId: original.id, originalName: original.name, slots }
}

/**
 * Pasa los menús del hogar desde esta semana de la original a la copia, como
 * Mimo. Devuelve las comidas que cambiaron, o null si no es una copia suya.
 */
export async function moveMenusToCopy(db: Db, userId: string, copyId: string, now = new Date()): Promise<MenuSlotRef[] | null> {
  const before = await originalOnMenu(db, userId, copyId, now)
  if (!before) return null
  if (before.slots.length > 0) await swapRecipeInMenus(db, userId, before.originalId, copyId, now)
  return before.slots
}
