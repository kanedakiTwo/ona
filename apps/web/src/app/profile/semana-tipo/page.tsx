"use client"

/**
 * /profile/semana-tipo — «Tu semana tipo» (D-182 §4, phase 2; a pantalla
 * completa since 2026-12-12, Miguel's mock-up): what the household usually
 * eats each day and how much time it has. The board (`WeekTypeBoard`) takes
 * the whole width; tapping a day opens its time, tapping a meal its slot —
 * a sheet on mobile, a column on the right on desktop (only while something
 * is selected). A slot change writes that one slot; a time change writes the
 * `time_available` the menu reads (`timeAvailableWithDay`).
 */
import { useEffect, useState } from "react"
import { Plus, X } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import {
  MEALS,
  householdToDiners,
  timeAvailableWithDay,
  weekTimeBudgets,
  type DayTimeBudget,
  type Meal,
  type UserMemory,
} from "@ona/shared"
import { useAuth } from "@/lib/auth"
import { useIsDesktop } from "@/hooks/useMediaQuery"
import { useSaveWeekTypeSlot, useWeekType } from "@/hooks/useWeekType"
import { useUpdateMemory, useUserMemory } from "@/hooks/useUserMemory"
import { MenuSheet } from "@/components/menu/MenuSheet"
import { Accent, SUB_CARD, SUB_EYEBROW, SubNotice, SubPage } from "@/components/profile/SubPage"
import { MEAL_NAMES, weekTypeMeals } from "@/components/weekType/WeekTypeGrid"
import { SlotEditor } from "@/components/weekType/SlotEditor"
import { DAY_PLURAL, DayTimeEditor } from "@/components/weekType/DayTimeEditor"
import { WeekTypeBoard, boardPanelTitle, type BoardSelection } from "@/components/weekType/WeekTypeBoard"

/** Chronological order for the rows. */
const MEAL_ORDER: Meal[] = ["breakfast", "lunch", "snack", "dinner"]

export default function WeekTypePage() {
  const { user } = useAuth()
  const { data: days, isLoading, isError } = useWeekType()
  const memory = useUserMemory()
  const save = useSaveWeekTypeSlot()
  const saveTime = useUpdateMemory()
  const qc = useQueryClient()
  const desktop = useIsDesktop()
  const [selected, setSelected] = useState<BoardSelection | null>(null)
  const [extraMeals, setExtraMeals] = useState<Meal[]>([])
  // PRO-1204: «Según tu semana» in the menu links here with `?dia=N` (0 = lunes): that day, marked.
  const [highlightDay, setHighlightDay] = useState<number | null>(null)
  useEffect(() => {
    const d = Number(new URLSearchParams(window.location.search).get("dia"))
    if (Number.isInteger(d) && d >= 0 && d <= 6 && window.location.search.includes("dia=")) setHighlightDay(d)
  }, [])
  // Escape closes the desktop column too (the mobile sheet already does).
  useEffect(() => {
    if (!desktop || !selected) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [desktop, selected])

  const householdDiners = householdToDiners(user?.adults ?? 2, user?.kidsCount ?? 0)
  const meals = weekTypeMeals(days, extraMeals)
  const hidden = MEAL_ORDER.filter((m) => !meals.includes(m) && (MEALS as readonly string[]).includes(m))

  // The time of each day, as the menu uses it; while a change is on its way, the new one.
  const storedTime = saveTime.isPending && saveTime.variables && "key" in saveTime.variables ? saveTime.variables.value : memory.data?.time_available?.value
  const timeUser = { priority: user?.priority ?? null, cookingFreq: user?.cookingFreq ?? null }
  const times = weekTimeBudgets(storedTime, timeUser)
  const onSaveTime = (day: number, budget: DayTimeBudget | null) =>
    saveTime.mutate(
      { key: "time_available", value: timeAvailableWithDay(storedTime, timeUser, day, budget) },
      {
        onSuccess: (fact) => {
          if ("key" in fact) qc.setQueryData<UserMemory>(["memory"], (m) => ({ ...(m ?? {}), time_available: fact as NonNullable<UserMemory["time_available"]> }))
        },
      },
    )

  const onSaveSlot = (day: number, meal: Meal, slot: Parameters<typeof save.mutate>[0]["slot"]) => save.mutate({ day, meal, slot })
  const failed = save.isError || saveTime.isError
  const saved = !failed && (save.isSuccess || saveTime.isSuccess)

  const panel =
    selected && days ? (
      <div className="space-y-6">
        {selected.meal && <SlotEditor days={days} day={selected.day} meal={selected.meal} defaultDiners={householdDiners} onSave={onSaveSlot} />}
        <div className={selected.meal ? "border-t border-border-soft pt-5" : ""}>
          <DayTimeEditor day={selected.day} budget={times[selected.day] ?? null} onSave={(b) => onSaveTime(selected.day, b)} />
        </div>
        <p role="status" className={`text-[12.5px] ${failed ? "text-terracotta-deep" : "text-ink-mid"}`}>
          {failed ? "No se ha podido guardar. Prueba otra vez." : saved ? "Guardado. Se nota en los menús que se hagan desde ahora." : ""}
        </p>
      </div>
    ) : null
  const panelEyebrow = selected ? `Todos los ${DAY_PLURAL[selected.day]}` : ""
  const panelTitle = selected ? boardPanelTitle(selected) : ""

  return (
    <SubPage
      eyebrow="Perfil · Vuestra casa"
      title={
        <>
          Tu semana <Accent>tipo</Accent>
        </>
      }
      intro="El menú de cada semana sale de aquí. Toca un día para cambiar el tiempo que tenéis para cocinar, o una comida para cambiar cuántos sois y qué toca."
    >
      {isLoading && <SubNotice>Cargando…</SubNotice>}
      {isError && <SubNotice dashed>No he podido leer tu semana tipo. Prueba a recargar.</SubNotice>}
      {days && (
        <div className={desktop && selected ? "grid grid-cols-[minmax(0,1fr)_360px] items-start gap-6" : ""}>
          <section aria-label="La semana" className="min-w-0">
            <WeekTypeBoard
              days={days}
              meals={meals}
              times={times}
              householdDiners={householdDiners}
              selected={selected}
              highlightDay={highlightDay}
              onSelect={(s) => {
                save.reset()
                saveTime.reset()
                setSelected(s)
              }}
            />
            {hidden.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {hidden.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setExtraMeals((x) => [...x, m])}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-dashed border-border bg-transparent px-4 text-[14px] font-medium text-ink hover:bg-cream-deep"
                  >
                    <Plus size={16} aria-hidden="true" /> {MEAL_NAMES[m][0].toUpperCase() + MEAL_NAMES[m].slice(1)}
                  </button>
                ))}
              </div>
            )}
            <p className="mt-4 max-w-[640px] text-[13px] leading-relaxed text-ink-muted">
              Lo que dice <em>Cualquier receta</em> lo rellena Mimo con lo que encaje con vuestras alergias, el tiempo de cada día y vuestros aparatos.
              Los cambios no tocan las semanas ya hechas: se notan en las siguientes.
            </p>
          </section>

          {desktop && selected && (
            <aside className={`${SUB_CARD} sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto p-5`} aria-label={`${panelEyebrow}: ${panelTitle}`}>
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <div className={SUB_EYEBROW}>{panelEyebrow}</div>
                  <h2 className="mt-1 font-serif-text text-[26px] font-[650] leading-tight text-ink">{panelTitle}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Cerrar"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border text-ink-mid hover:text-ink"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              {panel}
            </aside>
          )}
        </div>
      )}
      {!desktop && (
        <MenuSheet open={!!selected} onClose={() => setSelected(null)} eyebrow={panelEyebrow} title={panelTitle}>
          {panel}
        </MenuSheet>
      )}
    </SubPage>
  )
}
