'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronUp, Loader2, Mic, Pause, Volume2, Headphones } from 'lucide-react'
import { useMimo, type MimoPause, type MimoStatus } from './MimoProvider'
import { isCookPath, isRecipeDetailPath } from './MimoButton'
import { mimoOptions } from '@/lib/mimoOptions'

/**
 * PRO-1034: Mimo's panel folded while hands-free is on, so you can talk to it
 * and move around the app. At most 56 px tall, above the tab bar (bottom
 * right on a laptop): what Mimo is doing (icon and word), its last sentence,
 * what it changed («Martes, cena: Lentejas · Ver»), «Parar» and «^» to open
 * the conversation again. The page keeps room for it (`--mimo-bar-height`).
 */

/** Clear of each page's fixed bars, like Mimo's button (MimoButton.tsx). */
export function mimoBarPosition(pathname: string | null): string {
  if (isCookPath(pathname)) return 'z-[110] bottom-[calc(84px+var(--safe-bottom))] inset-x-3 md:left-auto md:right-24 md:w-[380px]'
  if (isRecipeDetailPath(pathname)) return 'z-40 bottom-[calc(96px+var(--safe-bottom))] inset-x-3 lg:bottom-6 lg:left-auto lg:right-24 lg:w-[380px]'
  return 'z-40 bottom-[calc(68px+var(--safe-bottom))] inset-x-3 md:bottom-6 md:left-auto md:right-24 md:w-[380px]'
}

/** The word under the icon: never colour alone. */
export function barStatusWord(status: MimoStatus, paused: MimoPause | null): string {
  if (paused) return 'En pausa'
  if (status === 'listening') return 'Escuchando'
  if (status === 'thinking' || status === 'transcribing') return 'Pensando'
  if (status === 'speaking') return 'Hablando'
  return 'Manos libres'
}

function StatusIcon({ status, paused }: { status: MimoStatus; paused: MimoPause | null }) {
  if (paused) return <Pause size={16} aria-hidden />
  if (status === 'listening') return <Mic size={16} aria-hidden />
  if (status === 'thinking' || status === 'transcribing') return <Loader2 size={16} aria-hidden className="animate-spin motion-reduce:animate-none" />
  if (status === 'speaking') return <Volume2 size={16} aria-hidden />
  return <Headphones size={16} aria-hidden />
}

export default function MimoBar({ pathname }: { pathname: string | null }) {
  const mimo = useMimo()
  const [expanded, setExpanded] = useState(false)

  const lastReply = [...mimo.messages].reverse().find((m) => m.role === 'assistant')
  const phrase = lastReply ? mimoOptions(lastReply.content).text : ''
  const word = barStatusWord(mimo.status, mimo.paused)
  useEffect(() => setExpanded(false), [phrase])

  // `role="status"`: only when the state changes, and Mimo's finished sentence (not every word).
  const announce = mimo.notice ?? (mimo.paused === 'hidden' ? 'Manos libres en pausa' : mimo.status === 'idle' && phrase ? phrase : word)

  const stop = () => {
    mimo.setHandsFree(false)
    mimo.stopSpeaking()
  }

  return (
    <div className={`fixed ${mimoBarPosition(pathname)}`} data-testid="mimo-bar">
      <p role="status" className="sr-only" data-testid="mimo-bar-status">
        {announce}
      </p>
      {expanded && phrase && (
        <div
          className="absolute inset-x-0 bottom-full mb-2 max-h-[40vh] overflow-y-auto whitespace-pre-line rounded-2xl bg-[#F2EDE0] px-4 py-3 text-[14px] leading-relaxed text-[#1A1612] shadow-[0_8px_24px_-6px_rgba(26,22,18,0.35)]"
          data-testid="mimo-bar-full"
        >
          {phrase}
        </div>
      )}
      {!mimo.handsFree ? (
        // Hands-free went off by itself: its notice, for a few seconds.
        <div className="flex h-14 items-center rounded-2xl bg-[#1A1612] px-4 text-[14px] text-[#FAF6EE] shadow-[0_8px_24px_-6px_rgba(26,22,18,0.45)]" data-testid="mimo-bar-notice">
          {mimo.notice}
        </div>
      ) : (
        <div className="flex h-14 items-center gap-1 rounded-2xl bg-[#1A1612] px-1 text-[#FAF6EE] shadow-[0_8px_24px_-6px_rgba(26,22,18,0.45)]">
          <button
            type="button"
            onClick={stop}
            aria-pressed
            aria-label={`Manos libres de Mimo: ${word}`}
            data-testid="mimo-handsfree"
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#2D6A4F] px-2.5 text-[12px] font-medium"
          >
            <StatusIcon status={mimo.status} paused={mimo.paused} />
            {word}
          </button>
          {mimo.paused === 'hidden' ? (
            <button
              type="button"
              onClick={mimo.resumeHandsFree}
              data-testid="mimo-resume"
              className="flex h-11 min-w-0 flex-1 items-center rounded-xl px-2 text-left text-[13px]"
            >
              <span className="truncate">
                Manos libres en pausa · <span className="font-semibold underline underline-offset-2">Seguir</span>
              </span>
            </button>
          ) : mimo.change ? (
            <Link
              href={mimo.change.href}
              data-testid="mimo-change"
              className="flex h-11 min-w-0 flex-1 flex-col justify-center rounded-xl px-2"
            >
              <span className="truncate text-[13px] leading-tight text-[#FAF6EE]/80" data-testid="mimo-bar-phrase">
                {phrase}
              </span>
              <span className="truncate text-[12px] font-medium leading-tight">
                {mimo.change.label} · <span className="underline underline-offset-2">Ver</span>
              </span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              disabled={!phrase}
              aria-expanded={phrase ? expanded : undefined}
              className="flex h-11 min-w-0 flex-1 items-center rounded-xl px-2 text-left text-[13px] text-[#FAF6EE]/80"
            >
              <span className="truncate" data-testid="mimo-bar-phrase">
                {phrase || 'Habla cuando quieras'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={stop}
            data-testid="mimo-stop"
            className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl px-2 text-[13px] font-medium underline underline-offset-4"
          >
            Parar
          </button>
          <button
            type="button"
            onClick={() => mimo.open()}
            aria-label="Abrir la conversación con Mimo"
            data-testid="mimo-bar-open"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
          >
            <ChevronUp size={20} aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
