/**
 * Reenfoque (2026-12-11; specs/menus.md → «One notice at a time»): /menu
 * paints one notice at a time, the first of a fixed order; safety first, the
 * plan's notices (which never close) last. Pure logic of
 * apps/web/src/lib/menuNotices.ts.
 */
import { describe, expect, it } from 'vitest'
import { MENU_NOTICE_ORDER, menuNoticeOnTop, type MenuNoticeId } from '../../../web/src/lib/menuNotices'

const top = (...ids: MenuNoticeId[]) => menuNoticeOnTop(new Set(ids))

describe('one notice at a time on /menu', () => {
  it('none wants to show: none', () => {
    expect(top()).toBeNull()
  })

  it('safety first: the allergies, then the health-data consent, then the «Afina» fix', () => {
    expect(MENU_NOTICE_ORDER.slice(0, 3)).toEqual(['allergies', 'health', 'afina'])
    expect(top('sean-ellis', 'whatsapp', 'autoplan', 'health', 'allergies')).toBe('allergies')
    expect(top('billing', 'payment', 'autoplan', 'health')).toBe('health')
  })

  it('when the first is closed, the next one comes', () => {
    const wanting = new Set<MenuNoticeId>(['whatsapp', 'repertoire', 'adjust'])
    expect(menuNoticeOnTop(wanting)).toBe('adjust')
    wanting.delete('adjust')
    expect(menuNoticeOnTop(wanting)).toBe('repertoire')
    wanting.delete('repertoire')
    expect(menuNoticeOnTop(wanting)).toBe('whatsapp')
  })

  it("the plan's notices, which never close, go last so they don't hold the others back; a failed payment goes early", () => {
    expect(MENU_NOTICE_ORDER[MENU_NOTICE_ORDER.length - 1]).toBe('billing')
    expect(top('billing', 'sean-ellis')).toBe('sean-ellis')
    expect(top('billing', 'payment', 'signup')).toBe('payment')
    expect(top('billing')).toBe('billing')
  })

  it('the week Mimo left done goes before «¿Algo distinto esta semana?»', () => {
    expect(top('adjust', 'autoplan')).toBe('autoplan')
  })
})
