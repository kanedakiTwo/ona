"use client"

import Link from "next/link"
import { X } from "lucide-react"
import type { FridgeHealthAnswer, FridgeHealthQuestion as FridgeQuestion, WeekPlan } from "@ona/shared"
import { WEEK_TYPE_HREF } from "@/lib/blankWeek"
import { FridgeHealthQuestion } from "./FridgeHealthQuestion"
import { HouseholdAllergiesNotice, useHouseholdAllergies } from "./HouseholdAllergiesNotice"
import { useMenuNoticeTurn } from "./MenuNoticeSlot"
import { WeekPlanQuestions } from "./WeekPlanQuestions"

/**
 * 2026-12-09 · «La semana tipo, aplicada» (Miguel: «debería estar con la
 * plantilla de la semana tipo, no vacía, y hacer el resto de preguntas ya
 * sobre la plantilla generada»). A week nobody had filled opens already made
 * with the household's semana tipo; this card sits over it and asks what the
 * blank week used to ask before generating: «¿Alguna comida fuera de casa?»,
 * «¿Viene alguien?», «¿Qué te queda en la nevera?». Optional and closed.
 *
 * - Meals out and guests change the week in place («Aplicar a esta semana»):
 *   the meal goes, the day gets its diners, every other dish stays.
 * - The fridge weighs when the dishes are chosen, so it redoes the week
 *   («Rehacer la semana con lo de la nevera») with everything answered.
 * It stays on that week until it is answered or closed (`weekAdjustPending`).
 * On top, the warning when someone at home hasn't said their allergies
 * (PRO-271): it used to sit above the button that made the week. With that
 * warning the card is the menu's first notice (safety); without it, it waits
 * its turn (`lib/menuNotices.ts`), kept mounted so the answers stay.
 */
export function WeekAdjustCard({
  meals,
  defaultDiners,
  plan,
  busy,
  fridgeQuestion,
  hidden,
  className = "",
  onChange,
  onApply,
  onAnswerFridge,
  onClose,
}: {
  /** Meals of each day (0 = lunes), from the week as it is. */
  meals: string[][]
  defaultDiners: number
  /** What has been answered so far (`buildWeekPlan`). */
  plan: WeekPlan | undefined
  busy: boolean
  fridgeQuestion: FridgeQuestion | null
  /** While the week is redone: kept mounted so the answers stay. */
  hidden?: boolean
  className?: string
  onChange: (plan: WeekPlan | undefined) => void
  onApply: () => void
  onAnswerFridge: (answer: FridgeHealthAnswer) => void
  onClose: () => void
}) {
  const withFridge = Boolean(plan?.fridgeText)
  const allergies = useHouseholdAllergies()
  const turn = useMenuNoticeTurn(allergies.shows ? "allergies" : "adjust", true)
  return (
    <section
      hidden={hidden || !turn}
      data-testid="week-adjust-card"
      aria-label="Tu semana tipo, aplicada"
      className={`rounded-[18px] border border-border-soft bg-paper px-4 py-3 ${className}`}
    >
      {/* PRO-271: the week was made without a button to warn above; the warning comes here. */}
      <HouseholdAllergiesNotice made />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-ink">
            Hecha con tu{" "}
            <Link href={WEEK_TYPE_HREF} className="underline underline-offset-4 hover:text-terracotta-deep">
              semana tipo
            </Link>
            .
          </p>
          <p className="mt-0.5 text-[13px] text-ink-soft">¿Algo distinto esta semana?</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Nada distinto esta semana: cerrar"
          className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:text-ink"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <WeekPlanQuestions meals={meals} defaultDiners={defaultDiners} onChange={onChange} heading={null} notice={false} short className="mt-1 text-left" />
      {fridgeQuestion ? (
        <FridgeHealthQuestion question={fridgeQuestion} busy={busy} onAnswer={onAnswerFridge} />
      ) : (
        plan && (
          <div className="mt-3">
            <button
              type="button"
              onClick={onApply}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center rounded-full bg-ink px-5 text-[14px] font-semibold text-cream transition-colors hover:bg-forest disabled:opacity-50"
            >
              {withFridge ? "Rehacer la semana con lo de la nevera" : "Aplicar a esta semana"}
            </button>
            {withFridge && <p className="mt-2 text-[12.5px] text-ink-soft">Cambian los platos para aprovecharlo; lo que tengas fijado se queda.</p>}
          </div>
        )
      )}
    </section>
  )
}
