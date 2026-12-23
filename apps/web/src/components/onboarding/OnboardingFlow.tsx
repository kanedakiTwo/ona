"use client"

/**
 * The web sign-up («Primeros pasos»), as Miguel approved it after the prueba
 * de cero (maqueta del 11-dic): five questions, the wait and the menu.
 *
 * 1. «¿Cuántos coméis en casa?» (and the baby, PRO-1089).
 * 2. «¿Cómo cocináis entre semana?»: how long they want to be cooking
 *    (Menos de 20 minutos · Una media hora · Hasta una hora), whether
 *    something can be left cooking by itself (Sí · No, lo quiero pronto en la
 *    mesa) and «¿Cocináis un día para dejar hecha la semana?» (the batch
 *    day). The simplest is marked; the weekend, no hurry.
 * 3. «¿Hay algo que no coméis?» (`NoComemosPicker`): diets, allergies with
 *    their permission line, and dislikes. Saved on «Siguiente», so the cards
 *    already leave out what they can't eat.
 * 4. «¿Qué soléis cocinar en casa?»: the one free box (dishes and the
 *    different days), with the microphone.
 * 5. The cards «¿Cocináis algo parecido a esto?» with four answers and «Ya
 *    está: hacer mi menú» (the main button from five answers; before, «Otra»
 *    and a discreet «Terminar ya», PRO-1507). The repertoire step is stamped
 *    as done only when it ends (not when it shows), and each step is in the
 *    draft: a reload goes back to where they were (the prueba de cero's failure).
 * Then the wait: «Preparando tu menú» and «Así lo he entendido» on one
 * screen, with the cards not reached still there to answer (PRO-1507: they
 * go to the household's tastes even when the menu is already made), and the
 * first menu, made after the cards.
 *
 * Gone on 2026-12-11: «¿Quién hace la compra?» and its invitation (the first
 * shopping list and Perfil → Mi casa invite), the ways of cooking and «¿Algo
 * más?» (the one box), «¿Congeláis…?» (Perfil → Lo que Mimo sabe de ti) and
 * the allergies asked twice.
 *
 * At `lg+` the column is 560 px with a photo beside it, a different one per
 * question (`OnboardingShell`).
 */
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { markOnboardedInCache } from "@/hooks/useOnboardingGate"
import { useAuth } from "@/lib/auth"
import { api } from "@/lib/api"
import { useRouter } from "next/navigation"
import { Check, ChevronLeft, Loader2, Minus, Plus } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  ALLERGY_PRESETS,
  COOK_MINUTES_CHOICES,
  COOK_MINUTES_LABELS,
  HOUSEHOLD_DIETS,
  LEAVE_COOKING_LABELS,
  MAX_AGE_MONTHS,
  consentCoversReligiousDiet,
  firstMenuWeeks,
  type CookMinutesChoice,
  type HealthConsentState,
  type OnboardingDraft,
  type RepertoireAnswer,
  type RepertoireCard,
} from "@ona/shared"
import { FieldLabel } from "@/components/FieldLabel"
import { readFreeRestrictions } from "@/lib/readFreeRestrictions"
import { Accent, OnboardingHeader, OnboardingShell } from "./OnboardingShell"
import { NoComemosPicker, pendingDislike, restrictionsToSave, type NoComemosConsent, type NoComemosValue } from "./NoComemosPicker"
import { isOtherDiet } from "@/lib/noComemos"
import { postTasteOffer, useTasteStatus } from "@/hooks/useTaste"
import { RepertoireIntake, type RepertoireIntakeEnd } from "@/components/taste/RepertoireIntake"
import { TasteSwiper } from "@/components/taste/TasteSwiper"
import { postRepertoireAnswer } from "@/hooks/useRepertoire"
import { onboardingStepKey, trackUsage } from "@/lib/usageEvents"
import {
  CARDS_STEP,
  COOKING_DEFAULTS,
  COOKING_STEP,
  RESTRICTIONS_STEP,
  SAY_STEP,
  onboardingDraftPayload,
  onboardingOrder,
  onboardingSubmitPayload,
  resumeStep,
  type OnboardingAnswers,
} from "@/lib/onboardingSteps"
import { DishTypeIcon } from "@/components/weekType/DishTypeIcon"

/**
 * One photo per question, about the question (prueba de cero, 2026-12-11).
 * Seed photos for now (landscape): to swap for the landing's new vertical
 * ones when they are in the repo.
 */
export const STEP_PHOTOS: Record<number | "wait", string> = {
  1: "/images/recipes/cocido-madrileno.jpg",
  [COOKING_STEP]: "/images/recipes/revuelto-de-calabacin.jpg",
  [RESTRICTIONS_STEP]: "/images/recipes/acelgas-rehogadas.jpg",
  [SAY_STEP]: "/images/recipes/tortilla-de-patatas.jpg",
  [CARDS_STEP]: "/images/recipes/arroz-al-caldero.jpg",
  wait: "/images/recipes/lentejas-estofadas.jpg",
}

interface FlowData extends OnboardingAnswers {
  /** PRO-1089: «Hay un bebé de menos de 2 años» and its months as typed ("" = not said); null = no baby. */
  babyMonths: string | null
}

/** PRO-1089: the baby's months as the API takes them (null: not said), or false when not valid. */
export function babyMonthsValue(months: string): number | null | false {
  if (months.trim() === "") return null
  const n = Number(months)
  return Number.isInteger(n) && n >= 0 && n <= MAX_AGE_MONTHS ? n : false
}

/** D-182 fase 4: what `POST /user/:id/onboarding` says it put in the week type. */
interface WeekTypeUnderstood {
  /** `icon`: a `DishTypeIcon` key (a dish type, `any`, `fixed`, `recipe`, `taper`, `off`, `diners`). */
  rows: Array<{ icon: string; what: string; when: string }>
  /** The slots as they were, for «Corregir algo» (`PUT /households/me/week-type/:day/:meal`). */
  undo: Array<{ day: number; meal: string; slot: Record<string, unknown> }>
}

/**
 * PRO-1042: what the account already says before the sign-up (Mimo by
 * WhatsApp, an API sign-up): the questions open with it filled in, and with
 * a menu already made the end doesn't generate another on top.
 */
export interface OnboardingKnown {
  adults?: number | null
  kidsCount?: number | null
  restrictions?: string[] | null
  hasMenu?: boolean
}

/** «marisco, coliflor y hígado» / «marisco ni coliflor». */
function joinList(items: string[], last: string): string {
  if (items.length <= 1) return items[0] ?? ""
  return `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1]}`
}

/** Pure: the lines of «Así lo he entendido» that come from the screens themselves (what they don't eat, what they cook often). */
export function understoodLines(v: { noComemos: NoComemosValue; consent: NoComemosConsent; often: string[] }): string[] {
  const dietLabels = v.noComemos.diets
    .filter((d) => (d === "halal" ? v.consent.religion : !isOtherDiet(d) || v.consent.health))
    .map((d) => HOUSEHOLD_DIETS.find((x) => x.value === d)?.label.toLowerCase() ?? d)
  const allergyLabels = v.consent.health ? v.noComemos.allergies.map((a) => ALLERGY_PRESETS.find((p) => p.value === a)?.label.toLowerCase() ?? a) : []
  const out: string[] = []
  if (dietLabels.length) out.push(`En casa sois ${joinList(dietLabels, "y")}`)
  const without = [...allergyLabels, ...v.noComemos.dislikes]
  if (without.length) out.push(`Sin ${joinList(without.slice(0, 5), "ni")}`)
  if (v.often.length) out.push(`${joinList(v.often.slice(0, 3), "y")}, a menudo`)
  return out
}

function Counter({ label, value, onDec, onInc, decLabel, incLabel }: { label: string; value: number; onDec: () => void; onInc: () => void; decLabel: string; incLabel: string }) {
  const btn =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-paper text-ink transition-colors hover:border-ink active:scale-95 focus-visible:outline-2 focus-visible:outline-ink"
  return (
    <div className="rounded-[20px] border border-border-soft bg-paper p-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">{label}</p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <button type="button" onClick={onDec} className={btn} aria-label={decLabel}>
          <Minus size={18} />
        </button>
        <span className="font-serif-text text-[28px] font-[650] tabular-nums text-ink" aria-live="polite">
          {value}
        </span>
        <button type="button" onClick={onInc} className={btn} aria-label={incLabel}>
          <Plus size={18} />
        </button>
      </div>
    </div>
  )
}

function Lead({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">{children}</p>
}

/** A one-choice row of chips (the cooking questions). */
function ChoiceChips<T extends string | number | boolean>({ label, hint, options, value, onChange, testId }: {
  label: string
  hint?: string
  options: Array<{ value: T; label: string }>
  value: T
  onChange: (v: T) => void
  testId: string
}) {
  return (
    <fieldset className="mt-6" data-testid={testId}>
      <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">{label}</legend>
      {hint && <p className="mt-1 text-[13px] text-ink-muted">{hint}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === value
          return (
            <button
              key={String(o.value)}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(o.value)}
              className={cn(
                "inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                on ? "border-ink bg-ink text-cream" : "border-border bg-paper text-ink hover:border-ink",
              )}
            >
              {on && <Check size={14} strokeWidth={2.5} aria-hidden="true" />}
              {o.label}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

const PILL =
  "flex h-[52px] w-full items-center justify-center rounded-full bg-ink px-6 text-[16px] font-semibold text-cream transition-colors hover:bg-ink-mid active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
const GHOST =
  "mt-1 flex h-11 w-full items-center justify-center rounded-full text-[15px] font-medium text-ink-muted transition-colors hover:text-ink disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
const BAR =
  "sticky bottom-0 z-10 -mx-4 border-t border-border-soft bg-cream/95 px-4 pt-3 pb-[calc(var(--safe-bottom)+12px)] backdrop-blur-sm lg:mx-0 lg:border-t-0 lg:px-0 lg:pb-4"

export default function OnboardingFlow({ draft = null, known = {} }: { draft?: OnboardingDraft | null; known?: OnboardingKnown } = {}) {
  const { user, updateUser } = useAuth()
  const router = useRouter()
  const queryClient = useQueryClient()

  // The repertoire's two steps, decided once from the first status: they are still to do unless the
  // household already went through the cards. Stamped only when they end (the prueba de cero's failure).
  const tasteStatus = useTasteStatus()
  const [cards, setCards] = useState<boolean | null>(null)
  useEffect(() => {
    if (cards !== null) return
    if (tasteStatus.isError) setCards(false)
    else if (tasteStatus.data) setCards(!tasteStatus.data.offeredInOnboarding)
  }, [cards, tasteStatus.data, tasteStatus.isError])

  const [step, setStep] = useState<number | null>(null)
  useEffect(() => {
    if (cards !== null && step === null) setStep(resumeStep(draft, { cards }))
  }, [cards, step, draft])
  /** Back on the cards after a reload: the deck is built again from the box. */
  const resumedOnCards = useRef(draft?.step === CARDS_STEP)

  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  const [data, setData] = useState<FlowData>(() => ({
    adults: draft?.adults ?? (known.adults && known.adults >= 1 ? known.adults : 2),
    kidsCount: draft?.kidsCount ?? known.kidsCount ?? 0,
    cookMinutes: (draft?.cookMinutes as CookMinutesChoice | null | undefined) ?? COOKING_DEFAULTS.cookMinutes,
    leaveCooking: draft?.leaveCooking ?? COOKING_DEFAULTS.leaveCooking,
    batch: draft?.cookingStyle === "batch",
    cookingNote: draft?.cookingNote ?? "",
    dislikes: draft?.dislikes ?? [],
    babyMonths: null,
  }))

  // «¿Hay algo que no coméis?»: what the account already has (Mimo, a reload after the step) fills it in.
  const knownDiets = (known.restrictions ?? []).filter((r) => HOUSEHOLD_DIETS.some((d) => d.value === r))
  const [noComemos, setNoComemos] = useState<NoComemosValue>(() => ({
    diets: knownDiets,
    allergies: (known.restrictions ?? []).filter((r) => !knownDiets.includes(r)),
    dislikes: draft?.dislikes ?? [],
  }))
  const [typedDislike, setTypedDislike] = useState("")
  const [restrictionsPending, setRestrictionsPending] = useState(false)
  const consentState = useQuery({
    queryKey: ["health-consent", user?.id],
    queryFn: () => api.get<HealthConsentState>(`/user/${user!.id}/health-consent`),
    enabled: Boolean(user),
    staleTime: 0,
  })
  const [consent, setConsent] = useState<NoComemosConsent>({ health: false, religion: false })
  useEffect(() => {
    const s = consentState.data
    if (!s) return
    setConsent({ health: s.active, religion: Boolean(s.religionActive) || (s.active && consentCoversReligiousDiet(s.version)) })
  }, [consentState.data])

  async function grant(which: "health" | "religion") {
    if (!user) return
    if (which === "health") await api.post(`/user/${user.id}/health-consent`, { consent: true, short: true })
    else await api.post(`/user/${user.id}/religion-consent`, { consent: true })
    setConsent((c) => ({ ...c, [which]: true }))
  }

  // The cards' «A menudo», for «Así lo he entendido».
  const [often, setOften] = useState<string[]>([])
  function onCardAnswer(card: RepertoireCard, answer: RepertoireAnswer) {
    setOften((all) => (answer === "often" ? [...all.filter((n) => n !== card.name), card.name] : all.filter((n) => n !== card.name)))
  }

  // The wait: «Preparando tu menú» and «Así lo he entendido».
  const [waiting, setWaiting] = useState(false)
  const [understood, setUnderstood] = useState<WeekTypeUnderstood | null>(null)
  const [menuReady, setMenuReady] = useState(false)
  const [finished, setFinished] = useState<{ result: any; url: string } | null>(null)
  const [correcting, setCorrecting] = useState(false)
  const [cardsDone, setCardsDone] = useState(false)
  /** PRO-1507: the cards left after «Terminar ya» (or «Ya está…»), to answer during the wait. */
  const [moreCards, setMoreCards] = useState<RepertoireCard[]>([])

  /** A card answered during the wait: saved like the others (the menu already being made doesn't matter). */
  function answerDuring(card: RepertoireCard, answer: RepertoireAnswer) {
    postRepertoireAnswer(card.recipeId, answer, "alta").catch(() => {})
    onCardAnswer(card, answer)
    setMoreCards((all) => all.filter((c) => c.recipeId !== card.recipeId))
  }

  const order = onboardingOrder({ cards: cards !== false })
  const position = (s: number) => order.indexOf(s) + 1
  const total = order.length
  const isLast = step !== null && order.indexOf(step) === order.length - 1
  const eyebrow = (s: number) => `Primeros pasos · ${position(s)} de ${total}`

  // PRO-120: each step seen and passed, for the sign-up funnel (the API keeps one per person, step and day).
  const shownStep = step === null || waiting ? null : onboardingStepKey(step)
  useEffect(() => {
    if (shownStep) trackUsage("onboarding_step", { step: shownStep, action: "visto" })
  }, [shownStep])
  const stepDone = (s: number) => {
    const key = onboardingStepKey(s)
    if (key) trackUsage("onboarding_step", { step: key, action: "hecho" })
  }

  function saveDraft(nextStep: number, d: FlowData = data, dislikes = noComemos.dislikes) {
    if (user) api.put(`/user/${user.id}/onboarding-draft`, onboardingDraftPayload(nextStep, { ...d, dislikes })).catch(() => {})
  }

  function goTo(nextStep: number, dislikes?: string[]) {
    setStep(nextStep)
    // PRO-178: the next visit (any device, a reload) resumes here with these answers.
    saveDraft(nextStep, data, dislikes)
  }

  /** «¿Hay algo que no coméis?»'s «Siguiente»: each restriction under its permission, before the cards. */
  async function saveRestrictions(): Promise<string[] | null> {
    if (!user) return null
    const pending = pendingDislike(typedDislike)
    if (pending.asks) return null
    const dislikes = pending.add && !noComemos.dislikes.includes(pending.add) ? [...noComemos.dislikes, pending.add] : noComemos.dislikes
    if (pending.add) {
      setNoComemos((v) => ({ ...v, dislikes }))
      setTypedDislike("")
    }
    let restrictions = restrictionsToSave(noComemos, consent)
    setSaving(true)
    setError("")
    try {
      if (consent.health && restrictions.some((r) => !HOUSEHOLD_DIETS.some((d) => d.value === r))) restrictions = await readFreeRestrictions(user.id, restrictions)
      if (restrictions.length > 0 || (known.restrictions?.length ?? 0) > 0) {
        const updated = await api.put<{ restrictions?: string[] }>(`/user/${user.id}`, { restrictions })
        updateUser({ restrictions: updated.restrictions ?? restrictions })
      } else {
        // «Si coméis de todo»: noted as answered, nothing of health stored (PRO-347).
        await api.post(`/user/${user.id}/allergies-none`).catch(() => undefined)
      }
    } catch {
      setError("No hemos podido guardarlo. Inténtalo otra vez.")
      return null
    } finally {
      setSaving(false)
    }
    return dislikes
  }

  async function next() {
    if (step === null) return
    const i = order.indexOf(step)
    let dislikes = noComemos.dislikes
    if (step === RESTRICTIONS_STEP) {
      const saved = await saveRestrictions()
      if (!saved) return
      dislikes = saved
    }
    stepDone(step)
    if (i >= order.length - 1) return void complete(dislikes)
    goTo(order[i + 1], dislikes)
  }

  function prev() {
    if (step === null) return
    const i = order.indexOf(step)
    if (i > 0) setStep(order[i - 1])
  }

  /** «¿Qué soléis cocinar en casa?» answered: on to the cards (the draft says so, for a reload). */
  function onSaid() {
    stepDone(SAY_STEP)
    if (cardsDone) return void complete()
    goTo(CARDS_STEP)
  }

  /** The cards ended (or «Ya está: hacer mi menú»): only now the step counts as done. */
  function onCardsDone(_end: RepertoireIntakeEnd, rest: RepertoireCard[] = []) {
    stepDone(CARDS_STEP)
    setCardsDone(true)
    setMoreCards(rest)
    postTasteOffer("onboarding").catch(() => {})
    void complete()
  }

  /** Save the sign-up, then the wait with «Así lo he entendido» while the first menu is made. */
  async function complete(dislikes = noComemos.dislikes) {
    if (!user) return
    setError("")
    setWaiting(true)
    setUnderstood(null)
    setMenuReady(false)
    setFinished(null)
    try {
      const payload = onboardingSubmitPayload({ ...data, dislikes }, restrictionsToSave(noComemos, consent))
      const { weekTypeUnderstood, ...result } = await api.post<any>(`/user/${user.id}/onboarding`, payload)
      // PRO-1089: the baby goes to the house before the first menu, so the menu leaves out what doesn't go before 1.
      if (data.babyMonths !== null) {
        const ageMonths = babyMonthsValue(data.babyMonths)
        await api.post("/household/profile/persons", { alias: "el bebé", ageBand: "0-2", ageMonths: ageMonths === false ? null : ageMonths }).catch(() => undefined)
      }
      if (weekTypeUnderstood?.rows?.length) setUnderstood(weekTypeUnderstood)
      // The first menu, from these answers and the cards. Friday to Sunday (Madrid) the next
      // week too, and it opens (PRO-65); from the next meal (PRO-244). With a menu already
      // made by Mimo (PRO-1042), that one stays.
      const { weeks, open, today } = known.hasMenu ? { weeks: [] as string[], open: "", today: "" } : firstMenuWeeks(new Date(), { fromNextMeal: true })
      for (const weekStart of weeks) {
        await api.post("/menu/generate", { userId: user.id, weekStart, fromDate: today }).catch(() => undefined)
      }
      setFinished({ result, url: weeks.length > 1 ? `/menu?week=${open}` : "/menu" })
      setMenuReady(true)
    } catch (err: any) {
      setWaiting(false)
      setError(err?.message || "Error al guardar")
    }
  }

  /** «Ver mi menú». Only now the user is marked onboarded (before, /onboarding's own redirect raced the menu). */
  function viewMenu() {
    if (!user || !finished) return
    updateUser(finished.result)
    markOnboardedInCache(queryClient, user.id)
    router.push(finished.url)
  }

  const lines = understoodLines({ noComemos, consent, often })
  const nothingToRead = !understood && lines.length === 0 && moreCards.length === 0
  // Nothing to read (nor cards to answer): straight to the menu when it is ready, no extra tap.
  useEffect(() => {
    if (waiting && menuReady && nothingToRead) viewMenu()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, menuReady, nothingToRead])

  /** «Corregir algo»: the week type as it was and back to the box; sending it again reads it and remakes the menu. */
  async function correct() {
    if (!understood) return
    setCorrecting(true)
    try {
      for (const u of understood.undo) await api.put(`/households/me/week-type/${u.day}/${u.meal}`, u.slot)
    } catch {
      // The text is what matters: they can still fix the week in Perfil.
    }
    setCorrecting(false)
    setWaiting(false)
    setUnderstood(null)
    resumedOnCards.current = false
    setStep(SAY_STEP)
  }

  if (step === null || cards === null) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-cream">
        <p role="status" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
          Cargando…
        </p>
      </div>
    )
  }

  if (waiting) {
    return (
      <div className="min-h-[100dvh] bg-cream lg:py-8">
        <OnboardingShell photo={STEP_PHOTOS.wait}>
          <div data-testid="onboarding-wait" className="flex min-h-[100dvh] flex-col px-4 pt-[calc(var(--safe-top)+12px)] lg:min-h-[calc(100dvh-4rem)] lg:px-0 lg:pt-0">
            <div className="flex-1 pb-8 pt-4 lg:pt-10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={STEP_PHOTOS.wait} alt="" className="mb-5 h-[170px] w-full rounded-[20px] object-cover lg:hidden" />
              <OnboardingHeader eyebrow="Tu menú">
                {menuReady ? (
                  <>
                    Tu menú <Accent>está listo</Accent>
                  </>
                ) : (
                  <>
                    Preparando tu <Accent>menú</Accent>…
                  </>
                )}
              </OnboardingHeader>
              <div className="mt-4 h-1 overflow-hidden rounded-full bg-border" role="progressbar" aria-label="Preparando tu menú" aria-busy={!menuReady}>
                <div className={cn("h-1 rounded-full bg-ink transition-all duration-[2500ms]", menuReady ? "w-full" : "w-2/3 animate-pulse")} />
              </div>
              {moreCards.length > 0 && (
                <div className="mt-6">
                  <TasteSwiper mode="repertoire" deck={moreCards} during onAnswer={answerDuring} onDone={() => setMoreCards([])} />
                </div>
              )}
              {(understood || lines.length > 0) && (
                <>
                  <Lead>{menuReady ? "Esto es lo que he entendido:" : "Mientras, esto es lo que he entendido:"}</Lead>
                  <ul className="mt-3 space-y-2" data-testid="onboarding-understood">
                    {understood?.rows.map((row, i) => (
                      <li key={`r${i}`} data-testid="understood-row" className="flex items-center gap-3 rounded-[18px] border border-border-soft bg-paper p-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cream-deep text-ink">
                          <DishTypeIcon type={row.icon} size={22} />
                        </span>
                        <span className="min-w-0">
                          <span className="block font-serif-text text-[16px] font-[650] leading-tight text-ink">{row.what}</span>
                          <span className="mt-0.5 block text-[13px] leading-snug text-ink-muted">{row.when}</span>
                        </span>
                      </li>
                    ))}
                    {lines.map((l) => (
                      <li key={l} data-testid="understood-line" className="rounded-[18px] border border-border-soft bg-paper px-4 py-3 text-[15px] leading-snug text-ink">
                        {l}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[13px] text-ink-muted">Lo cambias cuando quieras en Perfil → Tu semana tipo.</p>
                </>
              )}
            </div>
            <div className={BAR}>
              <button type="button" onClick={viewMenu} disabled={!menuReady} className={PILL}>
                {menuReady ? (
                  "Ver mi menú"
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 size={18} className="animate-spin" aria-hidden="true" /> Preparando tu menú…
                  </span>
                )}
              </button>
              {understood && (
                <button type="button" onClick={() => void correct()} disabled={!menuReady || correcting} className={GHOST}>
                  {correcting ? "Volviendo…" : "Corregir algo"}
                </button>
              )}
            </div>
          </div>
        </OnboardingShell>
      </div>
    )
  }

  const topBar = (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={prev}
        disabled={order.indexOf(step) <= 0 || step === CARDS_STEP}
        aria-label="Atrás"
        className="-ml-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-cream-deep disabled:invisible focus-visible:outline-2 focus-visible:outline-ink"
      >
        <ChevronLeft size={22} />
      </button>
      <div className="flex flex-1 gap-1.5" role="progressbar" aria-label="Progreso" aria-valuemin={1} aria-valuemax={total} aria-valuenow={position(step)}>
        {Array.from({ length: total }, (_, i) => (
          <div key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i < position(step) ? "bg-ink" : "bg-border")} />
        ))}
      </div>
    </div>
  )

  // 4 and 5: «¿Qué soléis cocinar en casa?» and the cards, one component (the deck is built while they move on).
  if (step === SAY_STEP || step === CARDS_STEP) {
    return (
      <div className="min-h-[100dvh] bg-cream lg:py-8">
        <OnboardingShell photo={STEP_PHOTOS[step]}>
          <div data-testid="onboarding-taste" className="flex min-h-[100dvh] flex-col pt-[calc(var(--safe-top)+12px)] lg:min-h-[calc(100dvh-4rem)] lg:pt-0">
            <div className="px-4 lg:px-0">{topBar}</div>
            <RepertoireIntake
              source="alta"
              onDone={onCardsDone}
              alta={{
                eyebrow: (screen) => eyebrow(screen === "say" ? SAY_STEP : CARDS_STEP),
                text: data.cookingNote,
                onText: (t) => setData((d) => ({ ...d, cookingNote: t })),
                atCards: step === CARDS_STEP && resumedOnCards.current,
                cardsDone,
                onSaid,
                onAnswer: onCardAnswer,
              }}
            />
          </div>
        </OnboardingShell>
      </div>
    )
  }

  const canAdvance =
    step === 1
      ? data.adults >= 1 && data.kidsCount >= 0 && (data.babyMonths === null || babyMonthsValue(data.babyMonths) !== false)
      : step === RESTRICTIONS_STEP
        ? !restrictionsPending && !saving
        : true

  return (
    <div className="min-h-[100dvh] bg-cream lg:py-8">
      <OnboardingShell photo={STEP_PHOTOS[step] ?? STEP_PHOTOS[1]}>
        <div className="flex min-h-[100dvh] flex-col px-4 pt-[calc(var(--safe-top)+12px)] lg:min-h-[calc(100dvh-4rem)] lg:px-0 lg:pt-0">
          {topBar}

          <div className="flex-1 pb-8 pt-6 lg:pt-10">
            {error && (
              <div role="alert" className="mb-4 rounded-2xl bg-warn-bg p-3 text-[14px] text-terracotta-deep">
                {error}
              </div>
            )}

            {step === 1 && (
              <section data-testid="onboarding-household">
                <OnboardingHeader eyebrow={eyebrow(1)}>
                  ¿<Accent>Cuántos</Accent> coméis en casa?
                </OnboardingHeader>
                <Lead>Adultos cuenta a partir de 11 años. Niños son los de 2 a 10. Los menores de 2 no cuentan.</Lead>
                <div className="mt-6 grid grid-cols-2 gap-3">
                  <Counter
                    label="Adultos"
                    value={data.adults}
                    onDec={() => setData({ ...data, adults: Math.max(1, data.adults - 1) })}
                    onInc={() => setData({ ...data, adults: Math.min(20, data.adults + 1) })}
                    decLabel="Quitar adulto"
                    incLabel="Añadir adulto"
                  />
                  <Counter
                    label="Niños 2–10"
                    value={data.kidsCount}
                    onDec={() => setData({ ...data, kidsCount: Math.max(0, data.kidsCount - 1) })}
                    onInc={() => setData({ ...data, kidsCount: Math.min(20, data.kidsCount + 1) })}
                    decLabel="Quitar niño"
                    incLabel="Añadir niño"
                  />
                </div>
                <p className="mt-3 text-[13px] italic text-ink-muted">Cada niño cuenta como media ración para la lista de la compra.</p>
                <label className="mt-5 flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px] text-ink">
                  <input
                    type="checkbox"
                    checked={data.babyMonths !== null}
                    onChange={(e) => setData({ ...data, babyMonths: e.target.checked ? "" : null })}
                    data-testid="onboarding-baby"
                    className="h-5 w-5 accent-ink"
                  />
                  Hay un bebé de menos de 2 años
                </label>
                {data.babyMonths !== null && (
                  <div className="mt-2">
                    <FieldLabel htmlFor="onboarding-baby-months" optional className="block text-[14px] font-semibold text-ink">
                      Meses que tiene
                    </FieldLabel>
                    <input
                      id="onboarding-baby-months"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={MAX_AGE_MONTHS}
                      step={1}
                      value={data.babyMonths}
                      onChange={(e) => setData({ ...data, babyMonths: e.target.value })}
                      aria-invalid={babyMonthsValue(data.babyMonths) === false}
                      aria-describedby="onboarding-baby-note"
                      data-testid="onboarding-baby-months"
                      className="mt-2 w-32 rounded-2xl border border-border bg-paper px-4 py-3 text-[15px] text-ink transition-colors focus:border-ink focus:outline-none"
                    />
                    <p id="onboarding-baby-note" className="mt-2 text-[13px] text-ink-muted">
                      {babyMonthsValue(data.babyMonths) === false
                        ? `De 0 a ${MAX_AGE_MONTHS} meses.`
                        : "No cuenta para la compra. Si tiene menos de un año, el menú deja fuera lo que no va en su plato."}
                    </p>
                  </div>
                )}
              </section>
            )}

            {step === COOKING_STEP && (
              <section data-testid="onboarding-cooking">
                <OnboardingHeader eyebrow={eyebrow(COOKING_STEP)}>
                  ¿Cómo cocináis <Accent>entre semana</Accent>?
                </OnboardingHeader>
                <Lead>Va marcado lo más sencillo. El fin de semana, sin prisa.</Lead>
                <ChoiceChips
                  testId="onboarding-cooking-time"
                  label="Rato en la cocina"
                  options={COOK_MINUTES_CHOICES.map((m) => ({ value: m, label: COOK_MINUTES_LABELS[m] }))}
                  value={data.cookMinutes}
                  onChange={(m) => setData({ ...data, cookMinutes: m })}
                />
                <ChoiceChips
                  testId="onboarding-cooking-leave"
                  label="¿Puede quedarse algo haciéndose solo?"
                  hint="En el horno o en la olla, mientras haces otra cosa."
                  options={[
                    { value: true, label: LEAVE_COOKING_LABELS.yes },
                    { value: false, label: LEAVE_COOKING_LABELS.no },
                  ]}
                  value={data.leaveCooking}
                  onChange={(v) => setData({ ...data, leaveCooking: v })}
                />
                <ChoiceChips
                  testId="onboarding-cooking-batch"
                  label="¿Cocináis un día para dejar hecha la semana?"
                  options={[
                    { value: false, label: "No, cada día lo suyo" },
                    { value: true, label: "Sí, cocino de una vez" },
                  ]}
                  value={data.batch}
                  onChange={(v) => setData({ ...data, batch: v })}
                />
              </section>
            )}

            {step === RESTRICTIONS_STEP && (
              <section data-testid="onboarding-restrictions">
                <OnboardingHeader eyebrow={eyebrow(RESTRICTIONS_STEP)}>
                  ¿Hay algo que <Accent>no coméis</Accent>?
                </OnboardingHeader>
                <Lead>Si coméis de todo, pulsa {isLast ? "Empezar" : "Siguiente"}.</Lead>
                <NoComemosPicker
                  value={noComemos}
                  onChange={setNoComemos}
                  consent={consent}
                  onGrant={grant}
                  typed={typedDislike}
                  onTyped={setTypedDislike}
                  onPendingChange={setRestrictionsPending}
                />
              </section>
            )}
          </div>

          <div className={BAR}>
            <button type="button" onClick={() => void next()} disabled={!canAdvance} className={PILL}>
              {saving ? "Guardando..." : isLast ? "Empezar" : "Siguiente"}
            </button>
          </div>
        </div>
      </OnboardingShell>
    </div>
  )
}
