'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Mic, Send, Square, Volume2, VolumeX, X, Headphones, RotateCcw, Paperclip, FileText } from 'lucide-react'
import { AI_DISCLOSURE, founderOfferText } from '@ona/shared'
import { useMimo, type HealthButton, type MimoMessage, type MimoStatus } from './MimoProvider'
import { isCookPath, isRecipeDetailPath } from './MimoButton'
import { MimoAvatar } from '@/components/brand/Mimoia'
import { linkRecipeNames } from '@/lib/mimoRecipeLinks'
import { mimoOptions } from '@/lib/mimoOptions'
import { markRecipeFromMimo, trackUsage } from '@/lib/usageEvents'
import { useBilling } from '@/hooks/useBilling'
import { AccountAccessNotice, isOnGratis } from '@/components/billing/AccountAccessNotice'
import { MIMO_ATTACHMENT_ACCEPT, mimoAttachmentProblem } from '@/lib/mimoAttachment'
import { MIMO_PANEL_DEFAULT, clampPanelWidth, readPanelWidth, savePanelWidth } from '@/lib/mimoPanelWidth'

/**
 * Suggestions for an empty conversation, by page. Reenfoque (2026-12-11):
 * what a household that cooks because it has to asks («¿Qué cenamos hoy?»),
 * like the WhatsApp ones, not «crear una receta».
 */
export function suggestionsFor(pathname: string | null): string[] {
  if (isCookPath(pathname)) return ['Siguiente paso', 'Pon un temporizador de 10 minutos', '¿Por qué paso voy?']
  if (isRecipeDetailPath(pathname)) return ['¿Puedo hacerla sin horno?', 'Adáptala para 4 personas', 'Ponla en el menú del jueves']
  if (/^\/menu/.test(pathname ?? '')) return ['¿Qué cenamos hoy?', 'Cambia la cena del jueves', 'Hazme el menú de la semana']
  if (/^\/(shopping|compra)/.test(pathname ?? '')) return ['Añade leche a la lista', 'Hazme la compra', '¿Qué me falta para el lunes?']
  return ['¿Qué cenamos hoy?', 'Hoy no llego: algo rápido', 'Hazme la lista de la compra']
}

const STATUS_TEXT: Record<MimoStatus, string> = {
  idle: 'Escribe o habla',
  listening: 'Te escucho…',
  transcribing: 'Un momento…',
  thinking: 'Pensando…',
  speaking: 'Hablando… (toca para parar)',
}

export default function MimoPanel() {
  const mimo = useMimo()
  const pathname = usePathname()
  const [input, setInput] = useState('')
  /** One photo or PDF to send with the next message (2026-11-26). */
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const busy = mimo.status === 'thinking' || mimo.status === 'transcribing'
  const billing = useBilling()
  const gratis = isOnGratis(billing.data)
  const offer = !gratis && !!billing.data?.founder?.offer

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [mimo.messages, mimo.status])

  // `open({ draft })` (e.g. «Añadir algo que deba saber» in Tu ficha): the
  // message starts written; the cursor waits at its end for the rest.
  const { draft, clearDraft } = mimo
  useEffect(() => {
    if (!draft) return
    setInput(draft.text)
    clearDraft()
    // «Mándasela a Mimo» (the allergies screen): straight to the file picker, still within the tap.
    if (draft.attach) fileRef.current?.click()
    // Not cleaned up on purpose: clearing the draft re-runs this effect.
    setTimeout(() => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }, 60)
  }, [draft, clearDraft])

  // Esc closes (in hands-free, folds it into the bar: MimoProvider).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && mimo.close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mimo])

  const submit = (text?: string) => {
    const t = (text ?? input).trim()
    if ((!t && !file) || busy) return
    setInput('')
    const attached = file
    setFile(null)
    void mimo.send(t, attached ?? undefined)
  }

  const pickFile = (picked: File | undefined) => {
    if (!picked) return
    const problem = mimoAttachmentProblem(picked)
    setFileError(problem)
    setFile(problem ? null : picked)
  }

  const listening = mimo.status === 'listening'

  return (
    <>
      {/* Backdrop: phones and tablets only — on desktop the page stays usable beside the panel */}
      <div className="fixed inset-0 z-[130] bg-[#1A1612]/30 lg:hidden" onClick={mimo.close} aria-hidden />
      <section
        role="dialog"
        aria-label="Mimo"
        data-testid="mimo-panel"
        className="fixed inset-x-0 bottom-0 z-[140] flex h-[88dvh] flex-col rounded-t-[28px] border-t border-[#DDD6C5] bg-[#FAF6EE] shadow-[0_-12px_40px_-8px_rgba(26,22,18,0.25)] lg:inset-x-auto lg:right-0 lg:top-0 lg:h-auto lg:w-[var(--mimo-panel-width,400px)] lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-[-12px_0_40px_-12px_rgba(26,22,18,0.25)]"
      >
        <PanelResizer />
        {/* Header */}
        <header className="flex-none border-b border-[#DDD6C5] px-5 pb-3 pt-3 lg:pt-5">
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-[#DDD6C5] lg:hidden" aria-hidden />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <MimoAvatar size={40} />
              <div>
                <h2 className="font-display text-[1.5rem] leading-none text-[#1A1612]">Mimo</h2>
                {/* PRO-1569: not «Escribe o habla» on Gratis, where there's nowhere to write. */}
                {!gratis && (
                  <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-[#7A7066]" data-testid="mimo-status">
                    {mimo.handsFree && mimo.status === 'idle' ? 'Manos libres' : STATUS_TEXT[mimo.status]}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <IconButton
                label={mimo.speakReplies ? 'No leer las respuestas en voz alta' : 'Leer las respuestas en voz alta'}
                onClick={() => mimo.setSpeakReplies(!mimo.speakReplies)}
                active={mimo.speakReplies}
              >
                {mimo.speakReplies ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </IconButton>
              {mimo.messages.length > 0 && (
                <IconButton label="Empezar de nuevo" onClick={mimo.clear}>
                  <RotateCcw size={16} />
                </IconButton>
              )}
              <IconButton label="Cerrar" onClick={mimo.close}>
                <X size={18} />
              </IconButton>
            </div>
          </div>
          {mimo.voices.length > 1 && (
            <label className="mt-3 flex items-center gap-2 text-[11px] uppercase tracking-[0.12em] text-[#7A7066]">
              Voz
              <select
                value={mimo.selectedVoice ?? ''}
                onChange={(e) => mimo.previewVoice(e.target.value)}
                className="rounded-full border border-[#DDD6C5] bg-[#F2EDE0] px-3 py-1 text-[12px] normal-case tracking-normal text-[#1A1612] focus:border-[#1A1612] focus:outline-none"
                aria-label="Voz de Mimo"
                data-testid="tts-voice-select"
              >
                {mimo.voices.map((v) => (
                  <option key={v.key} value={v.key}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </header>

        {/* Conversation */}
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" data-testid="mimo-messages">
          {/* PRO-136: the founder-price offer (first resolved week or day 10, PRO-384), as a message from Mimo (text for Legal to review). */}
          {offer && billing.data && (
            <div className="flex justify-start" data-testid="mimo-founder-offer">
              <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-[#F2EDE0] px-3.5 py-2.5 text-[14px] leading-relaxed text-[#1A1612]">
                {founderOfferText({ trialLastDay: billing.data.access.trialLastDay, firstChargeAt: billing.data.firstChargeAt })}{' '}
                {billing.data.canManage && (
                  <Link href="/profile/suscripcion" onClick={mimo.close} className="font-medium text-[#C65D38] underline underline-offset-2">
                    Ver los planes
                  </Link>
                )}
              </div>
            </div>
          )}
          {/* PRO-1569: on Gratis Mimo doesn't answer, so it offers nothing to ask: only the notice below. */}
          {mimo.messages.length === 0 && !busy && !listening && !gratis && (
            <div className={`flex ${offer ? 'pt-6' : 'h-full'} flex-col items-center justify-center gap-4 text-center`}>
              <p className="max-w-[260px] text-[14px] leading-snug text-[#4A4239]">
                Soy Mimo. Pregúntame lo que quieras de tu menú, tus recetas o la compra, escribiendo o con la voz.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {suggestionsFor(pathname).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => submit(s)}
                    className="rounded-full border border-[#DDD6C5] px-3 py-1.5 text-[12px] text-[#4A4239] hover:border-[#1A1612] active:bg-[#F2EDE0]"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mimo.messages.map((m, idx) => {
            // Mimo's `[[opciones: A | B]]` line is never shown as written: it becomes buttons under its last message.
            const { text, options } = m.role === 'assistant' ? mimoOptions(m.content) : { text: m.content, options: [] as string[] }
            const last = idx === mimo.messages.length - 1
            return (
              <div key={m.id} className="flex flex-col gap-2">
                <div className={`flex ${m.role === 'user' ? 'justify-end' : 'items-end justify-start gap-2'}`}>
                  {m.role === 'assistant' && <MimoAvatar size={28} className="mb-0.5" />}
                  <div
                    className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed ${
                      m.role === 'user' ? 'rounded-br-md bg-[#1A1612] text-[#FFFEFA]' : 'rounded-bl-md bg-[#F2EDE0] text-[#1A1612]'
                    }`}
                  >
                    {m.role === 'assistant' && m.recipes?.length
                      ? linkRecipeNames(text, m.recipes).map((seg, i) =>
                          seg.href ? (
                            <Link
                              key={i}
                              href={seg.href}
                              onClick={() => {
                                markRecipeFromMimo()
                                mimo.close()
                              }}
                              data-testid="mimo-recipe-link"
                              className="font-medium text-[#C65D38] underline decoration-[#C65D38]/40 underline-offset-2"
                            >
                              {seg.text}
                            </Link>
                          ) : (
                            <span key={i}>{seg.text}</span>
                          ),
                        )
                      : text}
                  </div>
                </div>
                {m.role === 'assistant' && m.buttons?.length ? (
                  <HealthButtons message={m} onAnswer={mimo.answerButton} />
                ) : null}
                {last && options.length > 0 && !busy && !listening && !gratis && (
                  <div className="flex flex-wrap gap-2 pl-9" role="group" aria-label="Opciones">
                    {options.map((o) => (
                      <button
                        key={o}
                        type="button"
                        data-testid="mimo-option"
                        onClick={() => submit(o)}
                        className="min-h-9 rounded-full border border-[#1A1612] px-3.5 py-1.5 text-[13px] font-medium text-[#1A1612] active:bg-[#F2EDE0]"
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}

          {(busy || listening) && (
            <div className={`flex ${listening ? 'justify-end' : 'justify-start'}`}>
              <div className="flex items-center gap-2 rounded-2xl bg-[#F2EDE0] px-4 py-3" data-testid={listening ? 'mimo-listening' : 'mimo-thinking'}>
                {listening ? <LevelBars level={mimo.micLevel} /> : <Dots />}
              </div>
            </div>
          )}
          {mimo.error && <p className="text-center text-[12px] text-[#A3302A]">{mimo.error}</p>}
          {mimo.notice && <p className="text-center text-[12px] text-[#7A7066]">{mimo.notice}</p>}
          <div ref={bottomRef} />
        </div>

        {/* PRO-385: on Gratis Mimo rests; the panel says so and offers the plans. */}
        {gratis ? (
        <div className="flex-none border-t border-[#DDD6C5] bg-[#FFFEFA] px-4 pb-[max(var(--safe-bottom),12px)] pt-3">
          <AccountAccessNotice variant="panel" />
        </div>
        ) : (
        /* Composer */
        <div className="flex-none border-t border-[#DDD6C5] bg-[#FFFEFA] px-4 pb-[max(var(--safe-bottom),12px)] pt-3">
          {mimo.canListen && (
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const next = !mimo.handsFree
                  mimo.setHandsFree(next)
                  if (next) trackUsage('handsfree_started', { where: 'panel' })
                  if (next && mimo.status === 'idle') mimo.toggleListening()
                }}
                aria-pressed={mimo.handsFree}
                aria-label="Manos libres de Mimo"
                data-testid="mimo-handsfree"
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] transition-colors ${
                  mimo.handsFree ? 'bg-[#2D6A4F] text-[#FAF6EE]' : 'border border-[#DDD6C5] text-[#4A4239]'
                }`}
              >
                <Headphones size={13} />
                Manos libres {mimo.handsFree ? 'activado' : ''}
              </button>
              {(mimo.status === 'speaking' || mimo.handsFree) && (
                <button
                  type="button"
                  onClick={() => {
                    // «Parar» also ends hands-free (PRO-55, PRO-1034): closing the panel no longer does.
                    if (mimo.handsFree) mimo.setHandsFree(false)
                    mimo.stopSpeaking()
                  }}
                  data-testid="mimo-stop"
                  className="text-[12px] text-[#7A7066] underline underline-offset-4"
                >
                  Parar
                </button>
              )}
            </div>
          )}
          {(file || fileError) && (
            <div className="mb-2 flex items-center gap-2" data-testid="mimo-attachment">
              {file ? (
                <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[#DDD6C5] bg-[#F2EDE0] py-1 pl-3 pr-1 text-[12px] text-[#1A1612]">
                  <FileText size={13} className="shrink-0" />
                  <span className="truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    aria-label="Quitar el archivo"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#7A7066] hover:text-[#1A1612]"
                  >
                    <X size={13} />
                  </button>
                </span>
              ) : (
                <p role="alert" className="text-[12px] text-[#A3302A]">
                  {fileError}
                </p>
              )}
            </div>
          )}
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <input
              ref={fileRef}
              type="file"
              accept={MIMO_ATTACHMENT_ACCEPT}
              className="hidden"
              data-testid="mimo-file-input"
              onChange={(e) => {
                pickFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Adjuntar una foto o un PDF"
              title="Adjuntar una foto o un PDF"
              data-testid="mimo-attach"
              disabled={busy || listening}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#DDD6C5] bg-[#FFFEFA] text-[#1A1612] disabled:opacity-30"
            >
              <Paperclip size={17} />
            </button>
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={listening ? 'Te escucho…' : 'Escribe a Mimo…'}
              aria-label="Mensaje para Mimo"
              data-testid="mimo-input"
              disabled={listening}
              className="min-w-0 flex-1 rounded-full border border-[#DDD6C5] bg-[#F2EDE0] px-4 py-2.5 text-[14px] text-[#1A1612] placeholder:text-[#7A7066] focus:border-[#1A1612] focus:outline-none"
            />
            {mimo.canListen && (
              <button
                type="button"
                onClick={mimo.toggleListening}
                aria-label={listening ? 'Terminar y enviar' : 'Hablar'}
                data-testid="mimo-mic"
                disabled={busy}
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-30 ${
                  listening ? 'bg-[#C65D38] text-[#FAF6EE]' : 'border border-[#DDD6C5] bg-[#FFFEFA] text-[#1A1612]'
                }`}
              >
                {listening ? <Square size={16} /> : <Mic size={18} />}
              </button>
            )}
            <button
              type="submit"
              aria-label="Enviar"
              disabled={(!input.trim() && !file) || busy}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1A1612] text-[#FFFEFA] disabled:opacity-30"
            >
              <Send size={16} />
            </button>
          </form>
          {/* AI Act art. 50: visible before and during every interaction */}
          <p data-testid="ai-disclosure" className="mt-2 text-center text-[11px] leading-snug text-[#7A7066]">
            {AI_DISCLOSURE}
          </p>
        </div>
        )}
      </section>
    </>
  )
}

/** PRO-1305: an allergy notice's buttons (permission, withdrawal); each is answered once. */
function HealthButtons({ message, onAnswer }: { message: MimoMessage; onAnswer: (messageId: string, button: HealthButton) => Promise<void> }) {
  const [failed, setFailed] = useState(false)
  // Stays mounted while answered (nothing shown), so a failed save can say so and offer the buttons again.
  if (message.answered) return null
  return (
    <div className="flex flex-col gap-1.5 pl-9">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Respuestas">
        {message.buttons!.map((b) => (
          <button
            key={b.id}
            type="button"
            data-testid="mimo-health-button"
            onClick={() => {
              setFailed(false)
              onAnswer(message.id, b).catch(() => setFailed(true))
            }}
            className="min-h-9 rounded-full border border-[#1A1612] px-3.5 py-1.5 text-[13px] font-medium text-[#1A1612] active:bg-[#F2EDE0]"
          >
            {b.title}
          </button>
        ))}
      </div>
      {failed && (
        <p role="alert" className="text-[12px] text-[#A3302A]">
          No se ha podido guardar tu respuesta. Inténtalo otra vez.
        </p>
      )}
    </div>
  )
}

function IconButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
        active ? 'bg-[#1A1612] text-[#FAF6EE]' : 'border border-[#DDD6C5] text-[#1A1612] hover:border-[#1A1612]'
      }`}
    >
      {children}
    </button>
  )
}

function Dots() {
  return (
    <span className="flex items-center gap-1.5" aria-label="Mimo está pensando">
      {[0, 150, 300].map((d) => (
        <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#7A7066]" style={{ animationDelay: `${d}ms` }} />
      ))}
    </span>
  )
}

function LevelBars({ level }: { level: number }) {
  const h = (k: number) => `${6 + Math.round(Math.min(1, level * k) * 16)}px`
  return (
    <span className="flex h-6 items-center gap-1" aria-label="Escuchando">
      {[0.6, 1, 1.4, 1, 0.6].map((k, i) => (
        <span key={i} className="w-1 rounded-full bg-[#C65D38] transition-[height] duration-100" style={{ height: h(k) }} />
      ))}
    </span>
  )
}

/**
 * The left edge of Mimo's column on a computer (lg+, 2026-12-11): drag it to
 * make the column wider or narrower (the page makes room as it moves), arrows
 * from the keyboard, double click back to 400 px. Remembered on the device.
 */
function PanelResizer() {
  const [width, setWidth] = useState(MIMO_PANEL_DEFAULT)
  useEffect(() => setWidth(readPanelWidth(window.innerWidth)), [])

  const apply = (px: number, save: boolean) => {
    const w = clampPanelWidth(px, window.innerWidth)
    document.documentElement.style.setProperty('--mimo-panel-width', `${w}px`)
    setWidth(w)
    if (save) savePanelWidth(w)
    return w
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const root = document.documentElement
    root.dataset.mimoResizing = '1'
    let last = width
    const move = (ev: PointerEvent) => {
      last = apply(window.innerWidth - ev.clientX, false)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      delete root.dataset.mimoResizing
      savePanelWidth(last)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Ancho de Mimo: arrastra para cambiarlo"
      aria-valuenow={width}
      tabIndex={0}
      data-testid="mimo-resizer"
      title="Arrastra para cambiar el ancho"
      onPointerDown={onPointerDown}
      onDoubleClick={() => apply(MIMO_PANEL_DEFAULT, true)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') apply(width + 24, true)
        else if (e.key === 'ArrowRight') apply(width - 24, true)
        else return
        e.preventDefault()
      }}
      className="group absolute inset-y-0 -left-1.5 z-10 hidden w-3 cursor-col-resize touch-none lg:block focus-visible:outline-none"
    >
      <span aria-hidden className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-[#C65D38] group-focus-visible:bg-[#C65D38] group-active:w-0.5 group-active:bg-[#C65D38]" />
    </div>
  )
}
