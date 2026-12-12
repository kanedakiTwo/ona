import Link from "next/link"
import { ClipboardCheck } from "lucide-react"
import type { RecipeReviewNote } from "@ona/shared"

/**
 * «Revisa»: what the reviewer found when the recipe was saved and no longer
 * stops the save (PRO-1116) — the salt no step names, a quantity out of
 * range. Only sent to the author / admins; nothing when there is none.
 */
export function ReviewNotes({ notes, editHref }: { notes?: RecipeReviewNote[]; editHref?: string }) {
  if (!notes?.length) return null
  return (
    <section
      aria-label="Revisa"
      data-testid="review-notes"
      className="mt-8 rounded-2xl border border-[#C65D38]/30 bg-[#C65D38]/[0.06] p-4"
    >
      <h3 className="flex items-center gap-2 text-[12px] uppercase tracking-[0.12em] text-[#C65D38]">
        <ClipboardCheck size={14} />
        Revisa
      </h3>
      <p className="mt-1 text-[13px] text-[#4A4239]">Está guardada. Solo lo ves tú:</p>
      <ul className="mt-3 space-y-2">
        {notes.map((n, i) => (
          <li key={`${n.code}-${n.path ?? i}`} className="text-[14px] leading-snug text-[#1A1612]">
            {n.message}
          </li>
        ))}
      </ul>
      {editHref && (
        <Link href={editHref} className="mt-3 inline-block text-[12px] uppercase tracking-[0.12em] text-[#1A1612] underline underline-offset-4">
          Corregir en la receta
        </Link>
      )}
    </section>
  )
}
