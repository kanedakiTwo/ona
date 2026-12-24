"use client"

/**
 * «Arreglar» of La mesa de la Yaya (D-1065, phase 1 of D-1045,
 * specs/mesa-yaya.md): she says what she would change, Mimo turns it into
 * concrete changes (before → after), she accepts them one by one, and what
 * she accepts is saved at once («sale al momento»). A change that touches
 * the allergens is held for Miguel; the rest is saved.
 */
import { useState } from "react"
import { ArrowRight, Check } from "lucide-react"
import type { MesaArreglo, MesaPropuesta, MesaRecipe } from "@ona/shared"
import { useMesaFixProposal, useMesaFixSave } from "@/hooks/useMesa"
import { ApiError } from "@/lib/api"
import { MesaDictar, joinDictado } from "./MesaDictar"

type Step = { at: "decir" } | { at: "elegir"; propuesta: MesaPropuesta; vale: boolean[] } | { at: "hecho"; arreglo: MesaArreglo }

const message = (err: unknown) => (err instanceof ApiError && err.message ? err.message : "No se ha podido. Prueba otra vez en un momento.")

export function MesaArreglar({ recipe, onClose }: { recipe: MesaRecipe; onClose: (arreglo: MesaArreglo | null) => void }) {
  const [texto, setTexto] = useState("")
  const [step, setStep] = useState<Step>({ at: "decir" })
  const [error, setError] = useState<string | null>(null)
  const propose = useMesaFixProposal()
  const save = useMesaFixSave()
  const published = recipe.kind === "publicada"

  async function read() {
    if (texto.trim().length < 2 || propose.isPending) return
    setError(null)
    try {
      const propuesta = await propose.mutateAsync({ id: recipe.id, texto: texto.trim() })
      setStep({ at: "elegir", propuesta, vale: propuesta.cambios.map(() => false) })
    } catch (err) {
      setError(message(err))
    }
  }

  async function keep() {
    if (step.at !== "elegir" || save.isPending) return
    const cambios = step.propuesta.cambios.filter((_, i) => step.vale[i]).map((c) => c.cambio)
    if (!cambios.length) return
    setError(null)
    try {
      const arreglo = await save.mutateAsync({ id: recipe.id, input: { texto: texto.trim(), cambios } })
      setStep({ at: "hecho", arreglo })
    } catch (err) {
      setError(message(err))
    }
  }

  const chosen = step.at === "elegir" ? step.vale.filter(Boolean).length : 0

  return (
    <div className="fixed inset-0 z-10 flex items-end justify-center bg-ink/40" role="dialog" aria-modal="true" aria-label="Arreglar la receta">
      <div className="flex max-h-[92vh] w-full max-w-[900px] flex-col gap-5 overflow-y-auto rounded-t-[32px] bg-paper px-8 pb-[calc(28px+var(--safe-bottom))] pt-7" data-testid="mesa-arreglar">
        {step.at === "decir" && (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-display text-[36px] leading-none tracking-[-0.02em]">¿Qué le cambiarías?</h2>
              <button type="button" onClick={() => onClose(null)} className="min-h-[44px] text-[17px] text-ink-mid">
                Cancelar
              </button>
            </div>
            <p className="text-[17px] leading-snug text-ink-mid">
              «{recipe.name}». Dilo como se lo dirías a alguien en la cocina: «menos sal», «son 40 minutos, no 20», «le falta un diente de ajo». Escríbelo o pulsa «Dictarlo» y díselo.
            </p>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              maxLength={1000}
              rows={4}
              aria-label="Lo que le cambiarías"
              className="rounded-2xl border-2 border-border bg-cream px-4 py-3 text-[20px] leading-snug text-ink focus:border-ink focus:outline-none"
            />
            <MesaDictar onText={(said) => setTexto((t) => joinDictado(t, said).slice(0, 1000))} disabled={propose.isPending} />
            <button
              type="button"
              onClick={read}
              disabled={texto.trim().length < 2 || propose.isPending}
              className="min-h-[64px] rounded-full bg-ink text-[20px] font-semibold text-cream disabled:opacity-40"
            >
              {propose.isPending ? "Mimo lo está leyendo…" : "Ver los cambios"}
            </button>
          </>
        )}

        {step.at === "elegir" && (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-display text-[36px] leading-none tracking-[-0.02em]">{step.propuesta.cambios.length ? "Esto es lo que cambiaría" : "No he sabido cambiarlo"}</h2>
              <button type="button" onClick={() => onClose(null)} className="min-h-[44px] text-[17px] text-ink-mid">
                Cancelar
              </button>
            </div>
            {step.propuesta.cambios.length > 0 ? (
              <>
                <p className="text-[17px] text-ink-mid">Toca «Vale» en cada cambio que quieras.</p>
                <ul className="flex flex-col gap-3">
                  {step.propuesta.cambios.map((c, i) => (
                    <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-2xl border-2 border-border-soft bg-cream px-5 py-4">
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="text-[19px] font-semibold">{c.que}</span>
                        <span className="flex flex-wrap items-center gap-2 text-[17px] leading-snug">
                          {c.antes !== null && <span className={c.despues === null ? "text-warn-text line-through" : "text-ink-muted line-through"}>{c.antes}</span>}
                          {c.antes !== null && c.despues !== null && <ArrowRight size={18} aria-label="pasa a" className="text-ink-muted" />}
                          {c.despues !== null && <span>{c.despues}</span>}
                          {c.despues === null && <span className="text-warn-text">(se quita)</span>}
                          {c.antes === null && <span className="text-forest">(nuevo)</span>}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-pressed={step.vale[i]}
                        aria-label={`Vale: ${c.que}`}
                        onClick={() => setStep({ ...step, vale: step.vale.map((v, j) => (j === i ? !v : v)) })}
                        className={`flex min-h-[56px] min-w-[112px] items-center justify-center gap-2 rounded-full border-2 text-[18px] font-semibold ${
                          step.vale[i] ? "border-forest bg-forest text-cream" : "border-border bg-paper text-ink"
                        }`}
                      >
                        {step.vale[i] && <Check size={20} strokeWidth={2.6} aria-hidden="true" />}
                        Vale
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-[18px] leading-snug text-ink-mid">Prueba a decirlo de otra forma. Si no se arregla hablando, «Hay que mirarla» y se lo pasas a la cocina.</p>
            )}
            {step.propuesta.nota && (
              <p className="rounded-2xl bg-bone px-4 py-3 text-[16px] leading-snug text-ink-mid" data-testid="mesa-arreglar-nota">
                {step.propuesta.nota}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setStep({ at: "decir" })} className="min-h-[64px] rounded-full border-2 border-border text-[19px] font-semibold">
                Volver a decirlo
              </button>
              <button
                type="button"
                onClick={keep}
                disabled={chosen === 0 || save.isPending}
                className="min-h-[64px] rounded-full bg-ink text-[20px] font-semibold text-cream disabled:opacity-40"
              >
                {save.isPending ? "Guardando…" : chosen === 1 ? "Guardar 1 cambio" : `Guardar ${chosen} cambios`}
              </button>
            </div>
            {published && <p className="-mt-2 text-center text-[15px] text-ink-muted">Lo que guardes lo ven todas las casas al momento. Si toca los alérgenos, lo mira antes Miguel.</p>}
          </>
        )}

        {step.at === "hecho" && (
          <>
            <h2 className="font-display text-[34px] leading-none tracking-[-0.02em]">{step.arreglo.guardados.length ? "Guardado" : "Se lo paso a Miguel"}</h2>
            {step.arreglo.guardados.length > 0 && (
              <>
                <p className="text-[18px] text-ink-mid">{published ? "Ya está en la receta: lo ven todas las casas." : "Ya está en la receta."}</p>
                <ul className="flex flex-col gap-1 text-[17px]">
                  {step.arreglo.guardados.map((g) => (
                    <li key={g} className="flex items-start gap-2">
                      <Check size={20} strokeWidth={2.4} className="mt-0.5 flex-shrink-0 text-forest" aria-hidden="true" />
                      {g}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {step.arreglo.parados.length > 0 && (
              <p className="rounded-2xl bg-warn-bg px-4 py-3 text-[17px] leading-snug text-warn-text" data-testid="mesa-arreglar-parados">
                Esto lo mira Miguel antes, porque cambia los alérgenos: {step.arreglo.parados.join("; ")}. La receta vuelve a tu mesa cuando esté.
              </p>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => onClose(step.arreglo)} className="min-h-[60px] rounded-full bg-ink px-8 text-[19px] font-semibold text-cream">
                {step.arreglo.parados.length ? "Siguiente receta" : "Seguir con la receta"}
              </button>
            </div>
          </>
        )}

        {error && (
          <p role="alert" className="text-[17px] text-warn-text">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
