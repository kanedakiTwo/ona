/** Mimo's column on a computer can be dragged wider or narrower (specs/advisor.md, 2026-12-11). */
import { describe, expect, it } from 'vitest'
import { clampPanelWidth, MIMO_PAGE_MIN, MIMO_PANEL_DEFAULT, MIMO_PANEL_MAX, MIMO_PANEL_MIN } from '../../../web/src/lib/mimoPanelWidth'

describe('clampPanelWidth', () => {
  it('keeps what the person dragged to, inside the limits', () => {
    expect(clampPanelWidth(520, 1440)).toBe(520)
    expect(clampPanelWidth(100, 1440)).toBe(MIMO_PANEL_MIN)
    expect(clampPanelWidth(2000, 2560)).toBe(MIMO_PANEL_MAX)
  })
  it('always leaves the page room to be read', () => {
    expect(clampPanelWidth(800, 1100)).toBe(1100 - MIMO_PAGE_MIN)
    expect(clampPanelWidth(800, 800)).toBe(MIMO_PANEL_MIN)
  })
  it('a broken value goes back to 400', () => {
    expect(clampPanelWidth(Number.NaN, 1440)).toBe(MIMO_PANEL_DEFAULT)
  })
})
