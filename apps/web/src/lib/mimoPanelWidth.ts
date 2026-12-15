/**
 * Mimo's column on a computer (lg+, specs/advisor.md, 2026-12-11): the person
 * drags its left edge to make it wider or narrower; the width is remembered on
 * the device. The page always keeps room to be read beside it.
 */
export const MIMO_PANEL_DEFAULT = 400
export const MIMO_PANEL_MIN = 340
export const MIMO_PANEL_MAX = 820
/** What the page keeps, sidebar included, however wide Mimo gets. */
export const MIMO_PAGE_MIN = 560
export const MIMO_PANEL_KEY = 'mimo.panelWidth'

/** Pure: the width for a drag to `px` in a window `viewport` px wide. */
export function clampPanelWidth(px: number, viewport: number): number {
  if (!Number.isFinite(px)) return MIMO_PANEL_DEFAULT
  const max = Math.max(MIMO_PANEL_MIN, Math.min(MIMO_PANEL_MAX, viewport - MIMO_PAGE_MIN))
  return Math.round(Math.min(max, Math.max(MIMO_PANEL_MIN, px)))
}

export function readPanelWidth(viewport: number): number {
  try {
    const raw = Number(localStorage.getItem(MIMO_PANEL_KEY))
    return raw ? clampPanelWidth(raw, viewport) : clampPanelWidth(MIMO_PANEL_DEFAULT, viewport)
  } catch {
    return clampPanelWidth(MIMO_PANEL_DEFAULT, viewport)
  }
}

export function savePanelWidth(px: number): void {
  try {
    localStorage.setItem(MIMO_PANEL_KEY, String(px))
  } catch {}
}
