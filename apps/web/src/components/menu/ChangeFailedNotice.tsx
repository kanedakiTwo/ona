"use client"

/**
 * A menu change shows at once (lib/menuOptimistic.ts); when the API says no,
 * the week goes back as it was and this line says so for a few seconds
 * (2026-11-10). When changes were queued behind the failed one they go back
 * too, never sent, and it says how many. Ink pill above the tab bar (bottom of the page at lg+).
 * The same pill says other short news of a change (`showMenuNotice`: «Guardado
 * en tu semana tipo…», PRO-1186), as a status, not an alert, and a line
 * queued from another page before coming back (`queueMenuNotice`, D-1037).
 * A line can carry buttons (2026-12-11: «Cambiado: … en lugar de …» with
 * «Deshacer» and «Que … no vuelva esta semana»); a tap runs it and closes the line.
 */
import { useEffect, useState } from "react"
import { MENU_CHANGE_FAILED_EVENT } from "@/hooks/useMenu"

const MENU_NOTICE_EVENT = "ona:menu-notice"

/** A button of the line: «Deshacer». */
export interface MenuNoticeAction {
  label: string
  onClick: () => void
}

/** A short line in the menu's pill for a few seconds (a change that went well but has something to say), with buttons if any. */
export function showMenuNotice(text: string, actions: MenuNoticeAction[] = []) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(MENU_NOTICE_EVENT, { detail: { text, actions } }))
}

/** A line for /menu said from another page (D-1037: «Listo…» after /repertorio). Kept a few seconds, not consumed: PageTransition mounts /menu twice. */
let pendingNotice: { text: string; until: number } | null = null
export function queueMenuNotice(text: string) {
  pendingNotice = { text, until: Date.now() + 6000 }
}

export function ChangeFailedNotice() {
  // How many changes went back: the one that failed and the ones queued behind it.
  const [undone, setUndone] = useState(0)
  const [notice, setNotice] = useState("")
  const [actions, setActions] = useState<MenuNoticeAction[]>([])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // With buttons, a little longer: there is something to decide.
    const later = (ms = 6000) => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        setUndone(0)
        setNotice("")
        setActions([])
      }, ms)
    }
    const on = (e: Event) => {
      const n = Number((e as CustomEvent<{ undone?: number }>).detail?.undone ?? 1)
      setUndone(Number.isFinite(n) && n > 0 ? n : 1)
      setNotice("")
      setActions([])
      later()
    }
    const onNotice = (e: Event) => {
      const detail = (e as CustomEvent<{ text?: string; actions?: MenuNoticeAction[] }>).detail
      const buttons = Array.isArray(detail?.actions) ? detail.actions : []
      setNotice(String(detail?.text ?? ""))
      setActions(buttons)
      setUndone(0)
      later(buttons.length > 0 ? 10000 : 6000)
    }
    window.addEventListener(MENU_CHANGE_FAILED_EVENT, on)
    window.addEventListener(MENU_NOTICE_EVENT, onNotice)
    if (pendingNotice && pendingNotice.until > Date.now()) {
      setNotice(pendingNotice.text)
      later()
    }
    return () => {
      window.removeEventListener(MENU_CHANGE_FAILED_EVENT, on)
      window.removeEventListener(MENU_NOTICE_EVENT, onNotice)
      clearTimeout(timer)
    }
  }, [])
  if (undone === 0 && !notice) return null
  const pill = "fixed bottom-[calc(5.5rem+var(--safe-bottom))] left-1/2 z-[70] w-[calc(100%-32px)] max-w-[420px] -translate-x-1/2 rounded-2xl bg-ink px-4 py-3 text-center text-[14px] text-cream shadow-lg lg:bottom-8"
  if (notice && actions.length > 0) {
    return (
      <div role="status" data-testid="menu-notice" className={`${pill} !text-left`}>
        <p className="leading-snug">{notice}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => {
                a.onClick()
                setNotice("")
                setActions([])
              }}
              className="min-h-[40px] rounded-full border border-cream/40 px-3.5 text-left text-[13.5px] font-semibold text-cream transition-colors hover:bg-cream hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream"
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    )
  }
  if (notice) {
    return (
      <p role="status" data-testid="menu-notice" className={pill}>
        {notice}
      </p>
    )
  }
  return (
    <p
      role="alert"
      data-testid="menu-change-failed"
      className={pill}
    >
      {undone === 1
        ? "No se ha podido guardar el cambio. Lo he dejado como estaba: prueba otra vez."
        : `No se ha podido guardar; he deshecho ${undone} cambios. Prueba otra vez.`}
    </p>
  )
}
