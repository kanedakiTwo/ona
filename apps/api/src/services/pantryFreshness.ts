/**
 * PRO-1319 · What in the pantry is no longer good to eat.
 *
 * Familia Ruiz, 2026-11-24: the merluza was missing and Mimo offered, unasked,
 * «el bacalao de la nevera: si es fresco, rebózalo igual», a bacalao in the
 * fridge since 2026-11-01. get_pantry_stock gave «Bacalao [nevera]» with no
 * date, so Mimo couldn't tell. Now a row is spoiled when its expiry date has
 * passed, or when it is fresh fish, seafood or meat in the fridge for more
 * than 2 days (counted from when it went in: `storedAt`). Cured, smoked,
 * tinned or cooked things aren't fresh and keep longer.
 */
import { proteinAisleByName } from '@ona/shared'

/** Fresh fish, seafood or meat keeps this many days in the fridge. */
export const FRESH_PROTEIN_FRIDGE_DAYS = 2

/** Names that are fish or meat but not fresh: cured, smoked, tinned, cooked. */
const NOT_FRESH_RE = /\b(jamon|chorizo|salchichon|longaniza|fuet|lomo embuchado|cecina|morcilla|sobrasada|bacon|panceta|tocino|guanciale|surimi|ahumad[oa]s?|curad[oa]s?|salad[oa]s?|seco|seca|cocid[oa]s?|asad[oa]s?|cocinad[oa]s?|en conserva|lata|escabeche)\b/

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** «Bacalao», «pechuga de pollo», «carne picada»: fish, seafood or meat that doesn't keep. */
export function isFreshProtein(name: string): boolean {
  return proteinAisleByName(name) === 'proteinas' && !NOT_FRESH_RE.test(fold(name))
}

/** Today in Madrid, as YYYY-MM-DD. */
export function madridToday(now: Date = new Date()): string {
  return now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000)

export interface SpoiledVerdict {
  /** Why: «caducó el 2026-11-20» or «pescado o carne fresca, 23 días en la nevera». */
  reason: string
}

/** Whether a pantry row should be thrown away rather than cooked; null = fine. */
export function spoiledVerdict(
  row: { name: string; expiresAt: string | null; location?: string; storedAt?: string },
  today: string = madridToday(),
): SpoiledVerdict | null {
  if (row.expiresAt && String(row.expiresAt).slice(0, 10) < today) {
    return { reason: `caducó el ${String(row.expiresAt).slice(0, 10)}` }
  }
  if (row.location === 'nevera' && row.storedAt && isFreshProtein(row.name)) {
    const days = daysBetween(row.storedAt, today)
    if (days > FRESH_PROTEIN_FRIDGE_DAYS) return { reason: `pescado o carne fresca, ${days} días en la nevera` }
  }
  return null
}
