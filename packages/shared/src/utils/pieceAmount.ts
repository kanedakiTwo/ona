/**
 * PRO-1558 — pieces and yields read well when a recipe is scaled.
 *
 * Laura (hogares de prueba, 2026-12-27) opened «Crema de champiñones» «Para 1
 * ración»: «Cebolla (0.25 → redondea a 1) 1 ud», «Ajo (0.5 → redondea a 1)»,
 * and above, still «Rinde unos 1,3 l». A quarter of an onion is a quarter of
 * an onion: the recipe says «¼ de cebolla», «½ diente de ajo», and the yield
 * follows the servings. The shopping list still buys the whole piece.
 */

const QUARTERS: Record<number, string> = { 1: '¼', 2: '½', 3: '¾' }

/**
 * Round a scaled count of pieces to what you can cut in a kitchen: quarters
 * under one, halves under four, whole from four up. Never below ¼.
 */
export function roundPieces(value: number): number {
  if (!(value > 0)) return 0
  if (value < 1) return Math.max(1, Math.round(value * 4)) / 4
  if (value < 4) return Math.round(value * 2) / 2
  return Math.round(value)
}

/** 0.25 → «¼», 1.5 → «1½», 2 → «2» (to the nearest quarter, never below ¼). */
export function formatPieces(value: number): string {
  const quarters = Math.max(1, Math.round(value * 4))
  const whole = Math.floor(quarters / 4)
  const frac = QUARTERS[quarters % 4] ?? ''
  if (whole === 0) return frac
  return `${whole}${frac}`
}

/**
 * «¼ de cebolla», «½ diente de ajo» — a piece under one, said with its name
 * (lower case, as it reads in a sentence). Null when it is one or more.
 */
export function pieceFractionLabel(value: number, name: string): string | null {
  if (!(value > 0) || roundPieces(value) >= 1) return null
  const lower = name.trim().toLocaleLowerCase('es')
  // A garlic counted in pieces is a clove.
  const noun = /^ajos?(\s|$)/.test(lower) ? `diente de ${lower}` : `de ${lower}`
  return `${formatPieces(value)} ${noun}`
}

// ─── Yield («Rinde unos 1,3 l») ──────────────────────────────────

const YIELD_AMOUNT =
  /(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+(?:[.,]\d+)?))?(\s*)(kg|g|litros?|l|ml)?(?![\p{L}\d])/iu

function parseNumber(s: string): number {
  return Number(s.replace(',', '.'))
}

/** Spanish number: «1,5», «325». */
function es(n: number): string {
  return String(Math.round(n * 10) / 10).replace('.', ',')
}

/** A small amount to a kitchen step: 325 → 325, 337 → 350. */
function roundSmall(n: number): number {
  const step = n < 100 ? 5 : n < 500 ? 25 : 50
  return Math.max(step, Math.round(n / step) * step)
}

/** «1,3 l» × ¼ → «325 ml»; «400 g» × ½ → «200 g»; «16» × ¼ → «4». */
function scaleAmount(value: number, unit: string | undefined, factor: number): { text: string; unit?: string } {
  const scaled = value * factor
  const u = unit?.toLowerCase()
  if (u === 'l' || u === 'litro' || u === 'litros') {
    if (scaled < 1) return { text: String(roundSmall(scaled * 1000)), unit: 'ml' }
    return { text: es(scaled), unit: u === 'l' ? unit : scaled === 1 ? 'litro' : 'litros' }
  }
  if (u === 'kg') {
    if (scaled < 1) return { text: String(roundSmall(scaled * 1000)), unit: 'g' }
    return { text: es(scaled), unit }
  }
  if (u === 'ml' || u === 'g') {
    if (scaled >= 1000) return { text: es(scaled / 1000), unit: u === 'ml' ? 'l' : 'kg' }
    return { text: String(roundSmall(scaled)), unit }
  }
  return { text: String(Math.max(1, Math.round(scaled))) }
}

/**
 * Scale the first amount in a free-text yield by `factor` («unos 1,3 l» × ¼ →
 * «unos 325 ml»; «≈ 16 alitas» × ½ → «≈ 8 alitas»; «4-6 tortitas» × ½ →
 * «2-3 tortitas»). A text with no amount is returned as it is.
 */
export function scaleYieldText(text: string, factor: number): string {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return text
  const m = YIELD_AMOUNT.exec(text)
  if (!m) return text
  const [all, a, b, space, unit] = m
  const first = scaleAmount(parseNumber(a), unit, factor)
  let amount = first.text
  if (b) {
    const second = scaleAmount(parseNumber(b), unit, factor)
    amount = second.unit === first.unit ? `${first.text}-${second.text}` : first.text
  }
  const unitPart = first.unit ? `${space || ' '}${first.unit}` : `${space}`
  return text.slice(0, m.index) + amount + unitPart + text.slice(m.index + all.length)
}
