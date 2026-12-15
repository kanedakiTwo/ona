/**
 * Correo comprobado (specs/auth.md): proving the email at sign-up without
 * slowing it down. One mailbox, one account («+algo» and Gmail's dots are the
 * same email; admins' aliases may), «¿Querías decir…?» for typos, the signed
 * button of the welcome, a small Mimo cap until it's confirmed (the month's
 * pace never lifts it) and no emails but the confirmation and the password
 * reset; `email_confirmed` in /admin/usage.
 */
import { describe, expect, it } from 'vitest'
import jwt from 'jsonwebtoken'
import { MIMO_UNCONFIRMED_CAP_EUR, MIMO_UNCONFIRMED_CREDITS, canonicalEmail, suggestEmailFix } from '@ona/shared'
import {
  confirmEmailEmail,
  confirmEmailToken,
  confirmEmailUrl,
  mayEmailAccount,
  readConfirmEmailToken,
  sameMailboxTaken,
} from '../services/emailConfirmation.js'
import { REGISTER_SAME_MAILBOX } from '../services/registerConflict.js'
import { welcomeEmail, CONFIRM_BUTTON_LINE } from '../services/accountEmails.js'
import { advisorBudgetStatus, currentMonthKey, mimoCapEur } from '../services/advisorBudget.js'
import { NO_CAP_MICROS } from '../services/spendPace.js'
import { capNoticeUnconfirmed } from '../services/capNotice.js'
import { sendTrialEndingEmails, type TrialEmailCandidate, type TrialEmailRepo } from '../services/trialEmails.js'
import { sendFounderOffers, type OfferCandidate, type OfferRepo } from '../services/founderOffer.js'
import { selectNewsletterRecipients, type NewsletterCandidate } from '../services/newsletter.js'
import { planEmailQuestion, type EmailCandidateHousehold } from '../services/emailQuestion.js'
import { PASSIVE_USAGE_EVENTS, USAGE_EVENTS, sanitizeProps } from '../services/usageEvents.js'
import { BREAKDOWN_EVENTS, USAGE_DEFINITIONS, buildTotals, dayRange } from '../services/usageReport.js'
import type { EmailMessage, EmailResult } from '../services/email.js'

const SECRET = 'test-secret-de-al-menos-32-caracteres!!'

describe('one mailbox, one account', () => {
  it('«+algo» is the same email, in any domain; in Gmail the dots too (and googlemail is gmail)', () => {
    expect(canonicalEmail('Ana+Menu@Casa.es')).toBe('ana@casa.es')
    expect(canonicalEmail(' ana+1+2@casa.es ')).toBe('ana@casa.es')
    expect(canonicalEmail('a.na.lopez+prueba@gmail.com')).toBe('analopez@gmail.com')
    expect(canonicalEmail('A.Na@GoogleMail.com')).toBe('ana@gmail.com')
    // Outside Gmail a dot is another mailbox.
    expect(canonicalEmail('a.na@hotmail.com')).toBe('a.na@hotmail.com')
    expect(canonicalEmail('ana@casa.es')).toBe('ana@casa.es')
  })

  it('a sign-up with the mailbox of an existing account is taken; not when it is an admin’s (their test accounts)', () => {
    expect(sameMailboxTaken('ana+prueba@casa.es', ['ana@casa.es'], [])).toBe(true)
    expect(sameMailboxTaken('a.na@gmail.com', ['ana+x@googlemail.com'], [])).toBe(true)
    expect(sameMailboxTaken('ana2@casa.es', ['ana@casa.es'], [])).toBe(false)
    expect(sameMailboxTaken('a.na@hotmail.com', ['ana@hotmail.com'], [])).toBe(false)
    // ADMIN_EMAILS: its aliases open accounts (and only its).
    expect(sameMailboxTaken('miguel+hogar2@casa.es', ['miguel@casa.es', 'miguel+hogar1@casa.es'], ['miguel@casa.es'])).toBe(false)
    expect(sameMailboxTaken('ana+prueba@casa.es', ['ana@casa.es'], ['miguel@casa.es'])).toBe(true)
  })

  it('the 409 says why, with the code the web turns into «Entrar» and «¿Has olvidado la contraseña?»', () => {
    expect(REGISTER_SAME_MAILBOX.code).toBe('EMAIL_TAKEN')
    expect(REGISTER_SAME_MAILBOX.error).toContain('«+algo»')
  })
})

describe('«¿Querías decir…?»', () => {
  it('a typo in a common domain gets the fix', () => {
    expect(suggestEmailFix('ana@gmial.com')).toBe('ana@gmail.com')
    expect(suggestEmailFix('ana@gmail.con')).toBe('ana@gmail.com')
    expect(suggestEmailFix('ana@gmail.es')).toBe('ana@gmail.com')
    expect(suggestEmailFix('Ana@Hotmial.com')).toBe('ana@hotmail.com')
    expect(suggestEmailFix('ana@outlok.es')).toBe('ana@outlook.es')
    expect(suggestEmailFix('ana@gmail')).toBe('ana@gmail.com')
  })

  it('a known domain, a real neighbour, an unknown one or an unfinished address: nothing', () => {
    for (const e of ['ana@gmail.com', 'ana@hotmail.es', 'ana@mail.com', 'ana@outlook.fr', 'ana@live.es', 'ana@test.local', 'ana@uam.es', 'ana@', 'ana', '']) {
      expect(suggestEmailFix(e)).toBeNull()
    }
  })
})

describe('the button of the welcome', () => {
  it('a signed link for this account and email; a login token, another secret or an expired one confirm nothing', () => {
    const t = confirmEmailToken('u-1', 'Ana@Casa.es', SECRET)
    expect(readConfirmEmailToken(t, SECRET)).toEqual({ userId: 'u-1', email: 'ana@casa.es' })
    expect(readConfirmEmailToken(t, `${SECRET}x`)).toBeNull()
    expect(readConfirmEmailToken(jwt.sign({ userId: 'u-1' }, SECRET), SECRET)).toBeNull()
    const old = jwt.sign({ purpose: 'confirm-email', email: 'ana@casa.es' }, SECRET, { subject: 'u-1', expiresIn: -10 })
    expect(readConfirmEmailToken(old, SECRET)).toBeNull()
    expect(confirmEmailUrl('https://mimoia.com/', 'a.b-c')).toBe('https://mimoia.com/confirmar-correo?t=a.b-c')
  })

  it('the welcome carries «Confirma tu correo» while unconfirmed, else «Abrir Mimoia»', () => {
    const url = 'https://mimoia.com/confirmar-correo?t=abc'
    for (const kind of ['general', 'beta', 'household'] as const) {
      const m = welcomeEmail({ email: 'ana@casa.es', kind, publicUrl: 'https://mimoia.com', confirmUrl: url })
      expect(m.html).toContain('Confirma tu correo')
      expect(m.html).toContain(url)
      expect(m.text).toContain(url)
      expect(m.text).toContain(CONFIRM_BUTTON_LINE)
    }
    const confirmed = welcomeEmail({ email: 'ana@casa.es', kind: 'general', publicUrl: 'https://mimoia.com' })
    expect(confirmed.html).toContain('Abrir Mimoia')
    expect(confirmed.html).not.toContain('Confirma tu correo')
  })

  it('«Reenviar» sends only the confirmation', () => {
    const m = confirmEmailEmail({ email: 'ana@casa.es', confirmUrl: 'https://mimoia.com/confirmar-correo?t=abc', publicUrl: 'https://mimoia.com' })
    expect(m.subject).toBe('Confirma tu correo de Mimoia')
    expect(m.text).toContain('https://mimoia.com/confirmar-correo?t=abc')
  })
})

/** A db whose every select answers `row` (the cap's read and the month's spend both read it). */
function dbWithRow(row: Record<string, unknown>): any {
  const chain: any = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'limit') return async () => [row]
        if (prop === 'then') return undefined
        return () => chain
      },
    },
  )
  return { select: () => chain }
}

describe('Mimo’s cap until the email is confirmed', () => {
  it('1.000 credits at most, whatever the plan or the household’s cap; a person’s own cap still wins', () => {
    expect(MIMO_UNCONFIRMED_CAP_EUR).toBe(1)
    expect(MIMO_UNCONFIRMED_CREDITS).toBe(1000)
    expect(mimoCapEur({ planEur: 6, unconfirmed: true })).toBe(1)
    expect(mimoCapEur({ planEur: 15, householdEur: 18, unconfirmed: true })).toBe(1)
    expect(mimoCapEur({ planEur: 6 })).toBe(6)
    expect(mimoCapEur({ planEur: 6, householdEur: 18 })).toBe(18)
    expect(mimoCapEur({ ownEur: 20, planEur: 6, unconfirmed: true })).toBe(20)
  })

  it('spent: stopped, even with the month under its pace (which lifts the cap of a confirmed account)', async () => {
    const spent = { cap: null, sub: null, key: currentMonthKey(), micros: 1_200_000 }
    const underPace = async () => true
    const unconfirmed = await advisorBudgetStatus('u-1', dbWithRow({ ...spent, confirmedAt: null }), { underPace })
    expect(unconfirmed).toMatchObject({ exceeded: true, budgetMicros: 1_000_000, unconfirmed: true })
    // A confirmed account past half its 6 € with the month under its pace: no cap.
    const confirmed = await advisorBudgetStatus('u-1', dbWithRow({ ...spent, micros: 3_500_000, confirmedAt: new Date() }), { underPace })
    expect(confirmed).toMatchObject({ exceeded: false, budgetMicros: NO_CAP_MICROS })
    // An account read without the column (older rows, other tests) counts as confirmed.
    const older = await advisorBudgetStatus('u-1', dbWithRow({ ...spent }), { underPace: async () => false })
    expect(older).toMatchObject({ exceeded: false, budgetMicros: 6_000_000 })
  })

  it('the notice says how to get the plan’s credits', () => {
    const text = capNoticeUnconfirmed(MIMO_UNCONFIRMED_CREDITS)
    expect(text).toContain('1.000 créditos')
    expect(text).toContain('Confirma tu correo')
    expect(text).toContain('Reenviar')
    expect(text).not.toContain('€')
  })
})

describe('no emails to an unconfirmed account', () => {
  const mail = () => {
    const sent: EmailMessage[] = []
    return { sent, send: async (m: EmailMessage): Promise<EmailResult> => (sent.push(m), { status: 'sent', id: 'x' }) }
  }
  const dayAt11 = (n: number) => new Date(new Date('2027-01-10T10:00:00Z').getTime() + n * 86_400_000)
  const created = new Date('2027-01-10T14:00:00Z')

  it('mayEmailAccount: only an explicit false holds it back', () => {
    expect(mayEmailAccount({ emailConfirmed: false })).toBe(false)
    expect(mayEmailAccount({ emailConfirmed: true })).toBe(true)
    expect(mayEmailAccount({})).toBe(true)
  })

  it('«Te quedan 2 días»: not sent and not marked, so it goes if they confirm in time', async () => {
    const marked = new Set<string>()
    const repo = (c: TrialEmailCandidate): TrialEmailRepo => ({
      listCandidates: async () => [c],
      claim: async (id) => (marked.add(id), true),
      unclaim: async (id) => void marked.delete(id),
    })
    const m = mail()
    const base: TrialEmailCandidate = { householdId: 'h1', householdCreatedAt: created, ownerEmail: 'ana@casa.es' }
    expect(await sendTrialEndingEmails(dayAt11(12), { repo: repo({ ...base, ownerEmailConfirmed: false }), sendEmail: m.send, publicUrl: '' })).toEqual({ sent: 0, skipped: 0, failed: 0 })
    expect(m.sent).toHaveLength(0)
    expect(marked.size).toBe(0)
    expect(await sendTrialEndingEmails(dayAt11(12), { repo: repo({ ...base, ownerEmailConfirmed: true }), sendEmail: m.send, publicUrl: '' })).toMatchObject({ sent: 1 })
  })

  it('the founder offer: no email (and left pending)', async () => {
    const marked = new Set<string>()
    const c: OfferCandidate = { householdId: 'h1', householdCreatedAt: created, ownerId: 'u1', ownerEmail: 'ana@casa.es', ownerEmailConfirmed: false }
    const repo: OfferRepo = {
      listCandidates: async () => [c],
      weekResolved: async () => false,
      claim: async (id) => (marked.add(id), true),
      unclaim: async (id) => void marked.delete(id),
    }
    const m = mail()
    const r = await sendFounderOffers(dayAt11(10), { repo, sendEmail: m.send, sendWhatsApp: async () => ({ status: 'skipped' }), publicUrl: '' })
    expect(r.offered).toBe(0)
    expect(m.sent).toHaveLength(0)
    expect(marked.size).toBe(0)
  })

  it('the newsletter: not to the account, nor through its waitlist entry with the same email', () => {
    const user: NewsletterCandidate = { source: 'user', email: 'ana@casa.es', status: 'active', newsletterOptIn: true, token: 't', userId: 'u1', emailConfirmed: false }
    const waitlist: NewsletterCandidate = { source: 'waitlist', email: 'ana@casa.es', status: 'joined', newsletterOptIn: true, token: 'w' }
    expect(selectNewsletterRecipients([user, waitlist], new Set())).toEqual([])
    expect(selectNewsletterRecipients([{ ...user, emailConfirmed: true }, waitlist], new Set()).map((r) => r.source)).toEqual(['user'])
  })

  it('the one-off question by email: never to an unconfirmed member; a household with none is left out', () => {
    const now = new Date('2027-03-01T10:00:00Z')
    const member = (id: string, emailConfirmed: boolean, isOwner: boolean) => ({
      userId: id,
      email: `${id}@casa.es`,
      username: id,
      waitlistName: null,
      role: 'user',
      suspended: false,
      isOwner,
      joinedAt: new Date('2027-01-01T10:00:00Z'),
      saidNo: false,
      emailConfirmed,
    })
    const h = (members: ReturnType<typeof member>[]): EmailCandidateHousehold => ({
      householdId: 'h1',
      createdAt: new Date('2027-01-01T10:00:00Z'),
      lastActivityAt: null,
      members,
    })
    const ctx = { now, alreadySent: new Set<string>(), adminEmails: [], testDomains: [] }
    const none = planEmailQuestion([h([member('ana', false, true)])], ctx)
    expect(none.recipients).toEqual([])
    expect(none.excluded.sin_confirmar).toBe(1)
    const other = planEmailQuestion([h([member('ana', false, true), member('luis', true, false)])], ctx)
    expect(other.recipients.map((r) => r.userId)).toEqual(['luis'])
  })
})

describe('email_confirmed in /admin/usage', () => {
  it('a passive usage event, broken down by via and counted in the totals', () => {
    expect(USAGE_EVENTS).toContain('email_confirmed')
    expect(PASSIVE_USAGE_EVENTS.has('email_confirmed')).toBe(true)
    expect(BREAKDOWN_EVENTS).toContain('email_confirmed')
    expect(USAGE_DEFINITIONS.breakdown).toContain('email_confirmed')
    expect(sanitizeProps({ via: 'whatsapp' })).toEqual({ via: 'whatsapp' })
    const totals = buildTotals({
      days: dayRange('2026-12-15', '2026-12-16'),
      today: '2026-12-16',
      counts: [
        { day: '2026-12-15', name: 'email_confirmed', channel: 'web', count: 3 },
        { day: '2026-12-16', name: 'email_confirmed', channel: 'whatsapp', count: 1 },
      ],
      householdDays: [
        { householdId: 'h1', day: '2026-12-15', name: 'email_confirmed', channel: 'web' },
        { householdId: 'h2', day: '2026-12-16', name: 'email_confirmed', channel: 'whatsapp' },
      ],
    })
    expect(totals.events.email_confirmed).toBe(4)
    expect(totals.householdsByEvent.email_confirmed).toBe(2)
  })
})
