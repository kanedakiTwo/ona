"use client"

/**
 * «Tu semana tipo»: the time of one day (Miguel, 12-dic: per day, not per
 * meal). It writes the `time_available` the menu already reads — the same
 * value the sign-up saved, and Mimo changes when told. Since 15-dic a day has
 * both limits at once, each optional: «Preparar» (the cook's own time; the
 * rest may cook by itself) and «Total» (from starting to the table). A
 * recipe goes in when it keeps to both.
 */
import type { DayTimeBudget } from "@ona/shared"
import { DAY_TIME_CHOICES, DAY_TOTAL_CHOICES } from "@/lib/weekTypeBoard"

const EYEBROW = "text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted"
const CHIP = "inline-flex min-h-[40px] items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ink"
const on = (b: boolean) => (b ? "border-ink bg-ink text-cream" : "border-border bg-paper text-ink hover:border-ink")

/** «los jueves», «los sábados». */
export const DAY_PLURAL = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábados", "domingos"]

type Limit = "activo" | "total"

function LimitChips({
  name,
  group,
  help,
  choices,
  value,
  onPick,
}: {
  name: string
  group: string
  help: string
  choices: ReadonlyArray<{ minutes: number; label: string }>
  value: number
  onPick: (minutes: number) => void
}) {
  const known = choices.some((c) => c.minutes === value)
  return (
    <div>
      <p className="mb-2 text-[13px] text-ink-soft">
        <span className="font-semibold text-ink">{name}:</span> {help}
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={group}>
        {choices.map((c) => (
          <button key={c.minutes} type="button" aria-pressed={value === c.minutes} onClick={() => onPick(c.minutes)} className={`${CHIP} ${on(value === c.minutes)}`}>
            {c.label}
          </button>
        ))}
        {value > 0 && !known && (
          <button type="button" aria-pressed className={`${CHIP} ${on(true)}`}>
            Hasta {value} min
          </button>
        )}
        <button type="button" aria-pressed={value === 0} onClick={() => onPick(0)} className={`${CHIP} ${on(value === 0)}`}>
          Sin límite
        </button>
      </div>
    </div>
  )
}

export function DayTimeEditor({ day, budget, onSave }: { day: number; budget: DayTimeBudget | null; onSave: (b: DayTimeBudget | null) => void }) {
  const activo = budget?.activo ?? 0
  const total = budget?.total ?? 0
  const pick = (limit: Limit) => (minutes: number) => {
    const next: DayTimeBudget = { ...(activo > 0 ? { activo } : {}), ...(total > 0 ? { total } : {}) }
    if (minutes > 0) next[limit] = minutes
    else delete next[limit]
    onSave(next.activo || next.total ? next : null)
  }
  return (
    <section aria-label={`El tiempo de los ${DAY_PLURAL[day]}`} data-testid="wt-day-time" className="space-y-4">
      <div className={EYEBROW}>El tiempo de los {DAY_PLURAL[day]}</div>
      <LimitChips name="Preparar" group="Tiempo para preparar" help="el rato que estás tú en la cocina; lo demás se hace solo (horno, fuego lento)." choices={DAY_TIME_CHOICES} value={activo} onPick={pick("activo")} />
      <LimitChips name="Total" group="Tiempo total, hasta la mesa" help="de empezar a cocinar a tenerlo en la mesa." choices={DAY_TOTAL_CHOICES} value={total} onPick={pick("total")} />
      <p className="text-[12.5px] leading-snug text-ink-muted">
        Vale para la comida y para la cena; las recetas del menú cumplen los dos. Empieza con lo que contaste al darte de alta. Mimo también lo cambia si se lo dices («los jueves vamos con prisa»).
      </p>
    </section>
  )
}
