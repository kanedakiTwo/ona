"use client"

/**
 * «Primeros pasos» (PRO-07): the first time a new account lands on /menu,
 * three steps over the real screen (two for who talks to Mimo by WhatsApp, PRO-161) — «Empezar a cocinar»
 * of today's dish (reenfoque, 2026-12-11: cooking first, not changing; with
 * nothing today, the next dish — the page moves to its day, `onOpen`), the
 * shopping tab and Mimo's button — each lit up with the rest dimmed. Never
 * over a blank week (it would cover «Decir mis alergias»). Skippable at any step;
 * finishing or skipping calls POST /user/:id/first-steps, so it never comes
 * back on any device. Only accounts created after the feature see it
 * (`users.first_steps_pending`, set by POST /register; see specs/auth.md).
 * The page mounts it ready only over a week with dishes (PRO-1364): over a
 * blank week it covered «Decir mis alergias».
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useWhatsAppStatus } from "@/hooks/useWhatsApp"

/** Each step lights up the first selector that is on screen (fallbacks after the first). */
export const FIRST_STEP_TODAY = "Esto es lo de hoy. Tócalo y te lo cuento paso a paso."
export const FIRST_STEP_NEXT = "Este es el próximo. Tócalo y te lo cuento."

export const FIRST_STEPS = [
  {
    // «Empezar a cocinar» of the dish on screen; a dish without it (eaten, a
    // táper) lights up whole. Its text says whether it is today's (`firstStepText`).
    targets: ['[data-first-steps="dish"] [data-first-steps="cook"]', '[data-first-steps="cook"]', '[data-first-steps="dish"]'],
    text: FIRST_STEP_TODAY,
  },
  { targets: ['[data-first-steps="shopping"]'], text: "Aquí tienes la lista de la compra: se hace sola" },
  { targets: ['[data-testid="mimo-button"]'], text: "Este es Mimo: pídele lo que quieras" },
] as const

/**
 * PRO-161: who talks to Mimo by WhatsApp (linked) gets the first two steps,
 * without the one about Mimo's button in the web.
 */
const FIRST_STEPS_WHATSAPP = FIRST_STEPS.slice(0, 2)

export function firstStepsFor(whatsappLinked: boolean): readonly (typeof FIRST_STEPS)[number][] {
  return whatsappLinked ? FIRST_STEPS_WHATSAPP : FIRST_STEPS
}

/** The first step's words: today's dish, or the next one when today has none. */
export function firstStepText(dishIsToday: boolean): string {
  return dishIsToday ? FIRST_STEP_TODAY : FIRST_STEP_NEXT
}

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
  onOpen,
}: {
  userId: string
  ready: boolean
  /** The dish on screen is today's (else it is the next one). */
  dishIsToday: boolean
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
  const whatsapp = useWhatsAppStatus()
  const steps = firstStepsFor(Boolean(whatsapp.data?.linked))
  const open = ready && pending === true && !closed && !whatsapp.isPending
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const openedRef = useRef(false)
  useEffect(() => {
    if (!open || openedRef.current) return
    openedRef.current = true
    onOpenRef.current?.()
  }, [open])

  // `outcome` only feeds the product analytics (first_steps_completed / _skipped).
  const finish = useCallback((outcome: "completed" | "skipped") => {
    setClosed(true)
    queryClient.setQueryData(["first-steps", userId], false)
    api.post(`/user/${userId}/first-steps`, { outcome }).catch(() => {
      // Not saved: it may show once more next time. Never blocks the menu.
    })
  }, [queryClient, userId])

  // Follow the highlighted element (scroll, resize, late layout).
  useLayoutEffect(() => {
    if (!open) return
    const selector = steps[step].targets
    // Step 1's dish may arrive a moment later (the page moves to its day):
    // centre it the first time it is found.
    let centred = step !== 0
    const measure = () => {
      const t = findTarget(selector)
      if (!t) return setRect(null)
      if (!centred) {
        centred = true
        t.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior })
      }
      const r = t.getBoundingClientRect()
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height })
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
      if (e.key === "Escape") finish("skipped")
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, finish])

  if (!open) return null

  const last = step === steps.length - 1
  const pad = 6
  const vh = typeof window !== "undefined" ? window.innerHeight : 800
  // Card on the other half of the screen from the lit element.
  const cardBelow = rect ? rect.top + rect.height / 2 < vh / 2 : false
  const cardStyle: CSSProperties = rect
    ? cardBelow
      ? { top: Math.min(rect.top + rect.height + pad + 12, vh - 200) }
      : { bottom: Math.max(vh - rect.top + pad + 12, 16) }
    : { top: "50%", transform: "translateY(-50%)" }

  return (
    <div className="fixed inset-0 z-[120]" data-testid="first-steps">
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
        role="dialog"
        aria-modal="true"
        aria-labelledby="first-steps-title"
        // Mimo's button stays on screen under the guide: step 3 lights it up.
        data-keeps-floating=""
        className="fixed inset-x-4 mx-auto max-w-[360px] rounded-[22px] border border-border bg-paper px-5 pt-4 pb-4 shadow-[0_18px_40px_rgba(26,22,18,0.25)]"
        style={cardStyle}
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
          Primeros pasos · {step + 1} de {steps.length}
        </p>
        <h2 id="first-steps-title" className="mt-1.5 font-serif-text text-[22px] font-[650] leading-[1.2] text-ink">
          {step === 0 ? firstStepText(dishIsToday) : steps[step].text}
        </h2>
        <div className="mt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => finish("skipped")}
            className="inline-flex min-h-[44px] items-center rounded-full px-2 text-[14px] font-medium text-ink-mid underline underline-offset-4 hover:text-ink"
          >
            Saltar
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => (last ? finish("completed") : setStep(step + 1))}
            className="inline-flex min-h-[44px] items-center rounded-full bg-ink px-5 text-[14px] font-semibold text-cream transition-colors hover:bg-forest"
          >
            {last ? "Entendido" : "Siguiente"}
          </button>
        </div>
      </div>
    </div>
  )
}
