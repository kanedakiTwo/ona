"use client"

/**
 * «‹ …» for a page (lib/navHistory.ts, specs/pwa.md, «its own way
 * back»): `href` and `label` for the link, and an `onClick` that goes back in
 * history when the page was opened from another app page — so that page comes
 * back with its week, filter or tab, and the back stack doesn't grow — or
 * lets the link open `parent` when it was entered directly.
 *
 *   const back = useBack({ href: "/profile", label: "Perfil" })
 *   <Link href={back.href} onClick={back.onClick}>{back.label}</Link>
 *
 * `useLeave()` is for pages that end by going somewhere (see `leaveDecision`).
 */
import { useCallback, useEffect, useState, type MouseEvent } from "react"
import { usePathname, useRouter } from "next/navigation"
import { backFor, leaveDecision, noteReplace, pathOf, type BackTarget } from "@/lib/navHistory"

export function useBack(parent: BackTarget) {
  const pathname = usePathname() ?? ""
  const router = useRouter()
  const [back, setBack] = useState(() => backFor(pathname, parent))
  // After hydration (the server knows no history) and when the parent changes (a recipe reads `?desde=` after mount).
  useEffect(() => {
    setBack(backFor(pathname, parent))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, parent.href, parent.label])

  const goBack = useCallback(() => {
    // Decided at the click, on the settled history.
    const now = backFor(pathname, parent)
    if (now.viaHistory) router.back()
    else {
      noteReplace(now.href)
      router.replace(now.href)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, parent.href, parent.label, router])

  const onClick = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || ("button" in e && e.button !== 0)) return
      if (!backFor(pathname, parent).viaHistory) return // the link opens the parent
      e.preventDefault()
      router.back()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pathname, parent.href, parent.label, router],
  )

  return { href: back.href, label: back.label, toParent: !back.viaHistory || back.href === pathOf(parent.href), onClick, goBack }
}

/** Go to `href` at the end of a page: back in history when it came from there, else in this page's place. */
export function useLeave() {
  const pathname = usePathname() ?? ""
  const router = useRouter()
  return useCallback(
    (href: string) => {
      if (leaveDecision(pathname, href) === "back") router.back()
      else {
        noteReplace(href)
        router.replace(href)
      }
    },
    [pathname, router],
  )
}
