/**
 * Per-IP limits on the public auth surface (see middleware/rateLimit).
 *
 * Sized for a press spike: Spanish mobile carriers put many phones behind one
 * public IP (CGNAT), and so do offices, so readers of the same article can
 * share an address. 10 signups per hour per IP blocked real people; 50 still
 * stops mass registration from one machine.
 */
export const AUTH_LIMITS = {
  register: { max: 50, windowMs: 60 * 60 * 1000 }, // 50 new accounts per IP per hour
  login: { max: 60, windowMs: 5 * 60 * 1000 }, // 60 login attempts per IP per 5 minutes
} as const
