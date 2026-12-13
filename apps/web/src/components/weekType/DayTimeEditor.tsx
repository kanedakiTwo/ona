"use client"

/**
 * «Tu semana tipo»: the time of one day (Miguel, 12-dic: per day, not per
 * meal). It writes the `time_available` the menu already reads — the same
 * value the sign-up's «¿Cómo te gusta cocinar?» saved, and Mimo changes when
 * told. The limit is on the cook's own time (it may then cook by itself) or
 * on the whole thing («lo quiero pronto en la mesa»).
 */
import type { DayTimeBudget } from "@ona/shared"
import { DAY_TIME_CHOICES } from "@/lib/weekTypeBoard"

const EYEBROW = "text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted"
const CHIP = "inline-flex min-h-[40px] items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ink"
const on = (b: boolean) => (b ? "border-ink bg-ink text-cream" : "border-border bg-paper text-ink hover:border-ink")

/** «los jueves», «los sábados». */
export const DAY_PLURAL = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábados", "domingos"]

export function DayTimeEditor({ day, budget, onSave }: { day: number; budget: DayTimeBudget | null; onSave: (b: DayTimeBudget | null) => void }) {
  const minutes = budget?.minutes ?? 0
  const known = DAY_TIME_CHOICES.some((c) => c.minutes === minutes)
  return (
    <section aria-label={`El tiempo de los ${DAY_PLURAL[day]}`} data-testid="wt-day-time" className="space-y-3">
      <div className={EYEBROW}>El tiempo de los {DAY_PLURAL[day]}</div>
      <div>
        <p className="mb-2 text-[13px] text-ink-soft">Preparar: lo que estás tú en la cocina, para la comida y para la cena.</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tiempo para preparar">
          {DAY_TIME_CHOICES.map((c) => (
            <button
              key={c.minutes}
              type="button"
              aria-pressed={minutes === c.minutes}
              onClick={() => onSave({ mode: budget?.mode ?? "activo", minutes: c.minutes })}
              className={`${CHIP} ${on(minutes === c.minutes)}`}
            >
              {c.label}
            </button>
          ))}
          {budget && !known && (
            <button type="button" aria-pressed className={`${CHIP} ${on(true)}`}>
              Hasta {budget.minutes} min
            </button>
          )}
          <button type="button" aria-pressed={!budget} onClick={() => onSave(null)} className={`${CHIP} ${on(!budget)}`}>
            Sin límite
          </button>
        </div>
      </div>
      {budget && (
        <div>
          <p className="mb-2 text-[13px] text-ink-soft">¿Puede quedarse algo haciéndose solo?</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="¿Puede quedarse algo haciéndose solo?">
            <button type="button" aria-pressed={budget.mode === "activo"} onClick={() => onSave({ mode: "activo", minutes: budget.minutes })} className={`${CHIP} ${on(budget.mode === "activo")}`}>
              Sí, mientras hago otra cosa
            </button>
            <button type="button" aria-pressed={budget.mode === "total"} onClick={() => onSave({ mode: "total", minutes: budget.minutes })} className={`${CHIP} ${on(budget.mode === "total")}`}>
              No, lo quiero pronto en la mesa
            </button>
          </div>
        </div>
      )}
      <p className="text-[12.5px] leading-snug text-ink-muted">
        Empieza con lo que contaste al darte de alta. Mimo también lo cambia si se lo dices («los jueves vamos con prisa»).
      </p>
    </section>
  )
}
