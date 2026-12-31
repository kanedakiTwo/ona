"use client"

/**
 * «¿Hay algo que no coméis?» of the sign-up (prueba de cero, 2026-12-11; Legal
 * the same day): three short blocks.
 *
 * 1. «En casa somos…»: vegetarianos, veganos, halal, sin alcohol and «Otra…».
 *    Halal opens its own permission line; the other three need none. What is
 *    written in «Otra…» («sin cerdo», «pescetarianos») goes with the
 *    allergies' permission (`otherDiet`).
 * 2. «Alergias e intolerancias»: active from the start. The first one tapped
 *    opens, once, the permission line under the block («Sí, doy mi permiso»
 *    / «No, gracias» / «Más información»). Nothing of health leaves the
 *    browser before «Sí»; «No, gracias» unmarks them. Whoever marks none
 *    never sees it.
 * 3. «¿Y algo que no os guste nada?»: a box whose entries become tags with an
 *    «×», saved as dislikes with no permission. An allergen or a health word
 *    asks «¿Es alergia o intolerancia?» first; a diet marks its chip; a
 *    religious diet goes to halal (`dislikeKind`). It has the microphone of
 *    «¿Qué soléis cocinar en casa?» (PRO-1506): «nada de coliflor» is the
 *    tag «coliflor» (`saidDislikes`).
 */
import { useEffect, useState, type KeyboardEvent } from "react"
import { X } from "lucide-react"
import {
  ALLERGY_PRESETS,
  HALAL_HINT,
  HEALTH_CONSENT_DECLINED,
  HEALTH_CONSENT_LINE,
  HEALTH_CONSENT_MORE,
  HOUSEHOLD_DIETS,
  RELIGION_CONSENT_DECLINED,
  RELIGION_CONSENT_LINE,
  RELIGION_CONSENT_MORE,
  dislikeKind,
} from "@ona/shared"
import { cn } from "@/lib/utils"
import { ConsentLine } from "@/components/ConsentLine"
import { DictateMic } from "./DictateMic"
import { MAX_TAG, isOtherDiet, otherDiet, saidDislikes, type NoComemosConsent, type NoComemosValue } from "@/lib/noComemos"

export { pendingDislike, restrictionsToSave, type NoComemosConsent, type NoComemosValue } from "@/lib/noComemos"

const CHIP = "relative min-h-[40px] rounded-full border px-3.5 text-[14px] transition-colors active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
const chip = (on: boolean, pending = false) =>
  cn(CHIP, on ? (pending ? "border-ink border-dashed bg-cream-deep font-medium text-ink" : "border-ink bg-ink font-medium text-cream") : "border-border bg-paper text-ink hover:border-ink")
const LABEL = "mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted"
const FIELD =
  "h-12 w-full rounded-2xl border border-border bg-paper px-4 text-[15px] text-ink placeholder:text-ink-light transition-colors focus:border-ink focus:outline-none"

export function NoComemosPicker({
  value,
  onChange,
  consent,
  onGrant,
  typed,
  onTyped,
  onPendingChange,
}: {
  value: NoComemosValue
  onChange: (v: NoComemosValue) => void
  consent: NoComemosConsent
  /** «Sí, doy mi permiso»: records it (no health data goes with it). */
  onGrant: (which: "health" | "religion") => Promise<void>
  /** The dislikes box as typed and not added yet (the screen adds it on «Siguiente»). */
  typed: string
  onTyped: (t: string) => void
  /** A permission line or «¿Es alergia o intolerancia?» waits for an answer: «Siguiente» waits too. */
  onPendingChange?: (pending: boolean) => void
}) {
  const [healthLine, setHealthLine] = useState<"hidden" | "open" | "declined">("hidden")
  const [religionLine, setReligionLine] = useState<"hidden" | "open" | "declined">("hidden")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [otherOpen, setOtherOpen] = useState(false)
  const [other, setOther] = useState("")
  const [dietOtherOpen, setDietOtherOpen] = useState(false)
  const [dietOther, setDietOther] = useState("")
  /** «¿Es alergia o intolerancia?» about what was typed in the dislikes box. */
  const [asking, setAsking] = useState<{ text: string; preset: string | null } | null>(null)
  /** The microphone of the dislikes box is recording or transcribing. */
  const [micBusy, setMicBusy] = useState(false)

  function addAllergy(v: NoComemosValue, a: string): NoComemosValue {
    if (!consent.health) setHealthLine("open")
    return v.allergies.includes(a) ? v : { ...v, allergies: [...v.allergies, a] }
  }

  function toggleAllergy(a: string) {
    if (value.allergies.includes(a)) onChange({ ...value, allergies: value.allergies.filter((x) => x !== a) })
    else onChange(addAllergy(value, a))
  }

  function toggleDiet(d: string, on?: boolean) {
    const has = value.diets.includes(d)
    const next = on ?? !has
    if (next === has) return
    if (d === "halal" && next && !consent.religion) setReligionLine("open")
    if (d === "halal" && !next && religionLine === "open") setReligionLine("hidden")
    onChange({ ...value, diets: next ? [...value.diets, d] : value.diets.filter((x) => x !== d) })
  }

  async function grant(which: "health" | "religion") {
    setBusy(true)
    setError("")
    try {
      await onGrant(which)
      if (which === "health") setHealthLine("hidden")
      else setReligionLine("hidden")
    } catch {
      setError("No he podido guardar tu permiso. Inténtalo otra vez.")
    } finally {
      setBusy(false)
    }
  }

  function declineHealth() {
    setHealthLine("declined")
    onChange({ ...value, allergies: [], diets: value.diets.filter((d) => !isOtherDiet(d)) })
  }

  function addOtherDiet() {
    const r = otherDiet(dietOther)
    setDietOther("")
    if (!r) return
    if (r.kind === "chip") toggleDiet(r.diet, true)
    else if (r.kind === "asks") setAsking({ text: r.text, preset: r.preset })
    else if (!value.diets.includes(r.text)) {
      if (!consent.health) setHealthLine("open")
      onChange({ ...value, diets: [...value.diets, r.text] })
    }
  }

  function declineReligion() {
    setReligionLine("declined")
    onChange({ ...value, diets: value.diets.filter((d) => d !== "halal") })
  }

  function addOther() {
    const t = other.trim().toLowerCase().slice(0, MAX_TAG)
    if (t) onChange(addAllergy(value, t))
    setOther("")
  }

  /** Adds what is typed in the dislikes box; false when it asks something first. */
  function addDislike(text: string): boolean {
    const t = text.trim().toLowerCase().replace(/[,.;]+$/, "").slice(0, MAX_TAG)
    onTyped("")
    if (!t) return true
    const kind = dislikeKind(t)
    if (kind.kind === "diet") {
      toggleDiet(kind.diet, true)
      return true
    }
    if (kind.kind === "religion") {
      toggleDiet("halal", true)
      return true
    }
    if (kind.kind === "allergy") {
      setAsking({ text: t, preset: kind.preset })
      return false
    }
    if (!value.dislikes.includes(t)) onChange({ ...value, dislikes: [...value.dislikes, t] })
    return true
  }

  /**
   * What was said into the microphone, all at once (each tag as if typed):
   * the first allergen asks, any other is left in the box to ask after it.
   */
  function addSaid(said: string) {
    let v = value
    let ask: { text: string; preset: string | null } | null = null
    const later: string[] = []
    for (const t of saidDislikes(said)) {
      const kind = dislikeKind(t)
      if (kind.kind === "diet" || kind.kind === "religion") {
        const d = kind.kind === "diet" ? kind.diet : "halal"
        if (d === "halal" && !consent.religion) setReligionLine("open")
        if (!v.diets.includes(d)) v = { ...v, diets: [...v.diets, d] }
      } else if (kind.kind === "allergy") {
        if (ask || asking) later.push(t)
        else ask = { text: t, preset: kind.preset }
      } else if (!v.dislikes.includes(t)) v = { ...v, dislikes: [...v.dislikes, t] }
    }
    if (v !== value) onChange(v)
    if (ask) setAsking(ask)
    if (later.length) onTyped([typed.trim(), ...later].filter(Boolean).join(", "))
  }

  function answerAsking(isAllergy: boolean) {
    if (!asking) return
    if (isAllergy) onChange(addAllergy(value, asking.preset ?? asking.text))
    else if (!value.dislikes.includes(asking.text)) onChange({ ...value, dislikes: [...value.dislikes, asking.text] })
    setAsking(null)
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>, add: () => void) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault()
      add()
    }
  }

  const pendingHealth = !consent.health
  const ownDiets = value.diets.filter(isOtherDiet)
  const healthData = value.allergies.length > 0 || ownDiets.length > 0
  const waiting =
    (healthLine === "open" && healthData && !consent.health) ||
    (religionLine === "open" && value.diets.includes("halal") && !consent.religion) ||
    asking !== null ||
    micBusy
  useEffect(() => onPendingChange?.(waiting), [waiting, onPendingChange])
  const otherAllergies = value.allergies.filter((a) => !ALLERGY_PRESETS.some((p) => p.value === a))

  return (
    <div data-testid="no-comemos">
      <p className={LABEL}>En casa somos…</p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="En casa somos">
        {HOUSEHOLD_DIETS.map((d) => {
          const on = value.diets.includes(d.value)
          return (
            <button key={d.value} type="button" aria-pressed={on} onClick={() => toggleDiet(d.value)} className={chip(on, d.value === "halal" && !consent.religion)}>
              {d.label}
            </button>
          )
        })}
        {ownDiets.map((d) => (
          <button key={d} type="button" aria-pressed onClick={() => toggleDiet(d)} aria-label={`Quitar ${d}`} className={cn(chip(true, pendingHealth), "inline-flex items-center gap-1")}>
            {d} <X size={13} aria-hidden="true" />
          </button>
        ))}
        <button type="button" aria-expanded={dietOtherOpen} onClick={() => setDietOtherOpen((o) => !o)} className={chip(false)}>
          Otra…
        </button>
      </div>
      {dietOtherOpen && (
        <input
          type="text"
          aria-label="Otra forma de comer"
          value={dietOther}
          maxLength={MAX_TAG}
          onChange={(e) => setDietOther(e.target.value)}
          onKeyDown={(e) => onKey(e, addOtherDiet)}
          onBlur={addOtherDiet}
          placeholder="Escríbela (p. ej. sin cerdo, pescetarianos)"
          className={cn(FIELD, "mt-3")}
        />
      )}
      {value.diets.includes("halal") && <p className="mt-2 text-[13px] leading-snug text-ink-muted">{HALAL_HINT}</p>}
      {religionLine === "open" && value.diets.includes("halal") && (
        <ConsentLine
          testId="religion-consent-line"
          className="mt-3"
          line={RELIGION_CONSENT_LINE}
          more={[RELIGION_CONSENT_MORE]}
          busy={busy}
          onYes={() => void grant("religion")}
          onNo={declineReligion}
        />
      )}
      {religionLine === "declined" && (
        <p role="status" className="mt-2 text-[13px] text-ink-muted">
          {RELIGION_CONSENT_DECLINED}
        </p>
      )}

      <p className={LABEL}>Alergias e intolerancias</p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Alergias e intolerancias">
        {ALLERGY_PRESETS.map((a) => {
          const on = value.allergies.includes(a.value)
          return (
            <button key={a.value} type="button" aria-pressed={on} onClick={() => toggleAllergy(a.value)} className={chip(on, pendingHealth)}>
              {a.label}
            </button>
          )
        })}
        {otherAllergies.map((a) => (
          <button key={a} type="button" aria-pressed onClick={() => toggleAllergy(a)} aria-label={`Quitar ${a}`} className={cn(chip(true, pendingHealth), "inline-flex items-center gap-1")}>
            {a} <X size={13} aria-hidden="true" />
          </button>
        ))}
        <button type="button" aria-expanded={otherOpen} onClick={() => setOtherOpen((o) => !o)} className={chip(false)}>
          Otra…
        </button>
      </div>
      {otherOpen && (
        <input
          type="text"
          aria-label="Otra alergia o intolerancia"
          value={other}
          maxLength={MAX_TAG}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => onKey(e, addOther)}
          onBlur={addOther}
          placeholder="Escríbela (p. ej. kiwi)"
          className={cn(FIELD, "mt-3")}
        />
      )}
      {healthLine === "open" && healthData && (
        <ConsentLine
          testId="health-consent-line"
          className="mt-3"
          line={HEALTH_CONSENT_LINE}
          more={HEALTH_CONSENT_MORE}
          busy={busy}
          onYes={() => void grant("health")}
          onNo={declineHealth}
        />
      )}
      {healthLine === "declined" && !healthData && (
        <p role="status" className="mt-2 text-[13px] text-ink-muted">
          {HEALTH_CONSENT_DECLINED}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-terracotta-deep">
          {error}
        </p>
      )}

      <label htmlFor="no-gusta" className={cn(LABEL, "block")}>
        ¿Y algo que no os guste nada?
      </label>
      <div className="mt-3 flex min-h-[48px] flex-wrap items-center gap-2 rounded-2xl border border-border bg-paper px-2.5 py-1.5 focus-within:border-ink">
        {value.dislikes.map((d) => (
          <span key={d} data-testid="dislike-tag" className="inline-flex h-8 items-center gap-1 rounded-full bg-cream-deep pl-3 text-[14px] text-ink">
            {d}
            <button
              type="button"
              aria-label={`Quitar ${d}`}
              onClick={() => onChange({ ...value, dislikes: value.dislikes.filter((x) => x !== d) })}
              className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:text-ink"
            >
              <X size={13} />
            </button>
          </span>
        ))}
        <input
          id="no-gusta"
          type="text"
          value={typed}
          maxLength={MAX_TAG}
          onChange={(e) => onTyped(e.target.value)}
          onKeyDown={(e) => onKey(e, () => void addDislike(typed))}
          onBlur={() => typed.trim() && addDislike(typed)}
          placeholder={value.dislikes.length ? "Escribe y pulsa Intro" : "P. ej. coliflor, hígado, champiñones…"}
          className="h-9 min-w-[10rem] flex-1 bg-transparent px-1.5 text-[15px] text-ink placeholder:text-ink-light focus:outline-none"
        />
      </div>
      <DictateMic onSaid={addSaid} onBusyChange={setMicBusy} label="Decir en voz alta lo que no os gusta" lineTestId="no-gusta-voice-line" />
      {asking && (
        <div role="group" aria-label="¿Es alergia o intolerancia?" data-testid="allergy-question" className="mt-3 rounded-2xl bg-cream-deep p-3.5">
          <p className="text-[14px] text-ink">
            «{asking.text}»: ¿es alergia o intolerancia?
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => answerAsking(true)} className="min-h-[44px] flex-1 rounded-full border border-ink bg-paper px-4 text-[14px] font-semibold text-ink">
              Sí
            </button>
            <button type="button" onClick={() => answerAsking(false)} className="min-h-[44px] flex-1 rounded-full border border-ink bg-paper px-4 text-[14px] font-semibold text-ink">
              No, solo no nos gusta
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
