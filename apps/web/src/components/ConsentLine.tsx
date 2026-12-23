"use client"

/**
 * One permission in one line (Legal, 2026-12-11): who, what for and that it
 * can be withdrawn, then «Sí, doy mi permiso» and «No, gracias» of the same
 * size and on the same row, and «Más información» that opens the full text on
 * the same screen. Used by the sign-up's allergies and «halal» lines and by
 * the physical data's permission in Perfil.
 */
import { useId, useState } from "react"
import Link from "next/link"
import { cn } from "@/lib/utils"

const BTN =
  "min-h-[44px] flex-1 rounded-full border px-4 text-[14px] font-semibold transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"

export function ConsentLine({
  line,
  more,
  onYes,
  onNo,
  busy,
  testId,
  className,
  hideNo,
}: {
  line: string
  /** «Más información», a paragraph each; the privacy policy is linked after them. */
  more: readonly string[]
  onYes: () => void
  onNo: () => void
  busy?: boolean
  testId?: string
  className?: string
  /** Perfil: nothing to undo by saying no (the fields just stay closed). */
  hideNo?: boolean
}) {
  const [open, setOpen] = useState(false)
  const moreId = useId()
  return (
    <div data-testid={testId} role="group" aria-label="Permiso" className={cn("rounded-2xl bg-cream-deep p-3.5", className)}>
      <p className="text-[13.5px] leading-snug text-ink">{line}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onYes} disabled={busy} className={cn(BTN, "border-ink bg-ink text-cream hover:bg-ink-mid")}>
          Sí, doy mi permiso
        </button>
        {!hideNo && (
          <button type="button" onClick={onNo} disabled={busy} className={cn(BTN, "border-ink bg-paper text-ink hover:bg-cream")}>
            No, gracias
          </button>
        )}
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={moreId}
        onClick={() => setOpen((o) => !o)}
        className="mt-2 min-h-[36px] text-[13px] font-medium text-terracotta-deep underline underline-offset-[3px]"
      >
        Más información
      </button>
      {open && (
        <div id={moreId} className="mt-1 space-y-2 text-[13px] leading-relaxed text-ink-muted">
          {more.map((p) => (
            <p key={p}>{p}</p>
          ))}
          <p>
            Más en la{" "}
            <Link href="/privacidad" target="_blank" className="underline">
              política de privacidad
            </Link>
            .
          </p>
        </div>
      )}
    </div>
  )
}
