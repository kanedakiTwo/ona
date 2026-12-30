/**
 * «Hacer mi versión» en el menú (PRO-1571): los textos de la pregunta al
 * guardar la copia de una receta que está en el menú.
 *
 * Sin React ni alias `@/`: lo importa la suite de vitest de la API
 * (`apps/api/src/tests/copyInMenu.test.ts`) por ruta relativa.
 */

export interface MenuSlotRef {
  weekStart: string
  /** 0 = lunes. */
  day: number
  meal: string
}

const DAY_NAMES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * «del miércoles», «del lunes y el miércoles», «del miércoles de la semana que
 * viene», «del miércoles 13»: los días (sin repetir) de `slots`, contados desde
 * la semana `thisWeek` (su lunes).
 */
export function menuDaysPhrase(slots: MenuSlotRef[], thisWeek: string): string {
  const nextWeek = addDays(thisWeek, 7)
  const seen = new Set<string>()
  const parts: string[] = []
  const ordered = [...slots].sort((a, b) => a.weekStart.localeCompare(b.weekStart) || a.day - b.day)
  for (const s of ordered) {
    const date = addDays(s.weekStart, s.day)
    if (seen.has(date)) continue
    seen.add(date)
    const name = DAY_NAMES[s.day] ?? ""
    if (s.weekStart <= thisWeek) parts.push(`el ${name}`)
    else if (s.weekStart === nextWeek) parts.push(`el ${name} de la semana que viene`)
    else parts.push(`el ${name} ${Number(date.slice(8, 10))}`)
  }
  if (parts.length === 0) return ""
  const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}`
  return joined.replace(/^el /, "del ")
}

/** «¿La pongo en tu menú del miércoles?» */
export function copyMenuQuestion(slots: MenuSlotRef[], thisWeek: string): string {
  return `¿La pongo en tu menú ${menuDaysPhrase(slots, thisWeek)}?`
}

/** «Tu versión ya está en tu menú del miércoles, en lugar de la original.» */
export function copyMenuDone(slots: MenuSlotRef[], thisWeek: string): string {
  return `Tu versión ya está en tu menú ${menuDaysPhrase(slots, thisWeek)}, en lugar de la original.`
}
