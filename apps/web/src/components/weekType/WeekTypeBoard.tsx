"use client"

/**
 * «Tu semana tipo» a pantalla completa (Miguel's mock-up, 12-dic). Desktop
 * (md+): the seven days in columns at full width; rows «Tiempo» (each day's
 * limit: preparar and total, stacked), then each meal (how many eat — in
 * terracotta when it isn't the household's number —, and what it takes;
 * «No comemos en casa» striped). Phone: one day per row. Tapping a day or its
 * time selects the day; tapping a meal, that slot. The page opens its panel.
 */
import { weekTypeOptionLabel, weekTypeSlotAt, weekTypeSlotView, type DayTimeBudget, type Meal, type WeekTypeDays } from "@ona/shared"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { dayTimeCell, offSlotText, slotDiners } from "@/lib/weekTypeBoard"
import { DishTypeIcon, iconOfOption } from "./DishTypeIcon"
import { DAY_NAMES, MEAL_NAMES, cellLabel } from "./WeekTypeGrid"

export type BoardSelection = { day: number; meal: Meal | null }

const STRIPES = { backgroundImage: "repeating-linear-gradient(135deg, var(--color-cream-deep) 0 10px, #EFE8D8 10px 20px)" }
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
const SELECTED = "ring-2 ring-ink ring-offset-2 ring-offset-cream"
const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

export function WeekTypeBoard({
  days,
  meals,
  times,
  householdDiners,
  selected,
  highlightDay = null,
  onSelect,
}: {
  days: WeekTypeDays
  meals: Meal[]
  /** Each day's limit (0 = Monday), as the menu uses it (`weekTimeBudgets`). */
  times: Record<number, DayTimeBudget>
  householdDiners: number
  selected: BoardSelection | null
  /** The day the menu's «Según tu semana» line came from (`?dia=N`), marked. */
  highlightDay?: number | null
  onSelect: (s: BoardSelection) => void
}) {
  const wide = useMediaQuery("(min-width: 768px)")
  const isSel = (d: number, m: Meal | null) => selected?.day === d && selected?.meal === m

  if (!wide) {
    return (
      <div className="space-y-2" role="list" aria-label="Tu semana tipo">
        {DAY_NAMES.map((dayName, d) => {
          const time = dayTimeCell(times[d])
          return (
            <div key={d} role="listitem" className="grid gap-1.5 rounded-[18px] border border-border-soft bg-paper p-2" style={{ gridTemplateColumns: `68px repeat(${meals.length}, minmax(0, 1fr))` }}>
              <button
                type="button"
                onClick={() => onSelect({ day: d, meal: null })}
                aria-label={`${dayName}: ${time.label}. Cambiar el tiempo`}
                aria-pressed={isSel(d, null)}
                data-testid={`wt-time-${d}`}
                data-highlight={d === highlightDay || undefined}
                className={`flex min-h-[56px] flex-col justify-center rounded-xl px-1.5 text-left ${FOCUS} ${d === highlightDay ? "bg-terracotta text-cream" : time.slow ? "bg-cream-deep" : ""} ${isSel(d, null) ? SELECTED : ""}`}
              >
                <span className="font-serif-text text-[17px] font-[650] leading-tight">{dayName.slice(0, 3)}</span>
                <span className={`text-[10.5px] leading-tight ${d === highlightDay ? "text-cream" : "text-ink-soft"}`}>{time.short}</span>
              </button>
              {meals.map((meal) => {
                const slot = weekTypeSlotAt(days, d, meal)
                const view = weekTypeSlotView(slot)
                const who = slotDiners(slot, householdDiners)
                const what = view.off ? offSlotText(meal).short : view.options.length === 0 ? "Cualquiera" : view.options.map(weekTypeOptionLabel).join(" · ")
                return (
                  <button
                    key={meal}
                    type="button"
                    onClick={() => onSelect({ day: d, meal })}
                    aria-label={cellLabel(days, d, meal)}
                    aria-pressed={isSel(d, meal)}
                    data-testid={`wt-cell-${d}-${meal}`}
                    style={view.off ? STRIPES : undefined}
                    className={`flex min-w-0 flex-col justify-center gap-0.5 rounded-xl px-2 py-1.5 text-left ${view.off ? "" : "bg-cream"} ${FOCUS} ${isSel(d, meal) ? SELECTED : ""}`}
                  >
                    <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-ink-soft">{MEAL_NAMES[meal]}</span>
                    <span className={`truncate text-[13px] font-medium ${view.off || view.options.length === 0 ? "text-ink-soft" : "text-ink"}`}>{what}</span>
                    {!view.off && (
                      <span data-testid={`wt-diners-${d}-${meal}`} data-differs={who.differs || undefined} className={`text-[11.5px] ${who.differs ? "font-semibold text-terracotta-deep" : "text-ink-mid"}`} aria-hidden="true">
                        {who.n} {who.n === 1 ? "persona" : "personas"}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: "88px repeat(7, minmax(0, 1fr))" }} role="grid" aria-label="Tu semana tipo">
      <div role="row" className="contents">
        <div />
        {DAY_NAMES.map((name, d) => (
          <button
            key={name}
            type="button"
            role="columnheader"
            onClick={() => onSelect({ day: d, meal: null })}
            data-testid={`wt-day-${d}`}
            data-highlight={d === highlightDay || undefined}
            aria-label={`${name}: cambiar el tiempo`}
            className={`rounded-full px-2 py-0.5 text-left font-serif-text text-[19px] font-[650] ${FOCUS} ${d === highlightDay ? "bg-terracotta text-cream" : "text-ink hover:text-terracotta-deep"}`}
          >
            {name.slice(0, 3)}
          </button>
        ))}
      </div>

      <div role="row" className="contents">
        <div role="rowheader" className="flex flex-col justify-center gap-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
          Tiempo
          <span className="text-[11.5px] font-normal normal-case tracking-normal text-ink-soft">como mucho</span>
        </div>
        {DAY_NAMES.map((name, d) => {
          const time = dayTimeCell(times[d])
          return (
            <div key={d} role="gridcell" className="min-w-0">
              <button
                type="button"
                onClick={() => onSelect({ day: d, meal: null })}
                aria-label={`${name}: ${time.label}. Cambiar el tiempo`}
                aria-pressed={isSel(d, null)}
                data-testid={`wt-time-${d}`}
                className={`flex h-full min-h-[104px] w-full flex-col gap-1.5 rounded-2xl border p-3 text-left transition-colors ${FOCUS} ${time.slow ? "border-border-soft bg-cream-deep" : "border-border-soft bg-paper hover:border-ink"} ${isSel(d, null) ? SELECTED : ""}`}
              >
                {time.slow ? (
                  <>
                    <span className="font-serif-text text-[16px] font-[650] leading-tight text-ink">Sin prisa</span>
                    <span className="text-[11.5px] leading-snug text-ink-soft">Sin límite de tiempo</span>
                  </>
                ) : (
                  <>
                    <TimeLine label="Preparar" value={time.prep} />
                    <TimeLine label="Total" value={time.total} />
                  </>
                )}
              </button>
            </div>
          )
        })}
      </div>

      {meals.map((meal) => (
        <div key={meal} role="row" className="contents">
          <div role="rowheader" className="flex items-center text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
            {MEAL_NAMES[meal]}
          </div>
          {DAY_NAMES.map((_, d) => {
            const slot = weekTypeSlotAt(days, d, meal)
            const view = weekTypeSlotView(slot)
            const who = slotDiners(slot, householdDiners)
            const fixed = view.options.length === 1 && (view.options[0].kind === "recipe" || view.options[0].kind === "fixed")
            return (
              <div key={d} role="gridcell" className="min-w-0">
                <button
                  type="button"
                  onClick={() => onSelect({ day: d, meal })}
                  aria-label={cellLabel(days, d, meal)}
                  aria-pressed={isSel(d, meal)}
                  data-testid={`wt-cell-${d}-${meal}`}
                  style={view.off ? STRIPES : undefined}
                  className={`flex h-full min-h-[132px] w-full min-w-0 flex-col gap-2 rounded-[18px] border p-3 text-left transition-colors ${FOCUS} ${
                    view.off ? "border-dashed border-border" : fixed ? "border-terracotta-soft bg-paper hover:border-ink" : "border-border-soft bg-paper hover:border-ink"
                  } ${isSel(d, meal) ? SELECTED : ""}`}
                >
                  {view.off ? (
                    <span className="text-[13.5px] font-medium leading-snug text-ink-soft">{offSlotText(meal).long}</span>
                  ) : (
                    <>
                      <span data-testid={`wt-diners-${d}-${meal}`} data-differs={who.differs || undefined} className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium text-ink-mid">
                        <b className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[12.5px] ${who.differs ? "bg-terracotta text-paper" : "bg-cream-deep text-ink"}`}>{who.n}</b>
                        en casa
                      </span>
                      {view.options.length === 0 ? (
                        <span className="text-[13.5px] text-ink-soft">Cualquier receta</span>
                      ) : (
                        <span className="flex min-w-0 flex-col gap-1">
                          {view.options.map((o, i) => (
                            <span key={i} className="flex min-w-0 items-start gap-1.5 text-ink">
                              <span className="mt-0.5 shrink-0"><DishTypeIcon type={iconOfOption(o)} size={view.options.length > 1 ? 14 : 16} /></span>
                              <span lang="es" className={`min-w-0 hyphens-auto break-words font-serif-text font-[650] leading-tight ${view.options.length > 1 ? "text-[13px]" : "text-[15px]"}`}>
                                {weekTypeOptionLabel(o)}
                              </span>
                            </span>
                          ))}
                        </span>
                      )}
                      {(fixed || view.every > 1 || view.options.length > 1) && (
                        <span className={`mt-auto self-start rounded-full px-2 py-0.5 text-[11.5px] font-medium ${fixed ? "bg-warn-bg text-warn-text" : "bg-cream-deep text-ink-mid"}`}>
                          {view.options.length > 1 ? (view.together ? "Juntos" : "Por turnos") : view.every > 1 ? `Cada ${view.every} semanas` : "Plato fijo"}
                        </span>
                      )}
                    </>
                  )}
                </button>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function TimeLine({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex flex-col">
      <span className="text-[10.5px] leading-tight text-ink-soft">{label}</span>
      <b className="whitespace-nowrap font-serif-text text-[16px] font-[650] leading-tight text-ink">{value}</b>
    </span>
  )
}

/** The panel's title for a selection: «Cena» or «Tiempo para cocinar». */
export function boardPanelTitle(s: BoardSelection): string {
  return s.meal ? capital(MEAL_NAMES[s.meal]) : "Tiempo para cocinar"
}
