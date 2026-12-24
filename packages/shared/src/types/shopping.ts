import type { Aisle } from '../constants/enums.js'

/** Subset of UNITS that are buyable (i.e. show up in shopping lists). */
export type BuyableUnit = 'g' | 'ml' | 'u' | 'cda' | 'cdita'

export interface ShoppingItem {
  id: string
  /**
   * Links back to the global ingredient catalog (drives aisle + conversions).
   * `null` for manual free-text items the user added themselves (PR 10).
   */
  ingredientId: string | null
  name: string
  quantity: number
  unit: BuyableUnit
  aisle: Aisle
  checked: boolean
  inStock: boolean
  /**
   * Provenance (PR 10).
   *   - 'menu' (default) — auto-aggregated from the source menu's recipes.
   *   - 'manual' — typed in by the user. Deletable; survives regenerate.
   *   - 'staple' — auto-included from `household_staples` (planned). Survives regenerate.
   * Older rows that predate this field are treated as 'menu'.
   */
  kind?: 'menu' | 'manual' | 'staple'
  /**
   * € per `unit` — what the user paid (or expects to pay). Optional. When
   * present, the list total adds `quantity * pricePerUnit`.
   */
  pricePerUnit?: number | null
  /** Recipe notes for this ingredient ("picada", "morada en juliana") — the shop order uses them. */
  notes?: string[]
  /**
   * PRO-373: names of the bases (sofrito, verduras asadas…) whose ingredients
   * are in this line — cooked once for the dishes of the week that use them.
   */
  bases?: string[]
  /** PRO-1342: names of the sides (patatas panaderas…) whose ingredients are in this line. */
  sides?: string[]
  /**
   * PRO-1341: a base the household buys made («la compro»): the dishes it is
   * for («Para: Albóndigas, Arroz a la cubana»), under the product's line.
   */
  forDishes?: string[]
  /** Manual items: 'default' when the user typed no amount (stored as 1 u). */
  quantitySource?: 'user' | 'default'
  /**
   * Menu items: other catalogue ingredients joined into this line because
   * they are the same product («huevos» + «yema de huevo», PRO-177). What was
   * marked on any of them carries over to this line.
   */
  mergedIngredientIds?: string[]
  /**
   * Menu items: part of `quantity` the household already has — bought or at
   * home for an earlier version of the menu (PRO-199). The line stays pending
   * for the rest («Te faltan 10 g»). Set only when the menu now asks for more
   * than what was marked and both amounts can be compared (same unit or a
   * known conversion). Ticking or un-ticking the line clears it.
   */
  haveQuantity?: number
  /**
   * What `haveQuantity` came from: marked bought, marked at home, or the
   * pantry (PRO-1417: a line nobody marked shows what the pantry holds of it,
   * «Te faltan 200 g · ya tienes 800 g»; recomputed on every rebuild, never
   * remembered as a mark).
   */
  haveSource?: 'checked' | 'inStock' | 'pantry'
  /**
   * Menu lines nobody marked «en casa» whose pantry rows don't come to less
   * than the line (PRO-1417): the pantry's amount in `unit` when it covers the
   * line (it stays to buy: the pantry never marks a line «en casa» by itself),
   * or `null` when the pantry has it in an amount that doesn't compare («medio
   * calabacín» in «u» for a line in g) — the row reads «ya tienes algo».
   */
  pantryHave?: number | null
  /**
   * Menu items: how much of the line each week's dishes ask for (PRO-270),
   * `{ <Monday YYYY-MM-DD>: amount }` in `unit`, each as that week's own list
   * asks (rounded on its own, so they can add up to a bit more than
   * `quantity`). Set by the rolling list. A tick covers the weeks it was made
   * for, not others.
   */
  weeks?: Record<string, number>
  /**
   * Menu items: what the household marked, carried from the list's memory
   * into this line's unit (PRO-270). It can be more than the line asks (a
   * shorter range, «tengo una docena») and is kept as it is until the
   * household touches the line, so looking at «Hoy» doesn't shrink it. A
   * bought mark lists the weeks it was bought for; `covered` says whether
   * it covered the whole line when the list was built. Internal: not shown.
   */
  mark?: { source: 'checked' | 'inStock'; quantity: number; weeks?: Record<string, number>; covered?: boolean }
  /**
   * Menu items: the household won't buy it for this list («No lo compro esta
   * semana», PRO-175). The line stays (so it can be put back) but counts as
   * nothing: not to buy, not in the total, not in shop orders.
   */
  skipped?: boolean
  /**
   * Menu items: what the menu asked for when the household changed the
   * amount (PRO-175); `quantity` is then their amount.
   */
  menuQuantity?: number
  /**
   * Menu items: the unit the menu asked in, when the household switched the
   * line to another one (PRO-292: «Cebolla · 700 g» → «3 u»). `unit` and
   * `quantity` are then theirs; `menuQuantity` is in this unit. What was
   * marked follows the line's current unit.
   */
  menuUnit?: BuyableUnit
  /**
   * Menu items: the units this line can be bought in (PRO-292), the menu's
   * own first: the ones the ingredient converts to (density g↔ml, unit
   * weight or the shop's piece weight g↔u). Just the line's own unit when
   * nothing converts. Filled by `GET /shopping-list`.
   */
  unitOptions?: BuyableUnit[]
  /**
   * Menu or manual line whose name is one of the household's active staples
   * («Habitual», PRO-293): it comes back by itself on every new list. Staple
   * lines (`kind: 'staple'`) are habitual by kind. Filled by `GET /shopping-list`.
   */
  habitual?: boolean
  /**
   * Manual items: an amount in the household's own words («2 paquetes», «1
   * bote») when it isn't g / ml / u / cda / cdita (PRO-175). Shown instead of
   * `quantity` + `unit`.
   */
  amountText?: string
  /**
   * Menu items: lines typed by hand (or by Mimo) that are the same product
   * and were joined into this one (PRO-1092: «Espinacas» and «Espinacas ·
   * MANUAL»). Kept whole so they come back on their own when the menu no
   * longer asks for the product. Set by `GET /shopping-list`.
   */
  manualParts?: ShoppingItem[]
  /**
   * Menu items: what those hand lines added to `quantity` («2 l»); empty when
   * they had no amount (nothing to add).
   */
  manualAmount?: string
  /**
   * Menu items: what those hand lines ask on top that couldn't be added up
   * («1 sobre», or units that don't convert), as the household wrote it.
   */
  manualExtra?: string
  /**
   * Menu items: hand lines of this product that were already bought or at
   * home when they met this line while it was still to buy (PRO-1468, Laura:
   * «Puerro 1 unid.» typed and ticked at the market, «Puerro 50 g» still to
   * buy, in two lines). They join it without adding to what's to buy, and the
   * line says what they were («1 unidad»; empty when typed with no amount).
   */
  manualHave?: string
  /**
   * A hand line inside `manualParts` that joined while it was bought
   * (`checked`) or at home (`inStock`) and the menu line wasn't (PRO-1468):
   * it adds nothing to the line and comes back on its own in that state.
   */
  manualHad?: 'checked' | 'inStock'
  /**
   * Manual items: Monday (ISO `YYYY-MM-DD`) of the week it was typed for
   * (PRO-1468): the week of the list on screen when it was added, never
   * before this one. It shows only in a range that covers that week (not in
   * «La que viene» when typed for this one) and is forgotten once the week
   * is over. Lines saved before have none and are given this week.
   */
  week?: string
}

/** Lines that are still part of the list (not «No lo compro», PRO-175). */
export function activeShoppingItems<T extends { skipped?: boolean }>(items: readonly T[]): T[] {
  return items.filter((i) => !i.skipped)
}

/** What is still to buy of a line: its quantity minus what the household already has. */
export function missingQuantity(item: Pick<ShoppingItem, 'quantity' | 'haveQuantity'>): number {
  const have = item.haveQuantity ?? 0
  return have > 0 ? Math.max(0, item.quantity - have) : item.quantity
}

export interface ShoppingList {
  id: string
  userId: string
  menuId: string | null
  /** Inclusive ISO `YYYY-MM-DD` boundaries of the date range this list covers.
   *  Pre-migration rows have null — the route fills both on the next read. */
  rangeStartDate: string | null
  rangeEndDate: string | null
  items: ShoppingItem[]
  createdAt: Date
}
