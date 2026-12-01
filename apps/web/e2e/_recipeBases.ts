/**
 * PRO-1341 — a dish with a base, written straight into the test database:
 * the seed has no base and Cocina's import needs the AI. Both are the test
 * user's own recipes (copies of two seeded catalogue recipes, ingredients
 * included), so no other spec sees them in its catalogue or menu. The base
 * has «Si no la haces» (a catalogue product neither recipe uses) and the
 * dish starts it in «la hago». Invented names only.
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

const SKIP = [
  'id', 'name', 'author_id', 'status', 'import_batch', 'catalog_source', 'featured_on', 'created_at', 'updated_at',
  'tags', 'internal_tags', 'base_bought', 'base_home_made_only', 'copied_from_recipe_id',
]

async function columns(c: PgClient, table: string, skip: string[]): Promise<string> {
  const { rows } = await c.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
    [table],
  )
  return rows.map((r) => r.column_name).filter((n) => !skip.includes(n)).map((n) => `"${n}"`).join(', ')
}

export interface SeededDishWithBase {
  dishId: string
  dishName: string
  baseId: string
  baseName: string
  /** The product of «Si no la haces», as the list names it (lowercase). */
  productName: string
}

export async function seedOwnDishWithBase(userId: string, uid: string): Promise<SeededDishWithBase> {
  return withClient(async (c) => {
    const { rows: src } = await c.query<{ id: string }>(
      `SELECT r.id FROM recipes r WHERE r.author_id IS NULL AND r.status = 'published'
         AND (SELECT count(*) FROM recipe_ingredients ri WHERE ri.recipe_id = r.id AND ri.optional = false) >= 2
       ORDER BY r.name LIMIT 2`,
    )
    if (src.length < 2) throw new Error('The seed has no two published catalogue recipes to copy')
    const { rows: product } = await c.query<{ id: string; name: string }>(
      `SELECT i.id, i.name FROM ingredients i
        WHERE NOT EXISTS (SELECT 1 FROM recipe_ingredients ri WHERE ri.ingredient_id = i.id AND ri.recipe_id = ANY($1::uuid[]))
          AND i.name !~* '(agua|sal\\M)'
        ORDER BY i.name LIMIT 1`,
      [src.map((s) => s.id)],
    )
    if (!product[0]) throw new Error('The seed has no ingredient for «Si no la haces»')
    const recipeCols = await columns(c, 'recipes', SKIP)
    const ingCols = await columns(c, 'recipe_ingredients', ['id', 'recipe_id'])
    const copy = async (from: string, name: string, internalTags: string[], bought: unknown) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO recipes (name, author_id, status, tags, internal_tags, base_bought, ${recipeCols})
         SELECT $1, $2, 'published', ARRAY[]::text[], $3::text[], $4::jsonb, ${recipeCols} FROM recipes WHERE id = $5 RETURNING id`,
        [name, userId, internalTags, bought == null ? null : JSON.stringify(bought), from],
      )
      await c.query(`INSERT INTO recipe_ingredients (recipe_id, ${ingCols}) SELECT $1, ${ingCols} FROM recipe_ingredients WHERE recipe_id = $2`, [rows[0].id, from])
      return rows[0].id
    }
    const baseName = `Salsa de prueba ${uid}`
    const dishName = `Guiso de prueba ${uid}`
    const baseId = await copy(src[1].id, baseName, ['base'], { ingredientId: product[0].id, label: 'tomate primero, sin azúcar añadido', unit: 'g' })
    const dishId = await copy(src[0].id, dishName, [], null)
    await c.query(`INSERT INTO recipe_bases (recipe_id, base_recipe_id, servings_used, starts_with) VALUES ($1, $2, 4, 'make')`, [dishId, baseId])
    return { dishId, dishName, baseId, baseName, productName: product[0].name.toLowerCase() }
  })
}

/** Remove what the spec created (the dish first: a base in use can't be deleted). */
export async function removeOwnDishWithBase(s: Pick<SeededDishWithBase, 'dishId' | 'baseId'>): Promise<void> {
  if (!testDatabaseUrl()) return
  await withClient(async (c) => {
    await c.query(`DELETE FROM recipes WHERE id = $1`, [s.dishId])
    await c.query(`DELETE FROM recipes WHERE id = $1`, [s.baseId])
  })
}
