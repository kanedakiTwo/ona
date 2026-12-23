"use client"

/**
 * «Lo que ya cocináis» (D-1037, 2026-11-30; specs/taste.md): the menu starts
 * from what each household already cooks. Three screens:
 *
 * 1. «¿Qué soléis cocinar en casa?»: in their own words, typed or dictated
 *    (the microphone records and goes through `POST /stt`; when voice isn't
 *    available on their plan or at all, text only, with a soft line).
 *    «Siguiente» works with the box empty («No sé, de todo» also counts);
 *    «Saltar» closes it (and the one-time card on /menu with it).
 * 2. «Preparando tus platos…» while the API builds the deck from that
 *    answer (`POST /taste/repertoire/deck`; after ~8 s it answers with the
 *    default deck). «¿Cómo cocináis entre semana?» with the cooking formats
 *    went on 2026-12-11 (the prueba de cero: the cards say it).
 * 3. The cards, «¿Cocináis algo parecido a esto?», with four answers
 *    (`TasteSwiper mode="repertoire"`, `POST /taste/repertoire/answer` per
 *    card) and «Ya está» always there.
 *
 * Used by the sign-up (`source="alta"`, the step after the allergies) and by
 * /repertorio (`source="menu"`, from the one-time card on /menu). Never
 * blocks: if the deck fails, it goes on without cards.
 *
 * `source="mas"` («¿Añadimos más platos de los que cocináis?», /repertorio?mas=1):
 * no open question nor ways of cooking, straight to «Preparando tus
 * platos…» and the cards (the API leaves out every recipe already answered).
 */
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Loader2, Mic, Square } from "lucide-react"
import {
  type RepertoireAnswer,
  type RepertoireCard,
  type RepertoireDeckResponse,
  type RepertoireSource,
  type RepertoireStatus,
} from "@ona/shared"
import { api, ApiError } from "@/lib/api"
import { cn } from "@/lib/utils"
import { recorderSupported, useRecorder } from "@/hooks/useRecorder"
import { REPERTOIRE_RECORDER } from "@/lib/repertoireVoice"
import {
  REPERTOIRE_STATUS_KEY,
  postRepertoireAnswer,
  postRepertoireDeck,
  postRepertoireDismiss,
} from "@/hooks/useRepertoire"
import { Accent, OnboardingHeader } from "@/components/onboarding/OnboardingShell"
import { trackUsage } from "@/lib/usageEvents"
import { TasteSwiper } from "./TasteSwiper"

type Screen = "say" | "waiting" | "cards"
export type RepertoireIntakeEnd = "hecho" | "saltado"

const PILL =
  "flex h-[52px] w-full items-center justify-center rounded-full bg-ink px-6 text-[16px] font-semibold text-cream transition-colors hover:bg-ink-mid active:scale-[0.98] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
const BAR =
  "sticky bottom-0 z-10 -mx-4 border-t border-border-soft bg-cream/95 px-4 pt-3 pb-[calc(var(--safe-bottom)+12px)] backdrop-blur-sm lg:mx-0 lg:border-t-0 lg:px-0 lg:pb-4"
const MAX_TEXT = 2000

/** Pure: what was dictated goes after what is already written. */
export function joinSaid(written: string, said: string): string {
  const a = written.trim().replace(/[\s,;.]+$/, "")
  const b = said.trim()
  if (!b) return written
  return (a ? `${a}, ${b}` : b).slice(0, MAX_TEXT)
}

function Lead({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">{children}</p>
}

export function RepertoireIntake({
  source,
  onDone,
  alta,
}: {
  source: RepertoireSource
  /** `rest`: the cards not reached («Terminar ya»), which the sign-up keeps showing during its wait (PRO-1507). */
  onDone: (end: RepertoireIntakeEnd, rest?: RepertoireCard[]) => void
  /**
   * The sign-up (prueba de cero, 2026-12-11): «¿Qué soléis cocinar en
   * casa?» is question 4 and the cards question 5, with the flow's progress
   * on top. `text` / `onText`: the box lives in the flow (its draft, and the
   * free text the sign-up sends); `atCards`: after a reload on the cards,
   * straight to them with the deck built again from `text`; `onSaid`: the
   * box was answered (the flow saves the step); `onAnswer`: each card's
   * answer, for «Así lo he entendido».
   */
  alta?: {
    eyebrow: (screen: "say" | "cards") => string
    text: string
    onText: (t: string) => void
    atCards: boolean
    /** «Corregir algo» after the cards: the text again, then the menu (no second deck). */
    cardsDone?: boolean
    onSaid: () => void
    onAnswer: (card: RepertoireCard, answer: RepertoireAnswer) => void
  }
}) {
  const qc = useQueryClient()
  const more = source === "mas"
  const [screen, setScreen] = useState<Screen>(more || alta?.atCards ? "waiting" : "say")
  const [ownText, setOwnText] = useState("")
  const text = alta ? alta.text : ownText
  const setText = (next: string | ((t: string) => string)) => {
    const value = typeof next === "function" ? next(text) : next
    if (alta) alta.onText(value)
    else setOwnText(value)
  }
  const [cards, setCards] = useState<RepertoireCard[]>([])
  const deck = useRef<Promise<RepertoireDeckResponse | null> | null>(null)
  const eyebrow = alta ? alta.eyebrow("say") : source === "alta" ? "Primeros pasos" : "Tu menú"
  // How long the open question takes and whether the microphone was used (`repertoire_said`).
  const shownAt = useRef(0)
  const usedVoice = useRef(false)
  useEffect(() => {
    shownAt.current = Date.now()
  }, [])
  function trackSaid(action: "siguiente" | "saltar") {
    trackUsage("repertoire_said", {
      source,
      action,
      seconds: Math.min(3600, Math.round((Date.now() - shownAt.current) / 1000)),
      voice: usedVoice.current,
      empty: !text.trim(),
    })
  }

  // ─── Voice ───────────────────────────
  const recorder = useRecorder(REPERTOIRE_RECORDER)
  const [canRecord, setCanRecord] = useState(false)
  useEffect(() => setCanRecord(recorderSupported()), [])
  const [transcribing, setTranscribing] = useState(false)
  const [voiceOff, setVoiceOff] = useState(false)
  const [voiceLine, setVoiceLine] = useState("")

  async function toggleMic() {
    if (recorder.recording) return recorder.stop()
    if (transcribing) return
    setVoiceLine("")
    usedVoice.current = true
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
      if (said?.trim()) setText((t) => joinSaid(t, said))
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

  // ─── Flow ────────────────────────────
  function finish(end: RepertoireIntakeEnd, rest: RepertoireCard[] = []) {
    recorder.cancel()
    qc.setQueryData<RepertoireStatus>(REPERTOIRE_STATUS_KEY, (old) =>
      old ? { ...old, more: false, ...(end === "hecho" ? { done: true } : more ? {} : { dismissed: true }) } : old,
    )
    qc.invalidateQueries({ queryKey: ["recipes"] })
    qc.invalidateQueries({ queryKey: ["menu"] })
    qc.invalidateQueries({ queryKey: ["taste", "status"] })
    qc.invalidateQueries({ queryKey: ["memory"] })
    onDone(end, rest)
  }

  function skip() {
    trackSaid("saltar")
    postRepertoireDismiss().catch(() => {})
    finish("saltado")
  }

  function afterSay(said = text) {
    trackSaid("siguiente")
    recorder.cancel()
    if (alta?.cardsDone) return alta.onSaid()
    deck.current = postRepertoireDeck(said, source).catch(() => null)
    alta?.onSaid()
    void showDeck()
  }

  async function showDeck() {
    setScreen("waiting")
    const res = await deck.current
    // The deck failed: on without cards (the card on /menu can offer it again).
    if (!res) return onDone("saltado")
    if (res.cards.length === 0) return finish("hecho")
    setCards(res.cards)
    setScreen("cards")
  }

  // «¿Añadimos más…?»: the deck right away, without the open question. The sign-up
  // reloaded on the cards: the deck again, from what they had written.
  useEffect(() => {
    if (!(more || alta?.atCards) || deck.current) return
    deck.current = postRepertoireDeck(more ? "" : text, source).catch(() => null)
    void showDeck()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [more])

  if (screen === "cards") {
    return (
      <TasteSwiper
        mode="repertoire"
        deck={cards}
        onAnswer={(card, answer) => {
          postRepertoireAnswer(card.recipeId, answer, source).catch(() => {})
          alta?.onAnswer(card, answer)
        }}
        onDone={(_, rest) => finish("hecho", rest)}
        doneLabel={alta ? "Ya está: hacer mi menú" : undefined}
        eyebrow={alta ? alta.eyebrow("cards") : undefined}
      />
    )
  }

  if (screen === "waiting") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6" role="status">
        <Loader2 size={22} className="animate-spin text-ink-muted" aria-hidden="true" />
        <p className="m-0 text-center text-[14px] text-ink-muted">Preparando tus platos…</p>
      </div>
    )
  }

  const listening = recorder.recording
  return (
    <div className="flex flex-1 flex-col px-4 lg:px-0" data-testid="repertoire-say">
      <div className="flex-1 pb-8 pt-6 lg:pt-10">
        <OnboardingHeader eyebrow={eyebrow}>
          <span id="repertoire-say-title">
            ¿Qué soléis <Accent>cocinar</Accent> en casa?
          </span>
        </OnboardingHeader>
        <Lead>
          {alta
            ? "Cuéntamelo como te salga: los platos que más se repiten y si algún día es distinto."
            : "Cuéntamelo como te salga: lo que cocináis entre semana, lo que más se repite. Así tu menú se parece a tu casa."}
        </Lead>
        <textarea
          aria-labelledby="repertoire-say-title"
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_TEXT))}
          maxLength={MAX_TEXT}
          rows={5}
          placeholder={
            alta
              ? "Lentejas, tortilla, pescado a la plancha con ensalada, pasta los miércoles… Los martes llego tarde; los jueves cenamos dos."
              : "Lentejas, tortilla, pescado a la plancha con ensalada, pasta los miércoles…"
          }
          aria-describedby="repertoire-say-health"
          className="mt-6 w-full rounded-2xl border border-border bg-paper px-4 py-3 text-[16px] leading-snug text-ink placeholder:text-ink-light transition-colors focus:border-ink focus:outline-none"
        />
        {/* Health data goes in the allergies question (with its consent), never in this free text. */}
        <p id="repertoire-say-health" className="mt-1.5 text-[13px] text-ink-muted">
          {source === "alta"
            ? "No hace falta que me cuentes alergias ni temas de salud: eso ya lo hemos apuntado antes."
            : "No hace falta que me cuentes alergias ni temas de salud: eso va en tu perfil."}
        </p>
        {canRecord && !voiceOff && (
          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              onClick={() => void toggleMic()}
              disabled={transcribing}
              aria-label={listening ? "Parar de grabar" : "Decirlo en voz alta"}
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
              {transcribing ? "Un momento…" : listening ? "Te escucho. Pulsa para terminar." : "O dímelo en voz alta"}
            </span>
          </div>
        )}
        {voiceLine && (
          <p role="status" className="mt-2 text-[13px] leading-snug text-ink-muted" data-testid="repertoire-voice-line">
            {voiceLine}
          </p>
        )}
      </div>
      <div className={BAR}>
        <button type="button" onClick={() => afterSay()} disabled={listening || transcribing} className={PILL}>
          Siguiente
        </button>
        <button
          type="button"
          onClick={alta ? () => afterSay("") : skip}
          className="mt-1 flex h-11 w-full items-center justify-center rounded-full text-[15px] font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {alta ? "No sé, de todo un poco" : "Saltar"}
        </button>
      </div>
    </div>
  )
}
