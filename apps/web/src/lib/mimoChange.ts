/**
 * PRO-1034: what Mimo just changed, as a chip in its hands-free bar
 * («Martes, cena: Lentejas · Ver»). Built from the turn's menu change
 * (`data.change` of the menu skills, apps/api/src/services/assistant/skills.ts
 * → changeOf). No chip, nothing was changed. Pure, so the API's vitest suite
 * can pin it (apps/api/src/tests/mimoHandsFreeApp.test.ts).
 */

export interface MimoChange {
  label: string
  href: string
}

const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const MEALS: Record<string, string> = { breakfast: 'desayuno', lunch: 'comida', snack: 'merienda', dinner: 'cena' }

export function changeChipFrom(uiHint: string | undefined, data: unknown): MimoChange | null {
  if (uiHint !== 'menu' || !data || typeof data !== 'object') return null
  const change = (data as { change?: unknown }).change as { date?: unknown; meal?: unknown; dish?: unknown } | undefined
  if (!change || typeof change.date !== 'string' || typeof change.meal !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(change.date)
  if (!m) return null
  const day = WEEKDAYS[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()]
  const meal = MEALS[change.meal] ?? change.meal
  const dish = typeof change.dish === 'string' && change.dish.trim() ? `: ${change.dish.trim()}` : ''
  return { label: `${day}, ${meal}${dish}`, href: '/menu' }
}
