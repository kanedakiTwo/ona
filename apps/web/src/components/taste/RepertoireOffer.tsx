"use client"

/**
 * «Lo que ya cocináis» for households that signed up before it (D-1037,
 * specs/taste.md): once, a card above the menu while `GET
 * /taste/repertoire/status` says neither done nor dismissed. «Contárselo»
 * opens /repertorio; «Ahora no» closes it for good (`POST
 * /taste/repertoire/dismiss`).
 *
 * One thing at a time on /menu: it takes the slot of «Afina tu menú en un
 * minuto» (`TasteMenuCard`), which only shows when this one doesn't, and the
 * menu page holds «Novedad · Afina tu menú» back while it is up.
 */
import Link from "next/link"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { RepertoireStatus } from "@ona/shared"
import { REPERTOIRE_STATUS_KEY, postRepertoireDismiss, useRepertoireStatus } from "@/hooks/useRepertoire"
import { TasteMenuCard } from "./TasteOffers"

/** Pure: the card shows when the status says neither done nor dismissed. */
export function repertoireOfferShows(status: RepertoireStatus | undefined): boolean {
  return Boolean(status && !status.done && !status.dismissed)
}

/** `pending` while the status loads (nothing else in the slot meanwhile); an error = no card. */
export function useRepertoireOffer() {
  const status = useRepertoireStatus()
  return { show: repertoireOfferShows(status.data), pending: status.isPending && !status.isError }
}

export function RepertoireMenuCard() {
  const qc = useQueryClient()
  const offer = useRepertoireOffer()
  const dismiss = useMutation({
    mutationFn: postRepertoireDismiss,
    onMutate: () => {
      qc.setQueryData<RepertoireStatus>(REPERTOIRE_STATUS_KEY, (old) => (old ? { ...old, dismissed: true } : old))
    },
  })
  if (offer.pending) return null
  if (!offer.show) return <TasteMenuCard />
  return (
    <section
      data-testid="repertoire-offer"
      aria-labelledby="repertoire-offer-title"
      className="mx-5 mt-3 flex flex-col gap-3.5 rounded-[18px] border border-border-soft bg-paper p-[18px] lg:mx-0"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id="repertoire-offer-title" className="m-0 font-display text-[20px] font-[650] leading-[1.15] text-ink">
          Que tu menú se parezca a tu casa
        </h2>
        <p className="m-0 text-[14px] leading-[1.45] text-ink-mid">
          Cuéntame en una frase qué soléis cocinar y lo tengo en cuenta desde el próximo menú.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Link
          href="/repertorio"
          className="flex min-h-[48px] flex-1 items-center justify-center rounded-full bg-ink text-[15px] font-medium text-cream"
        >
          Contárselo
        </Link>
        <button
          type="button"
          onClick={() => dismiss.mutate()}
          className="min-h-[48px] rounded-full border border-border px-[18px] text-[15px] text-ink"
        >
          Ahora no
        </button>
      </div>
    </section>
  )
}
