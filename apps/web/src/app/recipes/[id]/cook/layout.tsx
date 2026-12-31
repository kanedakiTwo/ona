import type { Metadata } from "next"

/**
 * Cook mode is the recipe again, step by step: out of search results so
 * Google shows `/recipes/<id>` (the canonical the recipe layout already sets).
 * Search Console, 2026-12-16: 66 `/cook?servings=4` addresses were indexed
 * instead of their recipes.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: true },
}

export default function CookLayout({ children }: { children: React.ReactNode }) {
  return children
}
