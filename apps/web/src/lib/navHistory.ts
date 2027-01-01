/**
 * Where «‹» goes (specs/pwa.md, «its own way back»): back to the exact
 * screen it came from — with its week, filter or tab, because it goes back in
 * the browser's history, which keeps the `?week=`/`?day=` the page wrote —
 * and, when the page was entered directly (a link, a reload, a new tab), to
 * its logical parent. The installed app (PWA, `display: standalone`) has no
 * browser back button, so every full-screen page needs this one.
 *
 * RootShell tells this module every page change; it keeps the app pages of
 * this tab as a stack that follows the browser: a push adds a page, the back
 * button or gesture (popstate) and `router.back()` take it off, and a
 * `router.replace` announced with `noteReplace` swaps the top. Pure apart
 * from the module's small state; the hook is hooks/useBack.ts.
 */

export type BackTarget = { href: string; label: string }

const MAX = 30
let visited: string[] = []
/** The path the browser's back/forward (popstate) just landed on. */
let poppedTo: string | null = null
/** The path an announced `router.replace` is going to. */
let replacingTo: string | null = null
let listening = false

/** `/menu?week=…#x` → `/menu`. */
export function pathOf(href: string): string {
  return href.split(/[?#]/)[0] || "/"
}

/** What the stack is once `path` is the page on screen (doesn't change it). */
function stackFor(path: string): string[] {
  const top = visited[visited.length - 1]
  if (!path || top === path) return visited
  if (replacingTo === path && visited.length > 0) return [...visited.slice(0, -1), path]
  if (poppedTo === path) {
    const i = visited.lastIndexOf(path)
    if (i >= 0) return visited.slice(0, i + 1)
  }
  return [...visited, path].slice(-MAX)
}

/** Called by RootShell on every page change (same path twice counts once). */
export function rememberPath(path: string): void {
  if (!listening && typeof window !== "undefined") {
    listening = true
    window.addEventListener("popstate", () => notePop(window.location.pathname))
  }
  visited = stackFor(path)
  poppedTo = null
  replacingTo = null
}

/** The browser went back or forward to `path` (the popstate listener; tests). */
export function notePop(path: string): void {
  // A `#hash` link on the same page fires popstate too: not a page change.
  if (visited[visited.length - 1] === path) return
  poppedTo = path
}

/** The next page change is a `router.replace` to `href`: it takes this page's place. */
export function noteReplace(href: string): void {
  replacingTo = pathOf(href)
}

/**
 * The app page `path` was opened from, or null when it was entered directly.
 * Right before the shell's effect has remembered `path` too (children render
 * and run their effects first).
 */
export function previousPathBefore(path: string): string | null {
  const stack = stackFor(path)
  return stack.length > 1 && stack[stack.length - 1] === path ? stack[stack.length - 2] : null
}

/** For tests. */
export function resetNavHistory(): void {
  visited = []
  poppedTo = null
  replacingTo = null
}

const ENTRY_PAGES = /^\/(login|register|recuperar|reset|onboarding)(\/|$)/

/** A page's name on «‹ …», most specific first. */
const SECTIONS: Array<[RegExp, string]> = [
  [/^\/recipes\/(recetarios|mias)$/, "Recetas"],
  [/^\/recipes\/coleccion\//, "Recetas"],
  [/^\/recipes\/[^/]+$/, "Receta"],
  [/^\/cookbooks\//, "Recetario"],
  [/^\/profile(\/|$)/, "Perfil"],
  [/^\/menu(\/|$)/, "Menú"],
  [/^\/cocinar$/, "Cocinar"],
  [/^\/(shopping|compra)(\/|$)/, "Compra"],
  [/^\/recipes(\/|$)/, "Recetas"],
]

/** «‹ …» label for going back to `path`: its section's name, or «Volver». */
export function labelFor(path: string): string {
  for (const [re, label] of SECTIONS) if (re.test(path)) return label
  return "Volver"
}

/**
 * Where «‹» goes from `path`: the page it came from (`viaHistory`: the click
 * goes back in history, which keeps that page's week, filter or tab), named
 * by its section — or by the parent's own words when it is the parent —;
 * without one, the parent (`parent.href` may carry a query).
 */
export function backFor(path: string, parent: BackTarget): BackTarget & { viaHistory: boolean } {
  const prev = previousPathBefore(path)
  // Signing in or up on the way (a link opened signed out) isn't a page to go back to.
  if (!prev || ENTRY_PAGES.test(prev)) return { ...parent, viaHistory: false }
  return { href: prev, label: prev === pathOf(parent.href) ? parent.label : labelFor(prev), viaHistory: true }
}

/**
 * A page that ends by going somewhere (cook mode → the recipe, «Guardar» →
 * the recipe, «Listo» → the menu): back in history when that is the page it
 * came from, so it doesn't stay behind it and «‹» there doesn't come back
 * here; otherwise it takes this page's place.
 */
export function leaveDecision(path: string, href: string): "back" | "replace" {
  return previousPathBefore(path) === pathOf(href) ? "back" : "replace"
}
