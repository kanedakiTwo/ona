"use client"

/**
 * «Primeros pasos» (PRO-07): the first time a new account lands on /menu,
 * five steps over the real screen (four for who talks to Mimo by WhatsApp:
 * without the one about Mimo's button, PRO-161; also on Gratis, where Mimo
 * rests, PRO-1569), each with a title that
 * names the thing and one line with what can be done there, the thing lit up
 * and the rest dimmed: the dish on screen (today's; with nothing today, the
 * next one — the page moves to its day, `onOpen`), then Compra, Recetas and
 * Perfil (the bottom bar on the phone, the left menu on a computer) and
 * Mimo's button. Texts approved by Miguel on 2026-12-11. Never over a blank
 * week (it would cover «Decir mis alergias»). Skippable at any step;
 * finishing («Ver mi menú») or skipping calls POST /user/:id/first-steps
 * with the step it was on, so it never comes back on any device and the
 * usage report says where people leave it (specs/metrics.md). Only accounts
 * created after the feature see it (`users.first_steps_pending`, set by
 * POST /register; see specs/auth.md).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useWhatsAppStatus } from "@/hooks/useWhatsApp"
import { useBilling } from "@/hooks/useBilling"
import { isOnGratis } from "@/components/billing/AccountAccessNotice"
import { FIRST_STEPS_DONE_LABEL, firstStepText, firstStepsFor } from "@/lib/firstSteps"

type Rect = { top: number; left: number; width: number; height: number }

/** First matching element that is actually on screen (mobile tab bar vs desktop sidebar). */
function findTarget(selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) return el
    }
  }
  return null
}

export function FirstStepsGuide({
  userId,
  ready,
  dishIsToday,
  dishDay,
  onOpen,
}: {
  userId: string
  ready: boolean
  /** The dish on screen is today's (else it is the next one). */
  dishIsToday: boolean
  /** The day of the dish on screen (0 = Monday), for «El primer plato es el del jueves». */
  dishDay?: number | null
  /** Once, when the guide opens: the page shows the next dish's day if today has none. */
  onOpen?: () => void
}) {
  const queryClient = useQueryClient()
  // Its own key and always fresh: a cached profile from before the guide was
  // dismissed (on another page or device) must not bring it back.
  const { data: pending } = useQuery({
    queryKey: ["first-steps", userId],
    queryFn: async () => Boolean((await api.get<{ firstStepsPending?: boolean }>(`/user/${userId}`)).firstStepsPending),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  })
  const [step, setStep] = useState(0)
  const [closed, setClosed] = useState(false)
  const [rect, setRect] = useState<Rect | null>(null)
  const [cardHeight, setCardHeight] = useState(260)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const whatsapp = useWhatsAppStatus()
  const linked = Boolean(whatsapp.data?.linked)
  const billing = useBilling()
  const gratis = isOnGratis(billing.data)
  const steps = useMemo(() => firstStepsFor(linked, gratis), [linked, gratis])
  const open = ready && pending === true && !closed && !whatsapp.isPending && !billing.isPending
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const openedRef = useRef(false)
  useEffect(() => {
    if (!open || openedRef.current) return
    openedRef.current = true
    onOpenRef.current?.()
  }, [open])

  // `outcome` and `step` only feed the product analytics: first_steps_completed /
  // _skipped with the step it was on (where people leave it, specs/metrics.md).
  const finish = useCallback((outcome: "completed" | "skipped", at: number) => {
    setClosed(true)
    queryClient.setQueryData(["first-steps", userId], false)
    api.post(`/user/${userId}/first-steps`, { outcome, step: steps[at]?.key }).catch(() => {
      // Not saved: it may show once more next time. Never blocks the menu.
    })
    // «Ver mi menú»: back to the top of the menu.
    if (outcome === "completed") window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior })
  }, [queryClient, userId, steps])

  // Follow the highlighted element (scroll, resize, late layout).
  useLayoutEffect(() => {
    if (!open) return
    const selector = steps[step].targets
    // Step 1's dish may arrive a moment later (the page moves to its day):
    // bring it into view the first time it is found — near the top when it
    // is tall, so the card fits under it.
    let placed = step !== 0
    const measure = () => {
      const t = findTarget(selector)
      if (!t) return setRect(null)
      if (!placed) {
        placed = true
        const tall = t.getBoundingClientRect().height > window.innerHeight * 0.4
        t.scrollIntoView({ block: tall ? "start" : "center", behavior: "instant" as ScrollBehavior })
        if (tall) window.scrollBy({ top: -16, behavior: "instant" as ScrollBehavior })
      }
      const r = t.getBoundingClientRect()
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height })
      if (cardRef.current) setCardHeight(cardRef.current.offsetHeight)
    }
    measure()
    const id = window.setInterval(measure, 400)
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", measure, true)
    return () => {
      window.clearInterval(id)
      window.removeEventListener("resize", measure)
      window.removeEventListener("scroll", measure, true)
    }
  }, [open, step, steps])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish("skipped", step)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, finish, step])

  if (!open) return null

  const current = steps[step]
  const last = step === steps.length - 1
  const pad = 6
  const gap = 12
  const vh = typeof window !== "undefined" ? window.innerHeight : 800
  const vw = typeof window !== "undefined" ? window.innerWidth : 390
  // A computer's left menu: the card goes beside the lit item, not over the page.
  const beside = rect != null && vw >= 768 && rect.left + rect.width < vw * 0.35
  let cardStyle: CSSProperties
  if (!rect) {
    cardStyle = { top: "50%", transform: "translateY(-50%)" }
  } else if (beside) {
    cardStyle = {
      left: rect.left + rect.width + pad + 16,
      top: Math.min(Math.max(rect.top + rect.height / 2 - cardHeight / 2, 16), vh - cardHeight - 16),
    }
  } else {
    // On the side of the lit element with more room (the phone's bar, Mimo's button: above).
    const below = vh - (rect.top + rect.height + pad) > rect.top - pad
    cardStyle = below
      ? { top: Math.max(16, Math.min(rect.top + rect.height + pad + gap, vh - cardHeight - 16)) }
      : { top: Math.max(16, rect.top - pad - gap - cardHeight) }
  }

  return (
    <div className="fixed inset-0 z-[120]" data-testid="first-steps" data-step={current.key}>
      {rect ? (
        <div
          aria-hidden="true"
          data-testid="first-steps-spotlight"
          className="pointer-events-none fixed rounded-[20px] ring-2 ring-cream transition-all duration-200"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: "0 0 0 9999px rgba(26, 22, 18, 0.62)",
          }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-[rgba(26,22,18,0.62)]" />
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="first-steps-title"
        aria-describedby="first-steps-text"
        // Mimo's button stays on screen under the guide: the last step lights it up.
        data-keeps-floating=""
        className={`fixed rounded-[22px] border border-border bg-paper px-5 pt-4 pb-4 shadow-[0_18px_40px_rgba(26,22,18,0.25)] ${
          beside ? "w-[360px]" : "inset-x-4 mx-auto max-w-[360px]"
        }`}
        style={cardStyle}
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
          Primeros pasos · {step + 1} de {steps.length}
        </p>
        <h2 id="first-steps-title" className="mt-1.5 font-serif-text text-[22px] font-[650] leading-[1.2] text-ink">
          {current.title}
        </h2>
        <p id="first-steps-text" className="mt-1.5 text-[15px] leading-[1.45] text-ink-mid">
          {current.key === "menu" ? firstStepText(dishIsToday, dishDay) : current.text}
        </p>
        <div className="mt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => finish("skipped", step)}
            className="inline-flex min-h-[44px] items-center rounded-full px-2 text-[14px] font-medium text-ink-mid underline underline-offset-4 hover:text-ink"
          >
            Saltar
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => (last ? finish("completed", step) : setStep(step + 1))}
            className="inline-flex min-h-[44px] items-center rounded-full bg-ink px-5 text-[14px] font-semibold text-cream transition-colors hover:bg-forest"
          >
            {last ? FIRST_STEPS_DONE_LABEL : "Siguiente"}
          </button>
        </div>
      </div>
    </div>
  )
}
