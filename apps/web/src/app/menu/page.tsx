"use client"

/**
 * /menu — "D · Luz y foto" (2026-10-08): the order of a light editorial
 * layout with the photos as protagonists.
 *
 * Mobile (Vista día): compact header (week eyebrow + "Hoy, jueves" + one
 * "···" for the week), day strip, the day's featured meal as a full-bleed
 * photo with "Empezar a cocinar", the other meals as rows. Every per-meal
 * action sits behind its own "···" (MealOptions); every week action behind
 * the header "···" (WeekActionsSheet). «Día | Semana» under the header
 * (PRO-1031) switches to Vista semana (mobile): the draggable WeekGridView,
 * whose rows open the same meal sheet with the same `slotPropsFor`
 * (PRO-1178). Moving a meal (drag or «Mover a otro día…») goes through
 * `requestMove`: the week's check, the allergy's tap, «Deshacer». Desktop (lg+) renders MenuDesktop: hero row +
 * "La semana" columns with drag & drop.
 */
import { NoHealthDataNotice } from "@/components/menu/NoHealthDataNotice"
import { FirstStepsGuide } from "@/components/menu/FirstStepsGuide"
import { MonthMenuCard } from "@/components/recipes/MonthMenuCard"
import { PriceSurveySheet } from "@/components/menu/PriceSurveySheet"
import { WhatsAppNudgeCard } from "@/components/menu/WhatsAppNudgeCard"
import { SeanEllisCard } from "@/components/menu/SeanEllisCard"
import { AutoplanCard } from "@/components/menu/AutoplanCard"
import { PendingSignUpCard } from "@/components/menu/PendingSignUpCard"
import { AccountAccessNotice } from "@/components/billing/AccountAccessNotice"
import { TasteIntroScreen } from "@/components/taste/TasteOffers"
import { RepertoireMenuCard, useRepertoireOffer } from "@/components/taste/RepertoireOffer"
import { AfinaNoticeCard } from "@/components/taste/AfinaNoticeCard"
import { useTasteStatus } from "@/hooks/useTaste"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { CalendarRange, ChevronLeft, ChevronRight, MoreHorizontal, Share2 } from "lucide-react"
import type { DayMenu, MealSlot } from "@ona/shared"
import { addDaysIso, batchCookingOn, menuShareText, moveClosedReason, MOVE_CLOSED_TEXT, weekdayNameOfIso, weekTypeOptionLabel } from "@ona/shared"
import { useAuth } from "@/lib/auth"
import { menuDiners } from "@/lib/menuDiners"
import { mealWhen, weekTypeSavedLine, type WeekTypeApplied } from "@/lib/mealSheet"
import { mealLabel } from "@/lib/labels"
import { blankWeekCopy, openWeekAction, WEEK_TYPE_HREF } from "@/lib/blankWeek"
import { clearWeekAdjustPending, markWeekAdjustPending, weekAdjustPending } from "@/lib/weekAdjustPending"
import { useWeekType } from "@/hooks/useWeekType"
import {
  useMenu,
  useGenerateMenu,
  useAdjustWeek,
  useSaveMealToWeekType,
  useRegenerateMeal,
  useLockMeal,
  useAddMealSlot,
  useDeleteMealSlot,
  useMoveMealSlot,
  useUpdateSlotServings,
  useBanRecipe,
  useUnbanRecipe,
  useSkipDay,
  useUnskipDay,
  useAddDish,
  useRemoveDish,
  usePatchDish,
  useRegenerateDish,
  useAddRandomDish,
  useSetTaper,
  useReplaceWithNote,
} from "@/hooks/useMenu"
import { useQueryLoad } from "@/components/profile/SubLoadError"
import { useUser } from "@/hooks/useUser"
import { useOnboardingGate } from "@/hooks/useOnboardingGate"
import { haptic } from "@/lib/pwa/haptics"
import { DAY_PARAM, dayFromSearch, menuRecipeHref } from "@/lib/menuReturn"
import { recordMenuVisit } from "@/lib/pwa/installPrompt"
import { share } from "@/lib/pwa/share"
import { trackSheetAction, trackUsage } from "@/lib/usageEvents"
import { absentMeals, batchServings, dateOfDay, dayHeading, feedsLeftovers, missingMeals, orderedSlots, splitDay, taperSourceOf, weekHasDishes, weekRangeLabel, weekdayName, type MealKey } from "@/lib/menuDay"
import { WeekGridView } from "@/components/menu/WeekGridView"
import { WeekStrip } from "@/components/menu/WeekStrip"
import { BannedRecipesPanel } from "@/components/menu/BannedRecipesPanel"
import { MenuFitLine } from "@/components/menu/MenuFitLine"
import { WeekCookingLine } from "@/components/menu/WeekCookingLine"
import { WeekActionsSheet } from "@/components/menu/WeekActionsSheet"
import { ConfirmSheet } from "@/components/menu/MenuSheet"
import { MenuDesktop } from "@/components/menu/MenuDesktop"
import { ChangeFailedNotice, showMenuNotice } from "@/components/menu/ChangeFailedNotice"
import { WeekTypeSkeleton } from "@/components/menu/WeekTypeSkeleton"
import { WeekPlanQuestions } from "@/components/menu/WeekPlanQuestions"
import { WeekAdjustCard } from "@/components/menu/WeekAdjustCard"
import { mealsByDay } from "@/lib/weekPlanForm"
import { FRIDGE_HEALTH_QUESTION_CODE, type FridgeHealthAnswer, type FridgeHealthQuestion as FridgeQuestion, type WeekPlan } from "@ona/shared"
import { FridgeHealthQuestion } from "@/components/menu/FridgeHealthQuestion"
import { api, ApiError } from "@/lib/api"
import { MoveMealSheet, type SlotAt } from "@/components/menu/MoveMealSheet"
import { BatchCookCard, DayFooter, DayMeals, SkippedDay, type AbsentMeals, type SlotPropsFn } from "@/components/menu/DayMeals"
import { WeekTypeDayLine } from "@/components/menu/WeekTypeDayLine"
import { firstDishLine, nextDishAfterToday, TODAY_EMPTY_LEAD, type NextDish } from "@/lib/firstDish"
import type { SlotHandlers } from "@/components/menu/MealOptions"

/** Local-time Monday of `d` as `YYYY-MM-DD`. */
function mondayOf(d: Date): string {
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  const monday = new Date(d)
  monday.setDate(d.getDate() + diff)
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`
}

function getWeekStart(): string {
  return mondayOf(new Date())
}

/** Shift a YYYY-MM-DD by ±weeks (sign matters). Validates and normalises to Monday. */
function shiftWeek(weekStart: string, deltaWeeks: number): string {
  const [y, m, d] = weekStart.split("-").map(Number)
  const next = new Date(y, (m ?? 1) - 1, d ?? 1)
  next.setDate(next.getDate() + deltaWeeks * 7)
  return mondayOf(next)
}

/** YYYY-MM-DD passed validation? (form + parses to a real Monday) */
function isValidWeekStart(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split("-").map(Number)
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d && date.getDay() === 1
}

/** The day a week opens on: today on the current week, Monday otherwise. */
function defaultDayOf(weekStart: string): number {
  if (weeksFromNow(weekStart) !== 0) return 0
  const day = new Date().getDay()
  return day === 0 ? 6 : day - 1
}

/** Whole-week delta from current Monday to `weekStart`. Negative = past. */
function weeksFromNow(weekStart: string): number {
  const today = new Date(getWeekStart() + "T00:00:00")
  const target = new Date(weekStart + "T00:00:00")
  return Math.round((target.getTime() - today.getTime()) / (7 * 24 * 60 * 60 * 1000))
}

/** "Esta semana" / "Próxima semana" / "Semana pasada" / "En N semanas" / "Hace N semanas". */
function weekLabel(weekStart: string): string {
  const d = weeksFromNow(weekStart)
  if (d === 0) return "Esta semana"
  if (d === 1) return "Próxima semana"
  if (d === -1) return "Semana pasada"
  if (d > 1) return `En ${d} semanas`
  return `Hace ${-d} semanas`
}

/** lg+ (≥1024 px) — the desktop layout replaces the day/week views. */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(min-width: 1024px)")
      mq.addEventListener("change", cb)
      return () => mq.removeEventListener("change", cb)
    },
    () => window.matchMedia("(min-width: 1024px)").matches,
    () => false,
  )
}

function todayIndexIn(weekStart: string): number {
  const start = new Date(weekStart + "T00:00:00")
  const diff = Math.floor((Date.now() - start.getTime()) / (1000 * 60 * 60 * 24))
  return diff >= 0 && diff <= 6 ? diff : -1
}

export default function MenuPage() {
  const { user, isLoading: authLoading } = useAuth()
  const router = useRouter()
  // PRO-178: without the sign-up finished, /menu goes to /onboarding. The
  // week isn't loaded meanwhile, so no empty week is created on top.
  const onboardingGate = useOnboardingGate()
  const isDesktop = useIsDesktop()

  // Initial week from `?week=YYYY-MM-DD` (shareable / back-forward-able).
  // Avoids `useSearchParams`: it forces a Suspense boundary at build time
  // and broke a sibling route in commit 5c1af4c.
  const [weekStart, setWeekStartState] = useState<string>(() => {
    if (typeof window === "undefined") return getWeekStart()
    const raw = new URLSearchParams(window.location.search).get("week")
    return isValidWeekStart(raw) ? raw : getWeekStart()
  })

  const setWeekStart = useCallback((next: string) => {
    setWeekStartState(next)
    if (typeof window === "undefined") return
    const url = new URL(window.location.href)
    if (next === getWeekStart()) url.searchParams.delete("week")
    else url.searchParams.set("week", next)
    url.searchParams.delete(DAY_PARAM) // a new week opens on its own default day
    window.history.replaceState(null, "", url.toString())
  }, [])

  const delta = useMemo(() => weeksFromNow(weekStart), [weekStart])
  const isPastWeek = delta < 0
  const isCurrentWeek = delta === 0
  const todayIndex = useMemo(() => todayIndexIn(weekStart), [weekStart])

  const menuUserId = onboardingGate === "ok" ? user?.id : undefined
  const menuQuery = useMenu(menuUserId, weekStart)
  const { data: menu, isLoading: menuLoading, isError: menuFailed, isFetching: menuFetching } = menuQuery
  // PRO-1046: a Sunday batch cooks for next week's meals («Cocinas hoy»).
  const { data: nextMenu } = useMenu(menuUserId, shiftWeek(weekStart, 1))
  // A week that hasn't answered after 8 s (API_SLOW_MS) shows «Reintentar»
  // instead of «Cargando...» for good (the installed app on Windows sat on an
  // empty cream page after its first menu, 2026-10-21); retrying cancels the
  // hung request. The clock only runs while the request is really asked.
  const menuLoad = useQueryLoad([
    ["menu", menuUserId, weekStart],
    { ...menuQuery, isPending: menuQuery.isPending && Boolean(menuUserId) },
  ])
  const generateMenu = useGenerateMenu()
  // PRO-1180: the blank week says the semana tipo, or asks for it.
  const weekTypeQuery = useWeekType()
  const blankCopy = weekTypeQuery.isPending ? null : blankWeekCopy(weekTypeQuery.data)
  const regenerateMeal = useRegenerateMeal()
  const saveMealToWeekType = useSaveMealToWeekType()
  // PRO-1186: a real generation (not the empty scaffold of a new week, nor «Vaciar») shows the week type's skeleton.
  const generating = generateMenu.isPending && !generateMenu.variables?.empty && generateMenu.variables?.weekStart === weekStart
  const lockMeal = useLockMeal()
  const addMealSlot = useAddMealSlot()
  const deleteMealSlot = useDeleteMealSlot()
  const moveMealSlot = useMoveMealSlot()
  const updateSlotServings = useUpdateSlotServings()
  const banRecipe = useBanRecipe()
  const unbanRecipe = useUnbanRecipe()
  const skipDay = useSkipDay()
  const unskipDay = useUnskipDay()
  const addDish = useAddDish()
  const removeDish = useRemoveDish()
  const patchDish = usePatchDish()
  const regenerateDish = useRegenerateDish()
  const addRandomDish = useAddRandomDish()
  const setTaper = useSetTaper()
  const replaceWithNote = useReplaceWithNote()

  // Household diner count — the fallback when a slot has no override.
  const { data: profile } = useUser(user?.id)
  const tasteStatus = useTasteStatus()
  // D-1037: «Que tu menú se parezca a tu casa» takes the «Afina tu menú» slot while it shows.
  const repertoireOffer = useRepertoireOffer()
  const tasteIntro = !repertoireOffer.pending && !repertoireOffer.show ? <TasteIntroScreen /> : null
  const defaultDiners = menuDiners({
    adults: (profile?.adults as number | undefined) ?? user?.adults,
    kidsCount: (profile?.kidsCount as number | undefined) ?? user?.kidsCount,
  })

  // Initial day from `?day=0…6` (0 = lunes), written with replaceState like
  // `?week=`: «Volver» from a recipe lands on the week and the day you were
  // looking at (Miguel, 2026-11-05). Otherwise the week's default day.
  const [selectedDay, setSelectedDayState] = useState(() => {
    const fromUrl = typeof window === "undefined" ? null : dayFromSearch(window.location.search)
    return fromUrl ?? defaultDayOf(weekStart)
  })
  const setSelectedDay = useCallback((next: number) => {
    setSelectedDayState(next)
    if (typeof window === "undefined") return
    const url = new URL(window.location.href)
    url.searchParams.set(DAY_PARAM, String(next))
    window.history.replaceState(null, "", url.toString())
  }, [])

  // "Vista día" vs "Vista semana" (mobile only; desktop shows both at once).
  // Persisted in localStorage; lazy-init so the first render is right.
  const [viewMode, setViewModeState] = useState<"day" | "week">(() => {
    if (typeof window === "undefined") return "day"
    const stored = window.localStorage.getItem("ona.menu.view")
    return stored === "week" ? "week" : "day"
  })
  const setViewMode = useCallback((next: "day" | "week") => {
    setViewModeState(next)
    try {
      window.localStorage.setItem("ona.menu.view", next)
    } catch {
      /* private mode: preference just doesn't stick */
    }
  }, [])

  const [weekSheetOpen, setWeekSheetOpen] = useState(false)
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)

  // Changing week resets the day: today on the current week, Monday otherwise.
  // Not on mount: the day may come from `?day=` (back from a recipe).
  // A jump to a given day of another week (the next dish, «Hoy» empty) sets it first.
  const dayWeekRef = useRef(weekStart)
  const pendingDayRef = useRef<number | null>(null)
  useEffect(() => {
    if (dayWeekRef.current === weekStart) return
    dayWeekRef.current = weekStart
    setSelectedDayState(pendingDayRef.current ?? defaultDayOf(weekStart))
    pendingDayRef.current = null
  }, [weekStart])

  useEffect(() => {
    recordMenuVisit()
  }, [])

  const isLockedAt = useCallback(
    (day: number, meal: string) => Boolean((menu?.locked as Record<string, Record<string, boolean>> | undefined)?.[String(day)]?.[meal]),
    [menu],
  )

  /** "Pásalo": the week as text, with a link that brings another household. */
  async function handleShareWeek() {
    if (!menu) return
    haptic.light()
    const shared = await share({ title: "Mi menú de la semana", text: menuShareText(menu.days as never, window.location.origin) })
    if (shared.success) trackUsage("content_shared", { what: "semana" })
  }

  // PRO-225 · «Antes de planificar»: the blank week's optional answers (and, since
  // 2026-12-09, the same answers over a week made with the semana tipo: `WeekAdjustCard`).
  const [weekPlan, setWeekPlan] = useState<WeekPlan | undefined>(undefined)
  // The plan as it was sent: the fridge question answers that one, whatever the taps say by then.
  const sentPlan = useRef<WeekPlan | undefined>(undefined)
  function handleGenerate() {
    if (!user) return
    haptic.medium()
    // Only the blank week asks the questions; «Rehacer la semana… → Con mi semana tipo» sends none.
    const plan = !menu || blankWeek ? weekPlan : undefined
    sentPlan.current = plan
    generateMenu.mutate({ userId: user.id, weekStart, ...(plan ? { weekPlan: plan } : {}) })
  }
  // 2026-12-09 · «La semana tipo, aplicada»: the weeks this visit already tried to fill by
  // itself, and the card over a week it filled («¿Algo distinto esta semana?»).
  const [autoTried, setAutoTried] = useState<ReadonlySet<string>>(() => new Set())
  const [, setAdjustTick] = useState(0)
  const adjustWeek = useAdjustWeek()
  function closeAdjust(week: string = weekStart) {
    if (!user) return
    clearWeekAdjustPending(user.id, week)
    setAdjustTick((n) => n + 1)
  }
  function applyAdjust() {
    if (!user || !menu || !weekPlan) return
    haptic.medium()
    const week = weekStart
    if (weekPlan.fridgeText) {
      // The fridge weighs when the dishes are chosen: the week is redone, with everything answered.
      sentPlan.current = weekPlan
      generateMenu.mutate({ userId: user.id, weekStart: week, weekPlan }, { onSuccess: () => closeAdjust(week) })
      return
    }
    adjustWeek.mutate({ menuId: menu.id, weekPlan: { mealsOut: weekPlan.mealsOut, guests: weekPlan.guests } }, { onSuccess: () => closeAdjust(week) })
  }
  // PRO-377 · «Rehacer la semana con mis favoritas»: what the favourites
  // don't fill comes from the catalogue, and the page says how many.
  function handleGenerateFavorites() {
    if (!user) return
    haptic.medium()
    generateMenu.mutate({ userId: user.id, weekStart, onlyFavorites: true })
  }
  const favoritesShort =
    generateMenu.variables?.onlyFavorites && generateMenu.variables.weekStart === weekStart
      ? (generateMenu.data?.favoritesShort ?? 0)
      : 0
  const favoritesNotice = favoritesShort > 0 && (
    <p
      role="status"
      data-testid="favorites-short"
      className="mx-4 mt-3 rounded-[16px] border border-border bg-paper px-4 py-3 text-[14px] text-ink-mid lg:mx-0"
    >
      Tenías pocas favoritas: {favoritesShort === 1 ? "1 plato es nuevo" : `${favoritesShort} platos son nuevos`}.
    </p>
  )

  // PRO-295: the fridge text talks about an allergy → the API asks first.
  const genError = generateMenu.error
  const fridgeQuestion =
    genError instanceof ApiError && genError.code === FRIDGE_HEALTH_QUESTION_CODE
      ? ((genError.body?.question as FridgeQuestion | undefined) ?? null)
      : null
  // A changed fridge text is a new answer: drop the old question.
  useEffect(() => {
    if (generateMenu.error) generateMenu.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekPlan?.fridgeText])
  function answerFridge(answer: FridgeHealthAnswer) {
    const plan = sentPlan.current ?? weekPlan
    if (!user || !plan) return
    haptic.medium()
    const week = weekStart
    // Over a week already made, the answer closes its card too.
    generateMenu.mutate({ userId: user.id, weekStart: week, weekPlan: { ...plan, fridgeAnswer: answer } }, { onSuccess: () => closeAdjust(week) })
  }

  /**
   * A current/future week nobody filled (2026-12-09, `openWeekAction`): with a
   * semana tipo it is made with it right away («la semana tipo, aplicada»: no
   * blank week, no button); without one, the empty week with the template's
   * slots to fill, as before. Also self-heals legacy rows persisted as
   * `[{}, {}, …]`. Only a confirmed 404 (`menu === null`) or the empty row a
   * visit left (`neverFilled`) writes — a failed GET (`undefined`) never does
   * (menu-load-failure).
   */
  const openAction = openWeekAction({
    menu: menu ? { neverFilled: menu.neverFilled, hasDishes: weekHasDishes(menu.days as DayMenu[]) } : menu,
    isPastWeek,
    weekTypeLoading: weekTypeQuery.isPending,
    weekType: weekTypeQuery.data,
    tried: autoTried.has(weekStart),
  })
  useEffect(() => {
    if (!user || authLoading || menuLoading) return
    if (isPastWeek) return
    if (generateMenu.isPending) return
    if (menu === undefined) return
    if (openAction === "wait") return
    if (openAction === "fill") {
      const userId = user.id
      const week = weekStart
      setAutoTried((prev) => new Set(prev).add(week))
      // Marked now, not when it answers: leaving the page meanwhile must not lose the card
      // (it only shows over a week with dishes, so a failure shows nothing).
      markWeekAdjustPending(userId, week)
      generateMenu.mutate({ userId, weekStart: week, auto: true })
      return
    }
    if (openAction === "scaffold") {
      generateMenu.mutate({ userId: user.id, weekStart, empty: true })
      return
    }
    if (!menu) return
    // A week whose days are all empty because the user skipped them («Saltar
    // día» empties the day) is a real week, not a legacy `[{}, …]` row:
    // healing it brought the removed meals back as empty slots (PRO-115).
    const malformed =
      Array.isArray(menu.days) &&
      menu.days.length > 0 &&
      (menu.skippedDays ?? []).length === 0 &&
      menu.days.every((d) => !d || Object.keys(d).length === 0)
    if (malformed) generateMenu.mutate({ userId: user.id, weekStart, empty: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, menu?.id, menuLoading, isPastWeek, weekStart, openAction, generateMenu.isPending])

  /**
   * "Vaciar semana" / "Empezar de cero": sends `force` (API 409s otherwise).
   * With dishes on the week it asks first, in the app's own sheet (PRO-72).
   */
  function handleClearWeek() {
    if (!user) return
    if (menu) {
      setConfirmClearOpen(true)
      return
    }
    clearWeek()
  }
  function clearWeek() {
    if (!user) return
    haptic.medium()
    clearWeekAdjustPending(user.id, weekStart) // an emptied week has nothing to adjust
    generateMenu.mutate({ userId: user.id, weekStart, empty: true, force: true })
  }

  /** «Añadir comida → Del congelador / Táper de la nevera» (PRO-82, PRO-240): a táper that adds nothing to the list. */
  function addFreezerDish(day: number, meal: string, recipeId: string, variant: "freezer" | "fridge" = "freezer") {
    if (!menu) return
    haptic.light()
    addDish.mutate({ menuId: menu.id, day, meal, payload: { kind: "recipe", recipeId, variant } })
  }

  /** «Sin plato todavía» for a meal day `d` lacks (PRO-1177): the «no hay» card and cell, and «Añadir comida». */
  function absentFor(d: number): Omit<AbsentMeals, "meals"> {
    const menuId = menu!.id
    return {
      day: d,
      dayName: weekdayName(d),
      isAdding: addMealSlot.isPending,
      weekTypeLink: !isPastWeek,
      onAdd: (meal, recipeId) => {
        haptic.light()
        addMealSlot.mutate({ menuId, day: d, meal, recipeId })
      },
      onAddAuto: (meal, dishType) => {
        haptic.medium()
        return addMealSlot.mutateAsync({ menuId, day: d, meal, dishType })
      },
      onAddNote: (meal, text) => {
        haptic.light()
        addDish.mutate({ menuId, day: d, meal, payload: { kind: "note", text } })
      },
      onAddFreezer: (meal, recipeId, variant) => addFreezerDish(d, meal, recipeId, variant),
    }
  }

  /** Per-slot mutations + context, shared by every view. */
  const slotPropsFor = useCallback(
    (day: number): SlotPropsFn =>
      (meal: string, slot: MealSlot) => {
        const menuId = menu!.id
        const base = { menuId, day, meal }
        const handlers: SlotHandlers = {
          // «Que elija Mimoia» in the picker (PRO-1175), with its type chip.
          regenerate: (dishType) => {
            haptic.medium()
            return regenerateMeal.mutateAsync({ ...base, dishType: dishType ?? null })
          },
          // «Que elija Mimoia» in an empty meal («Sin plato todavía», PRO-1177).
          fill: (dishType) => {
            haptic.medium()
            return addMealSlot.mutateAsync({ ...base, dishType: dishType ?? null })
          },
          pickRecipe: (recipeId) => {
            haptic.medium()
            regenerateMeal.mutate({ ...base, recipeId })
          },
          toggleLock: () => lockMeal.mutate({ ...base, locked: !isLockedAt(day, meal) }),
          remove: () => {
            haptic.medium()
            deleteMealSlot.mutate(base)
          },
          setServings: (servings) => updateSlotServings.mutate({ ...base, servings }),
          // PRO-72: vetoing also swaps this slot for another recipe (the
          // matcher skips vetoed ids), so the vetoed dish leaves the day.
          ban: (recipeId) => {
            haptic.medium()
            banRecipe.mutate({ menuId, recipeId }, { onSuccess: () => regenerateMeal.mutate(base) })
          },
          addDish: (payload) => {
            haptic.light()
            addDish.mutate({ ...base, payload })
          },
          addRandomDish: () => {
            haptic.medium()
            addRandomDish.mutate(base)
          },
          removeDish: (position) => {
            haptic.medium()
            removeDish.mutate({ ...base, position })
          },
          regenerateDish: (position, dishType) => {
            haptic.medium()
            return regenerateDish.mutateAsync({ ...base, position, dishType: dishType ?? null })
          },
          // PRO-1176: «Cambiar este plato» → the picker's recipe, only on that dish.
          pickDishRecipe: (position, recipeId) => {
            haptic.medium()
            regenerateDish.mutate({ ...base, position, recipeId })
          },
          // PRO-1176: «No lo pongas más esta semana» on one dish: vetoed, and another in its place.
          banDish: (position, recipeId) => {
            haptic.medium()
            banRecipe.mutate({ menuId, recipeId }, { onSuccess: () => regenerateDish.mutate({ ...base, position }) })
          },
          reorderDish: (from, to) => patchDish.mutate({ ...base, position: from, patch: { newPosition: to } }),
          editNote: (position, text) => patchDish.mutate({ ...base, position, patch: { text } }),
          setCooked: (position, on) => {
            haptic.light()
            patchDish.mutate({ ...base, position, patch: { variant: on ? "cooked" : "planned" } })
          },
          // PRO-1046: «Lo cocino en el lote del domingo» — the Sunday before this week.
          setBatch: (position, on) => {
            haptic.light()
            patchDish.mutate({ ...base, position, patch: { batchDate: on ? addDaysIso(weekStart, -1) : null } })
          },
          // PRO-74: «Usar "<lo escrito>" como plato» swaps the dish for the
          // text (before, a note was only added next to it). Keeps «Solo hoy».
          // PRO-223: «Me lo llevo en táper» / «Quitar táper».
          setTaper: (on) => {
            haptic.medium()
            setTaper.mutate({ ...base, on })
          },
          // One request since 2026-11-10 (`PUT …/meal/:meal { note }`).
          replaceWithNote: (text) => {
            haptic.medium()
            replaceWithNote.mutate({ ...base, text })
          },
          // PRO-1031: «Mover a otro día…» (not on a past week, as the drag).
          moveToDay: delta < 0 ? undefined : () => setMoveFrom({ day, meal }),
          // PRO-1186: «Guardar en mi semana tipo» — every week, and this one if the meal isn't locked, eaten or a táper.
          saveToWeekType: (option) => {
            haptic.light()
            saveMealToWeekType.mutate(
              { ...base, option },
              {
                onSuccess: (res) =>
                  showMenuNotice(weekTypeSavedLine({ day, mealLabel: mealLabel(meal), label: weekTypeOptionLabel(option), applied: (res as { weekTypeApplied: WeekTypeApplied }).weekTypeApplied })),
                // A child of the household can't change it: say so instead of «prueba otra vez».
                onError: (err) => {
                  if (err instanceof ApiError && err.status === 403) showMenuNotice(err.message)
                },
              },
            )
          },
        }
        return {
          handlers,
          ctx: {
            menuId,
            day,
            meal,
            slot,
            dayLabel: `${weekdayName(day)} ${dateOfDay(weekStart, day).getDate()}`,
            isLocked: isLockedAt(day, meal),
            when: mealWhen(delta, day, todayIndex),
            defaultDiners,
            batchServings: batchServings((menu!.days ?? []) as DayMenu[], day, meal, defaultDiners),
            feedsLeftovers: feedsLeftovers((menu!.days ?? []) as DayMenu[], day, meal),
            taperFrom: taperSourceOf((menu!.days ?? []) as DayMenu[], day, meal, weekdayName),
            isRegenerating: regenerateMeal.isPending,
          },
        }
      },
    // Mutation objects are stable per hook instance; `menu` drives the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [menu, weekStart, delta, todayIndex, defaultDiners, isLockedAt, regenerateMeal.isPending],
  )

  /**
   * PRO-1031 · Moving a meal (drag, «Mover a otro día…», every view): a skipped
   * day or a «comida fija» doesn't take it; the week is checked first
   * (`GET …/move-slot/check`) and an allergy or diet of the household asks
   * one tap («Moverlo igualmente»); then it moves at once and the pill says
   * where, the first thing that doesn't fit, and «Deshacer» (the same move
   * the other way round). A check that fails never stops the move.
   */
  const [moveFrom, setMoveFrom] = useState<SlotAt | null>(null)
  const [allergyAsk, setAllergyAsk] = useState<{ from: SlotAt; to: SlotAt; text: string; warning: string | null } | null>(null)
  const doMove = useCallback(
    (from: SlotAt, to: SlotAt, warning: string | null) => {
      if (!menu) return
      haptic.medium()
      const menuId = menu.id
      const swap = (((menu.days ?? []) as DayMenu[])[to.day]?.[to.meal]?.dishes ?? []).length > 0
      const where = `la ${mealLabel(to.meal).toLowerCase()} del ${weekdayName(to.day)}`
      moveMealSlot.mutate({ menuId, fromDay: from.day, fromMeal: from.meal, toDay: to.day, toMeal: to.meal })
      showMenuNotice(`${swap ? `Cambiado por ${where}` : `Movido a ${where}`}.${warning ? ` ${warning}` : ""}`, {
        label: "Deshacer",
        onClick: () => {
          haptic.light()
          moveMealSlot.mutate({ menuId, fromDay: to.day, fromMeal: to.meal, toDay: from.day, toMeal: from.meal })
        },
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [menu],
  )
  const requestMove = useCallback(
    async (from: SlotAt, to: SlotAt) => {
      if (!menu || (from.day === to.day && from.meal === to.meal)) return
      const closed = moveClosedReason((menu.days ?? []) as DayMenu[], menu.skippedDays, from, to)
      if (closed) {
        showMenuNotice(MOVE_CLOSED_TEXT[closed])
        return
      }
      const q = new URLSearchParams({ fromDay: String(from.day), fromMeal: from.meal, toDay: String(to.day), toMeal: to.meal })
      const check = await api
        .get<{ warnings?: { kind: string; text: string }[]; confirm?: { text: string } | null }>(`/menu/${menu.id}/move-slot/check?${q}`)
        .catch(() => null)
      const warning = check?.warnings?.find((w) => w.kind !== "alergia")?.text ?? null
      if (check?.confirm) {
        setAllergyAsk({ from, to, text: check.confirm.text, warning })
        return
      }
      doMove(from, to, warning)
    },
    [menu, doMove],
  )
  const onMoveSlot = useCallback(
    (p: { fromDay: number; fromMeal: MealKey; toDay: number; toMeal: MealKey }) => {
      void requestMove({ day: p.fromDay, meal: p.fromMeal }, { day: p.toDay, meal: p.toMeal })
    },
    [requestMove],
  )

  if (authLoading || !user || onboardingGate !== "ok") {
    // Not `return null`: a blank cream screen while auth re-hydrates read as
    // a broken page. Quiet, in place — no full-screen splash.
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-cream">
        <div className="text-eyebrow">Cargando...</div>
      </div>
    )
  }

  const weekRange = weekRangeLabel(weekStart)
  const showWeekGrid = !isDesktop && viewMode === "week"
  const heading = dayHeading(weekStart, selectedDay, todayIndex, { withDate: isDesktop })
  const days = (menu?.days ?? []) as DayMenu[]
  const blankWeek = Boolean(menu) && !weekHasDishes(days) && !isPastWeek
  const skippedDays = menu?.skippedDays ?? []
  // PRO-1046: what the selected day cooks for later days (a Sunday batch: next week's).
  const selectedDate = addDaysIso(weekStart, selectedDay)
  const batchItems = menu ? batchCookingOn(
        selectedDate,
        [{ weekStart, days }, nextMenu ? { weekStart: nextMenu.weekStart, days: (nextMenu.days ?? []) as DayMenu[] } : null],
        defaultDiners,
      ) : []
  const banned = !isPastWeek && menu ? menu.bannedRecipeIds ?? [] : []

  // Reenfoque (2026-12-11): «Hoy» without dishes says when the first one comes (and goes there).
  const nextDish = menu && isCurrentWeek
    ? nextDishAfterToday(days, skippedDays, todayIndex, nextMenu ? { days: (nextMenu.days ?? []) as DayMenu[], skippedDays: nextMenu.skippedDays ?? [] } : null)
    : null
  const goToDish = (n: NextDish) => {
    haptic.light()
    if (n.weekOffset === 0) return setSelectedDay(n.day)
    pendingDayRef.current = n.day
    setWeekStart(shiftWeek(weekStart, 1))
  }

  // «Primeros pasos» (PRO-07): once the week is on screen, so step 1 has a dish to light up;
  // never over a blank week (reenfoque, 2026-12-11: it covered «Decir mis alergias»).
  // The «Novedad» screen (PRO-146) covers the menu: the first-steps guide waits until it's answered.
  // PRO-1364: and it waits for the first menu. Over a blank week its layer covered
  // «Decir mis alergias» (and the rest of the empty week): the first tap did nothing.
  const tasteIntroOpen = Boolean(tasteStatus.data?.showIntro) && !repertoireOffer.show
  const dishIsToday = selectedDay === todayIndex && !skippedDays.includes(selectedDay) && splitDay(days[selectedDay]).featured != null
  const firstSteps = (
    <FirstStepsGuide
      userId={user.id}
      ready={Boolean(menu) && !menuLoading && !isPastWeek && !blankWeek && !generating && !tasteStatus.isPending && !repertoireOffer.pending && !tasteIntroOpen}
      dishIsToday={dishIsToday}
      // Nothing today: step 1 shows the next dish, on its day.
      onOpen={() => {
        if (!showWeekGrid && selectedDay === todayIndex && nextDish) goToDish(nextDish)
      }}
    />
  )

  const weekSheet = (
    <>
    {menu && (
      <MoveMealSheet
        open={moveFrom != null}
        onClose={() => setMoveFrom(null)}
        from={moveFrom}
        days={days}
        skippedDays={skippedDays}
        dayDate={(d) => dateOfDay(weekStart, d).getDate()}
        onPick={(to) => {
          const from = moveFrom
          setMoveFrom(null)
          if (from) void requestMove(from, to)
        }}
      />
    )}
    {/* PRO-1031: an allergy or diet of the household asks one tap before moving (Miguel, 2026-12-11). */}
    <ConfirmSheet
      open={allergyAsk != null}
      onClose={() => setAllergyAsk(null)}
      onConfirm={() => {
        const ask = allergyAsk
        setAllergyAsk(null)
        if (ask) doMove(ask.from, ask.to, ask.warning)
      }}
      eyebrow="Antes de moverlo"
      title="Ojo con lo de casa"
      message={allergyAsk?.text}
      confirmLabel="Moverlo igualmente"
    />
    <ConfirmSheet
      open={confirmClearOpen}
      onClose={() => setConfirmClearOpen(false)}
      onConfirm={clearWeek}
      title="¿Vaciar esta semana?"
      message="Se borrarán los platos actuales, salvo los fijados (queda como historial). Podrás rellenar a mano o volver a generar."
      confirmLabel="Vaciar"
    />
    <WeekActionsSheet
      open={weekSheetOpen}
      onClose={() => setWeekSheetOpen(false)}
      weekRange={weekRange}
      printHref={`/menu/imprimir?week=${weekStart}`}
      weeksFromNow={delta}
      hasMenu={Boolean(menu)}
      isGenerating={generateMenu.isPending}
      viewMode={viewMode}
      desktop={isDesktop}
      onRegenerate={handleGenerate}
      onRegenerateFavorites={handleGenerateFavorites}
      onShare={handleShareWeek}
      onClear={handleClearWeek}
      onToggleView={() => {
        haptic.light()
        setViewMode(viewMode === "day" ? "week" : "day")
      }}
    />
    </>
  )

  const moreButton = (
    <button
      type="button"
      onClick={() => setWeekSheetOpen(true)}
      aria-label="Opciones de la semana"
      aria-haspopup="dialog"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-paper text-ink transition-colors hover:bg-cream-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      <MoreHorizontal size={20} strokeWidth={2} />
    </button>
  )

  // PRO-381: «Mimo os ha dejado hecha la semana…», at the top.
  const autoplanCard = <AutoplanCard weekStart={weekStart} onOpenWeek={setWeekStart} />

  const backToToday = !isCurrentWeek && (
    <button
      type="button"
      onClick={() => {
        haptic.light()
        setWeekStart(getWeekStart())
      }}
      className="-ml-1 inline-flex min-h-[36px] w-fit items-center gap-1 rounded-full px-1 text-[13px] font-medium text-ink underline underline-offset-4 hover:text-terracotta-deep"
    >
      {weekLabel(weekStart)} · volver a hoy
    </button>
  )

  const h1 = showWeekGrid ? (
    <h1 className="font-serif-text text-[30px] font-[650] leading-[1.1] text-ink">
      Tu <span className="font-medium italic text-terracotta-deep">semana</span>
    </h1>
  ) : (
    <h1 className="font-serif-text text-[30px] font-[650] leading-[1.1] text-ink lg:text-[40px] lg:leading-[1.05]">
      {heading.lead}
      <span className="font-medium italic text-terracotta-deep">{heading.accent}</span>
      {heading.tail}
    </h1>
  )

  // ‹ week range › — change week without opening the week "···" (Miguel, 2026-10-10).
  const stepWeek = (delta: number) => {
    haptic.light()
    setWeekStart(shiftWeek(weekStart, delta))
  }
  const weekStepClass =
    "relative -my-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors before:absolute before:-inset-2 hover:bg-cream-deep hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
  const eyebrow = (
    <div className="-ml-1.5 flex items-center gap-1">
      <button type="button" onClick={() => stepWeek(-1)} aria-label="Semana anterior" className={weekStepClass}>
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <p data-testid="menu-week-range" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-muted lg:text-[12px]">
        {weekRange}
      </p>
      <button type="button" onClick={() => stepWeek(1)} aria-label="Semana siguiente" className={weekStepClass}>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  )

  /* ── States without a usable menu ─────────────────────────── */
  const loadFailed = (menuFailed && !menu) || menuLoad.failed
  // PRO-1186: while a week is generated, its semana tipo in place of «La semana».
  const skeleton = generating ? <WeekTypeSkeleton weekStart={weekStart} className="mx-4 mt-5 lg:mx-0" /> : null
  // While a week loads (first visit or week navigation) the header, strip
  // and week sheet stay mounted; only the content area waits.
  const statusCard = loadFailed ? (
    <div role="alert" className="mx-4 mt-6 rounded-[22px] border border-border bg-paper px-6 py-10 text-center">
      <p className="font-serif-text font-[650] text-xl text-ink">
        No hemos podido <span className="italic">cargar tu menú</span>.
      </p>
      <p className="mx-auto mt-2 max-w-xs text-[14px] text-ink-soft">
        Tu semana sigue guardada. Revisa la conexión y vuelve a intentarlo.
      </p>
      <button
        type="button"
        onClick={menuLoad.retry}
        disabled={menuLoad.retrying || (menuFetching && !menuLoad.failed)}
        className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-cream transition-colors hover:bg-ink-mid disabled:opacity-50"
      >
        {menuLoad.retrying ? "Cargando..." : "Reintentar"}
      </button>
    </div>
  ) : (menuLoading || openAction === "wait" || openAction === "fill") && !generating ? (
    // Also while a week nobody filled is about to be made with the semana tipo: never «en blanco» for a blink.
    <div className="mx-4 mt-10 text-center text-eyebrow" role="status">
      Cargando...
    </div>
  ) : !menu || blankWeek ? (
    <>
    {skeleton}
    {/* Hidden, not unmounted, while it generates: «Antes de generar» keeps its answers (the fridge question needs them). */}
    <div hidden={generating} className="mx-4 mt-5 rounded-[22px] border border-dashed border-border bg-paper px-6 py-8 text-center">
      <p className="font-serif-text font-[650] text-xl text-ink">
        {isPastWeek ? (
          <>
            Sin menú <span className="italic">esta semana</span>.
          </>
        ) : (
          <>
            Tu semana está <span className="italic">en blanco</span>.
          </>
        )}
      </p>
      <p className="mx-auto mt-2 max-w-xs text-[14px] text-ink-soft">
        {isPastWeek
          ? "Esta semana ya pasó. Vuelve a la actual para planificar."
          : (blankCopy?.lead ?? "")}
      </p>
      {/* PRO-1180: the semana tipo in two lines, with «Editar». */}
      {!isPastWeek && blankCopy?.summary && (
        <div data-testid="blank-week-type" className="mx-auto mt-4 max-w-sm rounded-2xl bg-cream px-4 py-3 text-left">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-ink">{blankCopy.summary.meals}</p>
              {blankCopy.summary.dishes && <p className="mt-0.5 text-[13px] text-ink-soft">{blankCopy.summary.dishes}</p>}
            </div>
            <Link
              href={WEEK_TYPE_HREF}
              aria-label="Editar tu semana tipo"
              className="shrink-0 text-[13px] font-medium text-ink underline underline-offset-4 hover:text-terracotta-deep"
            >
              Editar
            </Link>
          </div>
        </div>
      )}
      {!isPastWeek && (
        <WeekPlanQuestions
          key={weekStart}
          meals={mealsByDay(menu?.days as Array<Record<string, unknown>> | undefined)}
          defaultDiners={defaultDiners}
          onChange={setWeekPlan}
        />
      )}
      {!isPastWeek && fridgeQuestion && (
        <FridgeHealthQuestion question={fridgeQuestion} busy={generateMenu.isPending} onAnswer={answerFridge} />
      )}
      {!isPastWeek && !fridgeQuestion && blankCopy && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={generateMenu.isPending}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-semibold text-cream transition-colors hover:bg-forest disabled:opacity-50"
          >
            {/* PRO-1186/PRO-1180: configuring weighs more than asking the AI — no sparkles. */}
            {blankCopy.primary}
          </button>
          {!menu && (
            <button
              type="button"
              onClick={handleClearWeek}
              disabled={generateMenu.isPending}
              className="inline-flex min-h-[44px] items-center rounded-full border border-border bg-paper px-4 text-[14px] text-ink-mid transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
            >
              Empezar de cero
            </button>
          )}
        </div>
      )}
      {!isPastWeek && !fridgeQuestion && blankCopy?.setupLink && (
        <Link
          href={WEEK_TYPE_HREF}
          className="mt-3 inline-block text-[13px] font-medium text-ink underline underline-offset-4 hover:text-terracotta-deep"
        >
          Primero, cuéntame cómo coméis
        </Link>
      )}
      {/* «Menú de <mes>» (PRO-378): copy Cocina's week into this one. */}
      {!isPastWeek && !fridgeQuestion && <MonthMenuCard weekStart={weekStart} className="mx-auto mt-5 max-w-md" />}
    </div>
    </>
  ) : (
    skeleton
  )

  // 2026-12-09: over a week this page made with the semana tipo, what the blank week asked before generating.
  const adjustCard = menu && !blankWeek && !isPastWeek && !loadFailed && weekAdjustPending(user.id, weekStart) && (
    <WeekAdjustCard
      key={weekStart}
      hidden={generating}
      className="mx-4 mt-4 lg:mx-0 lg:mt-0"
      meals={mealsByDay(menu.days as Array<Record<string, unknown>>)}
      defaultDiners={defaultDiners}
      plan={weekPlan}
      busy={generateMenu.isPending || adjustWeek.isPending}
      fridgeQuestion={fridgeQuestion}
      onChange={setWeekPlan}
      onApply={applyAdjust}
      onAnswerFridge={answerFridge}
      onClose={() => closeAdjust()}
    />
  )

  const extras = (
    <>
      {menu && !isPastWeek && <MenuFitLine fit={menu.fit} className="mx-5 lg:mx-0" />}
      {/* D-1028: the cook's minutes of the week on screen. */}
      {menu && <WeekCookingLine menu={menu} className="mx-5 lg:mx-0" />}
      {banned.length > 0 && menu && (
        <BannedRecipesPanel
          className="mx-4 lg:mx-0"
          bannedRecipeIds={banned}
          onUnban={(recipeId) => {
            haptic.light()
            unbanRecipe.mutate({ menuId: menu.id, recipeId })
          }}
        />
      )}
    </>
  )

  /* ── Desktop (lg+) ─────────────────────────── */
  if (isDesktop) {
    const header = (
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          {eyebrow}
          {h1}
          {backToToday}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {menu && (
            <button
              type="button"
              onClick={handleShareWeek}
              className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-paper px-4 text-[14px] font-medium text-ink transition-colors hover:border-ink"
            >
              <Share2 size={15} /> Compartir semana
            </button>
          )}
          {/* PRO-1179: «Semana tipo» in place of «Regenerar semana» (now «Rehacer la semana…» in the «···»). */}
          <Link
            href={WEEK_TYPE_HREF}
            onClick={() => trackSheetAction("semana", "semana_tipo")}
            className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-paper px-4 text-[14px] font-medium text-ink transition-colors hover:border-ink"
          >
            <CalendarRange size={15} /> Semana tipo
          </Link>
          {moreButton}
        </div>
      </div>
    )
    return (
      <div className="min-h-screen bg-cream">
        {menu && !loadFailed && !generating ? (
          <MenuDesktop
            header={
              <>
                {header}
                {autoplanCard}
                <AccountAccessNotice />
                <PendingSignUpCard />
                <NoHealthDataNotice />
                <AfinaNoticeCard />
                <RepertoireMenuCard />
                <WhatsAppNudgeCard />
                <SeanEllisCard />
                {favoritesNotice}
                {statusCard}
                {adjustCard}
              </>
            }
            weekStart={weekStart}
            days={days}
            todayIndex={todayIndex}
            selectedDay={selectedDay}
            skippedDays={skippedDays}
            readOnly={isPastWeek}
            isAddingMeal={addMealSlot.isPending}
            slotPropsFor={slotPropsFor}
            onSelectDay={(d) => {
              haptic.light()
              setSelectedDay(d)
            }}
            onMoveSlot={onMoveSlot}
            onUnskipDay={(d) => {
              haptic.light()
              unskipDay.mutate({ menuId: menu.id, day: d })
            }}
            onSkipDay={(d) => {
              haptic.medium()
              skipDay.mutate({ menuId: menu.id, day: d })
            }}
            onAddMeal={(d, meal, recipeId) => absentFor(d).onAdd(meal, recipeId)}
            onAddMealAuto={(d, meal, dishType) => absentFor(d).onAddAuto(meal, dishType)}
            onAddNote={(d, meal, text) => absentFor(d).onAddNote(meal, text)}
            onAddFreezer={addFreezerDish}
            weekTypeLink={!isPastWeek}
            dayTop={<BatchCookCard items={batchItems} isToday={selectedDay === todayIndex} dayName={weekdayNameOfIso(selectedDate)} compact />}
            footer={extras}
          />
        ) : (
          <div className="mx-auto flex max-w-[var(--page-max)] flex-col gap-4 px-12 pt-8 pb-10">
            {header}
            {autoplanCard}
            <AccountAccessNotice />
            <NoHealthDataNotice />
            <AfinaNoticeCard />
            <RepertoireMenuCard />
            <WhatsAppNudgeCard />
            <SeanEllisCard />
            {statusCard}
            {adjustCard}
          </div>
        )}
        {weekSheet}
        {firstSteps}
        <ChangeFailedNotice />
        {tasteIntro}
        <PriceSurveySheet />
      </div>
    )
  }

  /* ── Mobile ─────────────────────────── */
  const day = days[selectedDay]
  const { featured, rest } = splitDay(day)
  const isSkipped = skippedDays.includes(selectedDay)

  return (
    <div className="min-h-screen bg-cream pb-6">
      <header className="flex items-center justify-between gap-2 px-5 pt-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          {eyebrow}
          {h1}
          {backToToday}
        </div>
        {moreButton}
      </header>

      {/* PRO-1031: «Día | Semana», always at hand (before, «Vista semana» hid in the "···"). */}
      <div
        role="radiogroup"
        aria-label="Ver el menú"
        data-testid="menu-view-switch"
        className="mx-5 mt-3 flex w-fit rounded-full border border-border bg-paper p-1"
      >
        {(["day", "week"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={viewMode === v}
            onClick={() => {
              if (viewMode === v) return
              haptic.light()
              trackSheetAction("semana", v === "week" ? "vista_semana" : "vista_dia")
              setViewMode(v)
            }}
            className={`min-h-[36px] rounded-full px-5 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
              viewMode === v ? "bg-ink text-cream" : "text-ink-mid hover:text-ink"
            }`}
          >
            {v === "day" ? "Día" : "Semana"}
          </button>
        ))}
      </div>

      {autoplanCard}
      <AccountAccessNotice />
      <PendingSignUpCard />

      <NoHealthDataNotice />
      <AfinaNoticeCard />
      <RepertoireMenuCard />
      <WhatsAppNudgeCard />
      <SeanEllisCard />

      {!showWeekGrid && (
        <WeekStrip
          weekStart={weekStart}
          selectedDay={selectedDay}
          todayIndex={todayIndex}
          skippedDays={skippedDays}
          onSelectDay={(i) => {
            haptic.light()
            setSelectedDay(i)
          }}
        />
      )}

      {favoritesNotice}
      {statusCard}
      {adjustCard}

      {menu && !loadFailed && !generating && !showWeekGrid && (
        <BatchCookCard items={batchItems} isToday={selectedDay === todayIndex} dayName={weekdayNameOfIso(selectedDate)} />
      )}

      {menu && !loadFailed && !generating && (
        showWeekGrid ? (
          <div className="mt-4">
            <WeekGridView
              days={days}
              weekStart={weekStart}
              todayIndex={todayIndex}
              skippedDays={skippedDays}
              readOnly={isPastWeek}
              // PRO-1178: the same sheet, context and handlers as Vista día.
              slotPropsFor={slotPropsFor}
              absentFor={absentFor}
              onSelectDay={(d) => {
                setSelectedDay(d)
                setViewMode("day")
              }}
              onSelectRecipe={(recipeId, servings) => {
                haptic.light()
                router.push(menuRecipeHref(recipeId, servings))
              }}
              onMoveSlot={onMoveSlot}
              onUnskipDay={(d) => {
                haptic.light()
                unskipDay.mutate({ menuId: menu.id, day: d })
              }}
            />
          </div>
        ) : isSkipped ? (
          <SkippedDay
            readOnly={isPastWeek}
            onUnskip={() => {
              haptic.light()
              unskipDay.mutate({ menuId: menu.id, day: selectedDay })
            }}
          />
        ) : (
          <>
            <WeekTypeDayLine weekStart={weekStart} day={selectedDay} className="mx-5 -mt-1 mb-1" />
            <DayMeals
              featured={featured}
              rest={rest}
              absent={{ meals: absentMeals(days, selectedDay, skippedDays), ...absentFor(selectedDay) }}
              slotProps={slotPropsFor(selectedDay)}
              readOnly={isPastWeek}
              isToday={selectedDay === todayIndex}
            />
            {!isPastWeek && (
              <div className="mt-5">
                {selectedDay === todayIndex && nextDish && (
                  <p data-testid="today-empty" className="mx-5 mb-3 text-[15px] leading-snug text-ink-mid">
                    {TODAY_EMPTY_LEAD}{" "}
                    <button
                      type="button"
                      onClick={() => goToDish(nextDish)}
                      className="font-medium text-ink underline underline-offset-4 transition-colors hover:text-terracotta-deep"
                    >
                      {firstDishLine(nextDish, weekdayName(nextDish.day))}
                    </button>
                  </p>
                )}
                <DayFooter
                  missing={missingMeals(day)}
                  canSkip={orderedSlots(day).length > 0}
                  absent={absentFor(selectedDay)}
                  onSkip={() => {
                    haptic.medium()
                    skipDay.mutate({ menuId: menu.id, day: selectedDay })
                  }}
                />
              </div>
            )}
          </>
        )
      )}

      <div className="mt-6 flex flex-col gap-4">{menu && !loadFailed && extras}</div>

      {weekSheet}
      {firstSteps}
      <ChangeFailedNotice />
      {tasteIntro}
      <PriceSurveySheet />
    </div>
  )
}
