"use client"

/**
 * Correo comprobado (specs/auth.md): the «Confirma tu correo» button of the
 * welcome email (or of «Reenviar») lands here. Open without a session: the
 * signed link is enough. It confirms on arrival and offers the menu.
 */
import { Suspense, useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { Accent, AUTH_PILL, AuthError, AuthHeading, AuthShell } from "@/components/auth/AuthShell"
import { ApiError, apiPublic } from "@/lib/api"

const HERO_IMG = "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1200&q=85&auto=format&fit=crop"

export default function ConfirmEmailPage() {
  return (
    <Suspense fallback={null}>
      <ConfirmEmailInner />
    </Suspense>
  )
}

function ConfirmEmailInner() {
  const token = useSearchParams().get("t") ?? ""
  const queryClient = useQueryClient()
  const [state, setState] = useState<{ kind: "loading" } | { kind: "ok" } | { kind: "error"; message: string }>({ kind: "loading" })
  const sent = useRef(false)

  useEffect(() => {
    if (sent.current) return
    sent.current = true
    apiPublic
      .post<{ status: "confirmed" | "already" }>("/auth/confirm-email", { token })
      .then(() => {
        setState({ kind: "ok" })
        // A session in this browser: /menu stops showing the notice.
        void queryClient.invalidateQueries({ queryKey: ["user"] })
      })
      .catch((err) =>
        setState({
          kind: "error",
          message:
            err instanceof ApiError && err.status < 500
              ? err.message
              : "No hemos podido confirmar tu correo ahora. Vuelve a pulsar el botón del correo en un momento.",
        }),
      )
  }, [token, queryClient])

  return (
    <AuthShell image={HERO_IMG} backHref="/" caption={{ eyebrow: "Mimoia", title: <>Tu cocina, <Accent>pensada</Accent>.</> }}>
      <AuthHeading
        eyebrow="Tu cuenta"
        title={
          <>
            Confirma tu <Accent>correo</Accent>.
          </>
        }
      />
      <div className="mt-7 flex flex-col gap-5">
        {state.kind === "loading" && (
          <p role="status" className="text-[14px] text-ink-mid">
            Confirmando tu correo...
          </p>
        )}
        {state.kind === "ok" && (
          <div role="status" data-testid="email-confirmed" className="rounded-[16px] border border-border-soft bg-cream px-4 py-4 text-[14px] text-ink">
            <p className="font-semibold">Correo confirmado</p>
            <p className="mt-1 leading-relaxed text-ink-mid">Gracias. Ya tienes todos los créditos de Mimo de tu plan.</p>
          </div>
        )}
        {state.kind === "error" && (
          <div data-testid="email-confirm-error">
            <AuthError>{state.message}</AuthError>
          </div>
        )}
        {state.kind !== "loading" && (
          <Link href="/menu" className={AUTH_PILL}>
            Ir a mi menú
            <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        )}
      </div>
    </AuthShell>
  )
}
