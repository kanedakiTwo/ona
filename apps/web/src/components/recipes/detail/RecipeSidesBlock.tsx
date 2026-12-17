"use client"

import Link from "next/link"
import { recipePath, type RecipeSideUse } from "@ona/shared"
import { useSetRecipeSide } from "@/hooks/useRecipeSide"

/**
 * PRO-1342 (D-1033): the side a dish links, at the end of its ingredients —
 * «Acompáñalo con: Patatas panaderas · 4 personas», the name opening the
 * side's ficha. Signed in, «Con acompañamiento» / «Sin acompañamiento»
 * decide whether its ingredients go in the shopping list (for this dish, in
 * the household).
 */
export function RecipeSidesBlock({
  recipeId,
  sides,
  canChoose,
}: {
  recipeId: string
  sides: RecipeSideUse[]
  canChoose: boolean
}) {
  const setSide = useSetRecipeSide(recipeId)
  if (sides.length === 0) return null
  const skipped = sides.every((s) => s.skipped)
  const choose = (skip: boolean) => {
    if (skip !== skipped && !setSide.isPending) setSide.mutate(skip)
  }
  const button = (skip: boolean, label: string) => (
    <button
      type="button"
      aria-pressed={skipped === skip}
      onClick={() => choose(skip)}
      className={`min-h-[40px] rounded-full border px-4 text-[14px] font-semibold transition-colors ${
        skipped === skip
          ? "border-[#1A1612] bg-[#1A1612] text-[#FFFEFA]"
          : "border-[#DDD6C5] bg-[#FFFEFA] text-[#1A1612] hover:border-[#1A1612]"
      }`}
    >
      {label}
    </button>
  )

  return (
    <section className="mt-6 border-t border-[#DDD6C5] pt-4" data-testid="recipe-sides">
      <p className={`text-[15px] leading-snug ${skipped ? "text-[#7A7066]" : "text-[#1A1612]"}`}>
        <span className="font-semibold">Acompáñalo con:</span>{" "}
        {sides.map((s, i) => (
          <span key={s.id} className={skipped ? "line-through" : undefined}>
            {i > 0 && ", "}
            <Link href={recipePath(s)} className="underline decoration-[#C65D38] underline-offset-2 hover:text-[#C65D38]">
              {s.name}
            </Link>{" "}
            · {formatPeople(s.servings)}
          </span>
        ))}
      </p>
      {canChoose && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            {button(false, "Con acompañamiento")}
            {button(true, "Sin acompañamiento")}
          </div>
          {setSide.isSuccess && (
            <p className="mt-2 text-[13px] text-[#4A4239]" role="status" data-testid="recipe-sides-said">
              {skipped ? "Apuntado: sin acompañamiento; sale de la lista de la compra." : "Apuntado: con acompañamiento; entra en la lista de la compra."}
            </p>
          )}
          {setSide.isError && (
            <p className="mt-2 text-[13px] text-[#B23A2B]" role="alert">
              No se ha podido guardar. Vuelve a probar.
            </p>
          )}
        </>
      )}
    </section>
  )
}

/** «4 personas», «1 persona», «1,5 personas». */
function formatPeople(n: number): string {
  const rounded = Math.round(n * 10) / 10
  return `${rounded.toLocaleString("es-ES")} ${rounded === 1 ? "persona" : "personas"}`
}
