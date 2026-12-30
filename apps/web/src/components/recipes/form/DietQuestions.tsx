import type { LintIssuePayload } from "@/lib/api"
import { FORCE_PILL } from "@/components/recipes/form/RecipeFormUI"

/** A step that names meat, fish, shellfish or an allergen the list doesn't have (PRO-1116). */
export interface DietQuestion {
  message: string
  term: string
  path?: string
}

/**
 * The questions of a save that answered with them only (`?askDiet=1`):
 * every issue STEP_DIET_INGREDIENT_NOT_LISTED with its words. Null when the
 * answer is anything else (a real error), so the form shows that instead.
 */
export function dietQuestionsOf(issues: LintIssuePayload[]): DietQuestion[] | null {
  if (issues.length === 0) return null
  const out: DietQuestion[] = []
  for (const i of issues) {
    if (i.code !== "STEP_DIET_INGREDIENT_NOT_LISTED" || !i.term) return null
    out.push({ message: i.message, term: i.term, path: i.path })
  }
  return out
}

/** The ingredient text with `line` added as its last line. */
export function withIngredientLine(text: string, line: string): string {
  const kept = text.replace(/\s+$/, "")
  return kept ? `${kept}\n${line}` : line
}

/**
 * «El paso 2 dice «gambas». ¿Lo añado a los ingredientes?» with «Añadir»
 * (the line goes to the ingredients; then «Guardar» again) and «Guardar así»
 * (a submit named "asis": saved without asking, and the recipe's allergens
 * count what the steps name). Never blocks the save (PRO-1116).
 */
export function DietQuestions({
  questions,
  onAdd,
  pending,
}: {
  questions: DietQuestion[]
  onAdd: (q: DietQuestion) => void
  pending: boolean
}) {
  if (questions.length === 0) return null
  return (
    <div
      role="alert"
      data-testid="diet-questions"
      className="rounded-[20px] border border-terracotta/40 bg-warn-bg px-4 py-4 lg:px-5"
    >
      <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-terracotta-deep">Antes de guardar</p>
      <ul className="mt-2 space-y-3">
        {questions.map((q) => (
          <li key={`${q.path}-${q.term}`} className="text-[14px] leading-snug text-ink">
            {q.message}
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => onAdd(q)} className={FORCE_PILL}>
                Añadir
              </button>
              <button type="submit" name="asis" disabled={pending} className={FORCE_PILL}>
                {pending ? "Guardando…" : "Guardar así"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-ink-mid">Cambia la dieta y los alérgenos de la receta. Si la guardas así, cuentan también.</p>
    </div>
  )
}
