"use client"

/**
 * Correo comprobado (specs/auth.md): a soft notice on /menu while the account
 * hasn't confirmed its email. Never blocks anything: «Reenviar» sends the
 * confirmation again, «Ahora no» hides it for a day on this browser. It goes
 * near the end of the one-notice-at-a-time order (`lib/menuNotices.ts`).
 */
import { useState } from "react"
import { MIMO_UNCONFIRMED_CREDITS, formatMimoCredits } from "@ona/shared"
import { useAuth } from "@/lib/auth"
import { ApiError, api } from "@/lib/api"
import { useUser } from "@/hooks/useUser"
import { useMenuNoticeTurn } from "@/components/menu/MenuNoticeSlot"

/** Until when «Ahora no» hides it (ms since epoch). */
export const EMAIL_NOTICE_HIDDEN_KEY = "ona.emailNotice.hiddenUntil"
const HIDE_MS = 24 * 60 * 60 * 1000

function hiddenNow(): boolean {
  try {
    return Number(localStorage.getItem(EMAIL_NOTICE_HIDDEN_KEY) ?? 0) > Date.now()
  } catch {
    return false
  }
}

export function EmailConfirmNotice() {
  const { user } = useAuth()
  const profile = useUser(user?.id)
  const [hidden, setHidden] = useState(hiddenNow)
  const [resend, setResend] = useState<{ kind: "idle" | "sending" | "sent" } | { kind: "error"; message: string }>({ kind: "idle" })
  const unconfirmed = profile.data?.emailConfirmed === false
  const turn = useMenuNoticeTurn("email", unconfirmed && !hidden)
  if (!unconfirmed || hidden || !turn) return null

  const email = typeof profile.data?.email === "string" ? profile.data.email : null

  async function sendAgain() {
    setResend({ kind: "sending" })
    try {
      const r = await api.post<{ status: string }>("/auth/confirm-email/resend")
      if (r.status === "already") {
        void profile.refetch()
        return
      }
      setResend(r.status === "failed" ? { kind: "error", message: "No ha salido. Inténtalo en un rato." } : { kind: "sent" })
    } catch (err) {
      setResend({ kind: "error", message: err instanceof ApiError && err.status === 429 ? err.message : "No ha salido. Inténtalo en un rato." })
    }
  }

  function later() {
    try {
      localStorage.setItem(EMAIL_NOTICE_HIDDEN_KEY, String(Date.now() + HIDE_MS))
    } catch {}
    setHidden(true)
  }

  return (
    <section
      data-testid="email-confirm-notice"
      aria-label="Confirma tu correo"
      className="mx-5 mt-3 rounded-2xl border border-border-soft bg-paper px-4 py-4 md:mx-0"
    >
      <p className="font-serif-text text-[18px] font-[650] leading-snug text-ink">Confirma tu correo</p>
      <p className="mt-1 text-[14px] leading-relaxed text-ink-muted">
        Te hemos mandado un enlace{email ? ` a ${email}` : ""}. Púlsalo y tendrás todos los créditos de Mimo de tu plan (hasta
        entonces, {formatMimoCredits(MIMO_UNCONFIRMED_CREDITS)}).
      </p>
      {resend.kind === "sent" && (
        <p role="status" data-testid="email-confirm-sent" className="mt-2 text-[14px] text-forest">
          Enviado. Si no lo ves en unos minutos, mira en la carpeta de spam.
        </p>
      )}
      {resend.kind === "error" && (
        <p role="alert" className="mt-2 text-[14px] text-terracotta-deep">
          {resend.message}
        </p>
      )}
      <div className="mt-3 flex items-center gap-4">
        <button
          type="button"
          onClick={sendAgain}
          disabled={resend.kind === "sending" || resend.kind === "sent"}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-ink px-4 py-2 text-[14px] font-semibold text-cream disabled:opacity-60"
        >
          {resend.kind === "sending" ? "Enviando..." : "Reenviar"}
        </button>
        <button type="button" onClick={later} className="text-[14px] font-semibold text-ink-muted">
          Ahora no
        </button>
      </div>
    </section>
  )
}
