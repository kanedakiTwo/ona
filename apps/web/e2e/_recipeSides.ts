/**
 * PRO-1342 — a dish with a linked side, written straight into the test
 * database: the seed has no side and Cocina's import needs the AI. Both are
 * the test user's own recipes (copies of two seeded catalogue recipes,
 * ingredients included), so no other spec sees them in its catalogue or
 * menu. The side is tagged `acompañamiento` and the dish links it for its
 * servings. Invented names only.
 *
 * Uses the API workspace's `pg` and the DATABASE_URL the API runs on (as
 * `_catalogDrafts.ts`). Refuses any non-local database.
 */
import path from 'node:path'
import { createRequire } from 'node:module'
import { testDatabaseUrl } from './_catalogDrafts'

type PgClient = {
  connect(): Promise<void>
  end(): Promise<void>
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}

const requireFromApi = createRequire(path.join(__dirname, '..', '..', 'api', 'package.json'))

async function withClient<T>(fn: (c: PgClient) => Promise<T>): Promise<T> {
  const url = testDatabaseUrl()
  if (!url) throw new Error('DATABASE_URL is not set')
  const { Client } = requireFromApi('pg') as { Client: new (o: { connectionString: string }) => PgClient }
  const c = new Client({ connectionString: url })
  await c.connect()
  try {
    return await fn(c)
  } finally {
    await c.end()
  }
}

/** Columns copied as they are (the rest are set by the copy or left to their default). */
const SKIP = ['id', 'name', 'author_id', 'status', 'import_batch', 'catalog_source', 'featured_on', 'created_at', 'updated_at', 'tags', 'internal_tags', 'copied_from_recipe_id', 'base_bought', 'base_home_made_only']

async function columns(c: PgClient, table: string, skip: string[]): Promise<string> {
  const { rows } = await c.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
    [table],
  )
  return rows.map((r) => r.column_name).filter((n) => !skip.includes(n)).map((n) => `"${n}"`).join(', ')
}

export interface SeededDishWithSide {
  dishId: string
  dishName: string
  sideId: string
  sideName: string
}

export async function seedOwnDishWithSide(userId: string, uid: string): Promise<SeededDishWithSide> {
  return withClient(async (c) => {
    // Two catalogue recipes with no ingredient in common: what the side adds is its own.
    const { rows: src } = await c.query<{ dish: string; side: string }>(
      `SELECT a.id AS dish, b.id AS side FROM recipes a JOIN recipes b ON a.id <> b.id
        WHERE a.author_id IS NULL AND a.status = 'published' AND b.author_id IS NULL AND b.status = 'published'
          AND (SELECT count(*) FROM recipe_ingredients ri WHERE ri.recipe_id = a.id AND ri.optional = false) >= 2
          AND (SELECT count(*) FROM recipe_ingredients ri WHERE ri.recipe_id = b.id AND ri.optional = false AND ri.unit IN ('g', 'ml', 'ud')) >= 1
          AND NOT EXISTS (
            SELECT 1 FROM recipe_ingredients x JOIN recipe_ingredients y ON x.ingredient_id = y.ingredient_id
             WHERE x.recipe_id = a.id AND y.recipe_id = b.id)
        ORDER BY a.name, b.name LIMIT 1`,
    )
    if (!src[0]) throw new Error('The seed has no two catalogue recipes without ingredients in common')
    const recipeCols = await columns(c, 'recipes', SKIP)
    const ingCols = await columns(c, 'recipe_ingredients', ['id', 'recipe_id'])
    const copy = async (from: string, name: string, tags: string[]) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO recipes (name, author_id, status, tags, internal_tags, ${recipeCols})
         SELECT $1, $2, 'published', $3::text[], ARRAY[]::text[], ${recipeCols} FROM recipes WHERE id = $4 RETURNING id`,
        [name, userId, tags, from],
      )
      await c.query(`INSERT INTO recipe_ingredients (recipe_id, ${ingCols}) SELECT $1, ${ingCols} FROM recipe_ingredients WHERE recipe_id = $2`, [rows[0].id, from])
      return rows[0].id
    }
    const sideName = `Guarnición de prueba ${uid}`
    const dishName = `Plancha de prueba ${uid}`
    const sideId = await copy(src[0].side, sideName, ['acompañamiento'])
    const dishId = await copy(src[0].dish, dishName, [])
    await c.query(
      `INSERT INTO recipe_bases (recipe_id, base_recipe_id, servings_used) SELECT $1, $2, servings FROM recipes WHERE id = $1`,
      [dishId, sideId],
    )
    return { dishId, dishName, sideId, sideName }
  })
}

/** Remove what the spec created (the dish first: a side in use can't be deleted). */
export async function removeOwnDishWithSide(s: Pick<SeededDishWithSide, 'dishId' | 'sideId'>): Promise<void> {
  if (!testDatabaseUrl()) return
  await withClient(async (c) => {
    await c.query(`DELETE FROM recipes WHERE id = $1`, [s.dishId])
    await c.query(`DELETE FROM recipes WHERE id = $1`, [s.sideId])
  })
}
