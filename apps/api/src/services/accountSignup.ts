/**
 * Creating an account, for both ways in: «Crear cuenta gratis» with a password
 * (`POST /register`) and «Continuar con Google» (`POST /auth/google`, PRO-1503).
 * One path so both pass the same gates: closed beta and its links, one
 * account per mailbox, campaign uses, the solo household, the referral code,
 * the waitlist, analytics and the welcome email.
 */
import { eq, or, sql } from 'drizzle-orm'
import { WAITLIST_NEWSLETTER_CONSENT_VERSION } from '@ona/shared'
import { db } from '../db/connection.js'
import { users } from '../db/schema.js'
import { env } from '../config/env.js'
import { roleForEmail } from './adminEmails.js'
import {
  REGISTRATION_INVITE_REQUIRED,
  consumeCampaignUse,
  findUsableCampaign,
  isHouseholdInviteUsable,
  registrationAccess,
} from './inviteCampaigns.js'
import { REGISTER_SAME_MAILBOX, registerConflict } from './registerConflict.js'
import { confirmEmailToken, confirmEmailUrl, sameMailboxCandidates, sameMailboxTaken } from './emailConfirmation.js'
import { markWaitlistJoined } from './waitlist.js'
import {
  WAITLIST_INVITE_ERRORS,
  checkWaitlistInvite,
  consumeWaitlistInvite,
  releaseWaitlistInvite,
  waitlistInviteForEmail,
} from './waitlistInvites.js'
import { trackEvent } from './usageEvents.js'
import { ensureReferralCode, inviterCodeForSignup } from './accountReferrals.js'
import { welcomeKind } from './accountEmails.js'
import { isWhatsAppAvailableFor } from './whatsapp/config.js'
import { defaultAccountMailerDeps, sendWelcomeEmail } from './accountMailer.js'

export interface SignUpInput {
  username: string
  /** Trimmed and lowercased (PRO-1271). */
  email: string
  /** Only called past every gate (hashing costs ~70 ms). */
  passwordHash: () => Promise<string>
  method: 'password' | 'google'
  /** Google vouched for the email: the account starts with it confirmed. */
  emailVerified?: boolean
  googleSub?: string
  inviteCode?: string
  householdInviteToken?: string
  waitlistToken?: string
  newsletterOptIn?: boolean
  invitedBy?: string
  signupSource?: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
}

export type SignUpResult =
  | { ok: true; user: typeof users.$inferSelect }
  | { ok: false; status: number; body: Record<string, unknown> }

export async function signUp(input: SignUpInput): Promise<SignUpResult> {
  const { username, email, inviteCode, householdInviteToken, newsletterOptIn, waitlistToken, invitedBy } = input

  // One-time link from the waitlist invitation (PRO-97): it must be valid,
  // unused and for this same email. It is used up below, with the account.
  if (waitlistToken) {
    const state = await checkWaitlistInvite(waitlistToken, email)
    if (state !== 'ok') return { ok: false, status: state === 'used' ? 410 : 403, body: WAITLIST_INVITE_ERRORS[state] }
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
    return {
      ok: false,
      status: 403,
      body: listInvite === 'needs_link' ? WAITLIST_INVITE_ERRORS.link_required : REGISTRATION_INVITE_REQUIRED,
    }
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
  if (conflict) return { ok: false, status: 409, body: conflict }
  // Correo comprobado: «ana+x@…» (and «a.na@gmail.com») is ana's mailbox,
  // not another account nor another free trial. Admins' aliases may.
  if (sameMailboxTaken(email, await sameMailboxCandidates(email))) {
    return { ok: false, status: 409, body: REGISTER_SAME_MAILBOX }
  }
  // Use the link up now; if someone used it meanwhile, it no longer lets you in.
  if (waitlistToken && !(await consumeWaitlistInvite(waitlistToken))) {
    return { ok: false, status: 410, body: WAITLIST_INVITE_ERRORS.used }
  }
  // Take the use now; if it ran out meanwhile, the link no longer lets you in.
  const campaignId = campaign && (await consumeCampaignUse(campaign.id)) ? campaign.id : null
  if (access === 'campaign' && !campaignId) {
    if (waitlistToken) await releaseWaitlistInvite(waitlistToken)
    return { ok: false, status: 403, body: REGISTRATION_INVITE_REQUIRED }
  }

  const passwordHash = await input.passwordHash()
  // «Invitar a otro hogar» (PRO-162): the inviter's code (never their email)
  // and where the visit came from. Never blocks or fails the sign-up.
  const invitedByCode = await inviterCodeForSignup(invitedBy, { email, householdInviteToken })
  const { signupSource, utmSource, utmMedium, utmCampaign } = input
  const hasAttribution = [signupSource, utmSource, utmMedium, utmCampaign].some((v) => v != null)

  const [user] = await db
    .insert(users)
    .values({
      username,
      email,
      passwordHash,
      googleSub: input.googleSub ?? null,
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
      // except an admin's own email, which the server's config vouches for,
      // and an email Google vouches for (PRO-1503).
      emailConfirmedAt: input.emailVerified || env.ADMIN_EMAILS.includes(email) ? new Date() : null,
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
    const { createSoloHouseholdForNewUser } = await import('./householdStore.js')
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
  trackEvent('signup_completed', { userId: user.id, channel: 'web', props: { access, method: input.method } })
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

  return { ok: true, user }
}
