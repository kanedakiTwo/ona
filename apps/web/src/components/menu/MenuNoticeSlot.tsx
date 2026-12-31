"use client"

/**
 * The single place for notices on /menu (`lib/menuNotices.ts`): each card
 * calls `useMenuNoticeTurn(id, wants)` with its own rule and renders only
 * when it's its turn. Outside the provider (Mimo's panel, another page) it's
 * always its turn, as before.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { menuNoticeOnTop, type MenuNoticeId } from "@/lib/menuNotices"

type Slot = { onTop: MenuNoticeId | null; set: (id: MenuNoticeId, wants: boolean) => void }

const SlotContext = createContext<Slot | null>(null)

export function MenuNoticeSlot({ children }: { children: ReactNode }) {
  const [wanting, setWanting] = useState<ReadonlySet<MenuNoticeId>>(() => new Set())
  const set = useCallback((id: MenuNoticeId, wants: boolean) => {
    setWanting((prev) => {
      if (prev.has(id) === wants) return prev
      const next = new Set(prev)
      if (wants) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])
  const value = useMemo(() => ({ onTop: menuNoticeOnTop(wanting), set }), [wanting, set])
  return <SlotContext.Provider value={value}>{children}</SlotContext.Provider>
}

/** True when this notice wants to show and is the first of the order that does. */
export function useMenuNoticeTurn(id: MenuNoticeId, wants: boolean): boolean {
  const slot = useContext(SlotContext)
  const set = slot?.set
  useEffect(() => {
    if (!set) return
    set(id, wants)
    return () => set(id, false)
  }, [set, id, wants])
  if (!slot) return wants
  return wants && slot.onTop === id
}
