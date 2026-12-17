"use client"

import Link from "next/link"
import { CookingPot } from "lucide-react"
import { recipePath, workTimeLabel, type CatalogRecipeLike } from "@ona/shared"
import { RepertoireMark } from "./RepertoireMark"

/**
 * Catalogue card for `/recipes` ("D · Luz y foto"): photo with ONLY a time
 * pill bottom-left and the Fraunces title below — nothing else, except under
 * «Con lo que tengo», where a line says what would be missing, and the quiet
 * «Lo cocináis» of a recipe the household already cooks (its repertoire). No season
 * badge (the catalogue never derives a season from the order of
 * `recipe.seasons`) and no ownership / "Selección Mimoia" mark: nearly every
 * recipe is curated, so a per-card mark is noise; "Selección Mimoia" is a
 * chip in the filter row instead.
 */

export type CatalogCardRecipe = CatalogRecipeLike & {
  name: string
  /** «Con lo que tengo» (PRO-31): what would be missing, basics excluded. Absent on the plain catalogue. */
  missing?: string[]
  /** PRO-1341: a base (only the search shows them): its «Base» mark. */
  isBase?: boolean
}

/** Fraunces at UI sizes: semibold, automatic optical size (not the 144 hero cut of `.font-display`). */
export const DISPLAY_UI = "[font-family:var(--font-display)] font-[650] tracking-[-0.01em]"

/**
 * D-1028: the cook's time first — «25 min de trabajo» — and, when longer,
 * the total on a second line («2 h en total»), so the card never cuts it.
 */
function TimePill({ label, className = "" }: { label: string; className?: string }) {
  // «Preparación 25 min» first, «Cocción 40 min» (and a total with waits) under it.
  const [work, ...more] = label.split(" · ")
  const total = more.join(" · ")
  return (
    <span
      data-testid="recipe-card-time"
      className={`flex w-fit flex-col rounded-[10px] bg-paper px-2 py-[3px] text-[12px] font-semibold leading-[1.25] text-ink lg:px-[9px] ${className}`}
    >
      <span className="whitespace-nowrap">{work}</span>
      {total && (
        <>
          <span className="sr-only"> · </span>
          {more.map((m) => <span key={m} className="whitespace-nowrap font-medium text-ink-soft">{m}</span>)}
        </>
      )}
    </span>
  )
}

/**
 * `shape` only matters below `lg`, where the grid is a two-column masonry
 * (tall / short photos alternate). At `lg+` every photo is 220 px tall.
 */
export function RecipeCard({
  recipe,
  shape = "tall",
}: {
  recipe: CatalogCardRecipe
  shape?: "tall" | "short"
}) {
  const time = workTimeLabel(recipe)

  return (
    <Link
      href={recipePath(recipe)}
      data-recipe-id={recipe.id}
      data-testid="recipe-card"
      className="group flex flex-col gap-1.5 rounded-[16px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-cream lg:gap-2"
    >
      <span
        className={`relative block overflow-hidden rounded-[16px] bg-bone lg:aspect-auto lg:h-[220px] lg:rounded-[18px] ${
          shape === "tall" ? "aspect-[7/8]" : "aspect-[4/3]"
        }`}
      >
        {recipe.imageUrl ? (
          <img
            src={recipe.imageUrl}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.19,1,0.22,1)] group-hover:scale-[1.04]"
          />
        ) : (
          // No photo yet: a quiet placeholder instead of a stock photo of another dish.
          <span className="flex h-full w-full items-center justify-center bg-cream-deep text-ink-light">
            <CookingPot size={32} strokeWidth={1.4} aria-hidden="true" />
          </span>
        )}
        {time && <TimePill label={time} className="absolute bottom-2 left-2 lg:bottom-2.5 lg:left-2.5" />}
      </span>
      {recipe.isBase && (
        // PRO-1341: a base (salsa, caldo…) found by the search.
        <span data-testid="recipe-card-base" className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6E655B]">
          Base
        </span>
      )}
      <span className={`${DISPLAY_UI} line-clamp-2 text-[17px] leading-[1.2] lg:text-[19px]`}>
        {recipe.name}
      </span>
      {/* «Lo cocináis»: the household's repertoire (signed in only). */}
      <RepertoireMark repertoire={recipe.repertoire} />
      {recipe.missing && (
        <span data-testid="recipe-card-missing" className="line-clamp-2 text-[13px] leading-snug text-ink-soft">
          {recipe.missing.length === 0 ? "No te falta nada más" : `Te falta: ${recipe.missing.join(", ").toLowerCase()}`}
        </span>
      )}
    </Link>
  )
}
