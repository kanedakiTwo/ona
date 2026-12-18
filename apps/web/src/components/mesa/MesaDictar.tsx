"use client"

/**
 * The microphone of the mesa (17-dic): her iPad keyboard has no dictation
 * key, so the note of «¿Por qué no?» and «Arreglar» get their own. It records
 * until she pauses (or taps again), sends it to `POST /stt` (open to the
 * revisora, without a plan) and hands the text back to be added to the box.
 */
import { useEffect, useState } from "react"
import { Loader2, Mic, Square } from "lucide-react"
import { recorderSupported, useRecorder } from "@/hooks/useRecorder"
import { REPERTOIRE_RECORDER } from "@/lib/repertoireVoice"
import { api, ApiError } from "@/lib/api"

export { joinDictado } from "@/lib/mesa"

export function MesaDictar({ onText, disabled = false }: { onText: (said: string) => void; disabled?: boolean }) {
  const recorder = useRecorder(REPERTOIRE_RECORDER)
  const [can, setCan] = useState(false)
  useEffect(() => setCan(recorderSupported()), [])
  const [busy, setBusy] = useState(false)
  const [line, setLine] = useState("")
  const { cancel } = recorder
  useEffect(() => () => cancel(), [cancel])

  if (!can) return null
  const listening = recorder.recording

  async function toggle() {
    if (recorder.recording) return recorder.stop()
    if (busy) return
    setLine("")
    const blob = await recorder.start()
    if (!blob) {
      const micError = recorder.lastError()
      if (micError) setLine(micError)
      return
    }
    setBusy(true)
    try {
      const form = new FormData()
      form.append("audio", blob, blob.type.includes("mp4") ? "voz.m4a" : "voz.webm")
      const { text } = await api.upload<{ text: string }>("/stt", form)
      if (text?.trim()) onText(text)
      else setLine("No te he oído bien. Prueba otra vez o escríbelo.")
    } catch (err) {
      setLine(err instanceof ApiError && err.status === 503 ? "Ahora mismo no puedo escucharte: escríbelo, que también vale." : "No te he entendido. Prueba otra vez o escríbelo.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={disabled || busy}
        aria-label={listening ? "Parar de grabar" : "Dictarlo en voz alta"}
        className={`relative flex min-h-[56px] items-center gap-2.5 rounded-full px-6 text-[18px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60 ${
          listening ? "bg-terracotta text-cream" : "border-2 border-ink bg-paper text-ink"
        }`}
      >
        {busy ? <Loader2 size={22} className="animate-spin" aria-hidden="true" /> : listening ? <Square size={18} fill="currentColor" aria-hidden="true" /> : <Mic size={22} aria-hidden="true" />}
        {busy ? "Un momento…" : listening ? "Te escucho. Toca para terminar" : "Dictarlo"}
      </button>
      {line && (
        <span className="text-[16px] text-ink-mid" aria-live="polite">
          {line}
        </span>
      )}
    </div>
  )
}
