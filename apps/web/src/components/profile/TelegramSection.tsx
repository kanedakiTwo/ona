'use client'

/**
 * «Mimo en Telegram» in Perfil (PRO-313, pieces 2 and 3; specs/telegram.md),
 * next to WhatsApp's row. Only while the channel is on in the server.
 *   - Sin conectar → «Conectar Telegram» asks for a one-time link
 *     (`t.me/<bot>?start=<code>`, 10 minutes) and opens it; in Telegram the
 *     person presses «Iniciar» and the row turns «Conectado» by itself.
 *   - Conectado → «Abrir chat», «Desconectar» (asks first) and the switch
 *     «Avisos por Telegram»: on, the avisos come by Telegram and not by
 *     WhatsApp; off, they go as before.
 */
import { useEffect, useState } from 'react'
import { SUB_LIST } from '@/components/profile/SubPage'
import { Switch } from '@/app/profile/sections/ProfileCards'
import {
  useTelegramLinkCode,
  useTelegramNotify,
  useTelegramStatus,
  useTelegramUnlink,
  type TelegramLinkCode,
  type TelegramStatus,
} from '@/hooks/useTelegram'

const PILL_INK =
  'inline-flex h-11 items-center rounded-full bg-ink px-5 text-[13px] font-medium text-cream transition-colors hover:bg-ink-mid active:scale-95 disabled:opacity-50'
const PILL_OUTLINE =
  'inline-flex h-11 items-center rounded-full border border-border bg-paper px-4 text-[13px] font-medium text-ink-muted transition-colors hover:text-ink active:scale-95 disabled:opacity-50'

export function TelegramSection() {
  const [pending, setPending] = useState<TelegramLinkCode | null>(null)
  const status = useTelegramStatus({ pollWhilePending: Boolean(pending) })
  const s = status.data
  if (!s?.available) return null
  return (
    <section aria-labelledby="profile-telegram-title" data-testid="profile-telegram">
      <h2 id="profile-telegram-title" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-muted lg:text-[12px]">
        Mimo en Telegram
      </h2>
      <ul className={`${SUB_LIST} mt-2`}>
        {s.linked ? <Linked status={s} /> : <NotLinked pending={pending} onPending={setPending} />}
      </ul>
    </section>
  )
}

function NotLinked({ pending, onPending }: { pending: TelegramLinkCode | null; onPending: (p: TelegramLinkCode) => void }) {
  const linkCode = useTelegramLinkCode()
  const [, tick] = useState(0)
  useEffect(() => {
    if (!pending) return
    const t = setInterval(() => tick((n) => n + 1), 15_000)
    return () => clearInterval(t)
  }, [pending])
  const waiting = pending != null && new Date(pending.expiresAt).getTime() > Date.now()

  async function connect() {
    const res = await linkCode.mutateAsync().catch(() => null)
    if (!res) return
    onPending(res)
    // Telegram opens the chat with the bot; if the browser blocks it, «Abrir Telegram» stays below.
    window.open(res.url, '_blank', 'noopener,noreferrer')
  }

  return (
    <li className="px-4 py-3">
      <span className="block text-[15px] font-medium text-ink">Telegram</span>
      <span className="block text-[12.5px] leading-snug text-ink-muted" data-testid="telegram-status">
        {waiting ? 'Pulsa «Iniciar» en Telegram para terminar' : 'Sin conectar · habla con Mimo también desde Telegram'}
      </span>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {waiting ? (
          <>
            <a href={pending.url} target="_blank" rel="noopener noreferrer" className={PILL_INK}>
              Abrir Telegram
            </a>
            <span className="text-[12px] text-ink-muted">Esperando… el enlace caduca en 10 min.</span>
          </>
        ) : (
          <button type="button" onClick={connect} disabled={linkCode.isPending} className={PILL_INK}>
            {linkCode.isPending ? 'Abriendo…' : 'Conectar Telegram'}
          </button>
        )}
      </div>
      {pending && !waiting && <p className="mt-2 text-[12px] text-terracotta-deep">El enlace ha caducado. Pide otro.</p>}
      {linkCode.error && <p className="mt-2 text-[12px] text-terracotta-deep">{linkCode.error.message}</p>}
    </li>
  )
}

function Linked({ status }: { status: TelegramStatus }) {
  const notify = useTelegramNotify()
  const unlink = useTelegramUnlink()
  const [confirming, setConfirming] = useState(false)
  const notifyOn = notify.isPending ? notify.variables ?? status.notify : status.notify

  return (
    <>
      <li className="px-4 py-3">
        <span className="block text-[15px] font-medium text-ink">Telegram</span>
        <span className="block text-[12.5px] text-ink-muted" data-testid="telegram-status">
          Conectado
        </span>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {confirming ? (
            <>
              <span className="text-[13px] text-ink">¿Desconectar Telegram?</span>
              <button
                type="button"
                onClick={() => unlink.mutate(undefined, { onSettled: () => setConfirming(false) })}
                disabled={unlink.isPending}
                className="h-11 rounded-full border border-terracotta-deep bg-paper px-4 text-[13px] font-medium text-terracotta-deep transition-colors active:scale-95 disabled:opacity-50"
              >
                Sí, desconectar
              </button>
              <button type="button" onClick={() => setConfirming(false)} className={PILL_OUTLINE}>
                Cancelar
              </button>
            </>
          ) : (
            <>
              {status.chatLink && (
                <a href={status.chatLink} target="_blank" rel="noopener noreferrer" className={PILL_INK}>
                  Abrir chat con Mimo
                </a>
              )}
              <button type="button" onClick={() => setConfirming(true)} className={PILL_OUTLINE}>
                Desconectar
              </button>
            </>
          )}
        </div>
      </li>
      <li>
        <button
          type="button"
          onClick={() => notify.mutate(!notifyOn)}
          aria-pressed={notifyOn}
          data-testid="telegram-avisos"
          className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-cream-deep/40"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium text-ink">Avisos por Telegram</span>
            <span className="block text-[12.5px] leading-snug text-ink-muted">
              {notifyOn
                ? 'Te llegan por Telegram, y no por WhatsApp. Cuáles, en Ajustes → Avisos.'
                : 'Apagados: si tienes WhatsApp conectado, te llegan por allí.'}
            </span>
          </span>
          <Switch on={notifyOn} />
        </button>
      </li>
    </>
  )
}
