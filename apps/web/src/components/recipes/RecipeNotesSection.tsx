"use client"

/**
 * "Tus notas" — household-shared personal notes block on the recipe detail
 * page: 1-5 star rating and free-form notes in sight; the rest (minimum
 * servings, substitutions, own tags) behind «Más opciones» (2026-12-15),
 * open by itself when one of them already has something.
 *
 * Inline-edit pattern: tap the rating stars to set/clear; tap the text
 * blocks to edit, blur to save. Per-(household, recipe) row; any household
 * member can read or write. «Editado por…» only when someone else in the
 * household made the last change.
 */
import { useEffect, useState } from "react"
import { ChevronDown, Pencil, Star, X } from "lucide-react"
import { minServingsFloor, minServingsStart, MIN_SERVINGS_MAX, stepMinServings } from "@ona/shared"
import { useAuth } from "@/lib/auth"
import { useUser } from "@/hooks/useUser"
import { householdToDinersOrNull } from "@/lib/recipeView"
import { useMutationState } from "@tanstack/react-query"
import { recipeNotesSaveKey, useHouseholdCustomTags, useRecipeNotes, useSaveRecipeNotes } from "@/hooks/useRecipeNotes"

interface Props {
  recipeId: string
}

export function RecipeNotesSection({ recipeId }: Props) {
  const { data, isLoading } = useRecipeNotes(recipeId)
  const save = useSaveRecipeNotes(recipeId)
  const { user } = useAuth()
  // The household's servings (what the list buys anyway), from the fresh
  // profile (the signed-in copy can predate a change on another device); 2 when unknown.
  const { data: profile, isPending: profilePending } = useUser(user?.id)
  const num = (v: unknown) => (typeof v === "number" ? v : undefined)
  const householdServings =
    householdToDinersOrNull({
      adults: num(profile?.adults) ?? user?.adults,
      kidsCount: num(profile?.kidsCount) ?? user?.kidsCount,
      householdSize: user?.householdSize,
    }) ?? 2
  // null = untouched: open when one of the options already has something.
  const [moreOpen, setMoreOpen] = useState<boolean | null>(null)
  // «Guardando…» / «Guardado» for the last save of the minimum servings. Read
  // from the mutation cache, not local state: the first save moves the
  // page's servings scaler, the recipe reloads and this block remounts.
  const minSaves = useMutationState({
    filters: { mutationKey: recipeNotesSaveKey(recipeId) },
    select: (m) => ({ status: m.state.status, min: Boolean(m.state.variables && "minServings" in (m.state.variables as object)) }),
  }).filter((m) => m.min)
  const lastMinSave = minSaves[minSaves.length - 1]
  const minSave: "idle" | "saving" | "saved" =
    lastMinSave?.status === "pending" ? "saving" : lastMinSave?.status === "success" ? "saved" : "idle"

  const [editingNotes, setEditingNotes] = useState(false)
  const [notesDraft, setNotesDraft] = useState("")
  const [editingSubs, setEditingSubs] = useState(false)
  const [subsDraft, setSubsDraft] = useState("")

  useEffect(() => {
    if (data) {
      setNotesDraft(data.notes ?? "")
      setSubsDraft(data.substitutions ?? "")
    }
  }, [data])

  const rating = data?.rating ?? null
  const hasMore = Boolean(data?.minServings != null || data?.substitutions || (data?.customTags?.length ?? 0) > 0)
  // Opened by itself once, it stays open (clearing the last option mustn't fold it away).
  useEffect(() => {
    if (moreOpen === null && hasMore) setMoreOpen(true)
  }, [moreOpen, hasMore])
  const showMore = moreOpen ?? hasMore

  function setRating(next: number) {
    const value = next === rating ? null : next
    save.mutate({ rating: value })
  }

  function saveNotes() {
    const next = notesDraft.trim()
    const current = data?.notes ?? null
    setEditingNotes(false)
    if (next === (current ?? "")) return
    save.mutate({ notes: next === "" ? null : next })
  }

  function saveSubs() {
    const next = subsDraft.trim()
    const current = data?.substitutions ?? null
    setEditingSubs(false)
    if (next === (current ?? "")) return
    save.mutate({ substitutions: next === "" ? null : next })
  }

  if (isLoading) {
    return (
      <section className="mt-10 rounded-2xl border border-[#DDD6C5] bg-[#FFFEFA] p-5">
        <div className="text-eyebrow text-[#7A7066]">Tus notas</div>
        <p className="mt-2 font-italic italic text-[#7A7066]">Cargando…</p>
      </section>
    )
  }

  return (
    <section className="mt-10 rounded-2xl border border-[#DDD6C5] bg-[#FFFEFA] p-5 space-y-5">
      <div className="flex items-center justify-between">
        <div className="text-eyebrow text-[#7A7066]">Tus notas</div>
        {data?.lastEditedByUsername && data.lastEditedByUserId && data.lastEditedByUserId !== user?.id && (
          <div className="text-[10px] uppercase tracking-[0.1em] text-[#A39A8E]" data-testid="notes-edited-by">
            Editado por {data.lastEditedByUsername}
          </div>
        )}
      </div>

      {/* Rating */}
      <div>
        <div className="text-[10px] uppercase tracking-[0.18em] text-[#7A7066] mb-2">
          Valoración
        </div>
        <div className="flex items-center gap-1.5">
          {[1, 2, 3, 4, 5].map((n) => {
            const filled = rating != null && n <= rating
            return (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                disabled={save.isPending}
                aria-label={`${n} de 5`}
                aria-pressed={filled}
                className="rounded-full p-1 transition-all hover:scale-110 disabled:opacity-50"
              >
                <Star
                  size={22}
                  className={filled ? "fill-[#C65D38] text-[#C65D38]" : "text-[#DDD6C5]"}
                  strokeWidth={1.5}
                />
              </button>
            )
          })}
          {rating != null && (
            <button
              type="button"
              onClick={() => save.mutate({ rating: null })}
              className="ml-2 text-[10px] uppercase tracking-[0.12em] text-[#7A7066] hover:text-[#1A1612]"
            >
              Quitar
            </button>
          )}
        </div>
      </div>

      {/* Notes */}
      <NoteField
        label="Notas personales"
        placeholder="Le va un toque de comino. Mejor con caldo casero."
        value={data?.notes ?? null}
        draft={notesDraft}
        editing={editingNotes}
        onDraftChange={setNotesDraft}
        onStartEdit={() => setEditingNotes(true)}
        onCancel={() => {
          setNotesDraft(data?.notes ?? "")
          setEditingNotes(false)
        }}
        onSave={saveNotes}
      />

      {/* «Más opciones»: minimum servings, substitutions, own tags (2026-12-15). */}
      <div>
        <button
          type="button"
          onClick={() => setMoreOpen(!showMore)}
          aria-expanded={showMore}
          className="group inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-[#4A4239] hover:text-[#1A1612]"
        >
          Más opciones
          <ChevronDown size={15} aria-hidden className={`transition-transform ${showMore ? "rotate-180" : ""}`} />
        </button>
      </div>
      {showMore && (
        <div className="space-y-5" data-testid="notes-more-options">
          <MinServingsField
            value={data?.minServings ?? null}
            householdServings={householdServings}
            disabled={save.isPending || (Boolean(user) && profilePending)}
            status={minSave}
            onChange={(minServings) => save.mutate({ minServings })}
          />

          {/* Substitutions */}
          <NoteField
            label="Sustituciones tuyas"
            placeholder="Sin cebolla, con puerro. La nata por leche evaporada."
            value={data?.substitutions ?? null}
            draft={subsDraft}
            editing={editingSubs}
            onDraftChange={setSubsDraft}
            onStartEdit={() => setEditingSubs(true)}
            onCancel={() => {
              setSubsDraft(data?.substitutions ?? "")
              setEditingSubs(false)
            }}
            onSave={saveSubs}
          />

          {/* Custom tags (PR 8B) */}
          <CustomTagsField
            tags={data?.customTags ?? []}
            onChange={(next) => save.mutate({ customTags: next })}
          />
        </div>
      )}
    </section>
  )
}

function CustomTagsField({
  tags,
  onChange,
}: {
  tags: string[]
  onChange: (next: string[]) => void
}) {
  const { data: householdTags } = useHouseholdCustomTags()
  const [draft, setDraft] = useState("")

  const suggestions = (householdTags ?? [])
    .map((t) => t.tag)
    .filter((t) => !tags.includes(t))
    .slice(0, 6)

  function addTag(raw: string) {
    const trimmed = raw.trim().toLowerCase()
    if (!trimmed) return
    if (tags.includes(trimmed)) return
    if (tags.length >= 10) return
    onChange([...tags, trimmed])
    setDraft("")
  }
  function removeTag(t: string) {
    onChange(tags.filter((x) => x !== t))
  }

  return (
    <div>
      <div className="text-[10px] uppercase tracking-[0.18em] text-[#7A7066] mb-2">
        Etiquetas propias
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {tags.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 rounded-full bg-[#1A1612] pl-3 pr-1.5 py-1 text-[11px] text-[#FAF6EE]"
            >
              {t}
              <button
                type="button"
                onClick={() => removeTag(t)}
                aria-label={`Quitar ${t}`}
                className="ml-0.5 rounded-full p-0.5 hover:bg-[#FAF6EE]/15"
              >
                <X size={10} />
              </button>
            </span>
          ))}
        </div>
      )}
      {tags.length < 10 && (
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                addTag(draft)
              }
            }}
            placeholder="Añadir etiqueta (Enter)"
            maxLength={30}
            className="flex-1 min-w-[160px] border-b border-[#DDD6C5] bg-transparent py-1.5 text-[13px] outline-none focus:border-[#1A1612]"
          />
          {draft.trim() && (
            <button
              type="button"
              onClick={() => addTag(draft)}
              className="rounded-full bg-[#1A1612] px-3 py-1.5 text-[11px] uppercase tracking-[0.12em] text-[#FAF6EE]"
            >
              Añadir
            </button>
          )}
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="mt-3">
          <div className="text-[10px] uppercase tracking-[0.12em] text-[#A39A8E] mb-1.5">
            Ya usas
          </div>
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => addTag(s)}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#DDD6C5] px-2.5 py-0.5 text-[11px] text-[#7A7066] hover:border-[#1A1612] hover:text-[#1A1612]"
              >
                + {s}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function NoteField({
  label,
  placeholder,
  value,
  draft,
  editing,
  onDraftChange,
  onStartEdit,
  onCancel,
  onSave,
}: {
  label: string
  placeholder: string
  value: string | null
  draft: string
  editing: boolean
  onDraftChange: (s: string) => void
  onStartEdit: () => void
  onCancel: () => void
  onSave: () => void
}) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-[0.18em] text-[#7A7066] mb-2">{label}</div>
      {editing ? (
        <div>
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            rows={3}
            maxLength={1000}
            className="w-full rounded-md border border-[#DDD6C5] bg-transparent p-2 text-[13px] outline-none focus:border-[#1A1612]"
            placeholder={placeholder}
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full border border-[#DDD6C5] px-4 py-1.5 text-[11px] uppercase tracking-[0.12em] text-[#7A7066]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onSave}
              className="rounded-full bg-[#1A1612] px-4 py-1.5 text-[11px] uppercase tracking-[0.12em] text-[#FAF6EE]"
            >
              Guardar
            </button>
          </div>
        </div>
      ) : value ? (
        <button
          type="button"
          onClick={onStartEdit}
          className="group text-left w-full"
        >
          <p className="text-[13px] text-[#1A1612] whitespace-pre-wrap leading-relaxed">{value}</p>
          <div className="mt-1 inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.12em] text-[#A39A8E] group-hover:text-[#1A1612]">
            <Pencil size={10} /> Editar
          </div>
        </button>
      ) : (
        <button
          type="button"
          onClick={onStartEdit}
          className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#DDD6C5] px-3 py-1.5 text-[11px] uppercase tracking-[0.12em] text-[#7A7066] hover:border-[#1A1612] hover:text-[#1A1612]"
        >
          <Pencil size={10} /> Añadir
        </button>
      )}
    </div>
  )
}

/**
 * «¿La haces siempre en cantidad para guardar?» (recipe_notes.min_servings):
 * some dishes (lentejas, cocido, lasaña) are only worth making in a big pot;
 * whatever is left is kept or frozen. «Sí» starts the counter at the
 * household's servings + 2 and it never goes below + 1 (below that a minimum
 * does nothing); each change saves and says «Guardado». The shopping list
 * then buys for at least N each time it is cooked (specs/recipes.md →
 * Minimum servings).
 */
function MinServingsField({
  value,
  householdServings,
  disabled,
  status,
  onChange,
}: {
  value: number | null
  householdServings: number
  disabled: boolean
  status: "idle" | "saving" | "saved"
  onChange: (next: number | null) => void
}) {
  const question = "¿La haces siempre en cantidad para guardar?"
  const floor = minServingsFloor(householdServings)
  const choice = (on: boolean) =>
    `min-h-10 rounded-full border px-4 text-[13px] font-medium transition-colors disabled:opacity-50 ${
      on ? "border-[#1A1612] bg-[#1A1612] text-[#FAF6EE]" : "border-[#DDD6C5] text-[#4A4239] hover:border-[#1A1612]"
    }`
  return (
    <div data-testid="min-servings">
      <p id="min-servings-question" className="mb-2 text-[14px] text-[#1A1612]">{question}</p>
      <div role="group" aria-labelledby="min-servings-question" className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={value != null}
          disabled={disabled}
          onClick={() => value == null && onChange(minServingsStart(householdServings))}
          className={choice(value != null)}
        >
          Sí
        </button>
        <button
          type="button"
          aria-pressed={value == null}
          disabled={disabled}
          onClick={() => value != null && onChange(null)}
          className={choice(value == null)}
        >
          No
        </button>
        {status !== "idle" && (
          <span role="status" className="ml-1 text-[12px] font-medium text-[#2D6A4F]" data-testid="min-servings-status">
            {status === "saving" ? "Guardando…" : "Guardado"}
          </span>
        )}
      </div>
      {value != null && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-[#4A4239]">
          <span>Para al menos</span>
          <div className="inline-flex items-center rounded-full border border-[#DDD6C5]">
            <button
              type="button"
              aria-label="Una ración menos"
              onClick={() => onChange(stepMinServings(value, -1, householdServings))}
              disabled={disabled || value <= floor}
              className="min-h-10 px-3 text-[#1A1612] disabled:opacity-40"
            >
              −
            </button>
            <span className="min-w-[2ch] text-center font-medium text-[#1A1612]" data-testid="min-servings-value">
              {value}
            </span>
            <button
              type="button"
              aria-label="Una ración más"
              onClick={() => onChange(stepMinServings(value, 1, householdServings))}
              disabled={disabled || value >= MIN_SERVINGS_MAX}
              className="min-h-10 px-3 text-[#1A1612] disabled:opacity-40"
            >
              +
            </button>
          </div>
          <span>raciones</span>
          <p className="w-full text-[12px] text-[#7A7066]">
            La lista comprará para {value} cada vez; lo que sobre, a la nevera o al congelador.
          </p>
        </div>
      )}
    </div>
  )
}
