/**
 * The signup and login limits are per IP, and many real readers can share one
 * IP (mobile CGNAT, offices). If they drop back to 10/h and 20/5min, a press
 * spike locks people out of signing up.
 */
import { describe, expect, it } from 'vitest'
import { AUTH_LIMITS } from '../config/authLimits.js'

describe('AUTH_LIMITS', () => {
  it('lets at least 50 signups per IP per hour through', () => {
    expect(AUTH_LIMITS.register.max).toBeGreaterThanOrEqual(50)
    expect(AUTH_LIMITS.register.windowMs).toBeLessThanOrEqual(60 * 60 * 1000)
  })

  it('lets at least 60 logins per IP per 5 minutes through', () => {
    expect(AUTH_LIMITS.login.max).toBeGreaterThanOrEqual(60)
    expect(AUTH_LIMITS.login.windowMs).toBeLessThanOrEqual(5 * 60 * 1000)
  })
})
