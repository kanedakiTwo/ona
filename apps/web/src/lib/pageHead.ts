import { isRecipeSegment } from "./recipeShell"
import { SITE_URL } from "./site"

/**
 * What the root layout writes in `<head>` for a page that sets no Next
 * `metadata` of its own (specs/blog.md → "SEO del sitio"). Search Console,
 * 2026-12-16: the public pages shared one title and had no canonical, so
 * `/?ref=…` counted as other pages and `/terminos` as a copy of the home; the
 * sign-in pages were indexed although robots.txt kept Google out (it never
 * saw a noindex). Pure, so apps/api/src/tests/robots.test.ts can check it.
 */

export const DEFAULT_TITLE = "Mimoia — Tu semana de comidas, ya pensada"

/** Public pages without Next metadata: their own title and a canonical without the query (`?ref=`, `?utm_*`). */
export const PAGE_TITLES: Readonly<Record<string, string>> = {
  "/": DEFAULT_TITLE,
  "/como-funciona": "Cómo funciona · Mimoia",
  "/terminos": "Términos y condiciones · Mimoia",
  "/privacidad": "Política de privacidad · Mimoia",
  "/aviso-legal": "Aviso legal · Mimoia",
}

/** Sign-in and account forms: crawlable (robots.txt lets them in) so Google reads this noindex and drops them. */
export const NOINDEX_PAGES: ReadonlySet<string> = new Set(["/login", "/register", "/recuperar", "/reset", "/confirmar-correo"])

/** Pages that set title, description and canonical with Next's `metadata`: the default tags would duplicate them. */
export function hasOwnMetadata(pathname: string): boolean {
  return (
    pathname === "/blog" ||
    pathname.startsWith("/blog/") ||
    pathname === "/precios" ||
    pathname === "/receta-del-dia" ||
    pathname.startsWith("/receta-del-dia/") ||
    isRecipeSegment(pathname)
  )
}

export interface RootHead {
  title: string
  canonical: string | null
  noindex: boolean
}

/** The default head tags of a page, or null when the page sets its own. */
export function rootHead(pathname: string | null | undefined): RootHead | null {
  const p = pathname ?? ""
  if (hasOwnMetadata(p)) return null
  const title = PAGE_TITLES[p]
  return {
    title: title ?? DEFAULT_TITLE,
    canonical: title ? `${SITE_URL}${p}` : null,
    noindex: NOINDEX_PAGES.has(p),
  }
}
