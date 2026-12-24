"use client"

/**
 * «Probar recetas» of La mesa de la Yaya (D-1045, specs/mesa-yaya.md), made
 * for an iPad in landscape: on the left, the recipe's real page in a phone
 * frame (what households will see); on the right, the labels the kitchen
 * uses, changed by touch; below, «No» (with its reason) and «Sí, vale»
 * (publishes it). Ten at a time. After the new ones, the recipes already
 * published, once each (D-1065): «Está bien» or «Hay que mirarla» (to the
 * kitchen, or out of the catalogue if she decides so). On any of them,
 * «Arreglar»: she says what she'd change and what she accepts is saved at
 * once (MesaArreglar).
 *
 * 17-dic (her first sitting, on an iPad 9): the answers sit in a bar fixed at
 * the bottom (in portrait they were below the fold; in landscape at 1080×740
 * they covered the card), «No» takes several reasons, the note has its own
 * microphone (MesaDictar: her keyboard has none), «Ver las recetas» goes to
 * the catalogue, and `/mesa?receta=<id>` («Revisarla» on a recipe) puts that
 * recipe first.
 */
import { useEffect, useState } from "react"
import Link from "next/link"
import { BookOpen, Check, ChevronLeft, PencilLine, X } from "lucide-react"
import { MESA_NO_REASONS, MESA_NO_REASON_LABEL, mesaNoMotivosText, type MesaArreglo, type MesaNoReason, type MesaRecipe, type MesaTagsPatch } from "@ona/shared"
import { MesaArreglar } from "./MesaArreglar"
import { MesaDictar, joinDictado } from "./MesaDictar"
import { useMesaCard, useMesaNo, useMesaQueue, useMesaTags, useMesaUndoNo, useMesaYes } from "@/hooks/useMesa"
import { allergenLabel } from "@/lib/recipeView"
import { useAuth } from "@/lib/auth"
import {
  DIFFICULTY_OPTIONS,
  FREQUENCY_OPTIONS,
  MEAL_ORDER,
  REVISION_LAUNCH_KEY,
  toggleReason,
  SEASON_LABEL,
  SEASON_ORDER,
  cycleMeal,
  mealChipLabel,
  mesaCopy,
  mesaPosition,
  mesaTags,
  timeLine,
  toggleSeason,
} from "@/lib/mesa"

type NoStep = { recipe: MesaRecipe; reasons: MesaNoReason[]; note: string; sent: boolean; retirar: boolean }

const kicker = "text-[13px] font-medium uppercase tracking-[0.18em] text-ink-muted"

function Chip({ on, half, onClick, children, label }: { on: boolean; half?: boolean; onClick: () => void; children: React.ReactNode; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      className={`min-h-[44px] rounded-full border-[1.5px] px-4 text-[16px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
        on ? (half ? "border-border bg-cream-deep text-ink" : "border-ink bg-ink text-cream") : "border-border bg-paper text-ink hover:border-ink-muted"
      }`}
    >
      {children}
    </button>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-3 border-b border-border-soft py-2">
      <span className="text-[15px] leading-tight text-ink-mid">{label}</span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

export function MesaProbar() {
  const queue = useMesaQueue(true)
  // «Revisarla» on a recipe of the catalogue: /mesa?receta=<id> shows it first.
  const [pinnedId, setPinnedId] = useState<string | null>(null)
  useEffect(() => {
    setPinnedId(new URLSearchParams(window.location.search).get("receta"))
    // She is in her review: «Menú» in this launch of the app now stays on the menu (useOnboardingGate).
    try {
      sessionStorage.setItem(REVISION_LAUNCH_KEY, "1")
    } catch {}
  }, [])
  const pinned = useMesaCard(pinnedId)
  const yes = useMesaYes()
  const no = useMesaNo()
  const undo = useMesaUndoNo()
  const tags = useMesaTags()
  // The mesa is the revisora's whole app (her home-screen icon lands here):
  // no «Inicio» to a menu she doesn't use, and «Por hoy, basta» closes here.
  const { user } = useAuth()
  const isReviewer = user?.role === "reviewer"
  const [paused, setPaused] = useState(false)

  const [list, setList] = useState<MesaRecipe[]>([])
  const [batch, setBatch] = useState(0)
  const [total, setTotal] = useState(0)
  const [done, setDone] = useState(0)
  const [noStep, setNoStep] = useState<NoStep | null>(null)
  const [fixing, setFixing] = useState<MesaRecipe | null>(null)
  // Bumped after «Arreglar» saves, so the recipe page on the left shows the fix.
  const [frame, setFrame] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)

  const pinnedCard = pinned.data ?? null
  useEffect(() => {
    if (queue.data) {
      const recetas = pinnedCard ? [pinnedCard, ...queue.data.recetas.filter((r) => r.id !== pinnedCard.id)] : queue.data.recetas
      setList(recetas)
      setBatch(recetas.length)
      setTotal(queue.data.total)
      setDone(0)
    }
  }, [queue.data, pinnedCard])

  useEffect(() => {
    if (pinned.isError) setNotice("Esa receta ya tiene tu respuesta.")
  }, [pinned.isError])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 3500)
    return () => clearTimeout(t)
  }, [notice])

  const current = paused ? null : (list[0] ?? null)
  const copy = mesaCopy(current?.kind ?? "nueva")

  function next() {
    setList((l) => l.slice(1))
    setDone((d) => d + 1)
  }

  async function sayYes() {
    if (!current || yes.isPending) return
    try {
      const r = await yes.mutateAsync(current.id)
      setNotice(copy.yesDone(r.name, r.waitingPhoto))
      next()
    } catch {
      setNotice("No se ha podido guardar. Prueba otra vez.")
    }
  }

  async function sendNo(retirar = false) {
    if (!noStep?.reasons.length || no.isPending) return
    try {
      await no.mutateAsync({
        id: noStep.recipe.id,
        input: { motivos: noStep.reasons, ...(noStep.note.trim() ? { nota: noStep.note.trim() } : {}), ...(retirar ? { retirar: true } : {}) },
      })
      setNoStep({ ...noStep, sent: true, retirar })
    } catch {
      setNotice("No se ha podido guardar. Prueba otra vez.")
    }
  }

  async function undoNo() {
    if (!noStep) return
    try {
      await undo.mutateAsync(noStep.recipe.id)
      setNoStep(null)
    } catch {
      setNotice("No se ha podido deshacer.")
    }
  }

  function afterNo() {
    setNoStep(null)
    next()
  }

  function afterFix(arreglo: MesaArreglo | null) {
    setFixing(null)
    if (!arreglo) return
    const fresh = arreglo.recipe
    if (fresh) {
      setList((l) => (l[0]?.id === fresh.id ? [fresh, ...l.slice(1)] : l))
      setFrame((f) => f + 1)
    }
    // Held for Miguel (it touched the allergens): the recipe leaves her queue until it is fixed.
    if (arreglo.parados.length) next()
  }

  async function changeTags(patch: MesaTagsPatch, optimistic: Partial<MesaRecipe>) {
    if (!current) return
    const before = current
    setList((l) => [{ ...l[0], ...optimistic }, ...l.slice(1)])
    try {
      const fresh = await tags.mutateAsync({ id: before.id, patch })
      setList((l) => (l[0]?.id === fresh.id ? [fresh, ...l.slice(1)] : l))
    } catch {
      setList((l) => (l[0]?.id === before.id ? [before, ...l.slice(1)] : l))
      setNotice("No se ha podido cambiar. Prueba otra vez.")
    }
  }

  const position = batch > 0 ? Math.min(done + 1, batch) : 0

  return (
    <div className="fixed inset-0 flex flex-col bg-cream font-body text-ink" data-testid="mesa">
      <header className="flex shrink-0 items-center justify-between gap-4 px-5 pb-2 pt-[calc(12px+var(--safe-top))] lg:px-10">
        {isReviewer ? (
          <Link href="/recipes" className="inline-flex min-h-[44px] min-w-[120px] items-center gap-2 text-[17px] font-medium" data-testid="mesa-ver-recetas">
            <BookOpen size={20} strokeWidth={2} aria-hidden="true" />
            Ver las recetas
          </Link>
        ) : (
          <Link href="/menu" className="inline-flex min-h-[44px] items-center gap-2 text-[18px] font-medium">
            <ChevronLeft size={22} strokeWidth={2} aria-hidden="true" />
            Inicio
          </Link>
        )}
        {current && (
          <span className="text-center text-[17px] text-ink-mid" data-testid="mesa-posicion">
            {mesaPosition(position, batch, queue.data?.repaso)}
          </span>
        )}
        {isReviewer ? (
          current ? (
            <button type="button" onClick={() => setPaused(true)} className="min-h-[44px] min-w-[120px] text-right text-[17px] text-ink-mid">
              Por hoy, basta
            </button>
          ) : (
            <span aria-hidden="true" className="min-w-[120px]" />
          )
        ) : (
          <Link href="/menu" className="min-h-[44px] content-center text-[17px] text-ink-mid">
            Por hoy, basta
          </Link>
        )}
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-4 lg:overflow-hidden lg:px-10">
      {queue.isLoading && <p className="m-auto text-[19px] text-ink-mid">Buscando las recetas que esperan tu sí…</p>}
      {queue.isError && (
        <div className="m-auto flex flex-col items-center gap-4 text-center">
          <p className="text-[19px] text-ink-mid">No se han podido traer las recetas.</p>
          <button type="button" onClick={() => queue.refetch()} className="min-h-[56px] rounded-full bg-ink px-8 text-[18px] font-semibold text-cream">
            Probar otra vez
          </button>
        </div>
      )}

      {queue.data && !current && (
        <div className="m-auto flex max-w-[560px] flex-col items-center gap-5 text-center" data-testid="mesa-fin">
          <h1 className="font-display text-[44px] leading-none tracking-[-0.025em]">{total - done > 0 ? "Por hoy has terminado" : "No queda ninguna"}</h1>
          <p className="text-[19px] leading-snug text-ink-mid">
            {total - done > 0
              ? `Quedan ${total - done} esperando. Cuando quieras, ${paused ? "seguimos" : "otras 10"}.`
              : "Todas las recetas tienen ya tu respuesta. Gracias."}
          </p>
          <div className="flex gap-3">
            {total - done > 0 && (
              <button
                type="button"
                onClick={() => (paused ? setPaused(false) : queue.refetch())}
                className="min-h-[60px] rounded-full bg-ink px-8 text-[19px] font-semibold text-cream"
              >
                {paused ? "Seguir" : "Otras 10"}
              </button>
            )}
            <Link href={isReviewer ? "/recipes" : "/menu"} className="inline-flex min-h-[60px] items-center rounded-full border-2 border-border px-8 text-[19px] font-semibold">
              {isReviewer ? "Ver las recetas" : "Volver"}
            </Link>
          </div>
        </div>
      )}

      {current && (
          <div className="flex flex-col gap-5 lg:h-full lg:flex-row">
            <section className="flex shrink-0 flex-col gap-2 lg:h-full lg:w-[380px]">
              <span className={kicker}>Así la verá la gente</span>
              <div className="mx-auto h-[560px] w-full max-w-[406px] overflow-hidden rounded-[34px] border-8 border-ink bg-cream lg:h-auto lg:min-h-0 lg:flex-1">
                <iframe key={`${current.id}-${frame}`} src={`/recipes/${current.id}`} title={`Así la verá la gente: ${current.name}`} className="h-full w-full border-0" />
              </div>
            </section>

            <section className="flex min-w-0 flex-1 flex-col rounded-[28px] border border-border-soft bg-paper px-6 py-4 lg:overflow-y-auto" aria-label="Lo que usa la cocina">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pb-1">
                <span className="text-[13px] font-medium uppercase tracking-[0.18em] text-terracotta-deep">Lo que usa la cocina · no lo ve la gente</span>
                <span className="text-[14px] text-ink-muted">Toca para cambiar</span>
              </div>
              <span
                data-testid="mesa-tipo"
                className={`w-fit rounded-full px-3 py-1 text-[14px] font-medium ${current.kind === "publicada" ? "bg-forest/10 text-forest" : "bg-cream-deep text-ink"}`}
              >
                {copy.badge}
              </span>
              <h1 className="font-display text-[30px] leading-tight tracking-[-0.02em]">{current.name}</h1>

              <Row label="¿Cuándo?">
                {MEAL_ORDER.map((meal) => {
                  const fit = current.mealFit[meal]
                  return (
                    <Chip
                      key={meal}
                      on={!!fit}
                      half={fit === "mid"}
                      onClick={() => {
                        const nextFit = cycleMeal(current.mealFit, meal)
                        if (!nextFit) return setNotice("Tiene que valer para alguna comida.")
                        void changeTags({ mealFit: nextFit }, { mealFit: nextFit })
                      }}
                    >
                      {mealChipLabel(meal, fit)}
                    </Chip>
                  )
                })}
              </Row>
              <Row label="¿Cada cuánto?">
                {FREQUENCY_OPTIONS.map((o) => {
                  const on = (current.frequency ?? "normal") === o.value
                  return (
                    <Chip key={o.value} on={on} onClick={() => !on && void changeTags({ frequency: o.value }, { frequency: o.value === "normal" ? null : o.value })}>
                      {o.label}
                    </Chip>
                  )
                })}
              </Row>
              <Row label="Temporada">
                {SEASON_ORDER.map((season) => (
                  <Chip
                    key={season}
                    on={!!current.seasonFit[season]}
                    onClick={() => {
                      const nextFit = toggleSeason(current.seasonFit, season)
                      if (!nextFit) return setNotice("Tiene que valer para alguna temporada.")
                      void changeTags({ seasonFit: nextFit }, { seasonFit: nextFit })
                    }}
                  >
                    {SEASON_LABEL[season]}
                  </Chip>
                ))}
              </Row>
              <Row label="Dificultad">
                {DIFFICULTY_OPTIONS.map((o) => (
                  <Chip key={o.value} on={current.difficulty === o.value} onClick={() => current.difficulty !== o.value && void changeTags({ difficulty: o.value }, { difficulty: o.value })}>
                    {o.label}
                  </Chip>
                ))}
              </Row>
              <Row label="¿Se congela?">
                <Chip on={current.freezable === true} onClick={() => current.freezable !== true && void changeTags({ freezable: true }, { freezable: true })}>
                  Sí, se congela
                </Chip>
                <Chip on={current.freezable === false} onClick={() => current.freezable !== false && void changeTags({ freezable: false }, { freezable: false })}>
                  No se congela
                </Chip>
              </Row>

              <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-3 gap-y-1 py-2 text-[15px] leading-snug">
                {current.course && (
                  <>
                    <dt className="text-ink-mid">Plato</dt>
                    <dd>{current.course}</dd>
                  </>
                )}
                {timeLine(current) && (
                  <>
                    <dt className="text-ink-mid">Tiempo</dt>
                    <dd>{timeLine(current)}</dd>
                  </>
                )}
                {current.fridgeDays != null && (
                  <>
                    <dt className="text-ink-mid">En la nevera</dt>
                    <dd>{current.fridgeDays} días</dd>
                  </>
                )}
                {mesaTags(current).length > 0 && (
                  <>
                    <dt className="text-ink-mid">Etiquetas</dt>
                    <dd>{mesaTags(current).join(" · ")}</dd>
                  </>
                )}
                <dt className="text-ink-mid">Alérgenos</dt>
                <dd>
                  {current.allergens.length ? current.allergens.map(allergenLabel).join(", ") : "Ninguno de los 14"} <span className="text-ink-muted">· los revisa Miguel</span>
                </dd>
                {current.kcal != null && (
                  <>
                    <dt className="text-ink-mid">Energía</dt>
                    <dd>{current.kcal} kcal la ración</dd>
                  </>
                )}
                {current.credit && (
                  <>
                    <dt className="text-ink-mid">De dónde</dt>
                    <dd className="text-ink-muted">{current.credit}</dd>
                  </>
                )}
              </dl>

              {current.catador && (
                <p className="mt-auto rounded-2xl bg-bone px-4 py-3 text-[15px] leading-snug text-ink-mid" data-testid="mesa-catador">
                  <strong className="text-ink">El catador dice:</strong> «{current.catador.verdict}{current.catador.why ? `: ${current.catador.why}` : ""}»
                </p>
              )}
            </section>
          </div>
      )}
      </main>

      {current && (
        <footer className="flex shrink-0 flex-col gap-2 border-t border-border-soft bg-cream px-5 pb-[calc(10px+var(--safe-bottom))] pt-3 lg:px-10">
          <nav className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1fr)] gap-4" aria-label="Tu respuesta">
            <button
              type="button"
              onClick={() => setNoStep({ recipe: current, reasons: [], note: "", sent: false, retirar: false })}
              className="flex h-[64px] items-center justify-center gap-2.5 rounded-full border-2 border-warn-text bg-warn-bg text-[22px] font-semibold text-warn-text"
            >
              <X size={26} strokeWidth={2.4} aria-hidden="true" />
              {copy.no}
            </button>
            <button
              type="button"
              onClick={() => setFixing(current)}
              className="flex h-[64px] items-center justify-center gap-2.5 rounded-full border-2 border-ink bg-paper text-[22px] font-semibold text-ink"
            >
              <PencilLine size={24} strokeWidth={2.2} aria-hidden="true" />
              Arreglar
            </button>
            <button
              type="button"
              onClick={sayYes}
              disabled={yes.isPending}
              className="flex h-[64px] items-center justify-center gap-2.5 rounded-full bg-forest text-[22px] font-semibold text-cream disabled:opacity-60"
            >
              <Check size={26} strokeWidth={2.4} aria-hidden="true" />
              {yes.isPending ? copy.yesPending : copy.yes}
            </button>
          </nav>
          <p className="text-center text-[15px] text-ink-muted">{copy.footer}</p>
        </footer>
      )}

      {noStep && (
        <div className="fixed inset-0 z-10 flex items-end justify-center bg-ink/40" role="dialog" aria-modal="true" aria-label={mesaCopy(noStep.recipe.kind).dialogTitle}>
          <div className="flex max-h-[100dvh] w-full max-w-[900px] flex-col gap-5 overflow-y-auto rounded-t-[32px] bg-paper px-8 pb-[calc(28px+var(--safe-bottom))] pt-7">
            {!noStep.sent ? (
              <>
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="font-display text-[36px] leading-none tracking-[-0.02em]">{mesaCopy(noStep.recipe.kind).dialogTitle}</h2>
                  <button type="button" onClick={() => setNoStep(null)} className="min-h-[44px] text-[17px] text-ink-mid">
                    Cancelar
                  </button>
                </div>
                <p className="text-[17px] text-ink-mid">«{noStep.recipe.name}». Elige uno o varios: vuelven a la cocina, y el catador aprende de ellos.</p>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  {MESA_NO_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={noStep.reasons.includes(r)}
                      onClick={() => setNoStep({ ...noStep, reasons: toggleReason(noStep.reasons, r) })}
                      className={`flex min-h-[64px] items-center gap-2 rounded-2xl border-2 px-4 text-left text-[18px] font-medium ${noStep.reasons.includes(r) ? "border-ink bg-ink text-cream" : "border-border bg-paper"}`}
                    >
                      {noStep.reasons.includes(r) && <Check size={20} strokeWidth={2.6} aria-hidden="true" className="shrink-0" />}
                      {MESA_NO_REASON_LABEL[r]}
                    </button>
                  ))}
                </div>
                <label className="flex flex-col gap-2 text-[16px] text-ink-mid">
                  Si quieres, cuéntalo (no hace falta)
                  <textarea
                    value={noStep.note}
                    onChange={(e) => setNoStep({ ...noStep, note: e.target.value })}
                    maxLength={500}
                    rows={2}
                    className="rounded-2xl border-2 border-border bg-cream px-4 py-3 text-[18px] text-ink focus:border-ink focus:outline-none"
                  />
                </label>
                <MesaDictar onText={(said) => setNoStep((s) => (s ? { ...s, note: joinDictado(s.note, said).slice(0, 500) } : s))} />
                {noStep.recipe.kind === "publicada" ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => sendNo(false)}
                        disabled={!noStep.reasons.length || no.isPending}
                        className="min-h-[64px] rounded-full bg-ink text-[20px] font-semibold text-cream disabled:opacity-40"
                      >
                        {no.isPending ? "Guardando…" : "Que la arregle la cocina"}
                      </button>
                      <button
                        type="button"
                        onClick={() => sendNo(true)}
                        disabled={!noStep.reasons.length || no.isPending}
                        className="min-h-[64px] rounded-full border-2 border-warn-text bg-warn-bg text-[20px] font-semibold text-warn-text disabled:opacity-40"
                      >
                        Quitarla del todo
                      </button>
                    </div>
                    <p className="-mt-2 text-[15px] text-ink-muted">Quitarla: deja de salir en las recetas y en los menús nuevos. Quien ya la tenga en su menú, la conserva.</p>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => sendNo(false)}
                    disabled={!noStep.reasons.length || no.isPending}
                    className="min-h-[64px] rounded-full bg-ink text-[20px] font-semibold text-cream disabled:opacity-40"
                  >
                    {no.isPending ? "Guardando…" : "No la publiques"}
                  </button>
                )}
              </>
            ) : (
              <>
                <h2 className="font-display text-[34px] leading-none tracking-[-0.02em]">
                  {noStep.recipe.kind === "publicada" ? (noStep.retirar ? "Quitada" : "A la cocina") : "No se publica"}
                </h2>
                <p className="text-[18px] text-ink-mid">
                  {noStep.retirar
                    ? `«${noStep.recipe.name}» ya no saldrá en las recetas ni en los menús nuevos. ${noStep.reasons.length > 1 ? "Tus motivos" : "Tu motivo"}: ${mesaNoMotivosText(noStep.reasons)}.`
                    : `«${noStep.recipe.name}» vuelve a la cocina con ${noStep.reasons.length > 1 ? "tus motivos" : "tu motivo"}: ${mesaNoMotivosText(noStep.reasons)}.`}
                </p>
                <div className="flex justify-end gap-3">
                  <button type="button" onClick={undoNo} disabled={undo.isPending} className="min-h-[60px] rounded-full border-2 border-border px-7 text-[19px] font-semibold">
                    Deshacer
                  </button>
                  <button type="button" onClick={afterNo} className="min-h-[60px] rounded-full bg-ink px-8 text-[19px] font-semibold text-cream">
                    Siguiente receta
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {fixing && <MesaArreglar recipe={fixing} onClose={afterFix} />}

      {notice && (
        <div role="status" className="fixed inset-x-0 bottom-[calc(130px+var(--safe-bottom))] z-20 mx-auto w-fit max-w-[90vw] rounded-full bg-ink px-6 py-3 text-[17px] text-cream shadow-lg">
          {notice}
        </div>
      )}
    </div>
  )
}
