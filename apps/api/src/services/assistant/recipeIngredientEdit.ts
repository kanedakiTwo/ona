/**
 * «Añade 300 g de pechuga al curry» (PRO-1415, hogares de prueba 2026-12-08/10).
 *
 * Before, Mimo could only write a quantity in the recipe's note
 * (`update_recipe_notes`) or tell the household to open the editor, and the
 * shopping list and the nutrition, which read only the ingredients, went on
 * counting the old ones («tu kilo está apuntado en la nota de la receta, pero
 * la lista sigue contando 200 g»).
 *
 * `change_recipe_ingredients` changes the ingredients themselves: a recipe
 * that isn't the user's (the catalogue's, another person's) is copied first
 * (the household's own copy, the one «Hacer mi versión» makes; an existing
 * copy is reused), the household's menus from this week on move to that copy,
 * and its nutrition per serving is recomputed. The list is built from the menu
 * on every `GET /shopping-list`, so it follows by itself. What it removes (an
 * ingredient, or the salt) comes out of the steps too, in the same turn
 * (PRO-1464: the «sin sal» lubina still said «Salpimentar la lubina»).
 *
 * Spec: ../../../../../specs/advisor.md (Recipe skills)
 */
import crypto from 'crypto'
import { and, asc, eq, gte, sql } from 'drizzle-orm'
import type { DayMenu, Unit } from '@ona/shared'
import { ingredients, menus, recipeIngredients, recipeSteps, recipes } from '../../db/schema.js'
import { ingredientMarksOf } from '../ingredientRoles.js'
import { coerceUnit, matchIngredients } from '../recipeExtractor.js'
import { recomputeRecipes } from '../nutrition/recomputeRecipes.js'
import { recomputeRecipeAllergens } from '../nutrition/recipeAllergenSync.js'
import { normalizeText } from '../dietaryRestrictions.js'
import { recipeNameContains } from '../recipeSearch.js'
import { visibleAuthorIds, visibleRecipeWhere } from '../recipeVisibility.js'
import { resolveScope, scopeWhere } from '../scopeResolver.js'
import { madridWeekStart } from '../madridTime.js'
import type { SkillContext, SkillDefinition, SkillResult } from './types.js'
import { stepNames, stepsWithout } from './recipeStepRewrite.js'

type Db = SkillContext['db']

/**
 * Copy a recipe (rows, ingredients, steps) into `userId`'s recipes and return
 * the new id. Same copy as `POST /recipes/:id/copy` («Hacer mi versión»):
 * step → ingredient refs remapped, `copied-from-catalog`, `copiedFromRecipeId`.
 */
export async function cloneRecipeForUser(db: Db, userId: string, sourceId: string): Promise<string> {
  const sourceIngredients = await db
    .select()
    .from(recipeIngredients)
    .where(eq(recipeIngredients.recipeId, sourceId))
    .orderBy(asc(recipeIngredients.displayOrder))

  const sourceSteps = await db
    .select()
    .from(recipeSteps)
    .where(eq(recipeSteps.recipeId, sourceId))

  const ingRowIdMap = new Map<string, string>()
  for (const ing of sourceIngredients) {
    ingRowIdMap.set(ing.id, crypto.randomUUID())
  }

  const [full] = await db.select().from(recipes).where(eq(recipes.id, sourceId)).limit(1)
  const baseInternalTags = (full.internalTags ?? []).filter(
    (t: string) => t !== 'compartida' && t !== 'auto-extracted' && t !== 'from-url',
  )
  baseInternalTags.push('copied-from-catalog')

  return db.transaction(async (tx: any) => {
    const [inserted] = await tx
      .insert(recipes)
      .values({
        name: full.name,
        authorId: userId,
        imageUrl: full.imageUrl,
        servings: full.servings,
        yieldText: full.yieldText,
        prepTime: full.prepTime,
        cookTime: full.cookTime,
        activeTime: full.activeTime,
        totalTime: full.totalTime,
        difficulty: full.difficulty ?? 'medium',
        meals: full.meals ?? [],
        seasons: full.seasons ?? [],
        equipment: full.equipment ?? [],
        allergens: full.allergens ?? [],
        notes: full.notes,
        tips: full.tips,
        substitutions: full.substitutions,
        storage: full.storage,
        moreTime: full.moreTime,
        nutritionPerServing: full.nutritionPerServing,
        tags: full.tags ?? [],
        dishTypes: full.dishTypes ?? null,
        internalTags: baseInternalTags,
        sourceUrl: full.sourceUrl,
        sourceType: 'manual',
        copiedFromRecipeId: full.id,
      })
      .returning({ id: recipes.id })

    if (sourceIngredients.length > 0) {
      await tx.insert(recipeIngredients).values(
        sourceIngredients.map((ing: any, i: number) => ({
          id: ingRowIdMap.get(ing.id)!,
          recipeId: inserted.id,
          ingredientId: ing.ingredientId,
          section: ing.section,
          quantity: ing.quantity,
          unit: ing.unit,
          optional: ing.optional,
          note: ing.note,
          displayOrder: ing.displayOrder ?? i,
          ...ingredientMarksOf(ing),
        })),
      )
    }

    if (sourceSteps.length > 0) {
      await tx.insert(recipeSteps).values(
        sourceSteps.map((s: any) => ({
          recipeId: inserted.id,
          index: s.index,
          text: s.text,
          durationMin: s.durationMin,
          temperature: s.temperature,
          technique: s.technique,
          ingredientRefs: (s.ingredientRefs ?? []).map(
            (oldId: string) => ingRowIdMap.get(oldId) ?? oldId,
          ),
        })),
      )
    }
    return inserted.id as string
  })
}

type StepRow = { text: string; durationMin?: number | null; temperature?: number | null; technique?: string | null; ingredientRefs?: string[] | null }

/**
 * The recipe's steps, all of them, in this order (PRO-1464): the old rows go,
 * these go in, numbered from where the recipe numbered them (0 or 1).
 */
export async function replaceRecipeSteps(db: Db, recipeId: string, steps: readonly StepRow[]): Promise<void> {
  await db.transaction(async (tx: any) => {
    const [first] = await tx
      .select({ index: recipeSteps.index })
      .from(recipeSteps)
      .where(eq(recipeSteps.recipeId, recipeId))
      .orderBy(asc(recipeSteps.index))
      .limit(1)
    const base = first?.index === 0 ? 0 : 1
    await tx.delete(recipeSteps).where(eq(recipeSteps.recipeId, recipeId))
    if (steps.length === 0) return
    await tx.insert(recipeSteps).values(
      steps.map((st, i) => ({
        recipeId,
        index: base + i,
        text: st.text,
        durationMin: st.durationMin ?? null,
        temperature: st.temperature ?? null,
        technique: st.technique ?? null,
        ingredientRefs: st.ingredientRefs ?? [],
      })),
    )
  })
}

/** «1 kg» → 1000 g, «0,5 l» → 500 ml; anything else to a recipe unit (g by default). */
export function recipeQuantity(quantity: number, unit: string | null | undefined, fallback: Unit = 'g'): { quantity: number; unit: Unit } {
  const u = (unit ?? '').trim().toLowerCase()
  if (!u) return { quantity, unit: fallback }
  if (u === 'kg' || u === 'kilo' || u === 'kilos') return { quantity: quantity * 1000, unit: 'g' }
  if (u === 'l' || u === 'litro' || u === 'litros') return { quantity: quantity * 1000, unit: 'ml' }
  if (u === 'gramos' || u === 'gr') return { quantity, unit: 'g' }
  return { quantity, unit: coerceUnit(u) }
}

/** Words of a name, without accents, case or a plural «s» («Patatas» → «patata»). */
function nameWords(s: string): string[] {
  return normalizeText(s)
    .split(/[^a-z0-9ñ]+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
}

const startsWith = (a: string[], b: string[]) => b.length > 0 && b.length <= a.length && b.every((w, i) => a[i] === w)

/**
 * The recipe line a household's words mean: the same name, or one name that
 * starts with the other («patatas» → «Patata»; «aceite» → «Aceite de oliva
 * virgen extra»). Never a word in the middle: «caldo de pollo» is not «Pollo».
 * Two candidates and no exact one → `ambiguous`.
 */
export function matchRecipeLine<T extends { name: string }>(lines: readonly T[], query: string): { line: T } | { ambiguous: T[] } | null {
  const q = nameWords(query)
  if (q.length === 0) return null
  const exact = lines.filter((l) => nameWords(l.name).join(' ') === q.join(' '))
  if (exact.length >= 1) return { line: exact[0] }
  const near = lines.filter((l) => {
    const w = nameWords(l.name)
    return startsWith(w, q) || startsWith(q, w)
  })
  if (near.length === 1) return { line: near[0] }
  if (near.length > 1) return { ambiguous: near }
  return null
}

/**
 * Move the household's menus from this week on from one recipe to another
 * (the copy it just made its own). Returns how many menus changed.
 */
export async function swapRecipeInMenus(db: Db, userId: string, fromId: string, toId: string, now = new Date()): Promise<number> {
  const rows = await db
    .select({ id: menus.id, days: menus.days })
    .from(menus)
    .where(
      and(
        scopeWhere(menus.userId, menus.householdId, await resolveScope(userId, db)),
        gte(menus.weekStart, madridWeekStart(now)),
        sql`${menus.days}::text LIKE ${`%${fromId}%`}`,
      ),
    )
  let changed = 0
  for (const row of rows) {
    let touched = false
    const days = ((row.days ?? []) as DayMenu[]).map((day) => {
      if (!day) return day
      const out: DayMenu = {}
      for (const [meal, slot] of Object.entries(day)) {
        out[meal] = slot && Array.isArray(slot.dishes)
          ? {
              ...slot,
              dishes: slot.dishes.map((d) => {
                if (d.kind !== 'recipe' || d.recipeId !== fromId) return d
                touched = true
                return { ...d, recipeId: toId }
              }),
            }
          : slot
      }
      return out
    })
    if (!touched) continue
    await db.update(menus).set({ days: days as any }).where(eq(menus.id, row.id))
    changed++
  }
  return changed
}

interface IngredientChange {
  ingredient?: string
  quantity?: number
  unit?: string
  remove?: boolean
}

interface Params {
  recipeId?: string
  recipeName?: string
  servings?: number
  changes?: IngredientChange[]
}

type Target = { id: string; name: string; authorId: string | null; servings: number }

/** Which recipe: the one of their menu (this week or next) before any other with that name; then theirs; then the catalogue's. */
async function findTarget(params: Params, ctx: SkillContext): Promise<Target | null> {
  const { db, userId } = ctx
  const where = visibleRecipeWhere(await visibleAuthorIds(userId, db))
  const cols = { id: recipes.id, name: recipes.name, authorId: recipes.authorId, servings: recipes.servings }
  if (params.recipeId) {
    const [row] = await db.select(cols).from(recipes).where(and(where, eq(recipes.id, params.recipeId))).limit(1)
    return row ?? null
  }
  if (!params.recipeName?.trim()) return null
  const candidates: Target[] = await db.select(cols).from(recipes).where(and(where, recipeNameContains(params.recipeName))).limit(20)
  if (candidates.length === 0) return null
  const menuRows = await db
    .select({ days: menus.days })
    .from(menus)
    .where(and(scopeWhere(menus.userId, menus.householdId, await resolveScope(userId, db)), gte(menus.weekStart, madridWeekStart(new Date()))))
  const onMenu = new Set<string>()
  for (const m of menuRows) {
    for (const day of (m.days ?? []) as DayMenu[]) {
      for (const slot of Object.values(day ?? {})) {
        for (const d of slot?.dishes ?? []) if (d.kind === 'recipe') onMenu.add(d.recipeId)
      }
    }
  }
  const exactName = (c: Target) => normalizeText(c.name) === normalizeText(params.recipeName!)
  const ranked = [...candidates].sort((a, b) => score(b) - score(a))
  function score(c: Target): number {
    return (onMenu.has(c.id) ? 4 : 0) + (c.authorId === userId ? 2 : 0) + (exactName(c) ? 1 : 0)
  }
  return ranked[0]
}

export const changeRecipeIngredients: SkillDefinition = {
  name: 'change_recipe_ingredients',
  description:
    'Cambia los ingredientes de una receta: la cantidad de uno, añadir uno nuevo, quitar uno, o cambiar uno por otro (quitar + añadir). Lo que quita (también la sal: "sin sal" es quitar "sal") sale a la vez de los pasos que lo nombran, y te dice cómo quedan; lo que añade no entra solo en los pasos: si hace falta decir cuándo se echa, reescribe los pasos con edit_recipe (steps) sobre la receta que te devuelve. Úsala siempre que la casa pida cambiar cuánto lleva una receta o añadirle algo ("en casa el puré lo hacemos con 1 kg de patata", "añade 300 g de pechuga al curry", "el revuelto para 1 con 2 huevos y 2 alcachofas", "caldo sin sal en vez del vino"); nunca lo apuntes solo en la nota. Si la receta es del catálogo de Mimoia o de otra persona, hace la copia del hogar, cambia esa copia y pasa el menú a usarla; la lista de la compra y la nutrición cuentan lo nuevo. Las cantidades son para las raciones de la receta (o para `servings` si lo das).',
  parameters: {
    type: 'object',
    properties: {
      recipeId: { type: 'string', description: 'UUID de la receta, si lo conoces.' },
      recipeName: { type: 'string', description: 'Nombre (o parte) de la receta. Se prefiere la del menú del hogar.' },
      servings: {
        type: 'number',
        description: 'Solo si cambian las raciones ("para 1"): las nuevas. Los ingredientes que no nombras se escalan solos a esas raciones.',
      },
      changes: {
        type: 'array',
        description: 'Un elemento por ingrediente.',
        items: {
          type: 'object',
          properties: {
            ingredient: { type: 'string', description: 'Nombre del ingrediente ("patata", "pechuga de pollo").' },
            quantity: { type: 'number', description: 'Cantidad nueva (total en la receta, no lo que se suma).' },
            unit: { type: 'string', description: 'g, kg, ml, l, u, cda, cdita. Si no la das, la de la receta (g si es nuevo).' },
            remove: { type: 'boolean', description: 'true para quitar el ingrediente de la receta.' },
          },
          required: ['ingredient'],
        },
      },
    },
    required: ['changes'],
  },
  async handler(params: Params, ctx: SkillContext): Promise<SkillResult> {
    const { db, userId } = ctx
    const changes = (Array.isArray(params.changes) ? params.changes : []).filter((c) => typeof c?.ingredient === 'string' && c.ingredient.trim())
    const servings = typeof params.servings === 'number' && params.servings > 0 ? Math.round(params.servings * 2) / 2 : null
    if (changes.length === 0 && !servings) {
      return { data: null, summary: 'Dime qué ingrediente cambio y cuánto; no he cambiado nada.', uiHint: 'text' }
    }

    const target = await findTarget(params, ctx)
    if (!target) {
      return {
        data: null,
        summary: params.recipeName
          ? `No he encontrado ninguna receta que se llame "${params.recipeName}"; no he cambiado nada.`
          : 'Necesito el nombre o el id de la receta; no he cambiado nada.',
        uiHint: 'text',
      }
    }

    // The household's own copy: theirs already, an earlier copy, or a new one.
    let recipeId = target.id
    let copied = false
    if (target.authorId !== userId) {
      const [earlier] = await db
        .select({ id: recipes.id })
        .from(recipes)
        .where(and(eq(recipes.authorId, userId), eq(recipes.copiedFromRecipeId, target.id)))
        .orderBy(asc(recipes.createdAt))
        .limit(1)
      recipeId = earlier?.id ?? (await cloneRecipeForUser(db, userId, target.id))
      copied = !earlier
    }

    const steps: Array<StepRow & { text: string }> = await db
      .select({
        text: recipeSteps.text,
        durationMin: recipeSteps.durationMin,
        temperature: recipeSteps.temperature,
        technique: recipeSteps.technique,
        ingredientRefs: recipeSteps.ingredientRefs,
      })
      .from(recipeSteps)
      .where(eq(recipeSteps.recipeId, recipeId))
      .orderBy(asc(recipeSteps.index))

    const lines: Array<{ id: string; ingredientId: string; name: string; quantity: number; unit: string; displayOrder: number }> = await db
      .select({
        id: recipeIngredients.id,
        ingredientId: recipeIngredients.ingredientId,
        name: ingredients.name,
        quantity: recipeIngredients.quantity,
        unit: recipeIngredients.unit,
        displayOrder: recipeIngredients.displayOrder,
      })
      .from(recipeIngredients)
      .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
      .where(eq(recipeIngredients.recipeId, recipeId))
      .orderBy(asc(recipeIngredients.displayOrder))

    const done: string[] = []
    const notDone: string[] = []
    const touched = new Set<string>()
    const added: string[] = []
    const removedNames: string[] = []
    const removedLines = new Set<string>()
    let order = lines.reduce((m, l) => Math.max(m, l.displayOrder), -1)

    for (const c of changes) {
      const name = c.ingredient!.trim()
      const hit = matchRecipeLine(lines, name)
      if (hit && 'ambiguous' in hit) {
        notDone.push(`"${name}" (puede ser ${hit.ambiguous.map((l) => l.name).join(' o ')}; dime cuál)`)
        continue
      }
      const line = hit?.line
      if (c.remove) {
        if (!line) {
          // Not a line but in the steps («salar», «salpimentar»): out of the steps.
          if (steps.some((st) => stepNames(st.text, name))) {
            removedNames.push(name)
            done.push(`quitado ${name} de los pasos`)
          } else {
            notDone.push(`"${name}" (no está en la receta)`)
          }
          continue
        }
        await db.delete(recipeIngredients).where(eq(recipeIngredients.id, line.id))
        touched.add(line.id)
        removedNames.push(line.name)
        removedLines.add(line.id)
        lines.splice(lines.indexOf(line), 1)
        done.push(`quitado ${line.name}`)
        continue
      }
      if (!(typeof c.quantity === 'number' && c.quantity > 0)) {
        notDone.push(`"${name}" (falta la cantidad)`)
        continue
      }
      if (line) {
        const q = recipeQuantity(c.quantity, c.unit, line.unit as Unit)
        await db
          .update(recipeIngredients)
          .set({ quantity: q.quantity, unit: q.unit, displayQuantity: null, displayUnit: null })
          .where(eq(recipeIngredients.id, line.id))
        touched.add(line.id)
        done.push(`${line.name}: ${fmt(q.quantity, q.unit)} (antes ${fmt(line.quantity, line.unit)})`)
        continue
      }
      const q = recipeQuantity(c.quantity, c.unit)
      const { matched } = await matchIngredients([{ name, quantity: q.quantity, unit: q.unit }], { recipeName: target.name })
      const m = matched[0]
      if (!m?.matched || !m.ingredientId) {
        notDone.push(`"${name}" (no lo encuentro entre los ingredientes de Mimoia)`)
        continue
      }
      const [row] = await db
        .insert(recipeIngredients)
        .values({ recipeId, ingredientId: m.ingredientId, quantity: m.quantity, unit: m.unit, displayOrder: ++order })
        .returning({ id: recipeIngredients.id })
      touched.add(row.id)
      added.push(m.ingredientId)
      lines.push({ id: row.id, ingredientId: m.ingredientId, name: m.ingredientName ?? name, quantity: m.quantity, unit: m.unit, displayOrder: order })
      done.push(`añadido ${m.ingredientName ?? name}: ${fmt(m.quantity, m.unit)}`)
    }

    // New servings: what they didn't name follows the recipe to them.
    if (servings && servings !== target.servings) {
      const factor = servings / (target.servings > 0 ? target.servings : servings)
      for (const l of lines) {
        if (touched.has(l.id) || l.unit === 'pizca' || l.unit === 'al_gusto') continue
        await db
          .update(recipeIngredients)
          .set({ quantity: Math.round(l.quantity * factor * 100) / 100, displayQuantity: null, displayUnit: null })
          .where(eq(recipeIngredients.id, l.id))
      }
      done.push(`raciones: ${fmtNum(servings)} (antes ${fmtNum(target.servings)}; lo demás escalado)`)
    }

    // What came out of the ingredients comes out of the steps that name it.
    let stepChanges: string[] = []
    if (removedNames.length > 0 && steps.length > 0) {
      const rewrite = stepsWithout(steps, removedNames, lines.map((l) => l.name))
      stepChanges = rewrite.changes
      if (stepChanges.length > 0 || removedLines.size > 0) {
        await replaceRecipeSteps(
          db,
          recipeId,
          rewrite.steps.map((st) => ({ ...st, ingredientRefs: (st.ingredientRefs ?? []).filter((id) => !removedLines.has(id)) })),
        )
      }
    }

    if (done.length === 0) {
      return {
        data: { recipeId, copied },
        summary: `No he cambiado nada en "${target.name}": ${notDone.join('; ')}.${copied ? ' (Ya tienen su copia de la receta.)' : ''}`,
        uiHint: 'text',
      }
    }

    await db
      .update(recipes)
      .set({ ...(servings ? { servings } : {}), updatedAt: new Date() })
      .where(eq(recipes.id, recipeId))
    for (const id of added) await recomputeRecipeAllergens(db, id)
    const [nutrition] = await recomputeRecipes(db, [recipeId])
    const menusMoved = recipeId !== target.id ? await swapRecipeInMenus(db, userId, target.id, recipeId) : 0
    // Same as an edit on the web: its menus against the household's allergies and diet.
    // (Loaded here: menuRecipeRecheck reaches skills.ts, which imports this file.)
    const { recheckMenusForRecipe } = await import('../menuRecipeRecheck.js')
    recheckMenusForRecipe(recipeId)

    const where = target.authorId === userId
      ? `su receta "${target.name}"`
      : `la copia del hogar de "${target.name}"${copied ? ' (recién hecha; la original del catálogo no cambia)' : ''}`
    const menuLine = menusMoved > 0 ? ' El menú ya usa esta versión.' : ''
    const kcal = nutrition ? ` Nutrición recalculada: ${Math.round(nutrition.kcalAfter)} kcal por ración.` : ''
    const missing = notDone.length ? ` Sin cambiar: ${notDone.join('; ')}.` : ''
    const stepsLine = stepChanges.length
      ? ` Pasos reescritos: ${stepChanges.join('; ')}. Si alguno ha quedado raro, reescríbelos con edit_recipe (steps).`
      : ''
    const addedLine = added.length && steps.length
      ? ` Los pasos no dicen cuándo se echa lo añadido: si hace falta, reescríbelos con edit_recipe (recipeId ${recipeId}, steps).`
      : ''
    return {
      data: { recipeId, recipeName: target.name, copied, menusMoved, changed: done, steps: stepChanges },
      summary: `Hecho en los ingredientes de ${where}: ${done.join('; ')}.${menuLine} La lista de la compra y la nutrición ya cuentan lo nuevo.${kcal}${stepsLine}${addedLine}${missing}`,
      uiHint: 'recipe',
    }
  },
}

function fmtNum(n: number): string {
  return String(Math.round(n * 100) / 100).replace('.', ',')
}

function fmt(q: number, unit: string): string {
  if (unit === 'u') return `${fmtNum(q)} u`
  if (unit === 'al_gusto') return 'al gusto'
  return `${fmtNum(q)} ${unit}`
}
