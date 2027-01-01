"use client"

/**
 * Bottom sheet (mobile) / centred dialog (lg+) used by /menu for the week
 * options and the per-meal options.
 *
 * Portalled to document.body: the app shell wraps pages in transformed
 * motion containers (PageTransition, SwipeNavigator) and a `position: fixed`
 * child of a transformed ancestor is positioned against that ancestor, not
 * the viewport. Escape closes it, focus moves into the panel on open and
 * back to the trigger on close. Under prefers-reduced-motion it only fades.
 */
import { createContext, useCallback, useContext, useEffect, useId, useRef, type ReactNode } from "react"
import Link from "next/link"
import { createPortal } from "react-dom"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { X } from "lucide-react"
import type { MenuSheetAction, MenuSheetName } from "@ona/shared"
import { trackSheetAction } from "@/lib/usageEvents"

/** PRO-1174: the sheet a `SheetAction` is in, for its `menu_sheet_action` event. */
const SheetNameContext = createContext<MenuSheetName | null>(null)

/** Counts an option of the sheet around it (`MenuSheet sheet=…`); outside one, nothing. */
export function useSheetTracker(): (action: MenuSheetAction) => void {
  const sheet = useContext(SheetNameContext)
  return useCallback((action: MenuSheetAction) => {
    if (sheet) trackSheetAction(sheet, action)
  }, [sheet])
}

interface Props {
  open: boolean
  onClose: () => void
  /** Small uppercase kicker above the title. */
  eyebrow?: string
  title: ReactNode
  children: ReactNode
  /** Stacking layer; cook mode (z-[100]) needs a higher one. */
  layerClassName?: string
  /** PRO-1174: which menu sheet this is; its `SheetAction`s with an `action` count each tap. */
  sheet?: MenuSheetName
  /** Something small left of the title: the dish's photo in a meal's sheet (2026-12-11). */
  media?: ReactNode
}

export function MenuSheet({ open, onClose, eyebrow, title, children, layerClassName = "z-[70]", sheet, media }: Props) {
  const reduce = useReducedMotion()
  const panelRef = useRef<HTMLDivElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const titleId = useId()

  // Latest onClose without re-running the open/close effect on every parent
  // render (that would bounce focus out of an input inside the sheet).
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    returnFocusRef.current = document.activeElement as HTMLElement | null
    const t = setTimeout(() => panelRef.current?.focus({ preventScroll: true }), 30)
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseRef.current()
    }
    window.addEventListener("keydown", onKey)
    return () => {
      clearTimeout(t)
      window.removeEventListener("keydown", onKey)
      returnFocusRef.current?.focus?.({ preventScroll: true })
    }
  }, [open])

  if (typeof document === "undefined") return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className={`fixed inset-0 ${layerClassName} flex items-end justify-center lg:items-center`}>
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="absolute inset-0 bg-ink/40"
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={reduce ? { opacity: 0 } : { y: 32, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { y: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { y: 32, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.19, 1, 0.22, 1] }}
            className="relative max-h-[88vh] w-full max-w-[480px] overflow-y-auto rounded-t-[28px] bg-cream px-5 pt-5 pb-[max(var(--safe-bottom),20px)] shadow-[0_-12px_40px_-12px_rgba(26,22,18,0.3)] outline-none lg:rounded-[28px] lg:pb-6"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border lg:hidden" aria-hidden="true" />
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                {media}
                <div className="min-w-0">
                  {eyebrow && (
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">{eyebrow}</p>
                  )}
                  <h2 id={titleId} className="mt-0.5 font-serif-text font-[650] text-[1.4rem] leading-tight text-ink">
                    {title}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-cream-deep hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
              >
                <X size={20} />
              </button>
            </div>
            <SheetNameContext.Provider value={sheet ?? null}>{children}</SheetNameContext.Provider>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** One tappable row inside a MenuSheet (≥ 48 px, icon + label + optional hint). */
export function SheetAction({
  icon: Icon,
  label,
  hint,
  onClick,
  href,
  disabled,
  destructive,
  external,
  testId,
  action,
  pressed,
}: {
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>
  label: string
  hint?: string
  onClick?: () => void
  href?: string
  disabled?: boolean
  destructive?: boolean
  /** `href` opens another app or site (wa.me) in a new tab. */
  external?: boolean
  testId?: string
  /** PRO-1174: the option this is, counted as `menu_sheet_action` with the sheet around it. */
  action?: MenuSheetAction
  /** A toggle (PRO-1175, «Que no cambie si rehago la semana»): its state, as `aria-pressed`. */
  pressed?: boolean
}) {
  const track = useSheetTracker()
  const handleClick = () => {
    if (action) track(action)
    onClick?.()
  }
  const cls = `flex min-h-[52px] w-full items-center gap-3.5 rounded-2xl px-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ink ${
    disabled
      ? "cursor-not-allowed opacity-40"
      : destructive
        ? "text-terracotta-deep hover:bg-warn-bg"
        : "text-ink hover:bg-cream-deep"
  }`
  // The label is the accessible name; the hint is its description (so
  // "Compartir" is named "Compartir", not "Compartir Tu menú como texto…").
  const labelId = useId()
  const hintId = useId()
  const a11y = { "aria-labelledby": labelId, "aria-describedby": hint ? hintId : undefined }
  const body = (
    <>
      <Icon size={20} strokeWidth={1.7} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span id={labelId} className="block text-[15px] font-medium leading-tight">
          {label}
        </span>
        {hint && (
          <span id={hintId} className="mt-0.5 block text-[12.5px] leading-snug text-ink-soft">
            {hint}
          </span>
        )}
      </span>
    </>
  )
  if (href && !disabled && external) {
    // Another app (wa.me): a plain link in a new tab, and `onClick` still runs (to count it).
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={handleClick} draggable={false} className={cls} data-testid={testId} {...a11y}>
        {body}
      </a>
    )
  }
  if (href && !disabled) {
    return (
      <Link href={href} onClick={handleClick} draggable={false} className={cls} data-testid={testId} {...a11y}>
        {body}
      </Link>
    )
  }
  return (
    <button type="button" onClick={handleClick} disabled={disabled} aria-pressed={pressed} className={cls} data-testid={testId} {...a11y}>
      {body}
    </button>
  )
}

/**
 * In-app confirmation for the menu's destructive actions (PRO-72). Replaces
 * `window.confirm`, which some browsers never show (in-app browsers,
 * automated ones) and then counts as «Cancelar» — the action silently did
 * nothing. Guard: apps/api/src/tests/menuNoNativeConfirm.test.ts.
 */
export function ConfirmSheet({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  eyebrow,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: ReactNode
  message?: ReactNode
  /** Button text, e.g. "Saltar día". */
  confirmLabel: string
  eyebrow?: string
}) {
  return (
    <MenuSheet open={open} onClose={onClose} eyebrow={eyebrow} title={title}>
      {message && <p className="mb-4 text-[14.5px] leading-snug text-ink-mid">{message}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-[48px] flex-1 items-center justify-center rounded-full border border-border bg-paper px-4 text-[15px] font-medium text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-ink"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm()
            onClose()
          }}
          className="flex min-h-[48px] flex-1 items-center justify-center rounded-full bg-terracotta-deep px-4 text-[15px] font-semibold text-cream transition-colors hover:bg-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {confirmLabel}
        </button>
      </div>
    </MenuSheet>
  )
}
