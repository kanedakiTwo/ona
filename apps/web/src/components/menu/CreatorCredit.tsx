/**
 * PRO-1194: under a creator's recipe in the menu, her credit line
 * («Inspirada en una receta de Maribel Reig»). With `link` (where it isn't
 * already inside a link: the day's photo card) it opens her original.
 */
import type { RecipeDish } from "@ona/shared"

export function CreatorCredit({ dish, link = false }: { dish: RecipeDish | null | undefined; link?: boolean }) {
  const creator = dish?.creator
  if (!creator?.credit) return null
  if (link && creator.sourceUrl) {
    return (
      <a
        href={creator.sourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="creator-credit"
        className="self-start text-[12px] text-ink-mid underline decoration-1 underline-offset-2 hover:text-ink"
      >
        {creator.credit}
      </a>
    )
  }
  return (
    <span data-testid="creator-credit" className="block text-[12px] text-ink-mid">
      {creator.credit}
    </span>
  )
}
