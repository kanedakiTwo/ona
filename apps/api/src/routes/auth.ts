import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { eq, or, sql } from 'drizzle-orm'
import { roleForEmail } from '../services/adminEmails.js'
import { z } from 'zod'
import { db } from '../db/connection.js'
import { users } from '../db/schema.js'
import { validate } from '../middleware/validate.js'
import { AUTH_LIMITS } from '../config/authLimits.js'
import { registerSchema, loginSchema, WAITLIST_NEWSLETTER_CONSENT_VERSION } from '@ona/shared'
import {
  REGISTRATION_INVITE_REQUIRED,
  consumeCampaignUse,
  findUsableCampaign,
  isHouseholdInviteUsable,
  registrationAccess,
} from '../services/inviteCampaigns.js'
import { REGISTER_SAME_MAILBOX, registerConflict } from '../services/registerConflict.js'
import {
  confirmEmailEmail,
  confirmEmailToken,
  confirmEmailUrl,
  confirmEmailWithToken,
  sameMailboxCandidates,
  sameMailboxTaken,
} from '../services/emailConfirmation.js'
import { maskEmail, sendEmail } from '../services/email.js'
import { env } from '../config/env.js'
import { consumeToken } from '../services/passwordReset.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { markWaitlistJoined } from '../services/waitlist.js'
import {
  WAITLIST_INVITE_ERRORS,
  checkWaitlistInvite,
  consumeWaitlistInvite,
  releaseWaitlistInvite,
  waitlistInviteForEmail,
} from '../services/waitlistInvites.js'
import { trackEvent } from '../services/usageEvents.js'
import { accountReferralUrl, ensureReferralCode, inviterCodeForSignup } from '../services/accountReferrals.js'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import { welcomeKind } from '../services/accountEmails.js'
import { isWhatsAppAvailableFor } from '../services/whatsapp/config.js'
import { defaultAccountMailerDeps, requestPasswordReset, sendWelcomeEmail } from '../services/accountMailer.js'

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

// POST /register
router.post('/register', registerLimiter, validate(registerSchema), async (req, res) => {
  try {
    const { username, password, inviteCode, householdInviteToken, newsletterOptIn, waitlistToken, invitedBy } = req.body
    // `registerSchema` trims and lowercases the email (PRO-1271), so it is the
    // same one the waitlist and ADMIN_EMAILS use.
    const email: string = req.body.email

    // One-time link from the waitlist invitation (PRO-97): it must be valid,
    // unused and for this same email. It is used up below, with the account.
    if (waitlistToken) {
      const state = await checkWaitlistInvite(waitlistToken, email)
      if (state !== 'ok') {
        res.status(state === 'used' ? 410 : 403).json(WAITLIST_INVITE_ERRORS[state])
        return
      }
    }

    // Closed beta (PRO-27): only with an invitation unless REGISTRATION_MODE=open.
    // A valid campaign link is recorded on the account in either mode.
    const campaign = await findUsableCampaign(inviteCode)
    const listInvite =
      env.REGISTRATION_MODE === 'invite' && !campaign && !waitlistToken ? await waitlistInviteForEmail(email) : null
    const access = registrationAccess({
      mode: env.REGISTRATION_MODE,
      isAdminEmail: env.ADMIN_EMAILS.includes(email),
      campaignOk: campaign != null,
      // The link, or (invited before PRO-97, no link exists) the email alone.
      waitlistInvited: !!waitlistToken || listInvite === 'legacy',
      householdInviteOk:
        env.REGISTRATION_MODE === 'invite' && !campaign ? await isHouseholdInviteUsable(householdInviteToken) : false,
    })
    if (!access) {
      // Invited from the list but came without the link: say how to get in.
      res.status(403).json(listInvite === 'needs_link' ? WAITLIST_INVITE_ERRORS.link_required : REGISTRATION_INVITE_REQUIRED)
      return
    }
    // Username/email unique, only past the gate (PRO-1351: without an
    // invitation the answer is the same whether or not the email has an
    // account). The email whatever its capitals (PRO-1271: older accounts may
    // still have them, and `uq_users_email_lower` backs it). Before any link
    // or campaign use is taken.
    const existing = await db
      .select({ username: users.username, email: users.email })
      .from(users)
      .where(or(eq(users.username, username), sql`lower(${users.email}) = ${email}`))
      .limit(2)
    const conflict = registerConflict(existing, { username, email })
    if (conflict) {
      res.status(409).json(conflict)
      return
    }
    // Correo comprobado: «ana+x@…» (and «a.na@gmail.com») is ana's mailbox,
    // not another account nor another free trial. Admins' aliases may.
    if (sameMailboxTaken(email, await sameMailboxCandidates(email))) {
      res.status(409).json(REGISTER_SAME_MAILBOX)
      return
    }
    // Use the link up now; if someone used it meanwhile, it no longer lets you in.
    if (waitlistToken && !(await consumeWaitlistInvite(waitlistToken))) {
      res.status(410).json(WAITLIST_INVITE_ERRORS.used)
      return
    }
    // Take the use now; if it ran out meanwhile, the link no longer lets you in.
    const campaignId = campaign && (await consumeCampaignUse(campaign.id)) ? campaign.id : null
    if (access === 'campaign' && !campaignId) {
      if (waitlistToken) await releaseWaitlistInvite(waitlistToken)
      res.status(403).json(REGISTRATION_INVITE_REQUIRED)
      return
    }

    const passwordHash = await bcrypt.hash(password, 10)
    // «Invitar a otro hogar» (PRO-162): the inviter's code (never their email)
    // and where the visit came from. Never blocks or fails the sign-up.
    const invitedByCode = await inviterCodeForSignup(invitedBy, { email, householdInviteToken })
    const { signupSource, utmSource, utmMedium, utmCampaign } = req.body
    const hasAttribution = [signupSource, utmSource, utmMedium, utmCampaign].some((v) => v != null)

    const [user] = await db
      .insert(users)
      .values({
        username,
        email,
        passwordHash,
        // From the first moment, not only from the next login (La mesa de la
        // Yaya: an account made with a REVIEWER_EMAILS email opens /mesa at once).
        role: roleForEmail(email),
        ageConfirmedAt: new Date(),
        inviteCampaignId: campaignId,
        invitedByCode,
        signupAttribution: hasAttribution
          ? { source: signupSource ?? null, utmSource: utmSource ?? null, utmMedium: utmMedium ?? null, utmCampaign: utmCampaign ?? null }
          : null,
        // «Primeros pasos» on the first /menu visit (PRO-07): only new sign-ups.
        firstStepsPending: true,
        // Correo comprobado: to confirm (the welcome's button or WhatsApp),
        // except an admin's own email, which the server's config vouches for.
        emailConfirmedAt: env.ADMIN_EMAILS.includes(email) ? new Date() : null,
        // Friday newsletter, a separate unticked box (PRO-95, specs/newsletter.md).
        ...(newsletterOptIn === true
          ? {
              newsletterOptIn: true,
              newsletterConsentAt: new Date(),
              newsletterConsentVersion: WAITLIST_NEWSLETTER_CONSENT_VERSION,
            }
          : {}),
      })
      .returning()
      .catch(async (err) => {
        // The account wasn't created (e.g. a concurrent duplicate): give the link back.
        if (waitlistToken) await releaseWaitlistInvite(waitlistToken)
        throw err
      })

    // Auto-create a solo household so every authed read has a valid scope.
    // Falls back silently if the helper can't run (e.g. migration not yet
    // applied) — the auth middleware will catch the missing primary
    // household with code: 'NO_HOUSEHOLD' rather than failing register.
    try {
      const { createSoloHouseholdForNewUser } = await import('../services/householdStore.js')
      await createSoloHouseholdForNewUser(user.id)
    } catch (e) {
      console.error('[register] solo household creation failed (continuing):', e)
    }

    // Their own invitation code (reuses their waitlist code if they had one).
    try {
      await ensureReferralCode(user.id)
    } catch (e: any) {
      console.error('[register] referral code failed (continuing):', e?.message ?? e)
    }

    // Someone from the waitlist (invited or not) has arrived: mark the entry
    // joined. Never blocks or fails the registration (specs/waitlist.md).
    void markWaitlistJoined(email)
    // Product analytics (specs/metrics.md): how they got in, never who.
    trackEvent('signup_completed', { userId: user.id, channel: 'web', props: { access } })
    // Welcome email (specs/email.md): beta, joining a home, or open sign-up.
    // Fire and forget: it never delays or fails the registration.
    void sendWelcomeEmail(
      {
        email: user.email,
        kind: welcomeKind({ access, joiningHousehold: !!householdInviteToken }),
        // PRO-1040: the «Conecta WhatsApp» step only when Perfil can connect it.
        whatsapp: isWhatsAppAvailableFor(user.email),
        // Correo comprobado: its button confirms the email.
        confirmUrl: user.emailConfirmedAt ? undefined : confirmEmailUrl(env.WEB_PUBLIC_URL, confirmEmailToken(user.id, user.email)),
      },
      defaultAccountMailerDeps(),
    ).catch((e) => console.error('[register] welcome email failed (continuing):', e?.message ?? e))

    const token = jwt.sign({ userId: user.id }, env.JWT_SECRET, {
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    })
    const { passwordHash: _, ...userWithoutPassword } = user

    res.status(201).json({ token, user: userWithoutPassword })
  } catch (err: any) {
    console.error('Register error:', err)
    res.status(500).json({ error: err?.message || 'Internal server error' })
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
      res.status(403).json({
        error:
          'Tu cuenta está suspendida. Contacta con el equipo de Mimoia si crees que es un error.',
        code: 'SUSPENDED',
      })
      return
    }

    // Reconcile role from ADMIN_EMAILS / REVIEWER_EMAILS on every login.
    // Source of truth is the env vars; the role survives only if the email
    // is still listed.
    // Exact match (PRO-1271): an account whose email differs from a listed
    // one only in its capitals never becomes admin.
    const desiredRole = roleForEmail(user.email)
    let role = user.role
    if (role !== desiredRole) {
      const [updated] = await db
        .update(users)
        .set({ role: desiredRole })
        .where(eq(users.id, user.id))
        .returning({ role: users.role })
      role = updated.role
    }

    const token = jwt.sign({ userId: user.id }, env.JWT_SECRET, {
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    })

    const { passwordHash, ...userWithoutPassword } = user
    userWithoutPassword.role = role

    res.json({ token, user: userWithoutPassword })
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
