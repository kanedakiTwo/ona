"use client"

/**
 * The microphone of the sign-up's boxes: «¿Qué soléis cocinar en casa?» and
 * «¿Y algo que no os guste nada?» (PRO-1506: an iPad whose keyboard has no
 * microphone). Records, goes through `POST /stt` and hands the text over;
 * it doesn't show without a recorder in the browser, and it goes away when
 * voice isn't available on their plan (402) or at all (503), with a soft
 * line.
 */
import { useEffect, useState } from "react"
import { Loader2, Mic, Square } from "lucide-react"
import { api, ApiError } from "@/lib/api"
import { cn } from "@/lib/utils"
import { recorderSupported, useRecorder, type RecorderOptions } from "@/hooks/useRecorder"

export function DictateMic({
  onSaid,
  onStart,
  onBusyChange,
  recorder: recorderOptions,
  idle = "O dímelo en voz alta",
  label = "Decirlo en voz alta",
  lineTestId,
  className,
}: {
  /** What was transcribed (never empty). */
  onSaid: (said: string) => void
  /** The microphone was tapped to record. */
  onStart?: () => void
  /** Recording or transcribing: the screen's «Siguiente» waits. */
  onBusyChange?: (busy: boolean) => void
  recorder?: RecorderOptions
  idle?: string
  label?: string
  lineTestId?: string
  className?: string
}) {
  const recorder = useRecorder(recorderOptions)
  const [canRecord, setCanRecord] = useState(false)
  useEffect(() => setCanRecord(recorderSupported()), [])
  const [transcribing, setTranscribing] = useState(false)
  const [voiceOff, setVoiceOff] = useState(false)
  const [voiceLine, setVoiceLine] = useState("")
  const listening = recorder.recording
  const busy = listening || transcribing
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange])

  async function toggleMic() {
    if (recorder.recording) return recorder.stop()
    if (transcribing) return
    setVoiceLine("")
    onStart?.()
    const blob = await recorder.start()
    if (!blob) {
      const micError = recorder.lastError()
      if (micError) setVoiceLine(micError)
      return
    }
    setTranscribing(true)
    try {
      const form = new FormData()
      form.append("audio", blob, blob.type.includes("mp4") ? "voz.m4a" : "voz.webm")
      const { text: said } = await api.upload<{ text: string }>("/stt", form)
      if (said?.trim()) onSaid(said)
      else setVoiceLine("No te he oído bien. Prueba otra vez o escríbelo.")
    } catch (err) {
      // No voice on their plan (402) or none at all (503): text only, softly.
      if (err instanceof ApiError && (err.status === 402 || err.status === 503)) {
        setVoiceOff(true)
        setVoiceLine("Ahora mismo no puedo escucharte: escríbelo, que también vale.")
      } else {
        setVoiceLine("No te he entendido. Prueba otra vez o escríbelo.")
      }
    } finally {
      setTranscribing(false)
    }
  }

  return (
    <>
      {canRecord && !voiceOff && (
        <div className={cn("mt-3 flex items-center gap-3", className)}>
          <button
            type="button"
            onClick={() => void toggleMic()}
            disabled={transcribing}
            aria-label={listening ? "Parar de grabar" : label}
            className={cn(
              "relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60",
              listening ? "bg-terracotta text-cream" : "border border-border bg-paper text-ink hover:border-ink",
            )}
          >
            {listening && (
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border-2 border-terracotta"
                style={{ transform: `scale(${1 + recorder.level * 0.5})`, opacity: 0.5 }}
              />
            )}
            {transcribing ? <Loader2 size={20} className="animate-spin" /> : listening ? <Square size={16} fill="currentColor" /> : <Mic size={20} />}
          </button>
          <span className="text-[14px] text-ink-mid" aria-live="polite">
            {transcribing ? "Un momento…" : listening ? "Te escucho. Pulsa para terminar." : idle}
          </span>
        </div>
      )}
      {voiceLine && (
        <p role="status" className="mt-2 text-[13px] leading-snug text-ink-muted" data-testid={lineTestId}>
          {voiceLine}
        </p>
      )}
    </>
  )
}
