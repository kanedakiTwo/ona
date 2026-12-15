/**
 * The «used up this month» notices in credits (Miguel, 2026-12-11): never a
 * euro; Mimo's cap says its credits; whoever isn't on Plus hears, once, how
 * many Plus has; the cap on all paid AI goes without a figure. App and
 * WhatsApp, Spanish and English. And the 80 % line and the route message.
 */
import { describe, expect, it } from 'vitest'
import { BUDGET_WARNING_LINE } from '../services/advisorBudget.js'
import { capCredits, capNoticeApp, capNoticeAppShort, capNoticeWhatsApp } from '../services/capNotice.js'
import { spendCapMessage } from '../services/spendCap.js'
import { COPY } from '../services/whatsapp/inbound.js'

const WEB = 'https://mimoia.com'
const PLUS_LINE = 'Con Plus son 15.000 al mes; se cambia en Perfil → Suscripción.'

describe('which figure the notice carries', () => {
  it('Mimo’s cap → its credits; the cap on all paid AI → none', () => {
    expect(capCredits('asistente', 6)).toBe(6000)
    expect(capCredits('asistente', 15)).toBe(15000)
    expect(capCredits('ia', 10)).toBeNull()
  })
})

describe('the notices', () => {
  const all = (credits: number | null) => [
    capNoticeApp(credits),
    capNoticeAppShort(credits),
    capNoticeWhatsApp(credits, WEB),
    capNoticeWhatsApp(credits, WEB, 'en'),
  ]

  it('never a euro', () => {
    for (const credits of [6000, 15000, 18000, null]) for (const text of all(credits)) expect(text).not.toMatch(/€|euro/i)
  })

  it('Esencial: its 6.000 credits, the 1st, what still works and, once, how many Plus has', () => {
    const app = capNoticeApp(6000)
    expect(app.startsWith('Este mes ya has gastado tus 6.000 créditos de Mimo; se renuevan el día 1.')).toBe(true)
    expect(app).toContain('«¿qué hay hoy?», «mándame el menú», «la lista de la compra» y, en el modo cocina, «siguiente»')
    expect(app).toContain(PLUS_LINE)
    const wa = capNoticeWhatsApp(6000, WEB)
    expect(wa.split('\n')[0]).toBe('Este mes ya has gastado tus 6.000 créditos de Mimo; se renuevan el día 1.')
    expect(wa).toContain('sigo contestando aquí los botones de mis avisos')
    expect(wa).toContain(PLUS_LINE)
    expect(wa).toContain(`${WEB}/menu`)
    expect(wa).toContain(`${WEB}/shopping`)
    // The short line after the notice doesn't repeat it.
    expect(capNoticeAppShort(6000)).not.toContain('Plus')
    expect(capNoticeAppShort(6000)).toContain('día 1')
  })

  it('Plus (or a cap at least as high): no line about Plus', () => {
    for (const credits of [15000, 18000]) {
      expect(capNoticeApp(credits)).not.toContain('Plus')
      expect(capNoticeWhatsApp(credits, WEB)).not.toContain('Plus')
      expect(capNoticeWhatsApp(credits, WEB, 'en')).not.toContain('Plus')
    }
    expect(capNoticeApp(15000)).toContain('tus 15.000 créditos de Mimo')
  })

  it('the cap on all paid AI: no figure, no credits, no Plus', () => {
    for (const text of all(null)) {
      expect(text).not.toMatch(/\d\.\d{3}|\d,\d{3}/)
      expect(text).not.toContain('Plus')
    }
    expect(capNoticeApp(null)).toContain('día 1')
    expect(capNoticeWhatsApp(null, WEB)).toContain(`${WEB}/menu`)
  })

  it('English: the credits grouped the English way, the 1st, the links', () => {
    const en = capNoticeWhatsApp(6000, WEB, 'en')
    expect(en.split('\n')[0]).toBe('You’ve used your 6,000 Mimo credits for this month; they renew on the 1st.')
    expect(en).toContain('With Plus it’s 15,000 a month; you can change it in Profile → Subscription.')
    expect(en).toContain(`${WEB}/shopping`)
  })
})

describe('the other lines the user reads', () => {
  it('the 80 % line speaks of credits', () => {
    expect(BUDGET_WARNING_LINE).toBe('Te quedan pocos créditos de Mimo este mes; se renuevan el día 1.')
  })

  it('the route message and Telegram’s have no euros', () => {
    expect(spendCapMessage()).toBe('Has llegado al límite de uso de la IA de este mes. Se renueva el día 1.')
    expect(COPY.budget(6000)).toBe('Has alcanzado tu límite mensual de Mimo (6.000 créditos). Se renueva el día 1.')
    expect(COPY.budget(null)).not.toMatch(/€|créditos/)
  })
})
