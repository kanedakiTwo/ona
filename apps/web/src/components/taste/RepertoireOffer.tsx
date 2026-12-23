"use client"

/**
 * «Lo que ya cocináis» on /menu (D-1037, specs/taste.md), one card in the
 * slot of «Afina tu menú en un minuto» (`TasteMenuCard`, which only shows
 * when this one doesn't; the menu page holds «Novedad · Afina tu menú» back
 * while it is up):
 *
 * - **first** — households that signed up before it: while `GET
 *   /taste/repertoire/status` says neither done nor dismissed. «Contárselo»
 *   opens /repertorio (with `?week=`, the menu week it was opened from);
 *   «Ahora no» closes it for good.
 * - **more** — «¿Añadimos más platos de los que cocináis?», every so often
 *   by use (`status.more`, the API's `repertoireAskAgain`): «Ver platos»
 *   opens /repertorio?mas=1 (the cards without the open question); «Ahora
 *   no» puts it off 21 days (`POST /taste/repertoire/dismiss { more }`).
 */
import Link from "next/link"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { RepertoireStatus } from "@ona/shared"
import { REPERTOIRE_STATUS_KEY, postRepertoireDismiss, useRepertoireStatus } from "@/hooks/useRepertoire"
import { TasteMenuCard } from "./TasteOffers"
import { useMenuNoticeTurn } from "@/components/menu/MenuNoticeSlot"

export type RepertoireOfferKind = "first" | "more"

/** Pure: which card the status asks for — the one-time one, «¿Añadimos más…?», or none. */
export function repertoireOfferKind(status: RepertoireStatus | undefined): RepertoireOfferKind | null {
  if (!status) return null
  if (!status.done) return status.dismissed ? null : "first"
  return status.more ? "more" : null
}

/** Pure: a repertoire card shows. */
export function repertoireOfferShows(status: RepertoireStatus | undefined): boolean {
  return repertoireOfferKind(status) != null
}

/** `pending` while the status loads (nothing else in the slot meanwhile); an error = no card. */
export function useRepertoireOffer() {
  const status = useRepertoireStatus()
  const kind = repertoireOfferKind(status.data)
  return { show: kind != null, kind, pending: status.isPending && !status.isError }
}

const COPY: Record<RepertoireOfferKind, { title: string; body: string; cta: string; href: string }> = {
  first: {
    title: "Que tu menú se parezca a tu casa",
    body: "Cuéntame en una frase qué soléis cocinar y lo tengo en cuenta desde el próximo menú.",
    cta: "Contárselo",
    href: "/repertorio",
  },
  more: {
    title: "¿Añadimos más platos de los que cocináis?",
    body: "Unas cuantas tarjetas, sin escribir nada. Así el menú se parece más a lo que hacéis en casa.",
    cta: "Ver platos",
    href: "/repertorio?mas=1",
  },
}

/** Pure: the card's link, with the menu week it was opened from (the way back lands on it, not on today's). */
export function repertoireHref(kind: RepertoireOfferKind, weekStart?: string): string {
  const base = COPY[kind].href
  if (!weekStart) return base
  return `${base}${base.includes("?") ? "&" : "?"}week=${weekStart}`
}

export function RepertoireMenuCard({ weekStart }: { weekStart?: string } = {}) {
  const qc = useQueryClient()
  const offer = useRepertoireOffer()
  const dismiss = useMutation({
    mutationFn: (more: boolean) => postRepertoireDismiss(more),
    onMutate: (more) => {
      qc.setQueryData<RepertoireStatus>(REPERTOIRE_STATUS_KEY, (old) => (old ? (more ? { ...old, more: false } : { ...old, dismissed: true }) : old))
    },
  })
  // One notice at a time on /menu (`lib/menuNotices.ts`).
  const turn = useMenuNoticeTurn("repertoire", !offer.pending && offer.kind != null)
  if (offer.pending) return null
  if (!offer.kind) return <TasteMenuCard />
  if (!turn) return null
  const copy = COPY[offer.kind]
  return (
    <section
      data-testid={offer.kind === "more" ? "repertoire-more" : "repertoire-offer"}
      aria-labelledby="repertoire-offer-title"
      className="mx-5 mt-3 flex flex-col gap-3.5 rounded-[18px] border border-border-soft bg-paper p-[18px] md:mx-0"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id="repertoire-offer-title" className="m-0 font-display text-[20px] font-[650] leading-[1.15] text-ink">
          {copy.title}
        </h2>
        <p className="m-0 text-[14px] leading-[1.45] text-ink-mid">{copy.body}</p>
      </div>
      <div className="flex items-center gap-2">
        <Link
          href={repertoireHref(offer.kind, weekStart)}
          className="flex min-h-[48px] flex-1 items-center justify-center rounded-full bg-ink text-[15px] font-medium text-cream"
        >
          {copy.cta}
        </Link>
        <button
          type="button"
          onClick={() => dismiss.mutate(offer.kind === "more")}
          className="min-h-[48px] rounded-full border border-border px-[18px] text-[15px] text-ink"
        >
          Ahora no
        </button>
      </div>
    </section>
  )
}
