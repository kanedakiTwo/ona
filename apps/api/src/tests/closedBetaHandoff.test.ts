/**
 * PRO-1411 (apps/web/src/lib/closedBeta.ts): who gets past the closed beta on
 * /login and /register, and the hand-over of the email and the Friday box
 * from /register's «beta cerrada» to the waitlist form.
 */
import { describe, expect, it } from 'vitest'
import { hasInvitation, rememberWaitlistHandoff, takeWaitlistHandoff } from '../../../web/src/lib/closedBeta'

function memoryStore() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  }
}

describe('hasInvitation', () => {
  it('any of campaign, waitlist link or household invitation counts', () => {
    expect(hasInvitation({})).toBe(false)
    expect(hasInvitation({ campaign: 'abc' })).toBe(true)
    expect(hasInvitation({ waitlistToken: 'tok' })).toBe(true)
    expect(hasInvitation({ householdInviteToken: 'inv' })).toBe(true)
  })
})

describe('waitlist hand-over', () => {
  it('passes the email and the Friday box once', () => {
    const store = memoryStore()
    rememberWaitlistHandoff({ email: ' ana@example.com ', newsletterOptIn: true }, store)
    expect(takeWaitlistHandoff(store)).toEqual({ email: 'ana@example.com', newsletterOptIn: true })
    expect(takeWaitlistHandoff(store)).toBeNull()
  })

  it('from /login it carries nothing but still says «bring the form into view»', () => {
    const store = memoryStore()
    rememberWaitlistHandoff({}, store)
    expect(takeWaitlistHandoff(store)).toEqual({ email: '', newsletterOptIn: false })
  })

  it('a broken value is dropped, not thrown', () => {
    const store = memoryStore()
    store.setItem('ona.waitlist.prefill', '{nope')
    expect(takeWaitlistHandoff(store)).toBeNull()
    expect(store.data.size).toBe(0)
    store.setItem('ona.waitlist.prefill', JSON.stringify({ email: 42, newsletterOptIn: 'yes' }))
    expect(takeWaitlistHandoff(store)).toEqual({ email: '', newsletterOptIn: false })
  })

  it('without storage it does nothing', () => {
    expect(() => rememberWaitlistHandoff({ email: 'a@example.com' }, null)).not.toThrow()
    expect(takeWaitlistHandoff(null)).toBeNull()
  })
})
