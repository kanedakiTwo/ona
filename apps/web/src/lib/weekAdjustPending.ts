/**
 * 2026-12-09 · «¿Algo distinto esta semana?»: the card over a week the page
 * has just made with the semana tipo. It stays on that week (on this device)
 * until the person answers it or closes it. Per person and week, in
 * localStorage; without storage (private mode) it lasts the visit.
 */
const PREFIX = "mimoia:week-adjust:"
const key = (userId: string, weekStart: string) => `${PREFIX}${userId}:${weekStart}`
const memory = new Set<string>()

export function markWeekAdjustPending(userId: string, weekStart: string): void {
  memory.add(key(userId, weekStart))
  try {
    // Weeks already gone: nothing to answer any more.
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i)
      if (k?.startsWith(`${PREFIX}${userId}:`) && k.slice(-10) < weekStart) window.localStorage.removeItem(k)
    }
    window.localStorage.setItem(key(userId, weekStart), "1")
  } catch {
    /* no storage: the memory copy is enough for this visit */
  }
}

export function weekAdjustPending(userId: string, weekStart: string): boolean {
  if (memory.has(key(userId, weekStart))) return true
  try {
    return window.localStorage.getItem(key(userId, weekStart)) === "1"
  } catch {
    return false
  }
}

export function clearWeekAdjustPending(userId: string, weekStart: string): void {
  memory.delete(key(userId, weekStart))
  try {
    window.localStorage.removeItem(key(userId, weekStart))
  } catch {
    /* nothing to clear */
  }
}
