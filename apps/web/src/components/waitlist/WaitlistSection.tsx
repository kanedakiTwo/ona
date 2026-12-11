"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import {
  BRAND_NAME,
  EMPTY_WAITLIST_FORM,
  FOUNDING_HOUSEHOLD_LABEL,
  WAITLIST_CURRENT_METHODS,
  WAITLIST_CURRENT_METHOD_LABELS,
  WAITLIST_HOUSEHOLD_SIZES,
  WAITLIST_HOUSEHOLD_SIZE_LABELS,
  NEWSLETTER_OPT_IN_LABEL,
  WAITLIST_PLANNER_ROLES,
  WAITLIST_PLANNER_ROLE_LABELS,
  WAITLIST_PLATFORMS,
  WAITLIST_PLATFORM_LABELS,
  buildWaitlistPayload,
  isWaitlistFormComplete,
  readWaitlistAttribution,
  waitlistReferralUrl,
  waitlistStatusPath,
  waitlistUnsubscribePath,
  type WaitlistAttribution,
  type WaitlistFormState,
  type WaitlistSignupResponse,
} from "@ona/shared"
import { apiPublic } from "@/lib/api"
import ReferralShare from "./ReferralShare"
import { SocialFollow } from "./SocialFollow"
import { rememberSignupAttribution } from "@/lib/signupAttribution"
import { takeWaitlistHandoff } from "@/lib/closedBeta"
import { FieldLabel, RequiredNote, type FieldMarkProps } from "@/components/FieldLabel"

/** Anchor every public CTA points to ("/#lista-de-espera"). */
export const WAITLIST_ANCHOR = "lista-de-espera"

/**
 * Landing section: the pre-launch waitlist form and its success state
 * (specs/waitlist.md). Reads `?ref`, `?utm_*` and `?invita=<code>` from the
 * URL the visitor landed on and sends them with the answers.
 */
export default function WaitlistSection() {
  const [form, setForm] = useState<WaitlistFormState>(EMPTY_WAITLIST_FORM)
  const [attribution, setAttribution] = useState<WaitlistAttribution | null>(null)
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<(WaitlistSignupResponse & { origin: string; firstName: string }) | null>(null)

  useEffect(() => {
    setAttribution(readWaitlistAttribution(new URLSearchParams(window.location.search)))
    // The same `?invita` / `?ref` / `utm_*` go with a sign-up later (PRO-162).
    rememberSignupAttribution()
  }, [])

  // PRO-1411: sent here from /login or /register's «beta cerrada» → what they had typed
  // there comes filled in, and the form itself (not the section's text above it) in view.
  const cardRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const handoff = takeWaitlistHandoff()
    if (!handoff) return
    setForm((f) => ({
      ...f,
      email: f.email || handoff.email,
      newsletterOptIn: f.newsletterOptIn || handoff.newsletterOptIn,
    }))
    return keepInView(cardRef)
  }, [])

  // The submit button sits at the bottom of a long form: when the success
  // state replaces it, bring its top into view (on a phone you'd otherwise
  // land in the middle of it).
  useEffect(() => {
    if (!done) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    cardRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" })
  }, [done])

  const set = <K extends keyof WaitlistFormState>(key: K, value: WaitlistFormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  const complete = isWaitlistFormComplete(form)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!complete || status === "sending") return
    setStatus("sending")
    setError(null)
    try {
      const attr = attribution ?? readWaitlistAttribution(new URLSearchParams(window.location.search))
      const res = await apiPublic.post<WaitlistSignupResponse>("/waitlist", buildWaitlistPayload(form, attr))
      setDone({ ...res, origin: window.location.origin, firstName: form.firstName.trim() })
      setStatus("idle")
    } catch (err: any) {
      setError(err?.message ?? "No hemos podido apuntarte. Inténtalo de nuevo en un momento.")
      setStatus("error")
    }
  }

  return (
    <section
      id={WAITLIST_ANCHOR}
      aria-labelledby="waitlist-title"
      className="scroll-mt-20 border-t border-[#E8E2D3] bg-[#FAF6EE] py-24 md:py-32"
    >
      <div className="public-container grid grid-cols-1 gap-12 md:grid-cols-12 md:gap-16">
        <div className="md:col-span-5">
          <div className="text-eyebrow mb-6">Lista de espera · {BRAND_NAME}</div>
          <h2 id="waitlist-title" className="text-editorial-lg">
            Te guardamos{" "}
            <span className="font-italic italic text-[#C65D38]">un sitio en la mesa.</span>
          </h2>
          <p className="mt-8 max-w-md text-base leading-relaxed text-[#4A4239] md:text-lg">
            Abrimos {BRAND_NAME} poco a poco, por tandas de hogares, porque a los primeros los acompañamos uno a uno.
            Queremos ver vuestra semana funcionar de verdad antes de abrir a todo el mundo.
          </p>
          <p className="mt-6 max-w-md text-base leading-relaxed text-[#4A4239]">
            No hay número de turno que vigilar. Cuando os toque, os escribimos.
          </p>
          <p className="mt-6 max-w-md text-base leading-relaxed text-[#4A4239]" data-testid="waitlist-why-beta">
            Entrando en la beta nos ayudas a hacer {BRAND_NAME}: cada semana que la usáis nos dice qué funciona en una
            casa de verdad y qué tenemos que cambiar. A cambio, tu casa será{" "}
            <strong className="font-semibold text-[#1A1612]">{FOUNDING_HOUSEHOLD_LABEL}</strong>, y lo verás en tu perfil
            para siempre.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-[#1A1612]">
            <li className="flex gap-3">
              <span className="text-[#C65D38]">✦</span>Cuatro preguntas sobre cómo coméis en casa. Medio minuto.
            </li>
            <li className="flex gap-3">
              <span className="text-[#C65D38]">✦</span>Si alguien de tu casa se apunta con tu enlace, entráis antes. Y juntos.
            </li>
            <li className="flex gap-3">
              <span className="text-[#C65D38]">✦</span>Gratis durante la beta. Te das de baja cuando quieras.
            </li>
          </ul>
        </div>

        <div className="md:col-span-7">
          <div ref={cardRef} data-testid="waitlist-card" className="scroll-mt-24 rounded-[28px] border border-[#DDD6C5] bg-[#FFFEFA] p-6 md:p-10">
            {done ? (
              <WaitlistSuccess done={done} />
            ) : (
              <form onSubmit={submit} noValidate aria-describedby="waitlist-form-help">
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <Field label="Tu email" htmlFor="waitlist-email" required>
                    <input
                      id="waitlist-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      required
                      placeholder="tu@email.com"
                      value={form.email}
                      onChange={(e) => set("email", e.target.value)}
                      className="input-editorial"
                    />
                  </Field>
                  <Field label="Tu nombre" htmlFor="waitlist-name" optional>
                    <input
                      id="waitlist-name"
                      type="text"
                      autoComplete="given-name"
                      maxLength={60}
                      placeholder="Para saludarte bien"
                      value={form.firstName}
                      onChange={(e) => set("firstName", e.target.value)}
                      className="input-editorial"
                    />
                  </Field>
                </div>

                <ChoiceGroup
                  id="waitlist-household"
                  legend="¿Cuántos sois en casa?"
                  options={WAITLIST_HOUSEHOLD_SIZES.map((v) => [v, WAITLIST_HOUSEHOLD_SIZE_LABELS[v]])}
                  value={form.householdSize}
                  onChange={(v) => set("householdSize", v)}
                />
                <ChoiceGroup
                  id="waitlist-planner"
                  legend="¿Quién planifica las comidas y hace la compra?"
                  options={WAITLIST_PLANNER_ROLES.map((v) => [v, WAITLIST_PLANNER_ROLE_LABELS[v]])}
                  value={form.plannerRole}
                  onChange={(v) => set("plannerRole", v)}
                />
                <ChoiceGroup
                  id="waitlist-method"
                  legend="¿Cómo lo organizas hoy?"
                  options={WAITLIST_CURRENT_METHODS.map((v) => [v, WAITLIST_CURRENT_METHOD_LABELS[v]])}
                  value={form.currentMethod}
                  onChange={(v) => set("currentMethod", v)}
                />
                <ChoiceGroup
                  id="waitlist-platform"
                  legend="¿Qué móvil usas?"
                  options={WAITLIST_PLATFORMS.map((v) => [v, WAITLIST_PLATFORM_LABELS[v]])}
                  value={form.platform}
                  onChange={(v) => set("platform", v)}
                />

                <div className="mt-8">
                  <Field label="¿Dónde sueles hacer la compra?" htmlFor="waitlist-supermarket" optional>
                    <input
                      id="waitlist-supermarket"
                      type="text"
                      maxLength={80}
                      placeholder="El súper de siempre, el mercado del barrio…"
                      value={form.supermarket}
                      onChange={(e) => set("supermarket", e.target.value)}
                      className="input-editorial"
                    />
                  </Field>
                </div>

                {/* Honeypot: off-screen, no tab stop, ignored by autofill. People never see it. */}
                <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                  <label htmlFor="waitlist-website">No rellenes este campo</label>
                  <input
                    id="waitlist-website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={form.website}
                    onChange={(e) => set("website", e.target.value)}
                  />
                </div>

                <div className="mt-8 space-y-4">
                  <CheckRow
                    id="waitlist-whatsapp"
                    checked={form.wantsWhatsapp}
                    onChange={(v) => set("wantsWhatsapp", v)}
                    optional
                    label={`Quiero usar ${BRAND_NAME} por WhatsApp cuando entre`}
                    hint="La invitación te llega por email, con el enlace para escribirle por WhatsApp."
                  />
                  <CheckRow
                    id="waitlist-newsletter"
                    checked={form.newsletterOptIn}
                    onChange={(v) => set("newsletterOptIn", v)}
                    optional
                    label={NEWSLETTER_OPT_IN_LABEL}
                    hint="Te lo recomendamos: te va a sorprender. Es opcional y aparte de la lista; te das de baja con un clic."
                  />
                  <CheckRow
                    id="waitlist-consent"
                    checked={form.consent}
                    onChange={(v) => set("consent", v)}
                    required
                    label={
                      <>
                        He leído la{" "}
                        <Link href="/privacidad#lista-de-espera" target="_blank" className="underline underline-offset-4">
                          política de privacidad
                        </Link>{" "}
                        y quiero entrar en la lista de espera.
                      </>
                    }
                  />
                </div>

                {error && (
                  <p role="alert" className="mt-6 rounded-2xl bg-[#C65D38]/10 px-4 py-3 text-sm text-[#8A3B22]">
                    {error}
                  </p>
                )}

                <RequiredNote className="mt-6" />

                <button
                  type="submit"
                  disabled={!complete || status === "sending"}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-[#1A1612] px-7 py-4 text-base font-medium text-[#FAF6EE] transition-colors hover:bg-[#2D6A4F] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#1A1612]"
                >
                  {status === "sending" ? "Guardando tu sitio…" : "Guárdame un sitio"}
                  <ArrowUpRight size={18} />
                </button>
                <p id="waitlist-form-help" className="mt-3 text-center text-xs text-[#7A7066]">
                  {complete
                    ? "Sin tarjeta. Solo te escribimos para invitarte (y los viernes, si lo has marcado)."
                    : "Te falta el email, alguna de las cuatro preguntas o la casilla de privacidad."}
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

/**
 * Bring the card's top into view and keep it there while the page above it
 * settles (the recipe counter appears when its number arrives and pushed the
 * form down: 1392 px on an 844 px phone), until the person scrolls or touches.
 */
function keepInView(ref: React.RefObject<HTMLElement | null>): () => void {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const place = (behavior: ScrollBehavior) => ref.current?.scrollIntoView({ behavior, block: "start" })
  place(reduce ? "auto" : "smooth")
  const observer = new ResizeObserver(() => place("auto"))
  observer.observe(document.body)
  const stop = () => {
    observer.disconnect()
    window.clearTimeout(timer)
    for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) window.removeEventListener(ev, stop)
  }
  const timer = window.setTimeout(stop, 4000)
  for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(ev, stop, { passive: true })
  return stop
}

function WaitlistSuccess({ done }: { done: WaitlistSignupResponse & { origin: string; firstName: string } }) {
  const url = waitlistReferralUrl(done.origin, done.code)
  return (
    <div role="status" aria-live="polite" data-testid="waitlist-success">
      <div className="text-eyebrow mb-4 text-[#2D6A4F]">Hecho</div>
      <h3 className="text-editorial-md">
        Ya estás en la lista{done.firstName ? `, ${done.firstName}` : ""}.
      </h3>
      <p className="mt-6 text-base leading-relaxed text-[#4A4239]">
        Te escribimos por email cuando le toque a tu tanda. Cuando entréis, tu casa será {FOUNDING_HOUSEHOLD_LABEL}.
      </p>

      <SocialFollow />

      <div className="mt-10 border-t border-dashed border-[#DDD6C5] pt-8">
        <h4 className="font-display text-2xl text-[#1A1612]">
          Invita a tu hogar <span className="font-italic italic text-[#C65D38]">y entráis antes</span>
        </h4>
        <p className="mt-3 text-sm leading-relaxed text-[#4A4239]">
          Quien se apunte con tu enlace (tu pareja, tu hermana, la amiga que también improvisa la cena) entra
          en tu tanda, y vuestra tanda va antes.
        </p>
        <div className="mt-5">
          <ReferralShare url={url} />
        </div>
        <Link href={waitlistStatusPath(done.code)} className="link-reveal mt-2 inline-block text-sm font-medium text-[#1A1612]">
          Ver a cuántas personas has invitado
        </Link>
      </div>

      {done.unsubscribeToken && (
        <p className="mt-8 text-xs leading-relaxed text-[#7A7066]">
          ¿Cambio de planes?{" "}
          <Link href={waitlistUnsubscribePath(done.unsubscribeToken)} className="underline underline-offset-4">
            Date de baja aquí
          </Link>
          . También va un enlace de baja en cada email que te mandemos.
        </p>
      )}
    </div>
  )
}

function Field({
  label,
  htmlFor,
  children,
  ...mark
}: { label: string; htmlFor: string; children: React.ReactNode } & FieldMarkProps) {
  return (
    <div>
      <FieldLabel htmlFor={htmlFor} className="text-eyebrow block text-[#7A7066]" {...(mark as FieldMarkProps)}>
        {label}
      </FieldLabel>
      {children}
    </div>
  )
}

function ChoiceGroup<T extends string>({
  id,
  legend,
  options,
  value,
  onChange,
}: {
  id: string
  legend: string
  options: Array<[T, string]>
  value: T | ""
  onChange: (v: T) => void
}) {
  return (
    <div className="mt-8">
      {/* The four questions are required (the button waits for them). */}
      <FieldLabel as="div" id={`${id}-legend`} required className="mb-3 text-sm font-medium text-[#1A1612]">
        {legend}
      </FieldLabel>
      <div role="radiogroup" aria-labelledby={`${id}-legend`} aria-required="true" className="flex flex-wrap gap-2">
        {options.map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            data-active={value === v}
            onClick={() => onChange(v)}
            className="chip-filter"
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

function CheckRow({
  id,
  checked,
  onChange,
  label,
  hint,
  ...mark
}: {
  id: string
  checked: boolean
  onChange: (v: boolean) => void
  label: React.ReactNode
  hint?: string
} & FieldMarkProps) {
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        required={mark.required}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-0.5 h-5 w-5 shrink-0 accent-[#2D6A4F]"
      />
      <div>
        <FieldLabel htmlFor={id} className="text-sm leading-snug text-[#1A1612]" {...(mark as FieldMarkProps)}>
          {label}
        </FieldLabel>
        {hint && (
          <p id={`${id}-hint`} className="mt-1 text-xs text-[#7A7066]">
            {hint}
          </p>
        )}
      </div>
    </div>
  )
}
