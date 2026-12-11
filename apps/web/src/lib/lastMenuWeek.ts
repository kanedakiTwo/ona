"use client"

/**
 * «Menú» goes back to the last week seen (PRO-1143). Miguel was preparing
 * the week of the 9th, went to Recetas, came back through «Menú» and saw the
 * week of the 2nd, as if his menu «had fixed itself».
 *
 * /menu keeps the week it shows in `?week=` and here, in sessionStorage,
 * with the day it was seen. «Menú» in the sidebar and the mobile bar link to
 * that week during the session; on another day, or once that week is past,
 * they open the current one.
 */

import { useSyncExternalStore } from "react"

const SLOT = "ona.lastMenuWeek"
const CHANGED = "ona.lastMenuWeek"

/** Local `YYYY-MM-DD` of `d`. */
function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** Local Monday of `d` as `YYYY-MM-DD`. */
function mondayIso(d: Date): string {
  const monday = new Date(d)
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return isoOf(monday)
}

/** /menu saw `weekStart` (a Monday, `YYYY-MM-DD`). */
export function saveLastMenuWeek(weekStart: string): void {
  try {
    sessionStorage.setItem(SLOT, JSON.stringify({ week: weekStart, seenOn: isoOf(new Date()) }))
    window.dispatchEvent(new Event(CHANGED))
  } catch {
    // Private mode / storage full: «Menú» opens the current week.
  }
}

/**
 * Where «Menú» goes: `/menu?week=<last week seen>` when it was seen today and
 * is a week still to come; `/menu` (the current week) otherwise.
 */
export function lastMenuHref(raw: string | null, now = new Date()): string {
  if (!raw) return "/menu"
  try {
    const { week, seenOn } = JSON.parse(raw) as { week?: unknown; seenOn?: unknown }
    if (typeof week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return "/menu"
    if (seenOn !== isoOf(now)) return "/menu"
    if (week <= mondayIso(now)) return "/menu"
    return `/menu?week=${week}`
  } catch {
    return "/menu"
  }
}

function read(): string | null {
  try {
    return sessionStorage.getItem(SLOT)
  } catch {
    return null
  }
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(CHANGED, cb)
  window.addEventListener("focus", cb) // a new day while the tab slept
  return () => {
    window.removeEventListener(CHANGED, cb)
    window.removeEventListener("focus", cb)
  }
}

/** The href of «Menú» in the navigation (`/menu` on the server). */
export function useLastMenuHref(): string {
  const raw = useSyncExternalStore(subscribe, read, () => null)
  return lastMenuHref(raw)
}
