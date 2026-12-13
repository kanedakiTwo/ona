'use client'

import { MimoiaSymbol } from '@/components/brand/Mimoia'
import { isCookPath } from '@/lib/mimoHandsFree'

/** `/recipes/<id>` (not `/new`, `/edit` or cook mode): it has its own fixed action bar until lg. */
export function isRecipeDetailPath(pathname: string | null): boolean {
  return !!pathname && /^\/recipes\/(?!new\/?$)[^/]+\/?$/.test(pathname)
}

export { isCookPath }

/**
 * Where the floating button sits, clear of each page's fixed bars:
 * the bottom tab bar (60 px, < md), the recipe detail's action bar (84 px,
 * < lg) and the cook mode's step controls (full-screen, z-100).
 */
export function mimoButtonPosition(pathname: string | null, barShown = false): string {
  // PRO-1034: with the hands-free bar (64 px) on a phone, the button sits on top of it.
  if (isCookPath(pathname)) return barShown ? 'z-[110] bottom-[calc(148px+var(--safe-bottom))] right-4' : 'z-[110] bottom-[calc(84px+var(--safe-bottom))] right-4'
  if (isRecipeDetailPath(pathname))
    return barShown
      ? 'z-40 bottom-[calc(160px+var(--safe-bottom))] right-4 lg:bottom-6 lg:right-6'
      : 'z-40 bottom-[calc(96px+var(--safe-bottom))] right-4 lg:bottom-6 lg:right-6'
  return barShown
    ? 'z-40 bottom-[calc(140px+var(--safe-bottom))] right-4 md:bottom-6 md:right-6'
    : 'z-40 bottom-[calc(76px+var(--safe-bottom))] right-4 md:bottom-6 md:right-6'
}

/**
 * Mimo's button (the spoon): opens the panel. `aria-pressed` says whether
 * hands-free is on (PRO-1034); while Mimo listens it wears a ring (still
 * with «reduce motion»).
 */
export default function MimoButton({
  pathname,
  onOpen,
  handsFree = false,
  listening = false,
  barShown = false,
}: {
  pathname: string | null
  onOpen: () => void
  handsFree?: boolean
  listening?: boolean
  barShown?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="mimo-button"
      aria-label="Hablar con Mimo"
      aria-pressed={handsFree}
      className={`fixed ${mimoButtonPosition(pathname, barShown)} flex h-14 w-14 items-center justify-center rounded-full bg-[#C65D38] text-[#FAF6EE] shadow-[0_8px_24px_-6px_rgba(26,22,18,0.45)] transition-transform hover:bg-[#B5432A] active:scale-95 ${
        listening ? 'ring-4 ring-[#2D6A4F] animate-pulse motion-reduce:animate-none' : handsFree ? 'ring-4 ring-[#2D6A4F]' : 'ring-2 ring-[#FAF6EE]'
      }`}
    >
      <MimoiaSymbol size={30} />
    </button>
  )
}
