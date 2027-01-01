"use client"

/**
 * «Lo cocinamos en casa» on a catalogue recipe (specs/taste.md): «A menudo»,
 * «A veces» or «En fin de semana» puts it in the household's repertoire (the same verdict as
 * the cards of «Lo que ya cocináis», `POST /taste/repertoire/answer` with
 * `source: 'receta'`); «Quitar» takes it out (`DELETE
 * /taste/repertoire/:recipeId`). The household's mark, whoever set it.
 * The recipe answers at once; the lists and the menu catch up after.
 * Reenfoque (2026-12-11): a folded line «¿Lo cocináis en casa?» at the end
 * of the ficha (it was three chips under the title); it opens to the same
 * answers. The «Lo cocináis» mark under the title stays.
 */
import { useState } from "react"
import { ChevronDown } from "lucide-react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { Recipe, RepertoireFrequency, RepertoireMarkResponse } from "@ona/shared"
import { cn } from "@/lib/utils"
import { removeRepertoireMark, postRepertoireMark } from "@/hooks/useRepertoire"

const OPTIONS: Array<{ value: RepertoireFrequency; label: string }> = [
  { value: "often", label: "A menudo" },
  { value: "sometimes", label: "A veces" },
  { value: "weekend", label: "En fin de semana" },
]

const CHIP =
  "min-h-[44px] rounded-full border px-4 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60"

export function RepertoireControl({
  recipeId,
  repertoire,
  className = "",
}: {
  recipeId: string
  repertoire: RepertoireFrequency | null | undefined
  className?: string
}) {
  const qc = useQueryClient()
  // Someone at home said «No para mí» to it: the mark doesn't take.
  const [blocked, setBlocked] = useState(false)
  const setMark = (value: RepertoireFrequency | null) =>
    qc.setQueriesData<Recipe | undefined>({ queryKey: ["recipe", recipeId] }, (old) =>
      old && !Array.isArray(old) ? { ...old, repertoire: value ?? undefined } : old,
    )
  const mark = useMutation<RepertoireMarkResponse, Error, RepertoireFrequency | null, { before: RepertoireFrequency | null }>({
    mutationFn: (value) => (value ? postRepertoireMark(recipeId, value) : removeRepertoireMark(recipeId)),
    onMutate: (value) => {
      setBlocked(false)
      setMark(value)
      return { before: repertoire ?? null }
    },
    onError: (_err, _value, ctx) => setMark(ctx?.before ?? null),
    onSuccess: (res, value) => {
      setMark(res.repertoire)
      setBlocked(value != null && res.repertoire == null)
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["recipes"] })
      qc.invalidateQueries({ queryKey: ["menu"] })
      qc.invalidateQueries({ queryKey: ["taste"] })
    },
  })
  const current = repertoire ?? null

  return (
    <details className={`group border-t border-border ${className}`} data-testid="repertoire-control">
      <summary
        id="repertoire-control-title"
        className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden"
      >
        ¿Lo cocináis en casa?
        <ChevronDown size={18} aria-hidden className="shrink-0 text-ink-muted transition-transform group-open:rotate-180" />
      </summary>
      <div role="group" aria-labelledby="repertoire-control-title" className="flex flex-wrap items-center gap-2 pb-2 pt-1">
        {OPTIONS.map((o) => {
          const on = current === o.value
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              disabled={mark.isPending}
              onClick={() => mark.mutate(on ? null : o.value)}
              className={cn(CHIP, on ? "border-ink bg-ink text-cream" : "border-border bg-paper text-ink hover:border-ink")}
            >
              {o.label}
            </button>
          )
        })}
        {current && (
          <button
            type="button"
            disabled={mark.isPending}
            onClick={() => mark.mutate(null)}
            className="min-h-[44px] px-2 text-[14px] font-medium text-ink-muted underline-offset-4 hover:text-ink hover:underline disabled:opacity-60"
          >
            Quitar
          </button>
        )}
      </div>
      <p className="mt-1.5 text-[13px] leading-snug text-ink-muted empty:hidden" role="status">
        {blocked
          ? "Alguien de casa dijo que no es para vosotros, así que no entra en vuestros menús."
          : mark.isError
            ? "No se ha podido guardar. Prueba otra vez."
            : ""}
      </p>
    </details>
  )
}
