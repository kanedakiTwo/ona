'use client'

/**
 * /profile/suscripcion — the household's plan (specs/billing.md).
 *
 * No subscription: the two plans (Esencial featured) with a monthly/yearly
 * switch and «Suscribirme», which opens Stripe Checkout. During the beta the
 * card is saved now and the first charge is on launch day. With one: the plan,
 * its next charge and «Gestionar mi suscripción» (Stripe's portal: card,
 * receipts, change plan, cancel). Back from Checkout with `?estado=ok` we poll
 * until the webhook has written the subscription.
 */

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { CREATOR_TRIAL_DAYS, LAUNCH_DATE_LABEL, PLAN_CAPS_NOTE, TRIAL_DAYS, formatMimoCredits, founderOfferText, trialLastDayLabel, planByKey, subscriptionSummary, type BillingPeriod, type MimoCredits, type PlanKey, grantSummary } from '@ona/shared'
import { PlanCards } from '@/components/billing/PlanCards'
import { chargeNoticeLine, isPaymentPending } from '@/components/billing/AccountAccessNotice'
import { useBilling, useCheckout, usePortal } from '@/hooks/useBilling'
import { Accent, PILL_INK, PILL_OUTLINE, SUB_CARD, SUB_EYEBROW, SubNotice, SubPage } from '@/components/profile/SubPage'
import { SubLoadError, useQueryLoad } from '@/components/profile/SubLoadError'

const shortDay = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' }).format(new Date(iso))
const fmt = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' }).format(new Date(iso))
/** The beta's trial from launch day: 14 days, or 4 weeks with a creator's link (PRO-353). */
const trialFromLaunchLine = (trialDays: number | undefined) =>
  trialDays === CREATOR_TRIAL_DAYS
    ? 'con el enlace de tu creadora tienes 4 semanas gratis desde la salida'
    : `como todos, tienes ${TRIAL_DAYS} días de prueba desde la salida`

export default function SuscripcionPage() {
  return (
    <Suspense fallback={null}>
      <Suscripcion />
    </Suspense>
  )
}

function Suscripcion() {
  const params = useSearchParams()
  const justPaid = params.get('estado') === 'ok'
  const cancelled = params.get('estado') === 'cancelado'
  // The legal notice's «Cancelar mi suscripción» link (PRO-136).
  const wantsCancel = params.get('cancelar') === '1'
  const billing = useBilling({ poll: justPaid })
  const checkout = useCheckout()
  const portal = usePortal()
  // PRO-143: failed or > 8 s → «No hemos podido cargar esto» + «Reintentar».
  const load = useQueryLoad([['billing'], billing])
  const [plan, setPlan] = useState<PlanKey>('esencial')
  const [period, setPeriod] = useState<BillingPeriod>('mensual')

  const state = billing.data
  const sub = state?.subscription
  const summary = sub ? subscriptionSummary(sub) : null
  // Plazas regaladas: Esencial given by Mimoia (a Stripe subscription wins over it).
  const grant = !sub ? state?.grant ?? null : null
  const gift = grant ? grantSummary(grant) : null
  // PRO-386: a failed payment («Pago pendiente»); the notice's link is `?tarjeta=1`.
  const paymentPending = isPaymentPending(state)
  const error = checkout.error ?? portal.error

  return (
    <SubPage
      eyebrow="Tu plan"
      back={{ href: "/profile/ajustes", label: "Ajustes" }}
      title={
        <>
          <Accent>Suscripción</Accent>
        </>
      }
      intro={
        state?.beta ? (
          `Durante la beta tienes Plus gratis hasta el ${LAUNCH_DATE_LABEL}.`
        ) : state?.access?.state === 'gratis' && paymentPending ? (
          // PRO-386: 7 days after a failed payment, Gratis until it pays.
          <span data-testid="subscription-payment-gratis">
            El último pago no ha pasado y estás en el plan Gratis hasta que se pague. Cambia la tarjeta y vuelve tu plan. No se ha
            borrado nada.
          </span>
        ) : state?.access?.state === 'gratis' ? (
          // PRO-385: texts for Legal to review.
          <span data-testid="subscription-gratis">
            Estás en el plan Gratis: haces tu menú de la semana y tu lista en la web. Elige Esencial o Plus para que Mimo vuelva a
            haceros la semana él solo y a hablar con vosotros. No se ha borrado nada.
          </span>
        ) : state?.access?.state === 'trial' ? (
          <span data-testid="subscription-trial">Estás en tu prueba de {state.access.trialDays ?? TRIAL_DAYS} días: dura hasta el {trialLastDayLabel(state.access)}, incluido.</span>
        ) : undefined
      }
    >
      {error && (
        <div role="alert" className="mb-5 rounded-2xl border border-terracotta-deep/25 bg-warn-bg px-4 py-3 text-[14px] text-terracotta-deep">
          {error instanceof Error ? error.message : 'No hemos podido abrir el pago.'}
        </div>
      )}
      {cancelled && !sub && (
        <div className="mb-5">
          <SubNotice>No has pagado nada. Puedes elegir un plan cuando quieras.</SubNotice>
        </div>
      )}

      {load.failed ? (
        <SubLoadError onRetry={load.retry} retrying={load.retrying} />
      ) : (
        billing.isLoading && <div className="text-eyebrow">Cargando…</div>
      )}

      {state && sub && (
        <section className={`${SUB_CARD} p-5`} data-testid="subscription-current">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={SUB_EYEBROW}>Tu plan</div>
            <span
              data-testid="subscription-badge"
              className={`rounded-full px-3 py-1 text-[12px] font-semibold ${
                summary!.tone === 'good'
                  ? 'bg-forest/10 text-forest'
                  : summary!.tone === 'warn'
                    ? 'bg-warn-bg text-terracotta-deep'
                    : 'bg-cream-deep text-ink-muted'
              }`}
            >
              {summary!.badge}
            </span>
          </div>
          <p className="mt-2 font-display text-[28px] leading-tight text-ink">
            {planByKey(sub.plan).name} <span className="text-ink-muted">· {planByKey(sub.plan).prices[sub.period].label}</span>
          </p>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-mid" data-testid="subscription-line">
            {summary!.line}
          </p>
          {sub.founderPrice && (
            <p className="mt-2 text-[14px] leading-relaxed text-ink-mid" data-testid="subscription-founder">
              Tienes el precio de fundador: no te sube mientras sigas suscrito.
            </p>
          )}
          {sub.upcomingCharge && (
            // PRO-136: the legal notice, in the app (text for Legal to review).
            <div className="mt-4 rounded-2xl bg-cream-deep px-4 py-3 text-[14px] leading-relaxed text-ink" data-testid="charge-notice">
              {chargeNoticeLine(sub.upcomingCharge)}
            </div>
          )}
          {state.canManage && wantsCancel && !sub.cancelAtPeriodEnd && (
            <button
              type="button"
              className={`${PILL_INK} mt-5 w-full sm:w-auto`}
              disabled={portal.isPending}
              onClick={() => portal.mutate({ cancel: true })}
              data-testid="cancel-subscription"
            >
              Cancelar mi suscripción
            </button>
          )}
          {state.canManage && paymentPending && (
            <button
              type="button"
              className={`${PILL_INK} mt-5 w-full sm:w-auto`}
              disabled={portal.isPending}
              onClick={() => portal.mutate({})}
              data-testid="change-card"
            >
              Cambiar la tarjeta
            </button>
          )}
          {state.canManage ? (
            <button type="button" className={`${PILL_OUTLINE} mt-5`} disabled={portal.isPending} onClick={() => portal.mutate({})}>
              Gestionar mi suscripción
            </button>
          ) : (
            <p className="mt-4 text-[13px] text-ink-muted">La gestiona quien administra tu hogar.</p>
          )}
          <p className="mt-3 text-[12px] text-ink-muted">Cambiar de plan, la tarjeta, los recibos o cancelar.</p>
        </section>
      )}

      {state && grant && gift && (
        <section className={`${SUB_CARD} p-5`} data-testid="subscription-grant">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={SUB_EYEBROW}>Tu plan</div>
            <span className="rounded-full bg-forest/10 px-3 py-1 text-[12px] font-semibold text-forest">{gift.badge}</span>
          </div>
          <p className="mt-2 font-display text-[28px] leading-tight text-ink">{gift.hub}</p>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-mid" data-testid="subscription-grant-line">
            {gift.line}
          </p>
        </section>
      )}
      {state?.mimoCredits && <MimoCreditsBlock credits={state.mimoCredits} />}

      {state && !sub && justPaid && (
        <SubNotice>Estamos confirmando tu pago con Stripe… tarda unos segundos.</SubNotice>
      )}

      {state && !sub && !grant && !justPaid && (
        <>
          {!state.enabled ? (
            <SubNotice dashed>
              Muy pronto podrás dejar tu plan pagado desde aquí. Mientras, mira los planes en{' '}
              <Link href="/precios" className="underline underline-offset-4">
                Precios
              </Link>
              .
            </SubNotice>
          ) : !state.canManage ? (
            <SubNotice>El plan lo contrata quien gestiona tu hogar. Pídeselo desde Casa.</SubNotice>
          ) : (
            <>
              <p className="mb-5 text-[14px] leading-relaxed text-ink-mid">
                {state.beta
                  ? `Si ya sabes que te quedas, déjalo pagado con tu precio de fundador: guardamos la tarjeta hoy y el primer cobro es el ${fmt(state.firstChargeAt)} (${trialFromLaunchLine(state.access?.trialDays)}, el ${LAUNCH_DATE_LABEL}). Hasta entonces puedes cancelar sin pagar nada.`
                  : `Guardamos la tarjeta hoy y el primer cobro es el ${fmt(state.firstChargeAt)}. Hasta entonces puedes cancelar sin pagar nada.`}
              </p>
              {state.founder?.offer && (
                <div className="mb-5 rounded-2xl border border-border-soft bg-paper px-4 py-3" data-testid="founder-offer">
                  <p className="font-serif-text text-[17px] font-[650] leading-snug text-ink">Quédate el precio de fundador</p>
                  <p className="mt-1 text-[14px] leading-relaxed text-ink-mid">
                    {founderOfferText({ trialLastDay: state.access.trialLastDay, firstChargeAt: state.firstChargeAt })}
                  </p>
                </div>
              )}
              {state.founder?.household && (
                <p className="mb-5 text-[14px] leading-relaxed text-ink-mid" data-testid="founder-household">
                  Tu hogar es fundador: cuando te suscribas, tienes el precio de fundador para siempre (no te sube mientras sigas suscrito).
                </p>
              )}
              <PlanCards period={period} onPeriodChange={setPeriod} selected={plan} onSelect={setPlan} testIdPrefix="subscribe" />
              {/* Pre-contract information (Legal, launch review E-153 §B1), right above the button. */}
              <p className="mt-6 text-[13px] leading-relaxed text-ink-mid" data-testid="subscribe-legal">
                Al suscribirte aceptas los{' '}
                <Link href="/terminos" className="underline underline-offset-4">
                  Términos
                </Link>{' '}
                y la{' '}
                <Link href="/privacidad" className="underline underline-offset-4">
                  Privacidad
                </Link>
                . No hay permanencia: cancelas cuando quieras desde Perfil → Suscripción, sin llamar y sin dar motivos. Tienes 14 días para desistir sin dar razones
                y, como no se cobra nada hasta el {fmt(state.firstChargeAt)}, cancelar antes no te cuesta nada.
              </p>
              <button
                type="button"
                className={`${PILL_INK} mt-4 w-full sm:w-auto`}
                disabled={checkout.isPending}
                onClick={() => checkout.mutate({ plan, period })}
                data-testid="subscribe-cta"
              >
                {`Suscribirme a ${planByKey(plan).name} · pago el ${shortDay(state.firstChargeAt)}`}
              </button>
              <p className="mt-3 text-[12px] leading-relaxed text-ink-muted">
                Precios con IVA incluido, para todo tu hogar. El pago lo gestiona Stripe (en tu extracto, «LINK.COM* MIMOIA»).{' '}
                {PLAN_CAPS_NOTE}{' '}
                <Link href="/precios" className="underline underline-offset-4">
                  Qué incluye cada plan
                </Link>
              </p>
            </>
          )}
        </>
      )}
    </SubPage>
  )
}

/**
 * «Créditos de Mimo» (Miguel, 2026-12-11): what the caller has used of this
 * month's, never euros. Each person has their own.
 */
function MimoCreditsBlock({ credits }: { credits: MimoCredits }) {
  const total = formatMimoCredits(credits.total)
  const share = credits.total > 0 ? Math.min(1, credits.used / credits.total) : 1
  return (
    <section className={`${SUB_CARD} my-5 p-5`} data-testid="mimo-credits">
      <div className={SUB_EYEBROW}>Créditos de Mimo</div>
      <p className="mt-2 text-[15px] leading-relaxed text-ink" data-testid="mimo-credits-line">
        {credits.spent
          ? `Has gastado tus ${total} créditos de este mes. Se renuevan el día 1.`
          : `Has usado ${formatMimoCredits(credits.used)} de ${total} este mes. Se renuevan el día 1.`}
      </p>
      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-cream-deep"
        role="progressbar"
        aria-label="Créditos de Mimo usados este mes"
        aria-valuemin={0}
        aria-valuemax={credits.total}
        aria-valuenow={credits.used}
      >
        <div className={`h-full rounded-full ${credits.spent ? 'bg-terracotta' : 'bg-forest'}`} style={{ width: `${share * 100}%` }} />
      </div>
      <p className="mt-3 text-[13px] text-ink-muted">Cada persona de la casa tiene los suyos.</p>
    </section>
  )
}
