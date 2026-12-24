import { formatQty, sameListProduct, type ShoppingItem } from '@ona/shared'
import { mondayOfIso, roundUpForUnit, type ConvertQty, type ItemStateMap } from './shoppingItemState.js'

/**
 * A line typed by hand (or by Mimo) that is the same product as a line of the
 * menu joins that line (PRO-1092, hogares de prueba 2026-11-01 → 11-24:
 * «Espinacas · LA QUE VIENE» and «Espinacas · MANUAL», «Jamón de york» and
 * «Jamón cocido · MANUAL», «Tofu · 300 g» and «Tofu · MANUAL · 1 unid.»;
 * Carmen: «si se lo leo así a la pescadera, le pido dos veces»). PRO-177
 * joined the menu's lines among themselves; manual lines stayed apart.
 *
 * The amount typed is added to the line when it can be (same unit or a known
 * conversion: `manualAmount`); with no amount typed it adds nothing (the
 * household meant «that, too»); in their own words («1 sobre») or in a unit
 * that doesn't convert it goes on top, said apart (`manualExtra`).
 * The hand lines travel inside the menu line (`manualParts`, with its
 * bought / «en casa» state) and come back on their own when the menu no
 * longer asks for the product.
 *
 * A hand line joins a menu line that isn't left out («No lo compro esta
 * semana») and is in its same state: «leche» typed after the menu's milk was
 * ticked is more milk to buy, so it keeps its own line. A hand line already
 * bought or at home joins the line still to buy too (PRO-1468, Laura:
 * «Puerro 1 unid.» typed and ticked at the market sat under «Puerro 50 g»):
 * it adds nothing to buy, the line says it (`manualHave`, «1 unidad») and the
 * part keeps its state (`manualHad`). Once joined, it follows the line. Pure.
 */
export function foldManualIntoMenu(
  menuItems: ShoppingItem[],
  manual: ReadonlyArray<{ item: ShoppingItem; joined: boolean }>,
  convert?: ConvertQty,
): { items: ShoppingItem[]; manual: ShoppingItem[] } {
  const items = menuItems.map((it) => ({ ...it }))
  const alone: ShoppingItem[] = []
  for (const { item: m, joined } of manual) {
    const sameState = (it: ShoppingItem) => !!it.checked === !!m.checked && !!it.inStock === !!m.inStock
    const toBuy = (it: ShoppingItem) => !it.checked && !it.inStock && !it.skipped
    // A part joined before follows its line; only one on its own brings its state.
    const had = m.manualHad ?? (joined ? undefined : m.checked ? 'checked' : m.inStock ? 'inStock' : undefined)
    const candidates = items.filter(
      (it) =>
        it.kind !== 'manual' &&
        it.kind !== 'staple' &&
        !!it.ingredientId &&
        (joined || (!it.skipped && (sameState(it) || (!!had && toBuy(it))))) &&
        sameListProduct(m.name, it.name),
    )
    if (candidates.length === 0) {
      alone.push(backAlone(m))
      continue
    }
    const added = amountOf(m)
    const fits = (it: ShoppingItem) => added && (it.unit === added.unit || convert?.(it.ingredientId!, 1, added.unit, it.unit) != null)
    const pool = joined ? candidates : [...candidates.filter(sameState), ...candidates.filter((it) => !sameState(it))]
    const line = pool.find((it) => added && it.unit === added.unit) ?? pool.find(fits) ?? pool[0]!
    const words = m.amountText ?? (added ? formatQty(added.quantity, added.unit) : '')
    // Bought or at home apart while this line is still to buy: it doesn't add to it.
    const apart = m.manualHad ?? (had && !sameState(line) && toBuy(line) ? had : undefined)
    if (apart) {
      line.manualParts = [...(line.manualParts ?? []), { ...m, manualHad: apart, checked: apart === 'checked', inStock: apart === 'inStock' }]
      line.manualHave = [line.manualHave, words].filter(Boolean).join(' + ')
      continue
    }
    let summed = false
    if (added) {
      // The household's own amount (PRO-175) stays theirs; the menu's grows.
      const unit = line.menuQuantity != null ? (line.menuUnit ?? line.unit) : line.unit
      const q = unit === added.unit ? added.quantity : convert?.(line.ingredientId!, added.quantity, added.unit, unit)
      if (q != null && q > 0) {
        const sum = (base: number) => (unit === added.unit ? base + q : roundUpForUnit(base + q, unit))
        if (line.menuQuantity != null) line.menuQuantity = sum(line.menuQuantity)
        else line.quantity = sum(line.quantity)
        summed = true
      }
    }
    const { manualHad: _had, ...part } = m
    line.manualParts = [...(line.manualParts ?? []), { ...part, checked: !!line.checked, inStock: !!line.inStock }]
    if (summed) line.manualAmount = [line.manualAmount, words].filter(Boolean).join(' + ')
    else if (words) line.manualExtra = [line.manualExtra, words].filter(Boolean).join(' + ')
  }
  return { items, manual: alone }
}

/** A hand line on its own again: in the state it joined with, when it joined bought or at home apart. */
function backAlone(m: ShoppingItem): ShoppingItem {
  if (!m.manualHad) return m
  const { manualHad, ...rest } = m
  return { ...rest, checked: manualHad === 'checked', inStock: manualHad === 'inStock' }
}

/** The amount a hand line asks for, when there is one to add up (not «2 paquetes», not «no amount»). */
function amountOf(m: ShoppingItem): { quantity: number; unit: ShoppingItem['unit'] } | null {
  if (m.amountText) return null
  if (m.quantitySource === 'default') return null
  // Before quantitySource (PR 10), «no amount» was stored as 1 u.
  if (m.quantitySource == null && m.quantity === 1 && m.unit === 'u') return null
  if (!(m.quantity > 0)) return null
  return { quantity: m.quantity, unit: m.unit }
}

/**
 * The hand lines of a saved list: on their own, and those joined into a menu
 * line (`joined`), which keep joining it on the next rebuild whatever their
 * state.
 */
export function manualLinesOf(items: readonly ShoppingItem[]): Array<{ item: ShoppingItem; joined: boolean }> {
  const out: Array<{ item: ShoppingItem; joined: boolean }> = []
  for (const it of items) {
    if (it.kind === 'manual') out.push({ item: it, joined: false })
    for (const part of it.manualParts ?? []) out.push({ item: part, joined: true })
  }
  return out
}

/**
 * Where the list keeps the hand lines of a week that isn't on screen
 * (PRO-1468), inside `item_state`: what Laura typed for this week's market
 * waits there while she looks at «La que viene», and comes back with «Esta
 * semana».
 */
export const MANUAL_OTHER_WEEKS = 'manual:otherWeeks'

/** `item_state` without the hand lines of other weeks, and those lines. */
export function splitManualOtherWeeks(state: ItemStateMap | null | undefined): { state: ItemStateMap | null; manual: ShoppingItem[] } {
  if (!state || !(MANUAL_OTHER_WEEKS in state)) return { state: state ?? null, manual: [] }
  const { [MANUAL_OTHER_WEEKS]: kept, ...rest } = state
  return { state: rest, manual: Array.isArray(kept) ? (kept as unknown as ShoppingItem[]) : [] }
}

/** `item_state` with the hand lines of other weeks (none → no key). */
export function withManualOtherWeeks(state: ItemStateMap, manual: ShoppingItem[]): ItemStateMap {
  return manual.length ? { ...state, [MANUAL_OTHER_WEEKS]: manual as unknown as ItemStateMap[string] } : state
}

/**
 * The hand lines the list on screen shows (PRO-1468, Laura 2026-12-13 → 23:
 * the granada, mandarinas and caqui typed for Saturday's market also in «La
 * que viene», and «Tofu firme (verduras estofadas, mañana)», typed on the
 * 15th, still there on the 23rd). A hand line is for one week (`week`): it
 * shows when the range covers it, waits (`later`) when it doesn't, and is
 * forgotten once its week is over. A line saved before has no week: it is
 * given this one. Pure.
 */
export function manualForRange(
  lines: ReadonlyArray<{ item: ShoppingItem; joined: boolean }>,
  range: { from: string; to: string; today: string },
): { shown: Array<{ item: ShoppingItem; joined: boolean }>; later: ShoppingItem[] } {
  const thisWeek = mondayOfIso(range.today)
  const first = mondayOfIso(range.from)
  const last = mondayOfIso(range.to)
  const shown: Array<{ item: ShoppingItem; joined: boolean }> = []
  const later: ShoppingItem[] = []
  for (const { item, joined } of lines) {
    const week = item.week && item.week >= thisWeek ? item.week : item.week ? null : thisWeek
    if (!week) continue
    if (week < first || week > last) later.push(backAlone({ ...item, week }))
    else shown.push({ item: { ...item, week }, joined })
  }
  return { shown, later }
}
