"use client"

/**
 * /compra — "Compra en mis tiendas" (specs/shop-orders.md).
 *
 * Mimoia splits what's left on the shopping list for the next 7 days into one
 * order per shop (frutería, carnicería, pescadería, súper). The user sends
 * each one from their own WhatsApp / email, pastes the shop's reply, Mimoia
 * checks it against the estimate and the cap, the user approves, and pays
 * the shop directly. Households in RED_TIENDAS_EMAILS also get «Pedir» for
 * the Red's shops (specs/red-tiendas.md); everything else stays the same.
 */
import { Suspense, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useBack } from "@/hooks/useBack"
import { useSearchParams } from "next/navigation"
import { ChevronLeft, RefreshCw, Store } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { usePatchShopOrder, usePrepareShopOrders, useShopOrders, useShops, type PrepareResult } from "@/hooks/useShopOrders"
import type { ShopOrder } from "@ona/shared"
import { useRedStatus } from "@/hooks/useRed"
import { OrderCard } from "@/components/compra/OrderCard"
import { RedOrderCard } from "@/components/compra/RedOrderCard"
import { RedPrepareNotes } from "@/components/compra/RedPrepareNotes"
import { ClosedOrder } from "@/components/compra/ClosedOrder"
import { PostalCodeQuestion } from "@/components/household/PostalCode"
import { haptic } from "@/lib/pwa/haptics"

/** Same order as a walk through the neighbourhood: fresh first, súper last. */
const KIND_ORDER = ["fruteria", "carniceria", "pescaderia", "supermercado", "otra"]

/** Pantry staples Mimoia assumed at home: one tap adds one to the súper draft. */
function PantryCheck({ names, superOrder }: { names: string[]; superOrder: ShopOrder | null }) {
  const patch = usePatchShopOrder()
  const [added, setAdded] = useState<string[]>([])
  return (
    <div className="mt-1" data-testid="pantry-check">
      <p>¿Te falta algo de esto? Lo he dado por hecho en casa:</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {names.map((n) => (
          <button
            key={n}
            type="button"
            disabled={!superOrder || added.includes(n)}
            onClick={() => superOrder && patch.mutate({ id: superOrder.id, add: [{ name: n }] }, { onSuccess: () => setAdded((a) => [...a, n]) })}
            className="rounded-full border border-[#DDD6C5] px-2.5 py-0.5 text-[11px] text-[#1A1612] disabled:opacity-50"
          >
            {added.includes(n) ? `✓ ${n}` : `+ ${n}`}
          </button>
        ))}
      </div>
      {!superOrder && <p className="mt-1 text-[11px]">Añade un súper en tus tiendas para poder pedirlos.</p>}
    </div>
  )
}

function ExpiredLinkBanner() {
  const params = useSearchParams()
  if (params.get("enlace") !== "caducado") return null
  return (
    <div className="mx-5 mb-4 rounded-xl bg-[#C65D38]/10 px-3 py-2 text-[12px] text-[#C65D38]">
      Ese enlace ya no vale (el pedido se cerró o se canceló). Prepara los pedidos de nuevo.
    </div>
  )
}

export default function CompraPage() {
  const { user, isLoading: authLoading } = useAuth()
  // «‹» back to where it was opened (the list, the menu…), or the list (hooks/useBack.ts).
  const back = useBack({ href: "/shopping", label: "Lista" })
  const { data: shops } = useShops()
  const { data: orders, isLoading } = useShopOrders(true)
  const prepare = usePrepareShopOrders()
  const [result, setResult] = useState<PrepareResult | null>(null)
<<<<<<< 4127437493ca7ffbe0f0aa5a6dc70537ee94ab2e
  // PRO-1124: once per household; kept after «Rehacer los pedidos» until answered or skipped.
  const [askPostalCode, setAskPostalCode] = useState(false)
=======
  const { data: redStatus } = useRedStatus()
  const redOn = !!redStatus?.enabled
  const redPct = redStatus?.discountPct
  // ?pedido=<id> (the chat's «míralo y pídelo» link): highlight and scroll to that card.
  const [highlight, setHighlight] = useState<string | null>(null)
  useEffect(() => {
    setHighlight(new URLSearchParams(window.location.search).get("pedido"))
  }, [])
  // Once: `orders` changes after every edit, and the page mustn't jump back to the card each time.
  // `user` and `redOn` because the card renders only after login and, with no shops of its own, once the Red is on.
  const scrolled = useRef(false)
  useEffect(() => {
    if (scrolled.current || !highlight || !orders?.some((o) => o.id === highlight)) return
    const card = document.getElementById(`pedido-${highlight}`)
    if (!card) return
    scrolled.current = true
    card.scrollIntoView({ block: "start" })
  }, [highlight, orders, user, redOn])
  const rePrepare = () => prepare.mutate({}, { onSuccess: setResult })
>>>>>>> bba27dd3c4dcccd5f97cc3970d02c13afc256a6b

  if (authLoading) return <div className="flex min-h-screen items-center justify-center bg-[#FAF6EE] text-eyebrow">Cargando...</div>
  if (!user) return null

  const open = (orders ?? []).filter((o) => o.status !== "closed").sort((a, b) => KIND_ORDER.indexOf(a.shop.kind) - KIND_ORDER.indexOf(b.shop.kind))
  const closed = (orders ?? []).filter((o) => o.status === "closed")
  const hasDrafts = open.some((o) => o.status === "draft")
  const noShops = shops !== undefined && shops.length === 0 && !redOn

  return (
    <div className="bg-[#FAF6EE] min-h-screen pb-24 lg:mx-auto lg:max-w-[900px]">
      <header className="px-5 pt-8 pb-5">
        <div className="flex items-baseline justify-between">
          <Link href={back.href} onClick={back.onClick} className="inline-flex items-center gap-1 text-eyebrow text-[#7A7066] hover:text-[#C65D38]">
            <ChevronLeft size={14} /> {back.label}
          </Link>
          <Link href="/compra/tiendas" className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] text-[#7A7066] hover:text-[#1A1612]">
            <Store size={12} /> Tus tiendas{shops?.length ? ` (${shops.length})` : ""}
          </Link>
        </div>
        <h1 className="mt-3 font-display text-[2.4rem] leading-[0.95] text-[#1A1612]">
          Pide a tus <span className="font-italic italic text-[#C65D38]">tiendas</span>.
        </h1>
        <p className="mt-3 max-w-md text-[12px] text-[#7A7066]">
          Mimoia prepara un pedido por tienda con lo que te falta para los próximos 7 días. Tú lo envías desde tu WhatsApp,
          la tienda te dice qué hay y cuánto cuesta, lo apruebas y pagas en la tienda.
        </p>
        {redOn && (
          <p className="mt-2 max-w-md text-[12px] text-[#2D6A4F]" data-testid="red-intro">
            Con las tiendas de la Red lo pides aquí, {redPct != null ? `con un ${redPct} % menos ya descontado` : "con descuento"}.
          </p>
        )}
      </header>

      <Suspense>
        <ExpiredLinkBanner />
      </Suspense>

      {noShops ? (
        <section className="px-5">
          <div className="rounded-2xl border border-dashed border-[#DDD6C5] bg-[#FFFEFA] px-6 py-10 text-center">
            <p className="font-display text-xl text-[#1A1612]">
              Primero, <span className="font-italic italic">tus tiendas</span>.
            </p>
            <p className="mx-auto mt-2 max-w-xs text-[13px] text-[#7A7066]">Tu frutería, tu carnicería, tu pescadería y tu súper, con su WhatsApp o su web.</p>
            <Link href="/compra/tiendas" className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#1A1612] px-5 py-2.5 text-[13px] font-medium text-[#FAF6EE]">
              <Store size={14} /> Añadir tiendas
            </Link>
          </div>
        </section>
      ) : (
        <section className="px-5 space-y-4">
          <button
            type="button"
            disabled={prepare.isPending || (!shops && !redOn)}
            onClick={() => {
              haptic.light()
<<<<<<< 4127437493ca7ffbe0f0aa5a6dc70537ee94ab2e
              prepare.mutate({}, {
                onSuccess: (r) => {
                  setResult(r)
                  if (r.askPostalCode) setAskPostalCode(true)
                },
              })
=======
              rePrepare()
>>>>>>> bba27dd3c4dcccd5f97cc3970d02c13afc256a6b
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1A1612] py-4 text-[13px] uppercase tracking-[0.14em] text-[#FAF6EE] disabled:opacity-50"
          >
            <RefreshCw size={14} className={prepare.isPending ? "animate-spin" : ""} />
            {prepare.isPending ? "Preparando…" : hasDrafts ? "Rehacer los pedidos" : "Preparar los pedidos"}
          </button>
          {prepare.error && <p role="alert" className="text-[12px] text-[#C65D38]">{prepare.error.message}</p>}
          {result?.red && <RedPrepareNotes info={result.red} onChanged={rePrepare} />}

          {askPostalCode && <PostalCodeQuestion />}

          {result && (result.skipped.length > 0 || result.unassigned.length > 0 || result.orders.length === 0) && (
            <div className="rounded-xl bg-[#F7F2E7] px-3 py-2 text-[12px] text-[#7A7066]">
              {result.orders.length === 0 && <p>No queda nada pendiente en la lista para estos días.</p>}
              {result.skipped.some((s) => !result.pantry?.includes(s.name)) && (
                <p>Ya está en un pedido abierto: {result.skipped.filter((s) => !result.pantry?.includes(s.name)).map((s) => s.name).join(", ")}.</p>
              )}
              {result.pantry?.length > 0 && <PantryCheck names={result.pantry} superOrder={open.find((o) => o.shop.kind === "supermercado" && o.status === "draft") ?? null} />}
              {result.unassigned.length > 0 && (
                <p className="text-[#C65D38]">
                  Sin tienda donde pedirlo: {result.unassigned.map((u) => u.name).join(", ")}.{" "}
                  {redOn ? "Añade tus tiendas o espera a que haya una de la Red en tu código postal." : "Añade un súper en tus tiendas."}
                </p>
              )}
            </div>
          )}

          {isLoading ? (
            <div className="py-10 text-center font-italic italic text-[#7A7066]">Cargando…</div>
          ) : (
            open.map((o) =>
              o.red ? (
                <RedOrderCard key={o.id} order={o} shops={shops ?? []} highlight={o.id === highlight} />
              ) : (
                <OrderCard key={o.id} order={o} shops={shops ?? []} />
              ),
            )
          )}

          {closed.length > 0 && (
            <details className="pt-4">
              <summary className="cursor-pointer text-eyebrow text-[#7A7066]">Pedidos cerrados · {closed.length}</summary>
              <ul className="mt-3 space-y-2">
                {closed.map((o) => (
                  <ClosedOrder key={o.id} order={o} />
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </div>
  )
}
