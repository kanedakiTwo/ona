import type { NextFunction, Request, Response } from 'express'
import { and, gte, lte } from 'drizzle-orm'
import { parseRecipeRef, pickRecipeByRef, recipeIdRange } from '@ona/shared'
import { db } from '../db/connection.js'
import { recipes } from '../db/schema.js'

/** Shape of a recipe id (Postgres `uuid`). */
export const RECIPE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isRecipeId(value: unknown): value is string {
  return typeof value === 'string' && RECIPE_ID_RE.test(value)
}

/**
 * PRO-181: a link with an id that isn't one (cut, old, hand-typed) used to
 * reach the database, which rejected the `uuid` cast — a 500 recorded as an
 * app error. Now it's the same 404 as a recipe that doesn't exist, answered
 * before touching the database (nothing is logged).
 */
export function requireRecipeId(param: string = 'id') {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isRecipeId(req.params[param])) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    next()
  }
}

/**
 * `GET /recipes/:id` also takes the address with the dish's name
 * (`lentejas-estofadas-454474e2`, packages/shared/src/utils/recipePath.ts):
 * it finds the recipe by the id's first 8 characters and passes its full id
 * on in `req.params`. Any other shape is the same 404 as `requireRecipeId`,
 * without touching the database. Who may see the recipe is still decided by
 * the route, exactly as with the full id.
 */
export function resolveRecipeRef(param: string = 'id') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const raw = req.params[param]
    const ref = parseRecipeRef(typeof raw === 'string' ? raw : null)
    if (!ref) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    if ('id' in ref) {
      next()
      return
    }
    try {
      const [lo, hi] = recipeIdRange(ref.prefix)
      const rows = await db
        .select({ id: recipes.id, name: recipes.name })
        .from(recipes)
        .where(and(gte(recipes.id, lo), lte(recipes.id, hi)))
        .limit(20)
      const hit = pickRecipeByRef(rows, ref)
      if (!hit) {
        res.status(404).json({ error: 'Recipe not found' })
        return
      }
      req.params[param] = hit.id
      next()
    } catch (err) {
      next(err)
    }
  }
}
