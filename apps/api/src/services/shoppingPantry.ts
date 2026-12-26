import type { BuyableUnit, ShoppingItem } from '@ona/shared'
import { roundMissing, type ConvertQty } from './shoppingItemState.js'

/**
 * «Ya en casa» is what the pantry holds (PRO-1265, Dani y Sara 2026-11-17:
 * «Tortillas de maíz sin gluten 4 u» and «Calabacín 1 u» sat in «Ya en casa»
 * with no tortillas nor calabacín in the pantry — a mark remembered from an
 * older week). On every rebuild a line marked «en casa» (whole or in part)
 * keeps it only for what the pantry has of it now:
 *
 * - nothing in the pantry (no row, or 0) → back to «Por comprar»;
 * - less than the line asks → pending for the rest («Te faltan X · ya tienes Y»);
 * - as much or more → stays «en casa»;
 * - an amount that doesn't compare with the line's unit → stays as marked.
 *
 * A pantry row backs a line when it has one of the line's catalogue
 * ingredients or the same name (accents, case and a plural «s» / «es» aside).
 *
 * The «ya tienes» of a line is what the pantry holds (PRO-1417, Familia Ruiz
 * 2026-12-09: 800 g of tomate triturado in the pantry and the line said «ya
 * tienes 1600»; the ajo «ya tienes 7» with 18). A line marked «en casa» in
 * part shows the pantry's amount, not the one marked; one nobody marked (or
 * with part bought for an earlier week) reads «Te faltan X · ya tienes Y»
 * when the pantry has less than it asks, `pantryHave` when it has as much or
 * more, and «ya tienes algo» when the amount doesn't compare (Laura: «medio
 * calabacín» in «u» for «Calabacín 75 g»). It never marks a line «en casa» by
 * itself: the pantry can be stale, and a line hidden by mistake is a dish
 * without its ingredient on Sunday.
 */
export interface PantryAmount {
  ingredientId: string | null
  name: string
  quantity: number
  unit: BuyableUnit | string
}

export function withPantryAtHome(items: ShoppingItem[], pantry: PantryAmount[], convert?: ConvertQty): ShoppingItem[] {
  return items.map((raw) => {
    // What the pantry said on the last rebuild is worked out again.
    const it = withoutPantry(raw)
    const partial = !it.inStock && it.haveSource === 'inStock' && (it.haveQuantity ?? 0) > 0
    if (it.inStock || partial) return markedAtHome(it, partial, pantryHas(it, pantry, convert))
    if (it.checked || it.skipped || it.kind === 'manual') return it
    // PRO-1400: the household's own amount (set on the list or by Mimo) is what
    // to buy; the pantry doesn't put a «ya tienes» on top of it.
    if (it.menuQuantity != null) return it
    return fromPantry(it, pantryHas(it, pantry, convert))
  })
}

/** How much of a line the pantry holds, in the line's unit, and whether some of it doesn't compare. */
function pantryHas(it: ShoppingItem, pantry: PantryAmount[], convert?: ConvertQty): { total: number; compared: boolean; unknown: boolean } {
  let total = 0
  let compared = false
  let unknown = false
  for (const r of pantryRowsFor(it, pantry)) {
    if (!(r.quantity > 0)) continue
    const q = amountIn(it, r, convert)
    if (q == null) unknown = true
    else {
      total += q
      compared = true
    }
  }
  return { total, compared, unknown }
}

/** A line the household marked «en casa» (whole or in part) keeps it for what the pantry has. */
function markedAtHome(it: ShoppingItem, partial: boolean, { total, compared, unknown }: ReturnType<typeof pantryHas>): ShoppingItem {
  if (unknown && !compared) return it // can't compare: stays as marked
  if (total <= 0) return notAtHome(it)
  const missing = roundMissing(it.quantity - total, it.unit)
  if (missing <= 0) {
    if (!partial) return it
    // Marked in part, and the pantry has the whole line: «en casa».
    const { haveQuantity: _h, haveSource: _s, ...rest } = it
    return { ...rest, inStock: true }
  }
  const covered = it.quantity - missing
  if (partial && it.haveQuantity === covered) return it
  const out = notAtHome(it)
  return covered > 0 ? { ...out, haveQuantity: covered, haveSource: 'inStock' as const } : out
}

/**
 * A line nobody marked «en casa»: the pantry says how much of it is at home.
 * Part bought for an earlier week stays remembered in `mark` (PRO-270), but
 * the line shows the pantry when the pantry has an amount for it.
 */
function fromPantry(it: ShoppingItem, { total, compared, unknown }: ReturnType<typeof pantryHas>): ShoppingItem {
  if (!(compared && total > 0)) return unknown ? { ...it, pantryHave: null } : it
  const bought = it.haveSource === 'checked' && (it.haveQuantity ?? 0) > 0
  const { haveQuantity: _h, haveSource: _s, ...rest } = it
  const mark = it.mark ?? (bought ? { source: 'checked' as const, quantity: it.haveQuantity! } : undefined)
  const base = { ...rest, ...(mark ? { mark } : {}) } as ShoppingItem
  const missing = roundMissing(it.quantity - total, it.unit)
  if (missing <= 0) return { ...base, pantryHave: total }
  return { ...base, haveQuantity: it.quantity - missing, haveSource: 'pantry' as const }
}

/** The row without what the pantry said on the last rebuild (a bought mark it hid comes back). */
function withoutPantry(it: ShoppingItem): ShoppingItem {
  const fromPantryRow = it.haveSource === 'pantry'
  if (!fromPantryRow && !('pantryHave' in it)) return it
  const { pantryHave: _p, ...rest } = it
  if (!fromPantryRow) return rest as ShoppingItem
  const { haveQuantity: _h, haveSource: _s, ...plain } = rest
  return plain as ShoppingItem
}

/** The pantry rows that back a line: same catalogue ingredient, or the same name. */
export function pantryRowsFor<T extends PantryAmount>(it: Pick<ShoppingItem, 'ingredientId' | 'mergedIngredientIds' | 'name'>, pantry: T[]): T[] {
  const ids = new Set([it.ingredientId, ...(it.mergedIngredientIds ?? [])].filter(Boolean))
  return pantry.filter((r) => (r.ingredientId != null && ids.has(r.ingredientId)) || sameName(r.name, it.name))
}

function notAtHome(it: ShoppingItem): ShoppingItem {
  const { haveQuantity: _h, haveSource: _s, mark: _m, ...rest } = it
  const keepHave = it.haveSource === 'checked' ? { haveQuantity: it.haveQuantity, haveSource: it.haveSource } : {}
  return { ...rest, ...keepHave, inStock: false } as ShoppingItem
}

function amountIn(it: ShoppingItem, r: PantryAmount, convert?: ConvertQty): number | null {
  const unit = String(r.unit).toLowerCase()
  const from = unit === 'kg' ? 'g' : unit === 'l' ? 'ml' : unit
  const qty = unit === 'kg' || unit === 'l' ? r.quantity * 1000 : r.quantity
  if (from === it.unit) return qty
  const id = it.ingredientId ?? r.ingredientId
  if (!id || !convert) return null
  return convert(id, qty, from as BuyableUnit, it.unit)
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)

/** «Tortillas de maíz» = «tortilla de maiz»; «calabacines» = «calabacín». */
export function sameName(a: string, b: string): boolean {
  const x = norm(a)
  const y = norm(b)
  if (x.length === 0 || x.length !== y.length) return false
  return x.every((w, i) => w === y[i] || `${w}s` === y[i] || `${y[i]}s` === w || `${w}es` === y[i] || `${y[i]}es` === w)
}
