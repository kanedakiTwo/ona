/**
 * Legal's launch review for 15 December 2026 (E-153, annex §A and §B) and the
 * «Lo que ya cocináis» privacy text (E-136). If any of these texts goes back,
 * this fails: the terms (provider from LEGAL_OWNER, withdrawal, renewal,
 * liability, changes, complaints), the line above «Suscribirme», Link as its
 * own controller in /privacidad, and the three billing retouches. The e2e
 * legal-notice.spec.ts and account-paused.spec.ts check the rendered pages.
 *
 * Run: pnpm --filter @ona/api exec vitest run src/tests/termsLaunchReview.test.ts
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FOUNDER_RESERVE_NOTE } from '@ona/shared'
import { chargeNoticeEmail } from '../services/chargeNotice.js'

const WEB = resolve(__dirname, '../../../web/src')
const read = (p: string) => readFileSync(resolve(WEB, p), 'utf8')
/** JSX text with its line breaks and indentation folded to single spaces. */
const flat = (s: string) => s.replace(/\s+/g, ' ')

describe('/terminos after Legal’s launch review (E-153 §A)', () => {
  const src = read('app/(public)/terminos/page.tsx')
  const text = flat(src)

  it('says who provides the service, from LEGAL_OWNER (never written by hand)', () => {
    expect(src).toContain('import { LEGAL_OWNER } from "@ona/shared"')
    expect(text).toContain('Mimoia es un servicio de {LEGAL_OWNER.name}, trabajador autónomo, con NIF {LEGAL_OWNER.nif} y domicilio en {LEGAL_OWNER.address}.')
    expect(src).toMatch(/<h2[^>]*>\s*1\. Quién presta el servicio\s*<\/h2>/)
  })

  it('has the right of withdrawal after «Precio y pagos»', () => {
    expect(text).toContain('tienes 14 días naturales desde que lo contratas (el día que dejas la tarjeta) para desistir sin dar ninguna razón y sin coste')
    expect(src.indexOf('Precio y pagos')).toBeLessThan(src.indexOf('Derecho de desistimiento'))
  })

  it('says it renews with no lock-in and how to cancel, with the 15-day notice', () => {
    expect(text).toContain('La suscripción no tiene permanencia: dura hasta que la canceles y se renueva sola cada mes o cada año')
    expect(text).toContain('Antes del primer cobro y antes de cada renovación anual te avisamos por email al menos 15 días antes')
  })

  it('liability, changes and complaints in Legal’s words; no «tal cual», no unilateral changes', () => {
    expect(text).toContain('Nada de esto limita los derechos que te da la ley como consumidor.')
    expect(text).toContain('Solo cambiamos estos términos por un motivo concreto')
    expect(text).toContain('te contestamos en 15 días como mucho. Por ahora no estamos adheridos a ningún sistema de arbitraje de consumo.')
    expect(text).toContain('Si contratas un plan de pago, los aceptas expresamente al suscribirte.')
    expect(text).not.toContain('tal cual')
    expect(text).not.toContain('Podemos modificar estos términos en cualquier momento')
    expect(text).not.toContain('implica su aceptación')
  })
})

describe('/privacidad: Link and «Lo que ya cocináis» (E-153 §A7, E-136)', () => {
  const text = flat(read('app/(public)/privacidad/page.tsx'))

  it('Link is its own controller, not in the list of our processors', () => {
    expect(text).toContain('como responsable de su propio servicio, con su política de privacidad (link.com/privacy)')
    expect(text).not.toContain('<strong>Stripe (a través de Link)</strong>')
  })

  it('tells what happens with what you tell us you cook at home', () => {
    expect(text).toContain('El audio lo pasa a texto Groq (u OpenAI, si Groq no está disponible) y no lo guardamos.')
    expect(text).toContain('la lectura de los platos que nos cuentas que cocináis en casa')
    expect(text).toContain('El audio y el texto de lo que nos cuentas que cocináis en casa no se guardan')
  })
})

describe('billing copy (E-153 §2 and §B1)', () => {
  it('the line above «Suscribirme» names the terms, no lock-in and the 14 days to withdraw', () => {
    const text = flat(read('app/profile/suscripcion/page.tsx'))
    expect(text).toContain('data-testid="subscribe-legal"')
    expect(text).toContain('No hay permanencia: cancelas cuando quieras desde Perfil → Suscripción, sin llamar y sin dar motivos. Tienes 14 días para desistir sin dar razones')
    expect(text.indexOf('data-testid="subscribe-legal"')).toBeLessThan(text.indexOf('data-testid="subscribe-cta"'))
  })

  it('the founder price is kept «mientras sigas suscrito», never a bare «para siempre»', () => {
    expect(FOUNDER_RESERVE_NOTE).toContain('te guardamos este precio mientras sigas suscrito')
    expect(FOUNDER_RESERVE_NOTE).not.toContain('para siempre')
  })

  it('Link charges, so «se te cobrarán», never «te cobraremos»', () => {
    const m = chargeNoticeEmail({
      email: 'a@example.com', plan: 'esencial', period: 'mensual', founderPrice: false,
      chargeAt: new Date('2026-12-29T11:00:00Z'), publicUrl: 'https://mimoia.com',
    })
    expect(m.text).toContain('se te cobrarán')
    expect(m.text + m.html).not.toContain('te cobraremos')
    expect(read('components/billing/AccountAccessNotice.tsx')).not.toContain('te cobraremos')
  })

  it('the landing and the waitlist say «Te das de baja cuando quieras», not «Te borras con un clic»', () => {
    for (const p of ['app/(public)/page.tsx', 'components/waitlist/WaitlistSection.tsx']) {
      const src = read(p)
      expect(src).toContain('Te das de baja cuando quieras')
      expect(src).not.toContain('Te borras con un clic')
    }
  })
})
