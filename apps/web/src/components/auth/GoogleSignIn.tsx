"use client"

/**
 * «Continuar con Google» (PRO-1503, specs/auth.md) on /login and /register.
 *
 * Google's own button (Google Identity Services, `accounts.google.com/gsi/client`)
 * gives an ID token; the API checks it (`POST /auth/google`). An account with
 * that Google account or email signs in. With none, the same card asks for
 * «Tengo 14 años o más» (and offers the Friday email) and creates it. Nothing
 * shows until the API says Google is configured (`GET /auth/providers`).
 */
import { useEffect, useRef, useState } from "react"
import { ArrowRight } from "lucide-react"
import { NEWSLETTER_OPT_IN_HINT, NEWSLETTER_OPT_IN_LABEL } from "@ona/shared"
import { ApiError, apiPublic } from "@/lib/api"
import { useAuth, type GoogleSignInExtra } from "@/lib/auth"
import { AUTH_PILL, AuthError } from "@/components/auth/AuthShell"
import { FieldMark } from "@/components/FieldLabel"

const GSI_SRC = "https://accounts.google.com/gsi/client"

type GoogleId = {
  initialize: (o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: "popup"; context?: string }) => void
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } }
  }
}

let gsiLoading: Promise<GoogleId> | null = null
function loadGsi(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id)
  gsiLoading ??= new Promise<GoogleId>((resolve, reject) => {
    const s = document.createElement("script")
    s.src = GSI_SRC
    s.async = true
    s.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error("gsi")))
    s.onerror = () => {
      gsiLoading = null
      reject(new Error("gsi"))
    }
    document.head.appendChild(s)
  })
  return gsiLoading
}

export function GoogleSignIn({
  context,
  extra,
  onDone,
}: {
  /** Google's wording on its button: «Iniciar sesión con Google» / «Registrarse con Google». */
  context: "signin" | "signup"
  /** Invitation and attribution of the page, plus its boxes when already ticked (/register). */
  extra: () => GoogleSignInExtra
  onDone: (result: { created: boolean; role?: string }) => void
}) {
  const { signInWithGoogle } = useAuth()
  const buttonRef = useRef<HTMLDivElement>(null)
  const [clientId, setClientId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // No account yet: the credential waits here for «Tengo 14 años o más».
  const [pending, setPending] = useState<{ credential: string; email: string } | null>(null)
  const [ageConfirmed, setAgeConfirmed] = useState(false)
  const [newsletterOptIn, setNewsletterOptIn] = useState(false)
  const extraRef = useRef(extra)
  extraRef.current = extra
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  useEffect(() => {
    apiPublic
      .get<{ google: { clientId: string } | null }>("/auth/providers")
      .then((r) => setClientId(r.google?.clientId ?? null))
      .catch(() => setClientId(null))
  }, [])

  async function send(credential: string, more: GoogleSignInExtra = {}) {
    setError(null)
    setBusy(true)
    try {
      const r = await signInWithGoogle(credential, { ...extraRef.current(), ...more })
      if (r.status === "needs_signup") {
        setPending({ credential, email: r.email })
        return
      }
      onDoneRef.current({ created: r.status === "created", role: r.user.role })
    } catch (err) {
      setPending(null)
      setError(
        err instanceof ApiError && err.code === "REGISTRATION_INVITE_REQUIRED"
          ? "Mimoia está en beta cerrada: de momento solo se entra con invitación."
          : err instanceof Error
            ? err.message
            : "No hemos podido entrar con Google.",
      )
    } finally {
      setBusy(false)
    }
  }
  const sendRef = useRef(send)
  sendRef.current = send

  useEffect(() => {
    if (!clientId || !buttonRef.current) return
    let cancelled = false
    loadGsi()
      .then((gsi) => {
        if (cancelled || !buttonRef.current) return
        gsi.initialize({
          client_id: clientId,
          ux_mode: "popup",
          context,
          callback: (r) => {
            if (r.credential) void sendRef.current(r.credential)
          },
        })
        gsi.renderButton(buttonRef.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "continue_with",
          locale: "es",
          logo_alignment: "center",
          width: Math.min(400, buttonRef.current.offsetWidth || 320),
        })
      })
      .catch(() => {
        // Google blocked or offline: the password form is still there.
        if (!cancelled) setClientId(null)
      })
    return () => {
      cancelled = true
    }
  }, [clientId, context])

  if (!clientId) return null

  return (
    <div className="mt-7 flex flex-col gap-4" data-testid="google-sign-in">
      {error && <AuthError>{error}</AuthError>}
      {pending ? (
        <div className="rounded-[16px] border border-border-soft bg-cream px-4 py-4 text-[14px] text-ink" data-testid="google-new-account">
          <p className="font-semibold">Vas a crear tu cuenta con {pending.email}</p>
          <p className="mt-1 leading-relaxed text-ink-mid">Un último paso y empezamos con tu menú.</p>
          <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={ageConfirmed}
              onChange={(e) => setAgeConfirmed(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-ink"
            />
            <span>
              Tengo 14 años o más
              <FieldMark required />
            </span>
          </label>
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={newsletterOptIn}
              onChange={(e) => setNewsletterOptIn(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-ink"
            />
            <span>
              {NEWSLETTER_OPT_IN_LABEL}
              <FieldMark optional />
              <span className="mt-0.5 block text-[12px] text-ink-muted">
                {NEWSLETTER_OPT_IN_HINT} Opcional; te das de baja con un clic.
              </span>
            </span>
          </label>
          <button
            type="button"
            disabled={!ageConfirmed || busy}
            onClick={() => void send(pending.credential, { ageConfirmed: true, newsletterOptIn })}
            className={`${AUTH_PILL} mt-3 w-full`}
          >
            {busy ? "Creando cuenta..." : "Crear cuenta gratis"}
            <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" aria-hidden />
          </button>
        </div>
      ) : (
        <div ref={buttonRef} className="flex min-h-[44px] w-full justify-center" aria-busy={busy} />
      )}
      <div className="flex items-center gap-3 text-[12px] uppercase tracking-[0.12em] text-ink-muted" aria-hidden>
        <span className="h-px flex-1 bg-border-soft" />
        o con tu correo
        <span className="h-px flex-1 bg-border-soft" />
      </div>
    </div>
  )
}
