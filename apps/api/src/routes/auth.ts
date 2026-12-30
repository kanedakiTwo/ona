import { Router } from 'express'
import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { eq, inArray, or, sql } from 'drizzle-orm'
import { roleForEmail } from '../services/adminEmails.js'
import { z } from 'zod'
import { db } from '../db/connection.js'
import { users } from '../db/schema.js'
import { validate } from '../middleware/validate.js'
import { AUTH_LIMITS } from '../config/authLimits.js'
import { registerSchema, loginSchema } from '@ona/shared'
import {
  confirmEmailEmail,
  confirmEmailToken,
  confirmEmailUrl,
  confirmEmailWithToken,
} from '../services/emailConfirmation.js'
import { maskEmail, sendEmail } from '../services/email.js'
import { env } from '../config/env.js'
import { consumeToken } from '../services/passwordReset.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { accountReferralUrl, ensureReferralCode } from '../services/accountReferrals.js'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import { defaultAccountMailerDeps, requestPasswordReset } from '../services/accountMailer.js'
import { signUp } from '../services/accountSignup.js'
import { googleAccountStep, googleUsernameCandidates, verifyGoogleIdToken } from '../services/googleIdToken.js'

const router = Router()

// Anti-abuse limits on the public auth surface, keyed by client IP. Generous
// enough that a real user (or the smoke suite) never trips them, tight enough
// to stop mass registration and credential-stuffing. See middleware/rateLimit.
// Test harnesses (CI, apps/web/scripts/test-e2e.sh) set RATE_LIMIT_DISABLED=true
// because the e2e suite registers one user per test from localhost; that flag
// is ignored on a deployed runtime (NODE_ENV=production or Railway).
const registerLimiter = rateLimit({
  ...AUTH_LIMITS.register,
  message: 'Demasiados registros desde esta red. Inténtalo más tarde.',
})
const loginLimiter = rateLimit({
  ...AUTH_LIMITS.login,
  message: 'Demasiados intentos de inicio de sesión. Espera unos minutos.',
})

const SUSPENDED_MESSAGE = 'Tu cuenta está suspendida. Contacta con el equipo de Mimoia si crees que es un error.'

/**
 * Reconcile role from ADMIN_EMAILS / REVIEWER_EMAILS on every login. Source of
 * truth is the env vars; the role survives only if the email is still listed.
 * Exact match (PRO-1271): an account whose email differs from a listed one only
 * in its capitals never becomes admin.
 */
async function withCurrentRole(user: typeof users.$inferSelect): Promise<typeof users.$inferSelect> {
  const desiredRole = roleForEmail(user.email)
  if (user.role === desiredRole) return user
  const [updated] = await db.update(users).set({ role: desiredRole }).where(eq(users.id, user.id)).returning({ role: users.role })
  return { ...user, role: updated.role }
}

// POST /register
router.post('/register', registerLimiter, validate(registerSchema), async (req, res) => {
  try {
    // `registerSchema` trims and lowercases the email (PRO-1271), so it is the
    // same one the waitlist and ADMIN_EMAILS use. Every gate and step of a new
    // account lives in `signUp` (services/accountSignup.ts), shared with Google.
    const { password, ...body } = req.body
    const result = await signUp({ ...body, method: 'password', passwordHash: () => bcrypt.hash(password, 10) })
    if (!result.ok) {
      res.status(result.status).json(result.body)
      return
    }
    res.status(201).json(sessionFor(result.user))
  } catch (err: any) {
    console.error('Register error:', err)
    res.status(500).json({ error: err?.message || 'Internal server error' })
  }
})

/** The JWT and the account without its password hash, as login and sign-up answer. */
function sessionFor(user: typeof users.$inferSelect) {
  const token = jwt.sign({ userId: user.id }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  })
  const { passwordHash: _, ...userWithoutPassword } = user
  return { token, user: userWithoutPassword }
}

// «Continuar con Google» (PRO-1503, specs/auth.md).
// GET /auth/providers — public: which ways in besides the password the web shows.
router.get('/auth/providers', (_req, res) => {
  res.json({ google: env.GOOGLE_CLIENT_ID ? { clientId: env.GOOGLE_CLIENT_ID } : null })
})

// POST /auth/google { credential, ageConfirmed?, newsletterOptIn?, invite and attribution fields }
// The ID token Google Identity Services gave the browser. An account already
// joined to that Google account, or with its email, signs in (and is joined);
// with no account, `ageConfirmed: true` creates one through `signUp` (same
// gates as /register); without it the answer is `needs_signup` so the page
// asks for «Tengo 14 años o más» and sends the same credential again.
const googleSchema = registerSchema
  .pick({
    inviteCode: true,
    householdInviteToken: true,
    waitlistToken: true,
    newsletterOptIn: true,
    invitedBy: true,
    signupSource: true,
    utmSource: true,
    utmMedium: true,
    utmCampaign: true,
  })
  .extend({ credential: z.string().min(20).max(8192), ageConfirmed: z.boolean().optional() })

router.post('/auth/google', loginLimiter, validate(googleSchema), async (req, res) => {
  try {
    if (!env.GOOGLE_CLIENT_ID) {
      res.status(404).json({ code: 'GOOGLE_DISABLED', error: 'Entrar con Google no está disponible.' })
      return
    }
    const { credential, ageConfirmed, ...body } = req.body
    const verified = await verifyGoogleIdToken(credential, env.GOOGLE_CLIENT_ID)
    if (!verified.ok) {
      res.status(401).json(
        verified.error === 'unverified_email'
          ? { code: 'GOOGLE_EMAIL_UNVERIFIED', error: 'Tu cuenta de Google no tiene el correo verificado. Crea la cuenta con tu correo y una contraseña.' }
          : { code: 'GOOGLE_TOKEN_INVALID', error: 'No hemos podido comprobar tu cuenta de Google. Vuelve a intentarlo.' },
      )
      return
    }
    const identity = verified.identity
    const [bySub] = await db.select().from(users).where(eq(users.googleSub, identity.sub)).limit(1)
    const [byEmail] = bySub
      ? []
      : await db.select().from(users).where(sql`lower(${users.email}) = ${identity.email}`).limit(1)
    const step = googleAccountStep(identity.sub, bySub ?? null, byEmail ?? null, ageConfirmed === true)

    if (step.step === 'other_google') {
      res.status(409).json({
        code: 'GOOGLE_OTHER_ACCOUNT',
        error: 'Tu cuenta de Mimoia con este correo está unida a otra cuenta de Google. Entra con esa cuenta de Google o con tu contraseña.',
      })
      return
    }
    if (step.step === 'suspended') {
      res.status(403).json({ error: SUSPENDED_MESSAGE, code: 'SUSPENDED' })
      return
    }
    if (step.step === 'needs_age') {
      res.json({ status: 'needs_signup', email: identity.email })
      return
    }
    if (step.step === 'login') {
      let user = (bySub ?? byEmail)!
      if (step.link) {
        // Joined from now on; Google has just vouched for the email too.
        ;[user] = await db
          .update(users)
          .set({ googleSub: identity.sub, emailConfirmedAt: user.emailConfirmedAt ?? new Date() })
          .where(eq(users.id, user.id))
          .returning()
      }
      res.json({ status: 'signed_in', ...sessionFor(await withCurrentRole(user)) })
      return
    }

    // A new account: the first free «Tu nombre» among «Ana», «Ana 2»…
    const candidates = googleUsernameCandidates(identity)
    const taken = new Set(
      (await db.select({ username: users.username }).from(users).where(inArray(users.username, candidates))).map((u) => u.username),
    )
    const username = candidates.find((c) => !taken.has(c)) ?? `${candidates[0].slice(0, 20)} ${Date.now() % 100000}`
    const result = await signUp({
      ...body,
      username,
      email: identity.email,
      method: 'google',
      emailVerified: true,
      googleSub: identity.sub,
      // No password: a random one nobody knows; «¿Has olvidado la contraseña?» sets one.
      passwordHash: () => bcrypt.hash(randomBytes(32).toString('base64url'), 10),
    })
    if (!result.ok) {
      res.status(result.status).json(result.body)
      return
    }
    res.status(201).json({ status: 'created', ...sessionFor(result.user) })
  } catch (err) {
    console.error('Google sign-in error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /referrals/me — the account's «Invitar a otro hogar» link (PRO-162).
router.get('/referrals/me', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const code = await ensureReferralCode(req.userId!)
    res.json({ code, link: accountReferralUrl(code) })
  } catch (err: any) {
    console.error('[referrals] me failed:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /login
router.post('/login', loginLimiter, validate(loginSchema), async (req, res) => {
  try {
    const { username, password } = req.body

    // Support login with username OR email (the email whatever its capitals)
    const [user] = await db
      .select()
      .from(users)
      .where(
        or(eq(users.username, username), sql`lower(${users.email}) = ${String(username).trim().toLowerCase()}`),
      )
      .limit(1)

    if (!user) {
      res.status(401).json({ error: 'Invalid credentials' })
      return
    }

    const valid = await bcrypt.compare(password, user.passwordHash)
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials' })
      return
    }

    if (user.suspendedAt) {
      res.status(403).json({ error: SUSPENDED_MESSAGE, code: 'SUSPENDED' })
      return
    }

    res.json(sessionFor(await withCurrentRole(user)))
  } catch (err) {
    console.error('Login error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /auth/confirm-email { token }
// Public: the «Confirma tu correo» button of the welcome (or of «Reenviar»).
// 200 { status: 'confirmed' | 'already' }; 400 TOKEN_INVALID for a bad,
// expired or someone else's link.
const confirmSchema = z.object({ token: z.string().min(1).max(2000) })

router.post('/auth/confirm-email', loginLimiter, async (req, res) => {
  try {
    const parsed = confirmSchema.safeParse(req.body)
    const outcome = parsed.success ? await confirmEmailWithToken(parsed.data.token) : 'invalid'
    if (outcome === 'invalid') {
      res.status(400).json({
        code: 'TOKEN_INVALID',
        error: 'El enlace no es válido o ha caducado. Entra en Mimoia y pulsa «Reenviar» en el aviso del menú.',
      })
      return
    }
    res.json({ status: outcome })
  } catch (err) {
    console.error('Confirm email error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /auth/confirm-email/resend (auth) — «Reenviar» in the /menu notice.
// Sends only the confirmation email; nothing when already confirmed.
const resendLimiter = rateLimit({
  max: 5,
  windowMs: 60 * 60 * 1000, // 5 per IP per hour
  message: 'Ya te hemos mandado varios. Mira en la carpeta de spam o espera un rato.',
})

router.post('/auth/confirm-email/resend', authMiddleware, resendLimiter, async (req: AuthRequest, res) => {
  try {
    const [u] = await db
      .select({ id: users.id, email: users.email, confirmedAt: users.emailConfirmedAt })
      .from(users)
      .where(eq(users.id, req.userId!))
      .limit(1)
    if (!u) {
      res.status(404).json({ error: 'User not found' })
      return
    }
    if (u.confirmedAt) {
      res.json({ status: 'already' })
      return
    }
    const confirmUrl = confirmEmailUrl(env.WEB_PUBLIC_URL, confirmEmailToken(u.id, u.email))
    const r = await sendEmail(confirmEmailEmail({ email: u.email, confirmUrl, publicUrl: env.WEB_PUBLIC_URL }))
    console.log(`[account-mail] confirm email to ${maskEmail(u.email)}: ${r.status}`)
    res.json({ status: r.status })
  } catch (err) {
    console.error('Resend confirm email error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /auth/reset
// Public: trades a one-time password-reset token for a new password.
// Returns 400 with `code: 'TOKEN_INVALID'` if the token is missing,
// already used, or expired — the same shape regardless of which case so the
// page never reveals why a token failed.
const resetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(6),
})

router.post('/auth/reset', loginLimiter, async (req, res) => {
  try {
    const parsed = resetSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_BODY',
        error: 'Datos inválidos.',
        issues: parsed.error.issues,
      })
      return
    }

    await consumeToken(parsed.data.token, parsed.data.password)
    res.json({ ok: true })
  } catch (err) {
    if ((err as { code?: string })?.code === 'TOKEN_INVALID') {
      res.status(400).json({
        code: 'TOKEN_INVALID',
        error: 'El enlace no es válido o ha caducado.',
      })
      return
    }
    console.error('Reset error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /auth/forgot { email }
// Public: «¿Has olvidado la contraseña?». Emails a one-time /reset link valid
// for 1 hour when the email has an active account. Always answers the same
// 200, at once (the email goes out in the background), so the response says
// nothing about whether the account exists.
const forgotSchema = z.object({ email: z.string().trim().email().max(320) })
const forgotLimiter = rateLimit({
  max: 5,
  windowMs: 15 * 60 * 1000, // 5 requests per IP per 15 minutes
  message: 'Demasiadas peticiones. Espera unos minutos.',
})

router.post('/auth/forgot', forgotLimiter, (req, res) => {
  const parsed = forgotSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_EMAIL', error: 'Escribe un email válido.' })
    return
  }
  void requestPasswordReset(parsed.data.email, defaultAccountMailerDeps()).catch((e) =>
    console.error('[auth/forgot] failed:', e?.message ?? e),
  )
  res.json({ ok: true })
})

export default router
