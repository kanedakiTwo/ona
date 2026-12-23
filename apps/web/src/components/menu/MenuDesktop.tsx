"use client"

/**
 * /menu at md+ ("D · Luz y foto", desktop; an iPad too since PRO-1508):
 *   0. "La semana" on top (PRO-1508, Miguel 2026-12-17: on his mother's iPad
 *      the week sat under the day, off the screen): the 7 days without
 *      scrolling, under 1024 px with smaller tiles. Described in 2 below;
 *   1. under it, the hero row (1.75fr / 1fr): the selected day's featured meal as a 420 px
 *      photo card with the caption card inside; on the right the day's other
 *      meals (the first as a photo card), the meals it lacks («El viernes no
 *      hay comida») and "Añadir comida" / "Saltar día". Every dish of a meal
 *      shows: the main one big, the others as lines (2026-11-10). The
 *      following day's preview that sat at the bottom is gone (2026-11-10,
 *      Miguel: it pushed «La semana» down and left a gap on the left);
 *   2. "La semana" (opción C, Miguel 2026-10-27): a row of day labels and
 *      one row per meal the week uses (`weekMealRows`: «COMIDA», «CENA» and,
 *      when the week has them, desayuno and merienda, in the order of the
 *      day), labelled on the left, with a cell per day: the dish's 104 px
 *      photo and its name in Fraunces, every meal the same size (until then
 *      only the featured meal had a photo and the dinner was a text line).
 *      A meal with more dishes lists the others under the name, and the row
 *      grows for every day, so the next meal's row stays on one line.
 *      A meal the day doesn't have is a dashed «no hay» cell that opens what
 *      to put there («Comida · viernes — Sin plato todavía»), without moving
 *      the page (2026-11-10); a skipped day shows «Sin cocinar» + «Reactivar»
 *      once, in its first row. The selected day is tinted down its whole
 *      column. Clicking a dish or a day label shows that day below (scrolling
 *      down to it when it is off screen); the recipe opens from there.
 *
 * Drag and drop spans both (one DndContext): every dish, empty slot and
 * «no hay» cell — in the week and the hero row — is
 * a drop target, and every dish a drag source. Dropping swaps the two slots,
 * or moves the dish to a meal the day lacks (the source slot goes away), via
 * POST /menu/:id/move-slot (same contract as Vista semana). The week also
 * drags with the keyboard (Space); the hero row, with the mouse.
 */
import { useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { useReducedMotion } from "motion/react"
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import { Lock, Plus, RotateCcw } from "lucide-react"
import { weekTypeChipOf, type DayMenu, type MealSlot } from "@ona/shared"
import { mealLabel } from "@/lib/labels"
import {
  absentMeals,
  DAY_MEAL_ORDER,
  FEATURED_MEAL_ORDER,
  dishName,
  firstRecipeDish,
  mealEyebrow,
  orderedSlots,
  slotDishParts,
  slotTimeLabel,
  splitDay,
  weekColumnLabel,
  weekdayName,
  weekMealRows,
  type DaySlot,
  type MealKey,
} from "@/lib/menuDay"
import { RecipeCover } from "./RecipeCover"
import {
  AbsentMealCard,
  AbsentMealSheets,
  DayFooter,
  EmptyMealCard,
  ExtraDishLines,
  MealHero,
  SkippedDay,
  SlotChips,
  type AbsentMeals,
  type SlotPropsFn,
} from "./DayMeals"
import type { NoDishSheet } from "./NoDishSheets"
import { WeekTypeDayLine } from "./WeekTypeDayLine"
import { MealOptionsButton, MealOptionsSheets, slotRecipeHref, useMealOptions } from "./MealOptions"
import { trackSheetAction } from "@/lib/usageEvents"

interface Props {
  header: ReactNode
  weekStart: string
  days: DayMenu[]
  todayIndex: number
  selectedDay: number
  skippedDays: number[]
  readOnly: boolean
  isAddingMeal: boolean
  slotPropsFor: (day: number) => SlotPropsFn
  onSelectDay: (day: number) => void
  onMoveSlot: (p: { fromDay: number; fromMeal: MealKey; toDay: number; toMeal: MealKey }) => void
  onUnskipDay: (day: number) => void
  onSkipDay: (day: number) => void
  /** A meal the day lacks, with that recipe («Elegir receta» in «Sin plato todavía»). */
  onAddMeal: (day: number, meal: MealKey, recipeId: string) => void
  /** «Que elija Mimoia» for a meal the day lacks (PRO-1177), of the chip's type if one is on. Rejects when nothing fits. */
  onAddMealAuto: (day: number, meal: MealKey, dishType: string | null) => Promise<unknown>
  /** A missing meal as a note («Escribir un plato», «Usar "<lo escrito>" como plato»). */
  onAddNote: (day: number, meal: MealKey, text: string) => void
  /** «Ya lo tengo en casa» → «Nevera» / «Congelador». */
  onAddFreezer: (day: number, meal: MealKey, recipeId: string, variant: "freezer" | "fridge") => void
  /** «¿Todos los viernes? Ponlo en tu semana tipo» in «Sin plato todavía». */
  weekTypeLink?: boolean
  /** Rendered under the week (vetoes panel, pantry card). */
  footer?: ReactNode
  /** PRO-1046: «Cocinas hoy» of the selected day, above its meals. */
  dayTop?: ReactNode
}

interface DragData {
  day: number
  meal: MealKey
  name: string
  imageUrl: string | null
}

/** Where a slot is drawn: the same slot can be in the week and in the hero row at once. */
type DndScope = "week" | "hero"

/**
 * When the last drag ended. A drag dropped back where it started ends in a
 * click on the dish, which would open its recipe or change the day.
 */
let lastDragEnd = 0
const swallowClickAfterDrag = (e: React.MouseEvent) => {
  if (Date.now() - lastDragEnd < 300) {
    e.preventDefault()
    e.stopPropagation()
  }
}

export function MenuDesktop(p: Props) {
  const reduce = useReducedMotion()
  const rootRef = useRef<HTMLDivElement>(null)
  const heroRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<DragData | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor),
  )
  const day = p.days[p.selectedDay]
  const isSkipped = p.skippedDays.includes(p.selectedDay)
  const { featured, rest } = splitDay(day)
  const slotProps = p.slotPropsFor(p.selectedDay)
  const missing = DAY_MEAL_ORDER.filter((m) => !day || day[m] == null)
  const absent = absentMeals(p.days, p.selectedDay, p.skippedDays)

  function onDragStart(e: DragStartEvent) {
    setDragging((e.active.data.current as DragData | undefined) ?? null)
    window.dispatchEvent(new Event("ona:dnd-start"))
  }
  function endDrag() {
    setDragging(null)
    lastDragEnd = Date.now()
    window.dispatchEvent(new Event("ona:dnd-end"))
  }
  function onDragEnd(e: DragEndEvent) {
    endDrag()
    const from = e.active.data.current as DragData | undefined
    const to = e.over?.data.current as { day: number; meal: MealKey } | undefined
    if (!from || !to) return
    if (from.day === to.day && from.meal === to.meal) return
    p.onMoveSlot({ fromDay: from.day, fromMeal: from.meal, toDay: to.day, toMeal: to.meal })
  }

  /** «La semana» → that day in the hero row, scrolling to it when its top is off screen (or nearly). */
  function showDay(d: number) {
    p.onSelectDay(d)
    const top = heroRef.current?.getBoundingClientRect().top ?? 0
    if (top < 0 || top > window.innerHeight - 160) {
      heroRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" })
    }
  }

  // The other main meal (lunch / dinner) takes the photo card; breakfast and
  // snack go in the small rows under it — unless there's no main meal with a
  // dish left, then the first of them gets the photo (Miguel, 2026-10-20).
  const bigMeal = FEATURED_MEAL_ORDER.find((m) => rest.some((r) => r.meal === m && (r.slot.dishes ?? []).length > 0))

  /** The day's other meals and the ones it lacks: main meals first, then the rest in the order of the day. */
  const sideMeals = (cards: (s: DaySlot) => ReactNode) =>
    FEATURED_MEAL_ORDER.map((m) => {
      const s = rest.find((r) => r.meal === m)
      if (s) return cards(s)
      if (!absent.includes(m)) return null
      return (
        <SlotDrop key={m} scope="hero" d={p.selectedDay} meal={m} className="rounded-2xl">
          <AbsentMealCard meal={m} {...absentFor(p, p.selectedDay)} readOnly={p.readOnly} compact />
        </SlotDrop>
      )
    })

  return (
    <div ref={rootRef} className="mx-auto flex max-w-[var(--page-max)] scroll-mt-4 flex-col gap-6 px-6 pt-6 pb-10 lg:gap-7 lg:px-12 lg:pt-8">
      {p.header}

      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={endDrag}
      >
        <WeekColumns {...p} onSelectDay={showDay} />

        {/* Hero row */}
        <div ref={heroRef} className="scroll-mt-4">
          {p.dayTop && <div className="mb-4">{p.dayTop}</div>}
          {!isSkipped && <WeekTypeDayLine weekStart={p.weekStart} day={p.selectedDay} className="-mt-3 mb-2" />}
          {isSkipped ? (
            <SkippedDay readOnly={p.readOnly} onUnskip={() => p.onUnskipDay(p.selectedDay)} />
          ) : (
            <div className="grid grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-6">
              <div data-first-steps="dish">
                {featured ? (
                  <HeroSlot scope="hero" d={p.selectedDay} meal={featured.meal} slot={featured.slot} className="rounded-[24px]">
                    <MealHero {...slotProps(featured.meal, featured.slot)} readOnly={p.readOnly} layout="card" isToday={p.selectedDay === p.todayIndex} />
                  </HeroSlot>
                ) : (
                  <div className="flex h-[420px] flex-col justify-center gap-3 rounded-[24px] border border-dashed border-border bg-paper/60 px-8">
                    <p className="font-serif-text text-[26px] italic text-ink-mid">Este día aún no tiene platos.</p>
                    <div className="flex max-w-[420px] flex-col gap-2">
                      {sideMeals(({ meal, slot }) => (
                        <HeroSlot key={meal} scope="hero" d={p.selectedDay} meal={meal} slot={slot} className="rounded-2xl">
                          <EmptyMealCard {...slotProps(meal, slot)} readOnly={p.readOnly} compact />
                        </HeroSlot>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-4">
                {featured &&
                  sideMeals(({ meal, slot }) => (
                    <SideMeal
                      key={meal}
                      d={p.selectedDay}
                      meal={meal}
                      slot={slot}
                      big={meal === bigMeal}
                      slotProps={slotProps}
                      readOnly={p.readOnly}
                    />
                  ))}

                {/* With the day's meals: they're the selected day's. */}
                {!p.readOnly && (
                  <div className="-mx-4">
                    <DayFooter
                      missing={missing}
                      canSkip={orderedSlots(day).length > 0}
                      absent={absentFor(p, p.selectedDay)}
                      onSkip={() => p.onSkipDay(p.selectedDay)}
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <DragOverlay>
          {dragging ? (
            <div className="pointer-events-none flex w-[220px] items-center gap-3 rounded-2xl border border-border bg-paper p-2 shadow-[0_12px_28px_-10px_rgba(26,22,18,0.35)]">
              <RecipeCover src={dragging.imageUrl} name={dragging.name} meal={dragging.meal} className="h-12 w-12 shrink-0 rounded-xl" />
              <span className="font-serif-text text-[15px] font-[650] leading-tight text-ink">{dragging.name}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {p.footer}
    </div>
  )
}

/* ─────────────────────────── Drag and drop ─────────────────────────── */

/**
 * A slot's DnD wiring: droppable always, draggable when it holds a dish — a
 * recipe or a written one («Cenamos fuera»; until 2026-10-20 only recipes
 * moved, and pulling a note selected the page instead).
 */
function useSlotDnd(scope: DndScope, d: number, meal: MealKey, slot: MealSlot) {
  const first = firstRecipeDish(slot)
  const dishes = slot.dishes ?? []
  const movable = dishes.length > 0
  const name =
    first?.recipeName ?? (dishes.map((x) => (x.kind === "note" ? x.text : "")).filter(Boolean).join(", ") || mealLabel(meal))
  const drop = useDroppable({ id: `${scope}-slot-${d}-${meal}`, data: { day: d, meal } })
  const drag = useDraggable({
    id: `${scope}-dish-${d}-${meal}`,
    disabled: !movable,
    data: movable ? ({ day: d, meal, name, imageUrl: first?.imageUrl ?? null } satisfies DragData) : undefined,
  })
  return { first, movable, drop, drag }
}

/** A meal the day lacks: dropping a dish here moves it to that meal. */
function SlotDrop({
  scope,
  d,
  meal,
  className = "",
  children,
}: {
  scope: DndScope
  d: number
  meal: MealKey
  className?: string
  children: ReactNode
}) {
  const drop = useDroppable({ id: `${scope}-slot-${d}-${meal}`, data: { day: d, meal } })
  return (
    <div
      ref={drop.setNodeRef}
      data-dnd-slot={`${d}-${meal}`}
      className={`${drop.isOver ? "bg-paper ring-2 ring-ink/50" : ""} ${className}`}
    >
      {children}
    </div>
  )
}

/**
 * A slot of the hero row. It drags with the mouse
 * only (keyboard drag lives in «La semana», whose tiles are focusable), and
 * only from its own DOM: React events bubble out of the meal sheet's portal,
 * and dragging inside the recipe picker must not move the dish.
 */
function HeroSlot({
  scope,
  d,
  meal,
  slot,
  className = "",
  size,
  children,
}: {
  scope: DndScope
  d: number
  meal: MealKey
  slot: MealSlot
  className?: string
  /** Side meals: `big` = the photo card, `small` = a row (data attribute, for tests). */
  size?: "big" | "small"
  children: ReactNode
}) {
  const { movable, drop, drag } = useSlotDnd(scope, d, meal, slot)
  const onPointerDown = drag.listeners?.onPointerDown as ((e: React.PointerEvent) => void) | undefined
  return (
    <div
      ref={(el) => {
        drop.setNodeRef(el)
        drag.setNodeRef(el)
      }}
      data-dnd-slot={`${d}-${meal}`}
      data-size={size}
      onPointerDown={
        movable && onPointerDown
          ? (e) => {
              if (e.currentTarget.contains(e.target as Node)) onPointerDown(e)
            }
          : undefined
      }
      onClickCapture={swallowClickAfterDrag}
      className={`relative transition-opacity ${drag.isDragging ? "opacity-30" : ""} ${
        drop.isOver ? "ring-2 ring-ink/50 ring-offset-4 ring-offset-cream" : ""
      } ${className}`}
    >
      {children}
    </div>
  )
}

/* ── Right column of the hero row: the day's other meals. */
function SideMeal({
  d,
  meal,
  slot,
  big,
  slotProps,
  readOnly,
}: {
  d: number
  meal: MealKey
  slot: MealSlot
  big: boolean
  slotProps: SlotPropsFn
  readOnly: boolean
}) {
  const ctl = useMealOptions()
  const props = slotProps(meal, slot)
  const first = firstRecipeDish(slot)
  if ((slot.dishes ?? []).length === 0) {
    return (
      <HeroSlot scope="hero" d={d} meal={meal} slot={slot} className="rounded-2xl">
        <EmptyMealCard {...props} readOnly={readOnly} compact />
      </HeroSlot>
    )
  }
  const { main } = slotDishParts(slot)
  const title = main ? dishName(main) : ""
  const eyebrow = mealEyebrow(mealLabel(meal), slotTimeLabel(slot))
  const content = (
    <>
      <RecipeCover
        src={first?.imageUrl}
        name={title}
        meal={meal}
        className={big ? "h-[222px] w-full rounded-[20px]" : "h-[64px] w-[76px] shrink-0 rounded-xl"}
      />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
          {props.ctx.isLocked && <Lock size={11} strokeWidth={2.2} role="img" aria-label="Se queda si rehaces la semana" />}
          {eyebrow}
        </span>
        <span className={`font-serif-text font-[650] leading-[1.1] text-ink ${big ? "text-[26px]" : "text-[18px]"}`}>
          {title}
        </span>
        {/* «Del congelador · no suma a la compra», «Solo hoy: 4»… as on mobile (PRO-1177); the lock is in the eyebrow. */}
        <SlotChips ctx={{ ...props.ctx, isLocked: false }} first={first} />
      </span>
    </>
  )
  return (
    <HeroSlot scope="hero" d={d} meal={meal} slot={slot} className={big ? "rounded-[20px]" : "rounded-xl"} size={big ? "big" : "small"}>
      {first ? (
        <Link
          href={slotRecipeHref(first.recipeId, props.ctx)}
          className={`flex text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink ${
            big ? "flex-col gap-2.5" : "items-center gap-3.5 pr-12"
          }`}
        >
          {content}
        </Link>
      ) : (
        <div className={`flex ${big ? "flex-col gap-2.5" : "items-center gap-3.5 pr-12"}`}>{content}</div>
      )}
      <ExtraDishLines
        ctx={props.ctx}
        handlers={props.handlers}
        readOnly={readOnly}
        size={big ? "md" : "sm"}
        className={big ? "mt-1.5" : "ml-[90px] mt-1"}
      />
      {!readOnly && (
        <>
          <MealOptionsButton
            ctl={ctl}
            label={`Más opciones de ${mealLabel(meal).toLowerCase()}`}
            className={big ? "absolute right-3 top-3 bg-paper/95 shadow-sm" : "absolute right-0 top-1/2 -translate-y-1/2 text-ink-mid"}
          />
          <MealOptionsSheets ctl={ctl} {...props} />
        </>
      )}
    </HeroSlot>
  )
}

/* ─────────────────────────── La semana ─────────────────────────── */

/** Height of every photo, «no hay» and empty cell of «La semana»: lunch and dinner the same size. */
/** The week's tiles: smaller on an iPad (md), so the 7 days fit on its first screen (PRO-1508). */
const CELL_H = "h-[72px] lg:h-[104px]"

/**
 * One row per meal the week uses (`weekMealRows`) and one column per day
 * (opción C, Miguel 2026-10-27; until then each day showed only its featured
 * meal's photo and the dinner was a line of text). Each day is a DOM column
 * (`data-day-column`) laid on the shared rows with `grid-rows-subgrid`, so the
 * selected day's tint runs down the whole column and the rows line up across
 * days whatever the length of the names.
 */
function WeekColumns(p: Props) {
  const meals = weekMealRows(p.days, p.skippedDays)
  return (
    // «Primeros pasos» lights the whole week up at md+ (PRO-1508); the phone, the dish.
    <section aria-labelledby="la-semana" className="flex flex-col gap-2.5 lg:gap-3.5" data-first-steps="week">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="la-semana" className="font-serif-text text-[22px] font-medium italic text-ink lg:text-[26px]">
          La semana
        </h2>
        {!p.readOnly && <span className="text-right text-[12px] text-ink-muted lg:text-[13px]">Arrastra un plato para cambiarlo de día o de comida</span>}
      </div>
      <div
        className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))] gap-x-1.5 lg:grid-cols-[64px_repeat(7,minmax(0,1fr))] lg:gap-x-2.5"
        style={{ gridTemplateRows: `repeat(${meals.length + 1}, auto)` }}
        data-testid="week-columns"
      >
        {/* The meal of each row; every cell's label already names it, so screen readers skip these. */}
        <div className="row-span-full grid grid-rows-subgrid" aria-hidden="true">
          <span />
          {meals.map((m) => (
            <span
              key={m}
              data-meal-row={m}
              className="pt-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-muted lg:text-[11px] lg:tracking-[0.14em]"
            >
              {mealLabel(m)}
            </span>
          ))}
        </div>
        {p.days.map((day, d) => (
          <DayColumn key={d} d={d} day={day} meals={meals} {...p} />
        ))}
      </div>
    </section>
  )
}

function DayColumn({ d, day, meals, ...p }: Props & { d: number; day: DayMenu; meals: MealKey[] }) {
  const isToday = d === p.todayIndex
  const isSelected = d === p.selectedDay
  const skipped = p.skippedDays.includes(d)
  const slotProps = p.slotPropsFor(d)
  const dayName = weekdayName(d)
  const show = () => p.onSelectDay(d)

  return (
    <div
      className={`row-span-full grid min-w-0 grid-rows-subgrid rounded-2xl px-1 transition-colors lg:px-2 ${
        isSelected ? "bg-cream-deep" : "hover:bg-cream-deep/50"
      }`}
      data-day-column={d}
    >
      <div className="pt-2 pb-2 lg:pt-2.5 lg:pb-3">
        <button
          type="button"
          onClick={show}
          aria-pressed={isSelected}
          className={`min-h-[32px] cursor-pointer rounded-full text-left text-[13px] font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-ink ${
            isToday ? "text-terracotta-deep" : "text-ink-muted"
          }`}
        >
          {weekColumnLabel(p.weekStart, d, p.todayIndex)}
        </button>
      </div>

      {meals.map((m, i) => {
        const slot = day?.[m]
        let cell: ReactNode
        if (skipped) {
          // Once per column, in the first row; the other cells stay quiet.
          cell =
            i === 0 ? (
              <div className={`flex ${CELL_H} flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-border text-center`}>
                <span className="text-[13px] italic text-ink-soft">Sin cocinar</span>
                {!p.readOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      trackSheetAction("dia", "reactivar_dia")
                      p.onUnskipDay(d)
                    }}
                    aria-label={`Volver a cocinar el ${dayName}`}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-border bg-paper px-3 text-[12px] text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-ink"
                  >
                    <RotateCcw size={12} /> Volver a cocinar
                  </button>
                )}
              </div>
            ) : null
        } else if (slot) {
          cell = <SlotTile d={d} s={{ meal: m, slot }} slotProps={slotProps} readOnly={p.readOnly} onShow={show} />
        } else {
          cell = <AbsentCell d={d} meal={m} {...p} />
        }
        return (
          <div key={m} data-week-cell={`${d}-${m}`} className={`min-w-0 ${i === meals.length - 1 ? "pb-2 lg:pb-3" : "pb-2.5 lg:pb-3.5"}`}>
            {cell}
          </div>
        )
      })}
    </div>
  )
}

/** What «Sin plato todavía» does for a meal day `d` lacks (the card, the «no hay» cell, «Añadir comida»). */
function absentFor(p: Props, d: number): Omit<AbsentMeals, "meals"> {
  return {
    day: d,
    dayName: weekdayName(d),
    isAdding: p.isAddingMeal,
    weekTypeLink: p.weekTypeLink,
    onAdd: (meal, recipeId) => p.onAddMeal(d, meal, recipeId),
    onAddAuto: (meal, dishType) => p.onAddMealAuto(d, meal, dishType),
    onAddNote: (meal, text) => p.onAddNote(d, meal, text),
    onAddFreezer: (meal, recipeId, variant) => p.onAddFreezer(d, meal, recipeId, variant),
  }
}

/**
 * A meal the day doesn't have: a drop zone and, clicked, the same sheet as
 * the «El viernes no hay comida» card («Comida · viernes — Sin plato
 * todavía», PRO-1177), without changing the day or the scroll (Miguel,
 * 2026-11-10; until then it showed the day and scrolled up to the hero).
 */
function AbsentCell({ d, meal, ...p }: Props & { d: number; meal: MealKey }) {
  const [open, setOpen] = useState<NoDishSheet>(null)
  const dayName = weekdayName(d)
  const label = mealLabel(meal)
  const cls = `flex ${CELL_H} w-full items-center justify-center rounded-[12px] border border-dashed border-border text-[13px] italic text-ink-muted`
  return (
    <>
      <SlotDrop scope="week" d={d} meal={meal} className="rounded-[12px]">
        {p.readOnly ? (
          <div data-absent-meal={meal} className={cls}>
            no hay
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen("actions")}
            disabled={p.isAddingMeal}
            data-absent-meal={meal}
            aria-haspopup="dialog"
            aria-label={`${label}: no hay. Añadir ${label.toLowerCase()} al ${dayName}`}
            className={`${cls} cursor-pointer hover:border-ink hover:text-ink focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50`}
          >
            no hay
          </button>
        )}
      </SlotDrop>
      {!p.readOnly && (
        <AbsentMealSheets open={open} setOpen={setOpen} meal={meal} {...absentFor(p, d)} />
      )}
    </>
  )
}

/** Keep Enter/Space on inner links & buttons from starting a keyboard drag. */
const stopKeys = { onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation() }

interface SlotCellProps {
  d: number
  s: DaySlot
  slotProps: SlotPropsFn
  readOnly: boolean
  /** Show this day in the hero row (the recipe opens from there). */
  onShow: () => void
}

/**
 * A cell of «La semana» with a slot: the main dish's photo and its name (a
 * written dish, «Cenamos fuera», in italics over the meal's bone cover) and,
 * under it, the meal's other dishes as short lines (2026-11-10: «Romanescu»
 * next to the conejo didn't show); or, empty, «Añadir» (opens AddDishSheet).
 * Every photo the same size; a cell with more dishes makes its row taller for
 * every day (subgrid), so the next meal's row stays on one line.
 */
function SlotTile({ d, s, slotProps, readOnly, onShow }: SlotCellProps) {
  const ctl = useMealOptions()
  const props = slotProps(s.meal, s.slot)
  const { first, movable, drop, drag } = useSlotDnd("week", d, s.meal, s.slot)
  const empty = (s.slot.dishes ?? []).length === 0
  const { main, others } = slotDishParts(s.slot)
  const title = main ? dishName(main) : ""
  const allNames = [title, ...others.map((o) => dishName(o.dish))].join(", ")
  const meal = mealLabel(s.meal)
  const dayName = weekdayName(d)
  const weekType = weekTypeChipOf(s.slot.dishes)

  // The sheets render as a sibling of the drag wrapper, never inside it:
  // React events bubble out of portals, so a keystroke in the recipe
  // picker would otherwise reach the wrapper's dnd-kit listeners.
  return (
    <>
    <div
      ref={(el) => {
        drop.setNodeRef(el)
        drag.setNodeRef(el)
      }}
      {...drag.listeners}
      onClickCapture={swallowClickAfterDrag}
      {...(movable ? { tabIndex: 0, "aria-roledescription": "plato arrastrable", "aria-describedby": drag.attributes["aria-describedby"] } : {})}
      aria-label={movable ? `${meal}: ${allNames}. Pulsa espacio para moverlo a otro día` : undefined}
      className={`group relative rounded-[14px] outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ink ${
        drag.isDragging ? "opacity-30" : ""
      } ${drop.isOver ? "ring-2 ring-ink/50 ring-offset-2 ring-offset-cream" : ""}`}
    >
      {empty ? (
        <button
          type="button"
          disabled={readOnly}
          onClick={() => ctl.setOpen("actions")}
          {...stopKeys}
          aria-label={`${meal} del ${dayName}: ${readOnly ? "sin plato" : "añadir un plato"}`}
          className={`flex ${CELL_H} w-full flex-col items-center justify-center gap-1 rounded-[12px] border border-dashed border-border bg-paper/60 text-[13px] text-ink-mid hover:border-ink focus-visible:outline-2 focus-visible:outline-ink disabled:cursor-default`}
        >
          {!readOnly && <Plus size={16} />}
          <span>{readOnly ? "Sin plato" : "Añadir"}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={onShow}
          {...stopKeys}
          aria-label={`${meal}: ${allNames}. Ver el ${dayName}`}
          className="flex w-full cursor-pointer flex-col gap-1.5 text-left text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <RecipeCover src={first?.imageUrl} name={title} meal={s.meal} className={`${CELL_H} w-full rounded-[12px]`} />
          <span className={`font-serif-text text-[13px] font-[650] leading-[1.2] [text-wrap:pretty] [overflow-wrap:anywhere] lg:text-[14px] ${first ? "" : "italic"}`}>
            {title}
          </span>
          {/* PRO-1186: the week type's chip, short (the hero row has the whole line). */}
          {weekType && (
            <span data-testid="week-cell-week-type" className={`text-[11px] leading-tight ${weekType.missing ? "font-medium text-terracotta-deep" : "text-ink-muted"}`}>
              {weekType.missing ? "Sin receta de ese tipo" : weekType.label}
            </span>
          )}
          {others.length > 0 && (
            <span data-testid="week-cell-extra" className="flex flex-col gap-0.5 border-t border-dashed border-border pt-1">
              {others.map(({ dish, position }) => (
                <span
                  key={`${position}-${dishName(dish)}`}
                  data-extra-dish={dishName(dish)}
                  className={`font-serif-text text-[13px] leading-[1.2] text-ink-mid [text-wrap:pretty] ${dish.kind === "note" ? "italic" : "font-[600]"}`}
                >
                  + {dishName(dish)}
                </span>
              ))}
            </span>
          )}
        </button>
      )}
      {props.ctx.isLocked && (
        <span title="Se queda si rehaces la semana" className="absolute left-1.5 top-1.5 inline-flex items-center rounded-full bg-paper/95 p-1 text-ink">
          <Lock size={10} strokeWidth={2.2} role="img" aria-label="Se queda si rehaces la semana" />
        </span>
      )}
      {!readOnly && (
        <span
          {...stopKeys}
          className="absolute right-0.5 top-0.5 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-within:opacity-100"
        >
          <MealOptionsButton
            ctl={ctl}
            label={`Más opciones de ${meal.toLowerCase()} del ${dayName}`}
            className="scale-[0.82] bg-paper/95 shadow-sm"
          />
        </span>
      )}
    </div>
    {!readOnly && <MealOptionsSheets ctl={ctl} {...props} />}
    </>
  )
}
