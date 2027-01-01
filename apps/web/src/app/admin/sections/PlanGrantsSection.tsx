"use client"

/**
 * PlanGrantsSection — «Plazas regaladas» (11-dic, specs/billing.md).
 *
 * 45 seats of Esencial for 3 months, without Stripe, for whoever we care
 * about. The counter «N de 45 en uso», «Regalar plaza» (the owner's email and
 * why; optional start date, by default when the household's trial ends) and
 * the live seats with «Quitar». A seat whose household hasn't used Mimoia for
 * 21 days is freed by itself every day and the admins get an email.
 */

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { FieldLabel, RequiredNote } from "@/components/FieldLabel"
import { PLAN_GRANT_SEATS } from "@ona/shared"

interface Grant {
  id: string
  householdId: string
  householdName: string
  ownerEmail: string | null
  plan: string
  startsAt: string
  endsAt: string
  note: string
  active: boolean
  lastRealUseAt: string | null
  idleDays: number | null
}

interface GrantsResponse {
  seats: number
  inUse: number
  grants: Grant[]
}

const day = (iso: string) =>
  new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Madrid" }).format(new Date(iso))
/** The last day a seat counts: the day before its end. */
const lastDay = (iso: string) => day(new Date(new Date(iso).getTime() - 1).toISOString())

export function PlanGrantsSection() {
  const qc = useQueryClient()
  const grants = useQuery({
    queryKey: ["admin", "plan-grants"],
    queryFn: () => api.get<GrantsResponse>("/admin/plan-grants"),
  })
  const [email, setEmail] = useState("")
  const [note, setNote] = useState("")
  const [start, setStart] = useState("")
  const give = useMutation({
    mutationFn: () =>
      api.post("/admin/plan-grants", {
        email: email.trim(),
        note: note.trim(),
        startsAt: start ? new Date(`${start}T00:00:00`).toISOString() : null,
      }),
    onSuccess: () => {
      setEmail("")
      setNote("")
      setStart("")
      qc.invalidateQueries({ queryKey: ["admin", "plan-grants"] })
    },
  })
  const revoke = useMutation({
    mutationFn: (id: string) => api.post(`/admin/plan-grants/${id}/revoke`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "plan-grants"] }),
  })
  const confirmRevoke = (g: Grant) => {
    if (window.confirm(`¿Quitar la plaza de «${g.householdName}»?\n\nDeja de tener Esencial regalado desde ahora y la plaza queda libre.`)) {
      revoke.mutate(g.id)
    }
  }
  const data = grants.data
  const full = data ? data.inUse >= data.seats : false

  return (
    <section data-testid="plan-grants-section" className="space-y-6">
      <p className="text-[15px] text-ink" data-testid="plan-grants-count">
        <span className="font-serif-text text-[28px] font-[650] text-ink">{data ? data.inUse : "…"}</span>
        <span className="text-ink-mid"> de {data?.seats ?? PLAN_GRANT_SEATS} en uso</span>
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (email.trim() && note.trim()) give.mutate()
        }}
        className="grid gap-3 rounded-2xl border border-border-soft bg-paper p-4 md:grid-cols-4 md:items-end"
      >
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          <FieldLabel as="span" required>Correo del titular</FieldLabel>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="rounded-lg border border-border px-3 py-2 text-[14px] text-ink"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          <FieldLabel as="span" required>Motivo</FieldLabel>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="creadora, usa mucho…"
            required
            maxLength={200}
            className="rounded-lg border border-border px-3 py-2 text-[14px] text-ink"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          <FieldLabel as="span" optional>Empieza el</FieldLabel>
          <input
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className="rounded-lg border border-border px-3 py-2 text-[14px] text-ink"
          />
        </label>
        <button
          type="submit"
          disabled={!email.trim() || !note.trim() || give.isPending || full}
          className="min-h-[44px] rounded-full bg-ink px-5 py-2.5 text-[13px] font-semibold text-cream disabled:opacity-40"
        >
          Regalar plaza
        </button>
        <p className="text-[12px] text-ink-muted md:col-span-4">
          Tres meses de Esencial, sin tarjeta. Si no pones fecha, empieza cuando acaba su prueba (o hoy, si ya acabó).
        </p>
        <RequiredNote className="md:col-span-4" />
        {full && <p className="text-[12px] text-ink-mid md:col-span-4">Están todas repartidas: quita una para regalar otra.</p>}
        {give.isError && (
          <p role="alert" className="text-[12px] text-warn-text md:col-span-4">
            {give.error instanceof Error ? give.error.message : "No se ha podido regalar la plaza."}
          </p>
        )}
      </form>

      <ul className="grid gap-3">
        {(data?.grants ?? []).map((g) => (
          <li key={g.id} data-testid={`plan-grant-${g.householdId}`} className="rounded-2xl border border-border-soft bg-paper px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-ink">{g.householdName}</p>
                <p className="truncate text-[13px] text-ink-mid">{g.ownerEmail ?? "sin titular"}</p>
              </div>
              <button
                type="button"
                onClick={() => confirmRevoke(g)}
                disabled={revoke.isPending}
                aria-label={`Quitar la plaza de ${g.householdName}`}
                className="min-h-[44px] shrink-0 rounded-full border border-border px-4 text-[12px] font-medium text-terracotta-deep hover:bg-warn-bg disabled:opacity-40"
              >
                Quitar
              </button>
            </div>
            <p className="mt-2 text-[13px] text-ink-mid">
              Esencial · {g.active ? "desde" : "empieza el"} {day(g.startsAt)} · hasta el {lastDay(g.endsAt)}
            </p>
            <p className="mt-1 text-[13px] text-ink-mid">
              {g.note}
              {" · "}
              <span data-testid="plan-grant-idle">
                {g.idleDays == null
                  ? "aún no ha empezado"
                  : g.idleDays === 0 && g.lastRealUseAt
                    ? "lo ha usado hoy"
                    : `${g.idleDays} ${g.idleDays === 1 ? "día" : "días"} sin usarlo`}
              </span>
            </p>
          </li>
        ))}
      </ul>
      {data?.grants.length === 0 && <p className="text-[13px] text-ink-muted">Aún no hay plazas regaladas.</p>}
      {revoke.isError && <p className="text-[12px] text-warn-text">No se ha podido quitar la plaza.</p>}
    </section>
  )
}
