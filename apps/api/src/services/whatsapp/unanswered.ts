/**
 * PRO-1452 (D-189): no WhatsApp message stays without an answer. The
 * reviewer found texts that Mimo received (stored, `received`) and never
 * processed nor answered: a deploy that restarted the API mid-queue, or a
 * turn that never finished.
 *
 * Every stored inbound message is watched. One minute after it arrived its
 * row is read again:
 *   - `processed`, `ignored` or `failed` → its turn ran (a failed turn sends
 *     its own error line): nothing to do.
 *   - still `received` while a turn of that number is running or queued →
 *     it is waiting its turn: looked at again a minute later, up to
 *     `UNANSWERED_MAX_WAIT_MS`.
 *   - still `received` and nothing running (or the queue stuck past that
 *     wait) → the turn is retried ONCE, outside the queue, with the row
 *     marked `reintento`.
 * If the retry ends `failed` or still `received`, the row is marked `failed`
 * (`sin_respuesta`) and it lands in Admin → Errores (`app_errors`).
 *
 * In process, like the per-phone queue (one API instance). After a restart,
 * `sweepUnanswered` picks up the recent texts still `received`: their turns
 * died with the old process.
 */
import type { InboundMessage } from './webhookParser.js'

export const UNANSWERED_AFTER_MS = 60_000
/** A message queued behind a running turn waits this long at most before its retry. */
export const UNANSWERED_MAX_WAIT_MS = 5 * 60_000
/** On start-up, the texts still `received` from this far back are picked up. */
export const UNANSWERED_SWEEP_MS = 30 * 60_000

export const RETRY_MARK = 'reintento'
export const UNANSWERED_MARK = 'sin_respuesta'

export interface UnansweredDeps {
  /** The row's status now (`received` · `processed` · `ignored` · `failed`); null = no row. */
  status: (wamid: string) => Promise<string | null>
  /** A turn of this number is running or queued. */
  busy: (phone: string) => boolean
  /** The turn again, outside the queue. Resolves when it ends. */
  retry: (msg: InboundMessage) => Promise<void>
  mark: (wamid: string, patch: { status?: string; errorMessage: string }) => Promise<void>
  /** Admin → Errores. */
  report: (msg: InboundMessage, reason: string) => void
  afterMs?: number
  maxWaitMs?: number
}

export interface UnansweredWatch {
  /** Watch a stored message; `delayMs` overrides the first wait (the start-up sweep). */
  watch(msg: InboundMessage, delayMs?: number): void
  /** Resolves when every check due so far has run (tests). */
  settled(): Promise<void>
}

export function createUnansweredWatch(deps: UnansweredDeps): UnansweredWatch {
  const afterMs = deps.afterMs ?? UNANSWERED_AFTER_MS
  const maxWaitMs = deps.maxWaitMs ?? UNANSWERED_MAX_WAIT_MS
  const running = new Set<Promise<void>>()
  const watched = new Set<string>()

  const track = (p: Promise<void>) => {
    running.add(p)
    void p.finally(() => running.delete(p))
  }

  async function check(msg: InboundMessage, waited: number): Promise<void> {
    if ((await deps.status(msg.wamid)) !== 'received') return void watched.delete(msg.wamid)
    if (deps.busy(msg.from) && waited < maxWaitMs) {
      schedule(msg, afterMs, waited + afterMs)
      return
    }
    watched.delete(msg.wamid)
    console.warn(`[whatsapp] message unanswered after ${Math.round(waited / 1000)} s: retrying its turn once`)
    await deps.mark(msg.wamid, { errorMessage: RETRY_MARK })
    let failure: string | null = null
    try {
      await deps.retry(msg)
      const after = await deps.status(msg.wamid)
      if (after === 'failed') failure = 'el reintento falló'
      else if (after === 'received') failure = 'el reintento no llegó a responder'
    } catch (err: any) {
      failure = `el reintento falló: ${String(err?.message ?? err).slice(0, 200)}`
    }
    if (!failure) return
    await deps.mark(msg.wamid, { status: 'failed', errorMessage: UNANSWERED_MARK })
    deps.report(msg, failure)
  }

  function schedule(msg: InboundMessage, delayMs: number, waited: number) {
    const timer = setTimeout(() => {
      track(
        check(msg, waited).catch((err) => {
          watched.delete(msg.wamid)
          console.error('[whatsapp] unanswered check failed:', err?.message ?? err)
        }),
      )
    }, delayMs)
    timer.unref?.()
  }

  return {
    watch(msg, delayMs) {
      if (watched.has(msg.wamid)) return
      watched.add(msg.wamid)
      const first = Math.max(0, delayMs ?? afterMs)
      schedule(msg, first, Math.max(first, afterMs))
    },
    async settled() {
      while (running.size > 0) await Promise.all([...running])
    },
  }
}

/** A stored text row back to the message it was (the start-up sweep). Only plain texts: media need Meta's ids. */
export function messageFromRow(row: { wamid: string | null; phone: string; kind: string; body: string | null; createdAt: Date }): InboundMessage | null {
  if (!row.wamid || row.kind !== 'text' || !row.body?.trim()) return null
  return {
    wamid: row.wamid,
    from: row.phone,
    timestamp: Math.floor(row.createdAt.getTime() / 1000),
    profileName: null,
    kind: 'text',
    text: row.body,
    mediaId: null,
    mimeType: null,
    replyId: null,
    rawType: 'text',
  }
}
