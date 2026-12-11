"use client"

/**
 * Everything you can do to one meal slot of the menu, behind a single "···"
 * button (2026-10-08 redesign; PRO-1175, 2026-11-11). Which options show is
 * pure and tested from the API suite (`lib/mealSheet.ts`):
 *
 *   - One-dish meal (`plateSheetOptions`, 2026-12-11): only what fits the day,
 *     under «Cena · jueves 17», the dish's name and its small photo.
 *     A day to come: «Elegir otro» (the picker) and «Que elija Mimo» (one tap:
 *     Mimoia puts another one; nothing fits → the picker with «No encuentro
 *     otro que encaje. Elige tú:»), «Cuántos sois» − N + in the sheet itself,
 *     «Ya lo tengo en casa» (its own sheet), «Más» and, in red, «Esta noche no
 *     cenamos en casa» / «Hoy no comemos en casa» (removes the meal, asks first).
 *     Today: «Empezar a cocinar» (cook mode) and «Ya la hemos hecho» on top,
 *     then «Cambiar» (a small sheet with «Elegir otro» / «Que elija Mimo»),
 *     «Cuántos sois», «Más» (with «Ya lo tengo en casa») and the red one.
 *     A day gone by: «¿Qué tal fue?» — «La cocinamos» / «Comimos otra cosa» —
 *     and «Repetirla pronto» (the 5 stars of «Repetir a menudo»).
 *     «Más» (its own sheet, «‹ <dish>» goes back): «Añadir otro plato», «Que
 *     no cambie si rehago la semana» (a switch: the lock), «Que sea así todos
 *     los <día>» (the week type, PRO-1186), «Lo cocino en el lote del domingo»
 *     (PRO-1046) and «No nos gusta esta receta» (the household's «No es para
 *     nosotros», `POST /taste/repertoire/answer`). After «Elegir otro» or «Que
 *     elija Mimo» the menu's pill says «Cambiado: <new> en lugar de <old>.»
 *     with «Deshacer» and «Que <old> no vuelva esta semana» (the week's veto).
 *     «Ver receta» left the sheet (a tap on the dish opens it), and so did «No
 *     la pongas más esta semana» (it's in that pill now).
 *   - Multi-dish or note slot (PRO-1176): the title is the meal («Comida ·
 *     jueves 13», «2 platos · 3 comensales»); each dish is a row (a tap opens
 *     the recipe, drag ⠿ to reorder) with its own «···», the dish's sheet:
 *     «Cámbialo por otro» and «Elegir yo» (on that dish only), Ver receta,
 *     Ya lo tengo en casa, No lo pongas más esta semana and Quitar este
 *     plato (a note: Editar nota, Quitar nota). Below, what belongs to the
 *     meal: Añadir plato, Marcar la comida como cocinada (all its recipes),
 *     Más opciones and the red «Hoy no comemos en casa» (`mealSheetOptions`,
 *     `dishSheetOptions`, `lib/mealSheet.ts`).
 *   - The lock never greys anything out (D-182): it only keeps the meal when
 *     the week is redone, and choosing a dish by hand sets it.
 *
 * A slot without dishes gets «Sin plato todavía» instead (`NoDishSheets`,
 * PRO-1177): the same sheet as a meal the day lacks, plus «Quitar».
 *
 * `useMealOptions()` owns which sheet is open so callers can open one
 * directly: the empty-slot card's main button opens this same sheet
 * (Miguel, 2026-11-05: tapping an empty meal shows the "···" options).
 */
import { useCallback, useEffect, useId, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import { menuRecipeHref } from "@/lib/menuReturn"
import { cookHref } from "@/lib/cookHref"
import { api } from "@/lib/api"
import { postRepertoireAnswer } from "@/hooks/useRepertoire"
import {
  Ban,
  BookOpen,
  CalendarDays,
  Check,
  ChefHat,
  ChevronLeft,
  GripVertical,
  Lock,
  Pencil,
  Play,
  Minus,
  MoreHorizontal,
  Plus,
  Repeat,
  Replace,
  RotateCcw,
  Shuffle,
  History,
  ThumbsDown,
  Trash2,
  Unlock,
  Users,
  Package,
  CookingPot,
} from "lucide-react"
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { type Dish, type MealSlot, type MenuSheetAction, type RecipeDish, type WeekTypeOption } from "@ona/shared"
import {
  dishSheetOptions,
  everyWeekday,
  isMultiDishMeal,
  isSingleRecipeMeal,
  mealCookRecipeIds,
  mealSheetHeading,
  mealSheetOptions,
  mealSwapFound,
  NO_OTHER_FITS,
  notHomeLabel,
  plateMoreHint,
  plateSheetOptions,
  swapNoticeLine,
  swappedRecipe,
  vetoNoticeLabel,
  weekTypeChoices,
  type DishSheetOption,
  type MealSheetDone,
  type MealWhen,
  type PlateSheet,
} from "@/lib/mealSheet"
import { DishTypeIcon, iconOfOption } from "@/components/weekType/DishTypeIcon"
import { DishTypeChips } from "@/components/weekType/SlotEditor"
import { mealLabel } from "@/lib/labels"
import { useRecipeCookStats, useRecordCook } from "@/hooks/useCookLogs"
import { useSetSlotEaten } from "@/hooks/useMenu"
import { ConfirmSheet, MenuSheet, SheetAction, useSheetTracker } from "./MenuSheet"
import { trackSheetAction } from "@/lib/usageEvents"
import { RatingPromptSheet } from "@/components/cooking/RatingPromptSheet"
import { RecipePickerSheet } from "./RecipePickerSheet"
import { AddDishSheet } from "./AddDishSheet"
import { DishRow, courseLabel, dishName } from "./DishRow"
import { NoDishSheets } from "./NoDishSheets"
import { showMenuNotice } from "./ChangeFailedNotice"

export type DishPayload =
  | { kind: "recipe"; recipeId: string; variant?: "planned" | "freezer" | "fridge" }
  | { kind: "note"; text: string }

/** Mutations for one (day, meal) slot. Built once per slot by the page. */
export interface SlotHandlers {
  /** «Que elija Mimoia» in the picker (PRO-1175), with the type chip if one is chosen. Rejects when nothing fits. */
  regenerate: (dishType?: string | null) => Promise<unknown>
  /** «Que elija Mimoia» in an empty slot (PRO-1177): `POST …/meal/:meal`, with the type chip if one is chosen. Rejects when nothing fits. */
  fill: (dishType?: string | null) => Promise<unknown>
  pickRecipe: (recipeId: string) => void
  toggleLock: () => void
  /** «Deshacer» a change (2026-12-11): the lock as it was before it. */
  setLocked?: (locked: boolean) => void
  remove: () => void
  setServings: (servings: number | null) => void
  /** «Que <antiguo> no vuelva esta semana» in the pill after a change (2026-12-11): the week's veto alone. */
  vetoWeek?: (recipeId: string) => void
  addDish: (payload: DishPayload) => void
  addRandomDish: () => void
  removeDish: (position: number) => void
  /** «Que elija Mimoia» in a dish's picker (PRO-1176), with the type chip if one is chosen. Rejects when nothing fits. */
  regenerateDish: (position: number, dishType?: string | null) => Promise<unknown>
  /** «Cambiar este plato» (PRO-1176): the picker's recipe on that dish only. */
  pickDishRecipe: (position: number, recipeId: string) => void
  /** «No lo pongas más esta semana» on one dish (PRO-1176): vetoed for the week, another in its place. */
  banDish: (position: number, recipeId: string) => void
  reorderDish: (from: number, to: number) => void
  editNote: (position: number, text: string) => void
  /** PRO-74: the slot's dishes become this written dish (a note). */
  replaceWithNote: (text: string) => void
  /** «Son sobras de otro día» / «No son sobras de otro día» on the recipe dish at `position` (2026-10-20). */
  setCooked: (position: number, on: boolean) => void
  /** PRO-223: mark / unmark this meal as the táper of the dinner before. */
  setTaper?: (on: boolean) => void
  /** PRO-1046: «Lo cocino en el lote del domingo» (on) / «Lo cocino su día» (off), on the recipe dish at `position`. */
  setBatch?: (position: number, on: boolean) => void
  /** «Guardar en mi semana tipo» in «Más opciones» (PRO-1186): that day and meal of the household's week type, and this week if it can. */
  saveToWeekType?: (option: WeekTypeOption) => void
}

export interface SlotContext {
  menuId: string
  day: number
  meal: string
  slot: MealSlot
  /** "jueves 8" — shown in the sheet's eyebrow. */
  dayLabel: string
  /** «Que no cambie si rehago la semana»: kept when the week is redone. Never greys the sheet (PRO-1175). */
  isLocked: boolean
  /** Past, today or a day still to come: «Marcar como cocinada» only today and before (PRO-1175). */
  when?: MealWhen
  /** Household diner count used when the slot has no override. */
  defaultDiners: number
  /** Servings the batch cooks, táper included (`batchServings`, PRO-75). */
  batchServings?: number
  /** PRO-223: name of the dinner before («Lentejas», cena del lunes) when this meal can be its táper. */
  taperFrom?: { dayLabel: string; recipeName: string } | null
  isRegenerating?: boolean
  /** Other days eat this slot's leftovers: it's the batch, never a freezer táper. */
  feedsLeftovers?: boolean
}

/** Servings a menu dish opens its recipe / cook mode with (PRO-75). */
export function slotServings(ctx: SlotContext): number {
  return ctx.batchServings ?? ctx.slot.servings ?? ctx.defaultDiners
}

/** Recipe detail link for a menu dish, at the batch's servings (PRO-75); its back button returns here. */
export function slotRecipeHref(recipeId: string, ctx: SlotContext): string {
  return menuRecipeHref(recipeId, slotServings(ctx))
}

type OpenSheet =
  | null
  | "actions"
  | "more"
  | "done"
  | "weekType"
  | "picker"
  | "addDish"
  // 2026-12-11: today's «Cambiar» of a one-dish meal («Elegir otro» / «Que elija Mimo»).
  | "change"
  | "confirmRemove"
  | "rate"
  // PRO-1177: «Escribir un plato» of «Sin plato todavía».
  | "note"
  // PRO-1176: the «···» of one dish of a multi-dish meal, its picker and its veto.
  | "dish"
  | "dishPicker"
  | "confirmBanDish"

export function useMealOptions() {
  const [open, setOpen] = useState<OpenSheet>(null)
  return { open, setOpen }
}

export type MealOptionsController = ReturnType<typeof useMealOptions>

/** The visible "···" trigger. */
export function MealOptionsButton({
  ctl,
  label,
  className = "",
}: {
  ctl: MealOptionsController
  /** Accessible name, e.g. "Más opciones de la comida". */
  label: string
  className?: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      // The «Primeros pasos» guide points at this button on the first dish (PRO-68).
      data-meal-options=""
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        ctl.setOpen("actions")
      }}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-cream-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${className}`}
    >
      <MoreHorizontal size={20} strokeWidth={2} />
    </button>
  )
}

export function MealOptionsSheets({
  ctl,
  ctx,
  handlers,
}: {
  ctl: MealOptionsController
  ctx: SlotContext
  handlers: SlotHandlers
}) {
  const { open, setOpen } = ctl
  const close = useCallback(() => setOpen(null), [setOpen])
  const router = useRouter()
  const dishes: Dish[] = ctx.slot.dishes ?? []
  const first = dishes.find((d): d is RecipeDish => d.kind === "recipe") ?? null
  const isSingleRecipe = isSingleRecipeMeal(ctx.slot)
  const sheetInput = {
    slot: ctx.slot,
    when: ctx.when ?? "future",
    canTaper: Boolean(handlers.setTaper && ctx.taperFrom),
    feedsLeftovers: ctx.feedsLeftovers,
    canSaveToWeekType: Boolean(handlers.saveToWeekType),
    canBatch: Boolean(handlers.setBatch) && ctx.day <= 5,
  }
  const opts = mealSheetOptions(sheetInput)
  // 2026-12-11: a one-dish meal gets the sheet of what fits its day.
  const plate = isSingleRecipe ? plateSheetOptions(sheetInput) : null
  const has = (o: (typeof opts.first)[number]) => opts.first.includes(o)
  const doneList: MealSheetDone[] = plate ? plate.enCasa : opts.done
  const qc = useQueryClient()
  const label = mealLabel(ctx.meal)
  const eyebrow = `${label} · ${ctx.dayLabel}`
  const locked = ctx.isLocked
  const multi = isMultiDishMeal(ctx.slot)
  const heading = mealSheetHeading({ slot: ctx.slot, mealLabel: label, dayLabel: ctx.dayLabel, diners: ctx.defaultDiners })
  // PRO-1174: which sheet this is, for `menu_sheet_action`.
  const sheet = isSingleRecipe ? "comida" : "comida_varios"
  // PRO-1176: the dish whose «···» is open, and the recipe «¿Qué tal?» asks about.
  const [dishAt, setDishAt] = useState<number | null>(null)
  const dish = dishAt != null ? dishes[dishAt] ?? null : null
  const [rateId, setRateId] = useState<string | null>(null)
  const rateDish = dishes.find((d): d is RecipeDish => d.kind === "recipe" && d.recipeId === rateId) ?? first
  const openDish = (position: number) => {
    setDishAt(position)
    setOpen("dish")
  }
  // «Que elija Mimo» (a dish's «Cámbialo por otro»): busy while Mimoia looks; nothing fits → the picker says so.
  const [swapping, setSwapping] = useState(false)
  const [pickerNotice, setPickerNotice] = useState<string | null>(null)
  const openPicker = (which: "picker" | "dishPicker", notice: string | null = null) => {
    setPickerNotice(notice)
    setOpen(which)
  }
  /**
   * After «Elegir otro» / «Que elija Mimo» on a one-dish meal (2026-12-11):
   * «Cambiado: <new> en lugar de <old>.» with «Deshacer» (the old recipe back,
   * and the lock as it was: choosing by hand locks) and «Que <old> no vuelva
   * esta semana» (the veto alone; the meal already has another dish).
   */
  const announceSwap = (now: { recipeId: string; recipeName: string } | null) => {
    const before = isSingleRecipe ? first : null
    if (!before?.recipeName || !now || now.recipeId === before.recipeId) return
    const wasLocked = ctx.isLocked
    const oldName = before.recipeName
    showMenuNotice(swapNoticeLine(now.recipeName, oldName), [
      {
        label: "Deshacer",
        onClick: () => {
          trackSheetAction("comida", "deshacer")
          handlers.pickRecipe(before.recipeId)
          if (!wasLocked) handlers.setLocked?.(false)
        },
      },
      ...(handlers.vetoWeek
        ? [
            {
              label: vetoNoticeLabel(oldName),
              onClick: () => {
                trackSheetAction("comida", "veto_aviso")
                handlers.vetoWeek?.(before.recipeId)
              },
            },
          ]
        : []),
    ])
  }
  const swapMeal = async () => {
    setSwapping(true)
    try {
      const after = await handlers.regenerate(null)
      if (mealSwapFound(ctx.slot, after, ctx.day, ctx.meal)) {
        close()
        announceSwap(swappedRecipe(after, ctx.day, ctx.meal))
      } else openPicker("picker", NO_OTHER_FITS)
    } catch {
      openPicker("picker", NO_OTHER_FITS)
    } finally {
      setSwapping(false)
    }
  }
  const swapDish = async () => {
    if (dishAt == null) return
    setSwapping(true)
    try {
      // The dish route answers 409 when nothing fits.
      await handlers.regenerateDish(dishAt, null)
      close()
    } catch {
      openPicker("dishPicker", NO_OTHER_FITS)
    } finally {
      setSwapping(false)
    }
  }
  const dishName0 = first?.recipeName ?? "Esta receta"
  /** «No nos gusta esta receta»: the household's «No es para nosotros»; the automatic menu never puts it again. */
  const dislike = async () => {
    if (!first) return
    close()
    try {
      await postRepertoireAnswer(first.recipeId, "notForUs", "menu")
      qc.invalidateQueries({ queryKey: ["taste"] })
      showMenuNotice(`Apuntado: ${dishName0} no volverá a salir en tus menús.`)
    } catch {
      showMenuNotice("No se ha podido guardar. Prueba otra vez.")
    }
  }
  /** «Repetirla pronto»: the household's 5 stars («Repetir a menudo»), which weigh like a favourite. */
  const repeatSoon = async () => {
    if (!first) return
    close()
    try {
      await api.put(`/recipes/${first.recipeId}/notes`, { rating: 5, from: "que_tal" })
      qc.invalidateQueries({ queryKey: ["recipe-notes", first.recipeId] })
      showMenuNotice(`Apuntado: ${dishName0} saldrá más a menudo en tus menús.`)
    } catch {
      showMenuNotice("No se ha podido guardar. Prueba otra vez.")
    }
  }
  const askRating = (recipeId: string) => {
    setRateId(recipeId)
    setOpen("rate")
  }

  // PRO-1177: no dish yet → «Sin plato todavía», the same sheet as «no hay», plus «Quitar».
  if (dishes.length === 0) {
    return (
      <NoDishSheets
        open={open}
        setOpen={setOpen}
        where="vacio"
        meal={ctx.meal}
        day={ctx.day}
        eyebrow={eyebrow}
        pickerTitle={`${label} del ${ctx.dayLabel}`}
        busy={ctx.isRegenerating}
        showWeekTypeLink={Boolean(handlers.saveToWeekType)}
        onPick={handlers.pickRecipe}
        onPickAuto={(dishType) => handlers.fill(dishType)}
        onNote={handlers.replaceWithNote}
        onDone={(recipeId, place) => handlers.addDish({ kind: "recipe", recipeId, variant: place })}
        onRemove={handlers.remove}
      />
    )
  }

  return (
    <>
      {plate && first ? (
        /* 2026-12-11: one dish — only what fits the day (`plateSheetOptions`). */
        <MenuSheet
          open={open === "actions"}
          onClose={close}
          eyebrow={eyebrow}
          title={dishName0}
          sheet="comida"
          media={first.imageUrl ? <DishThumb src={first.imageUrl} /> : undefined}
        >
          {/* PRO-259: why Mimo chose it — only menus from the planner carry it. A grey line, not a card. */}
          {first.why && (
            <p data-testid="dish-why" className="-mt-1 mb-3 text-[13.5px] leading-snug text-ink-muted">
              <span className="sr-only">Por qué te lo propongo: </span>
              {first.why}
            </p>
          )}
          <PlateSheetBody
            plate={plate}
            ctx={ctx}
            dish={first}
            busy={Boolean(ctx.isRegenerating) || swapping}
            swapping={swapping}
            onPick={() => openPicker("picker")}
            onSwap={swapMeal}
            onChange={() => setOpen("change")}
            onEnCasa={() => setOpen("done")}
            onMore={() => setOpen("more")}
            onNotHome={() => setOpen("confirmRemove")}
            onServings={handlers.setServings}
            onRepeat={repeatSoon}
            onAskRating={askRating}
            onClose={close}
          />
        </MenuSheet>
      ) : (
        <MenuSheet open={open === "actions"} onClose={close} eyebrow={heading.eyebrow} title={heading.title} sheet={sheet}>
          {heading.subtitle && (
            <p data-testid="meal-sheet-subtitle" className="-mt-1 mb-3 text-[13.5px] leading-snug text-ink-muted">
              {heading.subtitle}
            </p>
          )}

          {multi && (
            <DishList
              dishes={dishes}
              onOpenRecipe={(id) => router.push(slotRecipeHref(id, ctx))}
              onOptions={openDish}
              onReorder={handlers.reorderDish}
            />
          )}

          <div className="flex flex-col gap-0.5" data-testid="meal-sheet-first">
            <SheetAction
              icon={Plus}
              label="Añadir plato"
              action="anadir_plato"
              hint="Otro plato o una nota en esta comida"
              onClick={() => setOpen("addDish")}
            />
            {first && (has("cocinada") || has("desmarcar_cocinada")) && (
              <CookedAction
                recipeIds={mealCookRecipeIds(ctx.slot)}
                label={`Marcar la ${label.toLowerCase()} como cocinada`}
                ctx={ctx}
                onAskRating={askRating}
                onUnmarked={close}
              />
            )}
            <SheetAction
              icon={MoreHorizontal}
              label="Más opciones"
              action="mas_opciones"
              hint={moreHint(opts.more)}
              onClick={() => setOpen("more")}
            />
          </div>

          <div className="mt-1 border-t border-border-soft pt-1">
            <SheetAction
              icon={Trash2}
              label={notHomeLabel(ctx.meal)}
              action="quitar_comida"
              hint={`Solo este ${ctx.dayLabel}`}
              destructive
              onClick={() => setOpen("confirmRemove")}
            />
          </div>
        </MenuSheet>
      )}

      {/* Today's «Cambiar» of a one-dish meal: the same two ways as a day to come. */}
      {plate && (
        <MenuSheet open={open === "change"} onClose={close} eyebrow={eyebrow} title="Cambiar" sheet="comida">
          <div className="flex gap-2" data-testid="meal-sheet-change">
            <PlateButton
              label="Elegir otro"
              action="elegir_receta"
              variant="ink"
              icon={Replace}
              disabled={Boolean(ctx.isRegenerating) || swapping}
              onClick={() => openPicker("picker")}
            />
            <PlateButton
              label={swapping ? "Buscando…" : "Que elija Mimo"}
              action="cambiar_azar"
              variant="outline"
              icon={Shuffle}
              disabled={Boolean(ctx.isRegenerating) || swapping}
              onClick={swapMeal}
            />
          </div>
        </MenuSheet>
      )}

      {plate && first ? (
        /* «Más» of a one-dish meal: «‹ <dish>» goes back. */
        <MenuSheet open={open === "more"} onClose={close} title="Más" sheet="comida">
          <button
            type="button"
            onClick={() => setOpen("actions")}
            aria-label={`Volver a ${dishName0}`}
            className="-mt-2 mb-2 flex min-h-[44px] max-w-full items-center gap-1 rounded-full pr-3 text-[14px] text-ink-soft transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
          >
            <ChevronLeft size={18} className="shrink-0" />
            <span className="truncate">{dishName0}</span>
          </button>
          <div className="flex flex-col gap-0.5" data-testid="meal-sheet-more">
            <SheetAction
              icon={Plus}
              label="Añadir otro plato"
              action="anadir_plato"
              hint="Un segundo plato, un postre o una nota"
              onClick={() => setOpen("addDish")}
            />
            {plate.more.includes("en_casa") && (
              <SheetAction
                icon={Package}
                label="Ya lo tengo en casa"
                action="ya_hecho"
                hint="Sobras, táper o congelado: no va a la compra"
                onClick={() => setOpen("done")}
              />
            )}
            {plate.more.includes("fijar") && (
              <SheetSwitch
                icon={locked ? Lock : Unlock}
                label="Que no cambie si rehago la semana"
                hint={locked ? "Se queda aunque rehagas la semana" : "Cambiará si rehaces la semana"}
                on={locked}
                testId="meal-keep"
                onToggle={handlers.toggleLock}
              />
            )}
            {plate.more.includes("semana_tipo") && handlers.saveToWeekType && (
              <SheetAction
                icon={CalendarDays}
                label={`Que sea así todos ${everyWeekday(ctx.day)}`}
                action="semana_tipo"
                hint="Se guarda en tu semana tipo"
                onClick={() => setOpen("weekType")}
              />
            )}
            {plate.more.includes("lote_si") && (
              <SheetAction
                icon={CookingPot}
                label="Lo cocino en el lote del domingo"
                action="lote_si"
                hint="El domingo sale «Cocinas hoy» y este día, de táper; sigue en la compra"
                onClick={() => {
                  handlers.setBatch?.(0, true)
                  close()
                }}
              />
            )}
            {plate.more.includes("lote_no") && (
              <SheetAction
                icon={CookingPot}
                label="Lo cocino su día"
                action="lote_no"
                hint="Deja de salir en el lote"
                onClick={() => {
                  handlers.setBatch?.(0, false)
                  close()
                }}
              />
            )}
            {plate.more.includes("no_gusta") && (
              <SheetAction
                icon={ThumbsDown}
                label="No nos gusta esta receta"
                action="no_gusta"
                hint="No volverá a salir en tus menús"
                onClick={dislike}
              />
            )}
          </div>
        </MenuSheet>
      ) : (
        /* «Más opciones» of a multi-dish meal: comensales, ya lo tengo en casa, que no cambie al rehacer la semana. */
        <MenuSheet open={open === "more"} onClose={close} eyebrow={eyebrow} title="Más opciones" sheet={sheet}>
          <div className="flex flex-col gap-0.5" data-testid="meal-sheet-more">
            <DinerStepper
              value={ctx.slot.servings ?? null}
              fallback={ctx.defaultDiners}
              onChange={handlers.setServings}
            />
            {opts.more.includes("ya_hecho") && (
              <SheetAction
                icon={Package}
                label="Ya lo tengo en casa"
                action="ya_hecho"
                hint="Sobras, táper o congelado: no va a la compra"
                onClick={() => setOpen("done")}
              />
            )}
            {opts.more.includes("fijar") && (
              <SheetAction
                icon={locked ? Lock : Unlock}
                label="Que no cambie si rehago la semana"
                action={locked ? "desfijar" : "fijar"}
                hint={locked ? "Sí: se queda aunque rehagas la semana · toca para quitarlo" : "Cambiará si rehaces la semana"}
                pressed={locked}
                testId="meal-keep"
                onClick={() => {
                  handlers.toggleLock()
                  close()
                }}
              />
            )}
            {opts.more.includes("semana_tipo") && handlers.saveToWeekType && (
              <SheetAction
                icon={CalendarDays}
                label="Guardar en mi semana tipo"
                action="semana_tipo"
                hint={`Lo de esta comida, ${everyWeekday(ctx.day)}`}
                onClick={() => setOpen("weekType")}
              />
            )}
          </div>
        </MenuSheet>
      )}

      {/* «Guardar en mi semana tipo» (PRO-1186): what this meal is, or another type. */}
      {handlers.saveToWeekType && (
        <WeekTypeSaveSheet
          open={open === "weekType"}
          onClose={close}
          eyebrow={eyebrow}
          sheet={sheet}
          intro={`${capitalise(everyWeekday(ctx.day))}, ${label.toLowerCase()}: todas las semanas.`}
          slot={ctx.slot}
          onSave={(option) => {
            handlers.saveToWeekType?.(option)
            close()
          }}
        />
      )}

      {/* «Ya lo tengo en casa» («Ya está hecho / táper» until 2026-12-11): lo que no se compra. */}
      <MenuSheet open={open === "done"} onClose={close} eyebrow={eyebrow} title="Ya lo tengo en casa" sheet={sheet}>
        <div className="flex flex-col gap-0.5" data-testid="meal-sheet-done">
          {doneList.includes("sobras_si") && (
            <SheetAction
              icon={History}
              label="Lo tengo hecho (nevera, congelador…)"
              action="sobras_si"
              hint="No suma a la compra"
              onClick={() => {
                handlers.setCooked(0, true)
                close()
              }}
            />
          )}
          {doneList.includes("sobras_no") && (
            <SheetAction
              icon={History}
              label="No lo tengo hecho"
              action="sobras_no"
              hint="Vuelve a sumar a la compra"
              onClick={() => {
                handlers.setCooked(0, false)
                close()
              }}
            />
          )}
          {doneList.includes("taper_si") && ctx.taperFrom && (
            <SheetAction
              icon={Package}
              label="Sobras de la cena de ayer"
              action="taper_si"
              hint={`${ctx.taperFrom.recipeName}, cena del ${ctx.taperFrom.dayLabel}: se hace una ración más`}
              onClick={() => {
                handlers.setTaper?.(true)
                close()
              }}
            />
          )}
          {doneList.includes("taper_no") && (
            <SheetAction
              icon={Package}
              label="Quitar táper"
              action="taper_no"
              hint="La comida queda vacía para poner otra cosa"
              onClick={() => {
                handlers.setTaper?.(false)
                close()
              }}
            />
          )}
        </div>
      </MenuSheet>
      {rateDish && (
        <RatingPromptSheet
          recipeId={open === "rate" ? rateDish.recipeId : null}
          recipeName={rateDish.recipeName}
          onDone={close}
        />
      )}

      {/* PRO-1176: the «···» of one dish of a multi-dish meal. */}
      <DishSheet
        open={open === "dish"}
        onClose={close}
        eyebrow={eyebrow}
        dish={dish}
        recipeHref={dish?.kind === "recipe" ? slotRecipeHref(dish.recipeId, ctx) : undefined}
        options={dish ? dishSheetOptions(dish, { feedsLeftovers: ctx.feedsLeftovers }) : []}
        disabled={ctx.isRegenerating}
        swapping={swapping}
        onSwap={swapDish}
        onChange={() => openPicker("dishPicker")}
        onCooked={(on) => {
          if (dishAt != null) handlers.setCooked(dishAt, on)
          close()
        }}
        onBan={() => setOpen("confirmBanDish")}
        onRemove={() => {
          if (dishAt != null) handlers.removeDish(dishAt)
          close()
        }}
        onSaveNote={(text) => {
          if (dishAt != null) handlers.editNote(dishAt, text)
          close()
        }}
      />
      {dish?.kind === "recipe" && (
        <ConfirmSheet
          open={open === "confirmBanDish"}
          onClose={close}
          onConfirm={() => dishAt != null && handlers.banDish(dishAt, dish.recipeId)}
          eyebrow={eyebrow}
          title={`¿No poner «${dish.recipeName ?? "esta receta"}» más esta semana?`}
          message="Pondremos otra receta en su lugar y no volverá a salir esta semana."
          confirmLabel="No ponerla"
        />
      )}
      {/* The red «Hoy no comemos en casa»: the meal leaves this day (and the list), as «Quitar comida» did. */}
      <ConfirmSheet
        open={open === "confirmRemove"}
        onClose={close}
        onConfirm={handlers.remove}
        eyebrow={eyebrow}
        title={`¿${notHomeLabel(ctx.meal)}?`}
        message={`Solo este ${ctx.dayLabel}: sale del menú y de la compra. Tus preferencias no cambian.`}
        confirmLabel="Quitar"
      />

      {typeof document !== "undefined" &&
        createPortal(
          <>
            <RecipePickerSheet
              open={open === "picker"}
              onClose={close}
              title={`${label} del día`}
              subtitle={first?.recipeName ? `Ahora: ${first.recipeName}` : "Sin plato"}
              notice={pickerNotice}
              onPick={(picked) => {
                handlers.pickRecipe(picked.id)
                close()
                announceSwap({ recipeId: picked.id, recipeName: picked.name })
              }}
              onUseText={(text) => {
                handlers.replaceWithNote(text)
                close()
              }}
              // PRO-1175: «Que elija Mimoia» with its type chip; it counts as `cambiar_azar`, as it did.
              onPickAuto={async (dishType) => {
                trackSheetAction(sheet, "cambiar_azar")
                const after = await handlers.regenerate(dishType)
                close()
                announceSwap(swappedRecipe(after, ctx.day, ctx.meal))
              }}
            />
            {/* PRO-1176: «Cambiar este plato» — the same picker, on that dish only. */}
            <RecipePickerSheet
              open={open === "dishPicker"}
              onClose={close}
              title={`${(dish && courseLabel(dish)) ?? "Plato"} · ${label.toLowerCase()} del día`}
              subtitle={dish ? `Ahora: ${dishName(dish)}` : undefined}
              notice={pickerNotice}
              onPick={(picked) => {
                trackSheetAction("plato", "elegir_receta")
                if (dishAt != null) handlers.pickDishRecipe(dishAt, picked.id)
                close()
              }}
              onPickAuto={async (dishType) => {
                trackSheetAction("plato", "cambiar_azar")
                if (dishAt != null) await handlers.regenerateDish(dishAt, dishType)
                close()
              }}
            />
            <AddDishSheet
              open={open === "addDish"}
              onClose={close}
              slotLabel={`${label} del día`}
              onPickAleatorio={handlers.addRandomDish}
              onPickRecipe={(recipeId) => handlers.addDish({ kind: "recipe", recipeId })}
              onAddNote={(text) => handlers.addDish({ kind: "note", text })}
            />
          </>,
          document.body,
        )}
    </>
  )
}

/** The hint of «Más opciones»: what's inside, in a few words. */
function moreHint(more: readonly string[]): string {
  const parts = ["Comensales"]
  if (more.includes("ya_hecho")) parts.push("ya lo tengo en casa")
  if (more.includes("fijar")) parts.push("que no cambie")
  if (more.includes("semana_tipo")) parts.push("semana tipo")
  return parts.join(", ")
}

const capitalise = (s: string) => (s ? s[0].toLocaleUpperCase("es") + s.slice(1) : s)

/* ── «Guardar en mi semana tipo» (PRO-1186): the meal's dish types, «Siempre
 *    esta receta» or the written dish (`weekTypeChoices`), and «Otro tipo de
 *    plato» with every type by family. */
function WeekTypeSaveSheet({
  open,
  onClose,
  eyebrow,
  sheet,
  intro,
  slot,
  onSave,
}: {
  open: boolean
  onClose: () => void
  eyebrow: string
  sheet: React.ComponentProps<typeof MenuSheet>["sheet"]
  intro: string
  slot: MealSlot
  onSave: (option: WeekTypeOption) => void
}) {
  const choices = useMemo(() => weekTypeChoices(slot).map((c) => ({ ...c, Icon: iconFor(iconOfOption(c.option)) })), [slot])
  const [others, setOthers] = useState(false)
  useEffect(() => {
    if (!open) setOthers(false)
  }, [open])
  const showTypes = others || choices.length === 0
  return (
    <MenuSheet open={open} onClose={onClose} eyebrow={eyebrow} title="Guardar en mi semana tipo" sheet={sheet}>
      <p className="-mt-1 mb-3 text-[13.5px] leading-snug text-ink-muted">{intro}</p>
      <div className="flex flex-col gap-0.5" data-testid="week-type-choices">
        {choices.map((c, i) => (
          <SheetAction key={i} icon={c.Icon} label={c.label} hint={c.hint} onClick={() => onSave(c.option)} />
        ))}
        {choices.length > 0 && !others && (
          <SheetAction icon={MoreHorizontal} label="Otro tipo de plato" hint="Legumbres, pescado, pizza…" onClick={() => setOthers(true)} />
        )}
      </div>
      {showTypes && (
        <div className="mt-3 space-y-4" data-testid="week-type-all-types">
          <DishTypeChips onPick={(type) => onSave({ kind: "type", type })} />
        </div>
      )}
    </MenuSheet>
  )
}

/** A `DishTypeIcon` with the props `SheetAction` passes to its icon. */
function iconFor(type: string) {
  return function WeekTypeOptionIcon({ size, className }: { size?: number; className?: string }) {
    return <DishTypeIcon type={type} size={size} className={className} />
  }
}

/* ── "Marcar como cocinada" — records a cook event with the slot as context
 *    and marks the slot eaten (PRO-185), so the card shows «✓ Comido». An
 *    eaten slot (also when Mimo marked it) can be unmarked. With several
 *    dishes it records every recipe of the meal (PRO-1176); «¿Qué tal?» asks
 *    about the first the API asks for. Only mounted inside an open sheet, so
 *    the cook stats are asked for then. */
function useMarkCooked(ctx: SlotContext, recipeIds: string[], onAskRating: (recipeId: string) => void) {
  const single = recipeIds.length === 1
  const { data } = useRecipeCookStats(single ? recipeIds[0] : undefined)
  const record = useRecordCook()
  const setEaten = useSetSlotEaten()
  const [saving, setSaving] = useState(false)
  const slotKey = { menuId: ctx.menuId, day: ctx.day, meal: ctx.meal }
  const mark = async () => {
    setEaten.mutate({ ...slotKey, eaten: true })
    setSaving(true)
    try {
      const results = await Promise.allSettled(
        recipeIds.map((recipeId) => record.mutateAsync({ recipeId, menuId: ctx.menuId, dayIndex: ctx.day, meal: ctx.meal })),
      )
      // «¿Qué tal?» (PRO-110) replaces this sheet when the API asks for it.
      const ask = results.findIndex((r) => r.status === "fulfilled" && r.value.askRating)
      if (ask >= 0) onAskRating(recipeIds[ask])
    } finally {
      setSaving(false)
    }
  }
  const unmark = (onDone?: () => void) => setEaten.mutate({ ...slotKey, eaten: false }, { onSuccess: onDone })
  return { count: data?.count ?? 0, saving, unmarking: setEaten.isPending, mark, unmark }
}

/** «Marcar la comida como cocinada» of a multi-dish meal, or «Desmarcar». */
function CookedAction({
  recipeIds,
  label,
  ctx,
  onAskRating,
  onUnmarked,
}: {
  recipeIds: string[]
  label: string
  ctx: SlotContext
  onAskRating: (recipeId: string) => void
  onUnmarked: () => void
}) {
  const cooked = useMarkCooked(ctx, recipeIds, onAskRating)
  const single = recipeIds.length === 1
  if (ctx.slot.eaten) {
    return (
      <SheetAction
        icon={RotateCcw}
        label={cooked.unmarking ? "Guardando…" : "Desmarcar"}
        action="desmarcar_cocinada"
        hint="Comido · vuelve a quedar por cocinar"
        disabled={cooked.unmarking}
        onClick={() => cooked.unmark(onUnmarked)}
      />
    )
  }
  return (
    <SheetAction
      icon={ChefHat}
      label={cooked.saving ? "Guardando…" : label}
      action="cocinada"
      hint={single ? (cooked.count > 0 ? `La has cocinado ${cooked.count} ${cooked.count === 1 ? "vez" : "veces"}` : undefined) : `Apunta sus ${recipeIds.length} recetas`}
      disabled={cooked.saving}
      onClick={cooked.mark}
    />
  )
}

/* ── The sheet of a one-dish meal (2026-12-11), by day (`plateSheetOptions`):
 *    big buttons on top, then rows, then the red «Hoy no comemos en casa». */
function PlateSheetBody({
  plate,
  ctx,
  dish,
  busy,
  swapping,
  onPick,
  onSwap,
  onChange,
  onEnCasa,
  onMore,
  onNotHome,
  onServings,
  onRepeat,
  onAskRating,
  onClose,
}: {
  plate: PlateSheet
  ctx: SlotContext
  dish: RecipeDish
  busy: boolean
  swapping: boolean
  onPick: () => void
  onSwap: () => void
  onChange: () => void
  onEnCasa: () => void
  onMore: () => void
  onNotHome: () => void
  onServings: (servings: number | null) => void
  onRepeat: () => void
  onAskRating: (recipeId: string) => void
  onClose: () => void
}) {
  const cooked = useMarkCooked(ctx, [dish.recipeId], onAskRating)
  const has = (t: (typeof plate.top)[number]) => plate.top.includes(t)
  const row = (r: (typeof plate.rows)[number]) => plate.rows.includes(r)
  const past = has("cocinamos")
  const eaten = Boolean(ctx.slot.eaten)
  return (
    <div data-testid="meal-sheet-first">
      {past && <p className="mb-2 font-serif-text text-[17px] font-[600] text-ink">¿Qué tal fue?</p>}
      {plate.top.length > 0 && (
        <div className="mb-2 flex gap-2" data-testid="meal-sheet-top">
          {has("elegir_otro") && (
            <PlateButton label="Elegir otro" action="elegir_receta" variant="ink" icon={Replace} disabled={busy} onClick={onPick} />
          )}
          {has("que_elija_mimo") && (
            <PlateButton
              label={swapping ? "Buscando…" : "Que elija Mimo"}
              action="cambiar_azar"
              variant="outline"
              icon={Shuffle}
              disabled={busy}
              onClick={onSwap}
            />
          )}
          {has("cocinar") && (
            <PlateButton
              label="Empezar a cocinar"
              action="cocinar"
              variant="forest"
              icon={Play}
              href={cookHref(dish.recipeId, slotServings(ctx), { menuId: ctx.menuId, day: ctx.day, meal: ctx.meal })}
            />
          )}
          {has("cocinada") && (
            <PlateButton
              label={cooked.saving ? "Guardando…" : "Ya la hemos hecho"}
              action="cocinada"
              variant={has("cocinar") ? "outline" : "ink"}
              icon={Check}
              disabled={cooked.saving}
              onClick={cooked.mark}
            />
          )}
          {has("desmarcar_cocinada") && (
            <PlateButton
              label={cooked.unmarking ? "Guardando…" : "No la hemos hecho"}
              action="desmarcar_cocinada"
              variant="outline"
              icon={RotateCcw}
              disabled={cooked.unmarking}
              onClick={() => cooked.unmark(onClose)}
            />
          )}
          {has("cocinamos") && (
            <PlateButton
              label={cooked.saving ? "Guardando…" : "La cocinamos"}
              action="cocinamos"
              variant="ink"
              icon={Check}
              pressed={eaten}
              disabled={cooked.saving}
              // Already marked: nothing to do but close.
              onClick={eaten ? onClose : cooked.mark}
            />
          )}
          {has("otra_cosa") && (
            <PlateButton
              label="Comimos otra cosa"
              action="otra_cosa"
              variant="outline"
              icon={RotateCcw}
              disabled={cooked.unmarking}
              // Marked eaten: back to not cooked. Not marked: it stays so.
              onClick={eaten ? () => cooked.unmark(onClose) : onClose}
            />
          )}
        </div>
      )}
      <div className="flex flex-col gap-0.5">
        {row("cambiar") && (
          <SheetAction icon={Replace} label="Cambiar" action="cambiar" hint="Elegir otro o que elija Mimo" disabled={busy} onClick={onChange} />
        )}
        {row("comensales") && (
          <DinersInline
            value={ctx.slot.servings ?? null}
            fallback={ctx.defaultDiners}
            hint={ctx.when === "today" ? "Las cantidades de la receta se ajustan" : "La compra se ajusta sola"}
            onChange={onServings}
          />
        )}
        {row("en_casa") && (
          <SheetAction icon={Package} label="Ya lo tengo en casa" action="ya_hecho" hint="Sobras, táper o congelado: no va a la compra" onClick={onEnCasa} />
        )}
        {row("mas") && <SheetAction icon={MoreHorizontal} label="Más" action="mas_opciones" hint={plateMoreHint(plate.more, ctx.day)} onClick={onMore} />}
        {row("repetir") && (
          <SheetAction icon={Repeat} label="Repetirla pronto" action="repetir" hint="Saldrá más a menudo en tus menús" onClick={onRepeat} />
        )}
      </div>
      {plate.notHome && (
        <div className="mt-1 border-t border-border-soft pt-1">
          <SheetAction
            icon={Trash2}
            label={notHomeLabel(ctx.meal)}
            action="quitar_comida"
            hint={`Solo este ${ctx.dayLabel}`}
            destructive
            onClick={onNotHome}
          />
        </div>
      )}
    </div>
  )
}

/** One of the big buttons on top of a one-dish meal's sheet: ink or forest filled, or outlined. */
function PlateButton({
  label,
  action,
  variant,
  icon: Icon,
  onClick,
  href,
  disabled,
  pressed,
}: {
  label: string
  action: MenuSheetAction
  variant: "ink" | "forest" | "outline"
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>
  onClick?: () => void
  href?: string
  disabled?: boolean
  pressed?: boolean
}) {
  const track = useSheetTracker()
  const cls = `flex min-h-[52px] min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-4 text-center text-[15px] font-semibold leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50 ${
    variant === "ink"
      ? "bg-ink text-cream hover:bg-forest"
      : variant === "forest"
        ? "bg-forest text-cream hover:bg-ink"
        : "border border-ink bg-paper text-ink hover:bg-cream-deep"
  }`
  const body = (
    <>
      <Icon size={16} strokeWidth={2} className="shrink-0" />
      <span>{label}</span>
    </>
  )
  if (href) {
    return (
      <Link href={href} onClick={() => track(action)} className={cls}>
        {body}
      </Link>
    )
  }
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={pressed}
      onClick={() => {
        track(action)
        onClick?.()
      }}
      className={cls}
    >
      {body}
    </button>
  )
}

/** A switch row: «Que no cambie si rehago la semana» (the lock), on or off; the sheet stays open. */
function SheetSwitch({
  icon: Icon,
  label,
  hint,
  on,
  testId,
  onToggle,
}: {
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>
  label: string
  hint: string
  on: boolean
  testId?: string
  onToggle: () => void
}) {
  const track = useSheetTracker()
  const labelId = useId()
  const hintId = useId()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelId}
      aria-describedby={hintId}
      data-testid={testId}
      onClick={() => {
        track(on ? "desfijar" : "fijar")
        onToggle()
      }}
      className="flex min-h-[52px] w-full items-center gap-3.5 rounded-2xl px-3 text-left text-ink transition-colors hover:bg-cream-deep focus-visible:outline-2 focus-visible:outline-ink"
    >
      <Icon size={20} strokeWidth={1.7} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span id={labelId} className="block text-[15px] font-medium leading-tight">
          {label}
        </span>
        <span id={hintId} className="mt-0.5 block text-[12.5px] leading-snug text-ink-soft">
          {hint}
        </span>
      </span>
      <span aria-hidden="true" className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-forest" : "bg-border"}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-paper shadow transition-transform ${on ? "translate-x-[22px]" : "translate-x-0.5"}`} />
      </span>
    </button>
  )
}

/** The dish's small photo next to the sheet's title. */
function DishThumb({ src }: { src: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" onError={() => setFailed(true)} className="h-14 w-14 shrink-0 rounded-2xl bg-cream-deep object-cover" />
}

/* ── «Cuántos sois» in the one-dish sheet (2026-12-11): − N + in the row, no other sheet.
 *    The meal's own diners (`servings`), like «Comensales» did. */
function DinersInline({
  value,
  fallback,
  hint,
  onChange,
}: {
  value: number | null
  fallback: number
  hint: string
  onChange: (next: number | null) => void
}) {
  const effective = value ?? fallback
  const clamp = (n: number) => Math.max(1, Math.min(24, n))
  const track = useSheetTracker()
  const btn =
    "flex h-11 w-11 items-center justify-center rounded-full border border-border bg-paper text-ink transition-colors hover:bg-cream-deep disabled:cursor-not-allowed disabled:opacity-40"
  return (
    <div className="flex min-h-[56px] items-center justify-between gap-3 rounded-2xl px-3" data-testid="diners-inline">
      <div className="flex min-w-0 items-center gap-3.5 text-ink">
        <Users size={20} strokeWidth={1.7} className="shrink-0" />
        <div className="min-w-0">
          <p className="text-[15px] font-medium leading-tight">Cuántos sois</p>
          <p className="text-[12.5px] leading-snug text-ink-soft">{hint}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          aria-label="Menos comensales"
          disabled={effective <= 1}
          onClick={() => {
            track("comensales_menos")
            onChange(clamp(effective - 1))
          }}
          className={btn}
        >
          <Minus size={16} />
        </button>
        <span className="w-7 text-center font-serif-text text-[19px] font-[650] text-ink" aria-live="polite" data-testid="diners-label">
          {effective}
        </span>
        <button
          type="button"
          aria-label="Más comensales"
          disabled={effective >= 24}
          onClick={() => {
            track("comensales_mas")
            onChange(clamp(effective + 1))
          }}
          className={btn}
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  )
}

/* ── Dishes of a multi-dish / note slot (PRO-1176): a row per dish, drag ⠿ to
 *    reorder; a tap opens the recipe and its «···» opens the dish's sheet. */
function DishList({
  dishes,
  onOpenRecipe,
  onOptions,
  onReorder,
}: {
  dishes: Dish[]
  onOpenRecipe: (recipeId: string) => void
  onOptions: (position: number) => void
  onReorder: (from: number, to: number) => void
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const ids = dishes.map((_, i) => `dish-${i}`)
  const track = useSheetTracker()
  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return
    const from = ids.indexOf(String(e.active.id))
    const to = ids.indexOf(String(e.over.id))
    if (from >= 0 && to >= 0) {
      track("ordenar_platos")
      onReorder(from, to)
    }
  }
  return (
    <div className="mb-3" data-testid="meal-dishes">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">
            {dishes.map((dish, i) => (
              <SortableDish
                key={ids[i]}
                id={ids[i]}
                dish={dish}
                // PRO-1174: each dish's own options count as the `plato` sheet.
                onOpen={
                  dish.kind === "recipe"
                    ? () => {
                        trackSheetAction("plato", "ver_receta")
                        onOpenRecipe(dish.recipeId)
                      }
                    : undefined
                }
                onOptions={() => onOptions(i)}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>
  )
}

function SortableDish({ id, dish, onOpen, onOptions }: { id: string; dish: Dish; onOpen?: () => void; onOptions: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}
      className="flex items-center gap-1"
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Arrastrar para ordenar: ${dishName(dish)}`}
        className="flex h-11 w-8 shrink-0 cursor-grab items-center justify-center text-ink-light touch-none"
      >
        <GripVertical size={16} />
      </button>
      <div className="min-w-0 flex-1">
        <DishRow dish={dish} onOpen={onOpen} onOptions={onOptions} />
      </div>
    </li>
  )
}

/* ── The dish's sheet (PRO-1176): what is of that dish only. A recipe:
 *    «Cámbialo por otro», «Elegir yo», Ver receta, Ya lo tengo en casa (or back to the list),
 *    No lo pongas más esta semana, Quitar este plato. A note: editar, quitar. */
function DishSheet({
  open,
  onClose,
  eyebrow,
  dish,
  recipeHref,
  options,
  disabled,
  swapping,
  onSwap,
  onChange,
  onCooked,
  onBan,
  onRemove,
  onSaveNote,
}: {
  open: boolean
  onClose: () => void
  eyebrow: string
  dish: Dish | null
  recipeHref?: string
  options: DishSheetOption[]
  disabled?: boolean
  swapping?: boolean
  onSwap: () => void
  onChange: () => void
  onCooked: (on: boolean) => void
  onBan: () => void
  onRemove: () => void
  onSaveNote: (text: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState("")
  useEffect(() => {
    if (!open) setEditing(false)
  }, [open])
  const has = (o: DishSheetOption) => options.includes(o)
  const course = dish ? courseLabel(dish) : null
  const isNote = dish?.kind === "note"
  return (
    <MenuSheet
      open={open && dish != null}
      onClose={onClose}
      eyebrow={course ? `${course} · ${eyebrow}` : eyebrow}
      title={dish ? dishName(dish) : ""}
      sheet="plato"
    >
      <div className="flex flex-col gap-0.5" data-testid="dish-sheet">
        {has("cambiar_otro") && (
          <SheetAction
            icon={Shuffle}
            label={swapping ? "Buscando otro…" : "Cámbialo por otro"}
            action="cambiar_azar"
            hint="Solo este plato; elige Mimoia, sin preguntarte nada"
            disabled={disabled || swapping}
            onClick={onSwap}
          />
        )}
        {has("cambiar_plato") && (
          <SheetAction
            icon={Replace}
            label="Elegir yo"
            action="elegir_receta"
            hint="Busca o filtra por tipo, solo para este plato"
            disabled={disabled || swapping}
            onClick={onChange}
          />
        )}
        {has("ver_receta") && recipeHref && <SheetAction icon={BookOpen} label="Ver receta" action="ver_receta" href={recipeHref} />}
        {has("ya_hecho") && (
          <SheetAction
            icon={Package}
            label="Ya lo tengo en casa"
            action="sobras_si"
            hint="Sobras, táper o congelado: no va a la compra"
            onClick={() => onCooked(true)}
          />
        )}
        {has("no_hecho") && (
          <SheetAction icon={History} label="No lo tengo hecho" action="sobras_no" hint="Vuelve a sumar a la compra" onClick={() => onCooked(false)} />
        )}
        {has("vetar") && (
          <SheetAction icon={Ban} label="No lo pongas más esta semana" action="vetar" hint="Pondremos otro en su lugar" onClick={onBan} />
        )}
        {has("editar_nota") && isNote && !editing && (
          <SheetAction
            icon={Pencil}
            label="Editar nota"
            hint="«Pan», «cenamos fuera»…"
            onClick={() => {
              setText(dish.text)
              setEditing(true)
            }}
          />
        )}
        {editing && (
          <form
            className="flex items-center gap-2 px-3 py-2"
            onSubmit={(e) => {
              e.preventDefault()
              const t = text.trim().slice(0, 120)
              if (t) {
                trackSheetAction("plato", "editar_nota")
                onSaveNote(t)
              }
            }}
          >
            <input
              autoFocus
              aria-label="Nota"
              value={text}
              maxLength={120}
              onChange={(e) => setText(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-border bg-paper px-3 py-2.5 text-[15px] text-ink focus:border-ink focus:outline-none"
            />
            <button
              type="submit"
              className="h-11 shrink-0 rounded-full bg-ink px-5 text-[14px] font-semibold text-cream transition-colors hover:bg-forest"
            >
              Guardar
            </button>
          </form>
        )}
      </div>
      {has("quitar_plato") && (
        <div className="mt-1 border-t border-border-soft pt-1">
          <SheetAction
            icon={Trash2}
            label={isNote ? "Quitar nota" : "Quitar este plato"}
            action="quitar_plato"
            hint="El resto de la comida se queda"
            destructive
            onClick={onRemove}
          />
        </div>
      )}
    </MenuSheet>
  )
}

/* ── Per-slot diner override. `null` = no override (household default).
 *    The number is in the text («Comensales: 4», PRO-1175). */
function DinerStepper({
  value,
  fallback,
  onChange,
}: {
  value: number | null
  fallback: number
  onChange: (next: number | null) => void
}) {
  const effective = value ?? fallback
  const hasOverride = value != null
  const clamp = (n: number) => Math.max(1, Math.min(24, n))
  const track = useSheetTracker()
  return (
    <div className="flex min-h-[56px] items-center justify-between gap-3 rounded-2xl px-3">
      <div className="flex items-center gap-3.5 text-ink">
        <Users size={20} strokeWidth={1.7} />
        <div>
          <p className="text-[15px] font-medium leading-tight" aria-live="polite" data-testid="diners-label">
            Comensales: {effective}
          </p>
          <p className="text-[12.5px] text-ink-soft">
            {hasOverride ? "Solo hoy" : "Los de tu casa"}
            {hasOverride && (
              <>
                {" · "}
                <button
                  type="button"
                  onClick={() => {
                    track("comensales_quitar")
                    onChange(null)
                  }}
                  className="underline underline-offset-2 hover:text-terracotta-deep"
                >
                  Quitar
                </button>
              </>
            )}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Menos comensales"
          disabled={effective <= 1}
          onClick={() => {
            track("comensales_menos")
            onChange(clamp(effective - 1))
          }}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-paper text-ink transition-colors hover:bg-cream-deep disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus size={16} />
        </button>
        <button
          type="button"
          aria-label="Más comensales"
          disabled={effective >= 24}
          onClick={() => {
            track("comensales_mas")
            onChange(clamp(effective + 1))
          }}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-paper text-ink transition-colors hover:bg-cream-deep disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  )
}
