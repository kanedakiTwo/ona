"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  campaignCodeFromLocation,
  householdInviteTokenFromNext,
  nextFromLocation,
  useNextSuffix,
  waitlistTokenFromLocation,
} from "@/lib/safeNext"
import { reviewerHome } from "@/lib/mesa"
import { ApiError, apiPublic } from "@/lib/api"
import { ArrowRight } from "lucide-react"
import { Accent, AUTH_PILL, AuthError, AuthField, AuthFooterLink, AuthHeading, AuthShell } from "@/components/auth/AuthShell"
import { FieldMark, RequiredNote } from "@/components/FieldLabel"
import { useAuth } from "@/lib/auth"
import { GoogleSignIn } from "@/components/auth/GoogleSignIn"
import { NEWSLETTER_OPT_IN_HINT, NEWSLETTER_OPT_IN_LABEL, suggestEmailFix } from "@ona/shared"
import { signupAttributionForRegister } from "@/lib/signupAttribution"
import { REGISTER_PASSWORD_HINT, registerErrorView, registerFieldErrors, type RegisterField, type RegisterFieldErrors } from "@/lib/registerErrors"

const HERO_IMG = "https://images.unsplash.com/photo-1466637574441-749b8f19452f?w=1200&q=85&auto=format&fit=crop"

export default function RegisterPage() {
  const { register, user, isLoading } = useAuth()
  const router = useRouter()

  const [username, setUsername] = useState("")
  const [email, setEmail] = useState("")
  // «¿Querías decir …@gmail.com?» (Correo comprobado): a suggestion on leaving the field, never a block.
  const [emailFix, setEmailFix] = useState<string | null>(null)
  const [password, setPassword] = useState("")
  const [ageConfirmed, setAgeConfirmed] = useState(false)
  const [newsletterOptIn, setNewsletterOptIn] = useState(false)
  const nextSuffix = useNextSuffix()
  // 23-nov: an invitation link (`/i/<code>` → here) opened by someone who already
  // has a session in this browser goes in, not to a second sign-up.
  // Only the session found on arrival: the one this form creates goes on to onboarding as before.
  const sessionChecked = useRef(false)
  useEffect(() => {
    if (isLoading || sessionChecked.current) return
    sessionChecked.current = true
    if (user) router.replace(nextFromLocation() ?? reviewerHome(user.role) ?? "/menu")
  }, [isLoading, user, router])
  const [error, setError] = useState<string | null>(null)
  // PRO-1505: what is wrong, in Spanish, under each field (checked before sending, and from a 400).
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({})
  // Once a field shows a message it follows what is typed («te faltan 2», then gone).
  function recheck(field: RegisterField, value: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      const problem = registerFieldErrors({ username, email, password, [field]: value })[field]
      if (problem) next[field] = problem
      else delete next[field]
      return next
    })
  }
  // Closed beta (PRO-27): no invitation → point to the waitlist.
  const [closedBeta, setClosedBeta] = useState(false)
  // PRO-1351: the email already has an account (only said past the beta gate) → a way in.
  const [emailTaken, setEmailTaken] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Waitlist invitation (PRO-97): /entrar/<token> → ?entrada=<token>. The
  // email is the one on the list, fixed; the token goes with the account.
  const [entry, setEntry] = useState<
    | { state: "none" }
    | { state: "loading"; token: string }
    | { state: "ok"; token: string; firstName: string | null }
    | { state: "error"; message: string; used: boolean }
  >({ state: "none" })

  useEffect(() => {
    const token = waitlistTokenFromLocation()
    if (!token) return
    setEntry({ state: "loading", token })
    apiPublic
      .get<{ email: string; firstName: string | null }>(`/waitlist/invite/${encodeURIComponent(token)}`)
      .then((r) => {
        setEmail(r.email)
        setEntry({ state: "ok", token, firstName: r.firstName })
      })
      .catch((err) =>
        setEntry({
          state: "error",
          used: err instanceof ApiError && err.code === "WAITLIST_INVITE_USED",
          message:
            err instanceof ApiError && err.status < 500
              ? err.message
              : "No hemos podido comprobar tu enlace. Recarga la página en un momento.",
        }),
      )
  }, [])
  const emailFixed = entry.state === "ok" || entry.state === "loading"

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setClosedBeta(false)
    setEmailTaken(null)
    const values = { username, email, password }
    const problems = registerFieldErrors(values)
    setFieldErrors(problems)
    if (Object.keys(problems).length > 0) return
    setIsSubmitting(true)
    try {
      const next = nextFromLocation()
      const account = await register(username, email, password, ageConfirmed, {
        inviteCode: campaignCodeFromLocation(),
        householdInviteToken: householdInviteTokenFromNext(next),
        waitlistToken: entry.state === "ok" ? entry.token : undefined,
        newsletterOptIn,
        // Who invited them and where the visit came from (PRO-162).
        ...signupAttributionForRegister(),
      })
      // The revisora skips the household sign-up: her app is the mesa.
      router.push(next ?? reviewerHome(account.role) ?? "/onboarding")
    } catch (err) {
      if (err instanceof ApiError && err.code === "REGISTRATION_INVITE_REQUIRED") {
        setClosedBeta(true)
        return
      }
      if (err instanceof ApiError && err.code === "EMAIL_TAKEN") {
        setEmailTaken(err.message)
        return
      }
      const view = registerErrorView(err, values)
      setFieldErrors(view.fields)
      setError(view.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthShell
      image={HERO_IMG}
      backHref="/"
      caption={{
        eyebrow: "Empieza aquí",
        title: (
          <>
            Tu primer <Accent>menú</Accent> en 2 minutos.
          </>
        ),
        body: "Tres o cuatro preguntas, sin tarjeta, y en pantalla tu menú de la semana con su lista de la compra.",
      }}
      footer={
        <>
          <span>¿Ya tienes cuenta?</span>
          <AuthFooterLink href={`/login${nextSuffix}`}>Inicia sesión →</AuthFooterLink>
        </>
      }
    >
      <AuthHeading
        eyebrow="Nuevo aquí"
        title={
          <>
            Crea tu <Accent>primer menú</Accent>.
          </>
        }
        lead={
          <>
            Sin tarjeta. Sin compromiso. Dos minutos.{" "}
            <Link href={`/login${nextSuffix}`} data-testid="register-login-link" className="font-semibold text-terracotta-deep underline underline-offset-4">
              ¿Ya tienes cuenta? Entra
            </Link>
          </>
        }
      />

      {/* PRO-1503: «Continuar con Google»; the boxes below count if already ticked. */}
      {entry.state !== "loading" && entry.state !== "error" && (
        <GoogleSignIn
          context="signup"
          extra={() => {
            const next = nextFromLocation()
            return {
              ...(ageConfirmed ? { ageConfirmed: true, newsletterOptIn } : {}),
              inviteCode: campaignCodeFromLocation(),
              householdInviteToken: householdInviteTokenFromNext(next),
              waitlistToken: entry.state === "ok" ? entry.token : undefined,
              ...signupAttributionForRegister(),
            }
          }}
          onDone={({ created, role }) =>
            router.push(nextFromLocation() ?? reviewerHome(role) ?? (created ? "/onboarding" : "/menu"))
          }
        />
      )}

      {/* noValidate: the browser's own bubbles («Incluye un signo @…») are replaced by ours under each field. */}
      <form onSubmit={handleSubmit} noValidate className="mt-7 flex flex-col gap-5">
        {closedBeta && (
          <div
            role="alert"
            data-testid="closed-beta"
            className="rounded-[16px] border border-border-soft bg-cream px-4 py-4 text-[14px] text-ink"
          >
            <p className="font-semibold">Mimoia está en beta cerrada</p>
            <p className="mt-1 leading-relaxed text-ink-mid">
              De momento solo se entra con invitación. Apúntate a la lista de espera y te avisamos cuando le
              toque a tu tanda.
            </p>
            <Link
              href="/#lista-de-espera"
              className="mt-1 inline-flex min-h-[44px] items-center font-semibold text-terracotta-deep underline underline-offset-4"
            >
              Apuntarme a la lista de espera
            </Link>
          </div>
        )}
        {emailTaken && (
          <div
            role="alert"
            data-testid="email-taken"
            className="rounded-[16px] border border-border-soft bg-cream px-4 py-4 text-[14px] text-ink"
          >
            <p className="font-semibold">Ya tienes cuenta con este email</p>
            <p className="mt-1 leading-relaxed text-ink-mid">{emailTaken}</p>
            <div className="mt-1 flex flex-wrap gap-x-5">
              <Link
                href={`/login${nextSuffix}`}
                className="inline-flex min-h-[44px] items-center font-semibold text-terracotta-deep underline underline-offset-4"
              >
                Entrar
              </Link>
              <Link
                href="/recuperar"
                className="inline-flex min-h-[44px] items-center font-semibold text-terracotta-deep underline underline-offset-4"
              >
                ¿Has olvidado la contraseña?
              </Link>
            </div>
          </div>
        )}
        {entry.state === "ok" && (
          <div
            data-testid="waitlist-entry"
            className="rounded-[16px] border border-border-soft bg-cream px-4 py-4 text-[14px] text-ink"
          >
            <p className="font-semibold">
              {entry.firstName ? `¡Te toca, ${entry.firstName}!` : "¡Te toca!"} Vienes de la lista de espera.
            </p>
            <p className="mt-1 leading-relaxed text-ink-mid">
              Crea tu cuenta con el correo en el que te llegó la invitación. El enlace es personal y sirve una vez.
            </p>
          </div>
        )}
        {entry.state === "error" && (
          <div data-testid="waitlist-entry-error">
            <AuthError>{entry.message}</AuthError>
            {entry.used && (
              <Link
                href="/login"
                className="mt-1 inline-flex min-h-[44px] items-center font-semibold text-terracotta-deep underline underline-offset-4"
              >
                Iniciar sesión
              </Link>
            )}
          </div>
        )}
        {error && <AuthError>{error}</AuthError>}

        {/* 23-nov: the email is what people type to log in, so it is the «username» the
            password manager saves with the password (with the nickname there, iPhone's
            Keychain never filled the login form). */}
        <AuthField
          label="Tu nombre"
          value={username}
          onChange={(v) => {
            setUsername(v)
            recheck("username", v)
          }}
          autoFocus
          autoComplete="nickname"
          error={fieldErrors.username}
        />

        <AuthField
          label="Email"
          type="email"
          value={email}
          onChange={(v) => {
            if (emailFixed) return
            setEmail(v)
            setEmailFix(null)
            recheck("email", v)
          }}
          onBlur={() => {
            if (!emailFixed) setEmailFix(suggestEmailFix(email))
          }}
          autoComplete="username"
          readOnly={emailFixed}
          hint={emailFixed ? "Es el correo de tu invitación: no se puede cambiar." : undefined}
          error={fieldErrors.email}
        />
        {emailFix && (
          <p data-testid="email-typo" className="-mt-3 text-[13px] text-ink-mid">
            ¿Querías decir{" "}
            <button
              type="button"
              onClick={() => {
                setEmail(emailFix)
                setEmailFix(null)
              }}
              className="min-h-[44px] font-semibold text-terracotta-deep underline underline-offset-4"
            >
              {emailFix}
            </button>
            ?
          </p>
        )}

        <AuthField
          label="Contraseña"
          type="password"
          value={password}
          onChange={(v) => {
            setPassword(v)
            recheck("password", v)
          }}
          autoComplete="new-password"
          hint={REGISTER_PASSWORD_HINT}
          error={fieldErrors.password}
        />

        {/* LOPDGDD art. 7: Mimoia is not for under-14s (PRO-23). */}
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[14px] text-ink">
          <input
            type="checkbox"
            name="ageConfirmed"
            checked={ageConfirmed}
            onChange={(e) => setAgeConfirmed(e.target.checked)}
            required
            className="h-5 w-5 shrink-0 accent-ink"
          />
          <span>
            Tengo 14 años o más
            <FieldMark required />
          </span>
        </label>

        {/* Friday menu email (PRO-95): separate, optional, unticked (LSSI art. 21). */}
        <label className="flex min-h-[44px] cursor-pointer items-start gap-3 text-[14px] text-ink">
          <input
            type="checkbox"
            name="newsletterOptIn"
            checked={newsletterOptIn}
            onChange={(e) => setNewsletterOptIn(e.target.checked)}
            aria-describedby="register-newsletter-hint"
            className="mt-0.5 h-5 w-5 shrink-0 accent-ink"
          />
          <span>
            {NEWSLETTER_OPT_IN_LABEL}
            <FieldMark optional />
            <span id="register-newsletter-hint" className="mt-0.5 block text-[12px] text-ink-muted">
              {NEWSLETTER_OPT_IN_HINT} Opcional; te das de baja con un clic.
            </span>
          </span>
        </label>

        <RequiredNote className="-mt-2" />

        <button
          type="submit"
          disabled={
            isSubmitting || !username || !email || !password || !ageConfirmed || entry.state === "loading" || entry.state === "error"
          }
          className={AUTH_PILL}
        >
          {isSubmitting ? "Creando cuenta..." : "Crear cuenta gratis"}
          <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" aria-hidden />
        </button>

        <p className="text-center text-[12px] leading-relaxed text-ink-muted">
          Al crear cuenta aceptas los{" "}
          <Link href="/terminos" className="font-medium text-ink underline underline-offset-2">
            términos
          </Link>{" "}
          y la{" "}
          <Link href="/privacidad" className="font-medium text-ink underline underline-offset-2">
            privacidad
          </Link>
          .
        </p>
      </form>
    </AuthShell>
  )
}
