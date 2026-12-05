"use client"

import { useEffect, useState, type RefObject } from "react"
import { FLOATING_BUTTONS_MOBILE_MAX } from "@/hooks/useFloatingButtonsHidden"

/**
 * PRO-1350: on a phone «Opinión» kept landing on something different of each
 * page (a dish's name, «Añadir comida», «Empezar a cocinar», «Semana tipo»,
 * a recipe's season and servings; hogares de prueba, 2026-11-26 → 12-04).
 * Reserving room at the end of the page only helps at the end. So, below
 * 768 px, it steps aside by itself: hidden while the page scrolls and, when
 * it stops, hidden too if there is text, an icon of a control or a field
 * under it. Over a photo, a card's background or the room at the end of the
 * page (RootShell's bottom padding), it shows.
 */

type Rect = { left: number; top: number; right: number; bottom: number }

const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

const FIELDS = "input, select, textarea"
const CONTROLS = "a, button, [role='button'], [role='tab'], label"

/** Is there text, a control's icon or a field of the page under `rect`? */
export function contentUnder(rect: Rect, self: Element | null): boolean {
  const seen = new Set<Element>()
  const cols = 5
  const rows = 4
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const x = rect.left + ((rect.right - rect.left) * (i + 0.5)) / cols
      const y = rect.top + ((rect.bottom - rect.top) * (j + 0.5)) / rows
      for (const el of document.elementsFromPoint(x, y)) {
        if (el === document.body || el === document.documentElement) break
        if (seen.has(el) || (self && (self === el || self.contains(el)))) continue
        seen.add(el)
        if (el.matches(FIELDS)) return true
        if ((el instanceof SVGElement || el instanceof HTMLImageElement) && el.closest(CONTROLS)) {
          if (overlaps(el.getBoundingClientRect(), rect)) return true
        }
        for (const node of el.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          for (const r of range.getClientRects()) if (r.width > 0 && overlaps(r, rect)) return true
        }
      }
    }
  }
  return false
}

/** True when the floating element in `ref` would cover something (phones only). */
export function useCoversContent(ref: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [covers, setCovers] = useState(false)
  useEffect(() => {
    if (!enabled) {
      setCovers(false)
      return
    }
    let frame = 0
    let idle: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const el = ref.current
        if (!el || window.innerWidth > FLOATING_BUTTONS_MOBILE_MAX) return setCovers(false)
        setCovers(contentUnder(el.getBoundingClientRect(), el))
      })
    }
    const onScroll = () => {
      if (window.innerWidth <= FLOATING_BUTTONS_MOBILE_MAX) setCovers(true)
      clearTimeout(idle)
      idle = setTimeout(check, 180)
    }
    check()
    const observer = new MutationObserver(() => {
      clearTimeout(idle)
      idle = setTimeout(check, 120)
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    // Capture: the page may scroll inside an element, not only the window.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true })
    window.addEventListener("resize", check)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(idle)
      observer.disconnect()
      document.removeEventListener("scroll", onScroll, { capture: true })
      window.removeEventListener("resize", check)
    }
  }, [ref, enabled])
  return covers
}
