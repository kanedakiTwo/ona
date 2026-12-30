"use client"

import Link from "next/link"
import { useState } from "react"
import { useCopyInMenu } from "@/hooks/useRecipes"
import { copyMenuDone, copyMenuQuestion, type MenuSlotRef } from "@/lib/copyInMenu"
import { currentWeekStart } from "@/lib/utils"

/**
 * «¿La pongo en tu menú del miércoles?» (PRO-1571), after saving your version
 * of a recipe the menu still has as the original: «Sí, ponla» moves the
 * household's menus from this week on to your copy (as when Mimo copies a
 * recipe to change it) and says so; «No, deja la original» just goes back.
 */
export function CopyInMenuQuestion({
  recipeId,
  slots,
  onDone,
}: {
  recipeId: string
  slots: MenuSlotRef[]
  onDone: () => void
}) {
  const use = useCopyInMenu()
  const [error, setError] = useState<string | null>(null)
  const thisWeek = currentWeekStart()
  const moved = use.data?.slots
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 px-4 pb-6 lg:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="copy-menu-title"
        data-testid="copy-menu-question"
        className="w-full max-w-md rounded-[24px] bg-paper px-5 py-5 shadow-xl"
      >
        {moved ? (
          <>
            <p id="copy-menu-title" className="text-[16px] leading-snug text-ink" data-testid="copy-menu-done">
              {moved.length > 0 ? copyMenuDone(moved, thisWeek) : "Guardada. La original ya no estaba en tu menú."}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onDone}
                className="inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 text-[15px] font-semibold text-cream"
              >
                Volver a la receta
              </button>
              <Link
                href="/menu"
                className="inline-flex h-11 items-center justify-center rounded-full border border-border-soft px-5 text-[15px] text-ink"
              >
                Ver mi menú
              </Link>
            </div>
          </>
        ) : (
          <>
            <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-ink-muted">Tu versión, guardada</p>
            <p id="copy-menu-title" className="mt-2 text-[17px] leading-snug text-ink">
              {copyMenuQuestion(slots, thisWeek)}
            </p>
            <p className="mt-1 text-[13px] leading-snug text-ink-muted">
              Tu menú aún tiene la original. Si dices que sí, desde esta semana se cocina la tuya.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={use.isPending}
                onClick={() => {
                  setError(null)
                  use.mutate(recipeId, { onError: (err: any) => setError(err?.message ?? "No se ha podido cambiar el menú.") })
                }}
                className="inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 text-[15px] font-semibold text-cream disabled:opacity-40"
              >
                {use.isPending ? "Poniéndola…" : "Sí, ponla"}
              </button>
              <button
                type="button"
                disabled={use.isPending}
                onClick={onDone}
                className="inline-flex h-11 items-center justify-center rounded-full border border-border-soft px-5 text-[15px] text-ink disabled:opacity-40"
              >
                No, deja la original
              </button>
            </div>
            {error && <p className="mt-2 text-[13px] italic text-terracotta-deep">{error}</p>}
          </>
        )}
      </div>
    </div>
  )
}
