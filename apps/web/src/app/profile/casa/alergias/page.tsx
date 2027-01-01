"use client"

/**
 * /profile/casa/alergias — «Tus alergias y tu dieta» (PRO-271, Seguridad).
 *
 * Right after accepting an invitation to a household (`/invites/[token]`)
 * and before the menu: the person who joins says their allergies and diet,
 * with the separate health-data box (RGPD art. 9, PRO-21) right here. Same
 * picker as the sign-up (`RestrictionsPicker`) and the same API as «Tu menú
 * está listo» (`POST /user/:id/health-consent` + `PUT /user/:id`).
 *
 *   - box ticked + something chosen → saved; every member's restrictions go
 *     into the household's menu (menuGenerator, PRO-271);
 *   - box ticked + nothing chosen → «No tengo ninguna»: the consent records
 *     the answer, so /menu stops asking (≠ never answered);
 *   - box unticked → «No tengo ninguna» (PRO-347: the answer, no health
 *     data; `POST /user/:id/allergies-none`) or «Ahora no»: nothing stored,
 *     /menu keeps warning.
 *
 * What is written by hand is read as Mimo reads it before saving
 * (`POST /user/:id/restrictions/read`, PRO-347): «sin glutn» is saved as «sin
 * gluten», «nada» as nothing, and what isn't understood is asked.
 * PRO-1596: and what the text becomes is shown before it is saved
 * («pescetariano: no como carne, sí pescado» → «pescetariano»): the first
 * «Guardar» puts it in the list with a note; the second one saves.
 *
 * If the household's current week already has dishes and something was
 * added, it offers to remake the week (locked meals stay) before the menu.
 * Also opened from the warning above «Llenar con mi semana tipo» (`?next=/menu`).
 *
 * PRO-1041: and from Mimo's link when someone told it an allergy by the chat
 * or WhatsApp (`#marcar=sin%20gluten`, lib/markedRestrictions.ts): what they
 * said opens already marked and the box stays unticked; saving still needs
 * it ticked, and «No tengo ninguna» is not offered over what they said.
 *
 * PRO-1363: what is marked and not saved is a draft in this tab
 * (lib/allergiesDraft.ts): back and forward again, it is still marked, with
 * a note that it isn't saved yet.
 *
 * 2026-11-26: «¿Sigues la dieta de un nutricionista? Mándasela a Mimo» opens
 * Mimo's chat with the file picker; Mimo notes what its tools can hold.
 */
import { useEffect, useRef, useState } from "react"
import { useLeave } from "@/hooks/useBack"
import { useQueryClient } from "@tanstack/react-query"
import {
  consentCoversReligiousDiet,
  firstMenuWeeks,
  isReligiousDiet,
  RESTRICTION_PRESETS,
  unionRestrictions,
  type HealthConsentState,
} from "@ona/shared"
import { api } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { safeNext } from "@/lib/safeNext"
import { RestrictionsPicker } from "@/components/onboarding/RestrictionsPicker"
import { withTyped } from "@/lib/restrictionText"
import { clearMarkedRestrictions, readMarkedRestrictions } from "@/lib/markedRestrictions"
import { clearAllergiesDraft, readAllergiesDraft, writeAllergiesDraft } from "@/lib/allergiesDraft"
import { Accent, PILL_INK, PILL_OUTLINE, SubPage } from "@/components/profile/SubPage"
import { useOptionalMimo } from "@/components/mimo/MimoProvider"
import { NUTRITIONIST_DIET_DRAFT } from "@/lib/mimoAttachment"

/** Mirrors `RestrictionReading` in apps/api/src/services/restrictionReader.ts. */
interface RestrictionReading {
  text: string
  none: boolean
  restrictions: string[]
  understood: boolean
}

type WeekDays =Array<Record<string, { dishes?: Array<{ kind?: string }> } | undefined>>

function weekHasDishes(days: WeekDays | undefined): boolean {
  return (days ?? []).some((d) => Object.values(d ?? {}).some((slot) => (slot?.dishes ?? []).length > 0))
}

export default function HouseholdAllergiesPage() {
  const { user, updateUser } = useAuth()
  // To `next`: back in history when it came from there, so «‹» there doesn't come back here (hooks/useBack.ts).
  const leave = useLeave()
  const queryClient = useQueryClient()
  const mimo = useOptionalMimo()
  const [householdName, setHouseholdName] = useState<string | null>(null)
  const [consent, setConsent] = useState(false)
  /** The consent already in force when the screen opened (null = none). */
  const [consentState, setConsentState] = useState<HealthConsentState | null>(null)
  /** Halal under a v1 consent: the box for the current text (Legal, E-19). */
  const [religionOk, setReligionOk] = useState(false)
  const needsReligion = consentState?.active === true && !consentCoversReligiousDiet(consentState.version)
  const [restrictions, setRestrictions] = useState<string[]>([])
  /** Typed in the free-text box and not added yet: it counts and is saved too. */
  const [typed, setTyped] = useState("")
  const toSave = withTyped(restrictions, typed)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  /** Saved with something new and this week already had dishes. */
  const [offerRemake, setOfferRemake] = useState(false)
  /** Written by hand and not understood (PRO-347): asked, not saved. */
  const [unclear, setUnclear] = useState<string[]>([])
  /** PRO-1596: what was written and what it became, shown before saving. */
  const [readAs, setReadAs] = useState<RestrictionReading[]>([])
  /** What the reading gave, already shown: not read again. */
  const shown = useRef<Set<string>>(new Set())
  /** PRO-1041: what Mimo's link marked (told in the chat or WhatsApp, not saved). */
  const [marked, setMarked] = useState<string[]>([])
  /** Marked by the link and the box still unticked: it can't be saved yet. */
  const markedWaiting = !consent && toSave.length > 0
  /** PRO-1363: opened with what was marked before and not saved. */
  const [draftRestored, setDraftRestored] = useState(false)
  /** Changed by the person here: from then on, every change is the draft. */
  const touched = useRef(false)

  const next = (() => {
    if (typeof window === "undefined") return "/menu"
    return safeNext(new URLSearchParams(window.location.search).get("next")) ?? "/menu"
  })()

  // Prefill with what the account already has (an existing user who joins).
  useEffect(() => {
    if (!user?.id) return
    let cancelled = false
    Promise.all([
      api.get<{ name: string }>("/households/me").catch(() => null),
      api.get<HealthConsentState>(`/user/${user.id}/health-consent`).catch(() => null),
      api.get<{ restrictions?: string[] }>(`/user/${user.id}`).catch(() => null),
    ]).then(([h, c, u]) => {
      if (cancelled) return
      const fromLink = readMarkedRestrictions()
      const draft = readAllergiesDraft(user.id)
      setMarked(fromLink)
      setHouseholdName(h?.name ?? null)
      if (c?.active) {
        setConsentState(c)
        setConsent(true)
        // PRO-1570: what is saved was already read; only what is new goes to the reader.
        for (const r of u?.restrictions ?? []) shown.current.add(r)
      }
      if (draft) {
        // PRO-1363: the screen as it was left, never what was picked while this loaded.
        if (!touched.current) {
          setConsent(c?.active === true || draft.consent)
          setRestrictions(unionRestrictions(draft.restrictions, fromLink))
          setTyped(draft.typed)
        }
        setDraftRestored(true)
      } else if (c?.active) {
        setRestrictions(unionRestrictions(u?.restrictions, fromLink))
      } else if (fromLink.length > 0) {
        // Added, never replacing: what was picked while this loaded stays.
        setRestrictions((picked) => unionRestrictions(picked, fromLink))
      }
      setLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [user?.id])

  // PRO-1363: what is marked here is kept until it's saved or answered.
  useEffect(() => {
    if (!user?.id || !touched.current) return
    writeAllergiesDraft(user.id, { consent, restrictions, typed })
  }, [user?.id, consent, restrictions, typed])

  /** The answer is given: the draft and the link's marks go. */
  function answered() {
    clearMarkedRestrictions()
    if (user?.id) clearAllergiesDraft(user.id)
    touched.current = false
    setDraftRestored(false)
  }

  /** «No tengo ninguna» without the box: no health data, only the answer (PRO-347). */
  async function sayNone() {
    if (!user) return
    setSaving(true)
    setError("")
    try {
      await api.post(`/user/${user.id}/allergies-none`)
      answered()
      await queryClient.invalidateQueries({ queryKey: ["household-allergies"] })
      await queryClient.invalidateQueries({ queryKey: ["household", "people"] })
    } catch {
      setSaving(false)
      setError("No hemos podido guardarlo. Inténtalo otra vez.")
      return
    }
    leave(next)
  }

  async function save() {
    if (!user) return
    if (!consent) {
      leave(next)
      return
    }
    if (needsReligion && !religionOk && toSave.some(isReligiousDiet)) {
      setError("Para guardar «halal», marca la casilla del texto nuevo o quítalo de la lista.")
      return
    }
    setSaving(true)
    setError("")
    setUnclear([])
    setReadAs([])
    try {
      // Ticked here: the box of this screen, or the current text for a v1 consent.
      if (!consentState?.active || (needsReligion && religionOk)) {
        await api.post(`/user/${user.id}/health-consent`, { consent: true })
      }
      // PRO-347: what was written by hand is read as Mimo reads it («sin
      // glutn» → «sin gluten»); what isn't understood is asked, not saved.
      let final = toSave
      const free = toSave.filter((r) => !(RESTRICTION_PRESETS as readonly string[]).includes(r) && !shown.current.has(r))
      if (free.length > 0) {
        const { readings } = await api.post<{ readings: RestrictionReading[] }>(`/user/${user.id}/restrictions/read`, { texts: free })
        final = unionRestrictions(
          toSave.filter((r) => !free.includes(r)),
          readings.flatMap((r) => r.restrictions),
        )
        for (const r of readings) r.restrictions.forEach((x) => shown.current.add(x))
        const notUnderstood = readings.filter((r) => !r.understood).map((r) => r.text)
        // PRO-1596: what became something else than what was typed is shown first.
        const changed = readings.filter(
          (r) => r.understood && !r.none && (r.restrictions.length !== 1 || r.restrictions[0] !== r.text.trim().toLowerCase()),
        )
        if (notUnderstood.length > 0 || changed.length > 0) {
          setRestrictions(final)
          setTyped("")
          setUnclear(notUnderstood)
          setReadAs(changed)
          setSaving(false)
          return
        }
      }
      const updated = await api.put<{ restrictions?: string[] }>(`/user/${user.id}`, { restrictions: final })
      updateUser({ restrictions: updated.restrictions ?? final })
      if (final.length === 0) await api.post(`/user/${user.id}/allergies-none`)
      answered()
      await queryClient.invalidateQueries({ queryKey: ["household-allergies"] })
      // Your row of «Quién come» (PRO-1203) reads it.
      await queryClient.invalidateQueries({ queryKey: ["user", user.id] })
      await queryClient.invalidateQueries({ queryKey: ["household", "people"] })
      if (final.length > 0) {
        const { weeks } = firstMenuWeeks()
        const week = await api.get<{ days?: WeekDays }>(`/menu/${user.id}/${weeks[0]}`).catch(() => null)
        if (weekHasDishes(week?.days)) {
          setSaving(false)
          setOfferRemake(true)
          return
        }
      }
    } catch {
      setSaving(false)
      setError("No hemos podido guardarlo. Inténtalo otra vez o añádelo luego en tu perfil.")
      return
    }
    leave(next)
  }

  async function remakeWeek() {
    if (!user) return
    setSaving(true)
    setError("")
    try {
      const { weeks, today } = firstMenuWeeks()
      await api.post("/menu/generate", { userId: user.id, weekStart: weeks[0], fromDate: today })
      await queryClient.invalidateQueries({ queryKey: ["menu"] })
    } catch {
      setSaving(false)
      setError("No hemos podido rehacer el menú. Puedes cambiar los platos desde el menú o pedírselo a Mimo.")
      return
    }
    leave(next)
  }

  // From your row of «Quién come» in Perfil (PRO-1203; «Alergias e intolerancias» since 2026-10-22), not on the way to the menu.
  const fromProfile = next.startsWith("/profile")
  const noneLabel = fromProfile ? "No tengo ninguna" : "No tengo ninguna, ver el menú"
  // PRO-347: «No tengo ninguna» also without the box — it stores no health data.
  const saveLabel = fromProfile ? "Guardar" : "Guardar y ver el menú"
  // PRO-1041: over what Mimo's link marked, never «No tengo ninguna».
  const primaryLabel = (consent || markedWaiting) && toSave.length > 0 ? saveLabel : noneLabel

  function onPrimary() {
    if (consent) return void save()
    if (markedWaiting) return setError("Para guardarlo, marca antes la casilla del consentimiento.")
    void sayNone()
  }

  return (
    <SubPage
      eyebrow={householdName ?? "Mi casa"}
      title={
        <>
          Tus alergias y tu <Accent>dieta</Accent>
        </>
      }
      intro={
        fromProfile
          ? "¿Tienes alguna alergia o intolerancia, o sigues alguna dieta (vegetariana, halal, sin cerdo…)? Si no está en la lista, escríbela. El menú de la casa las tendrá en cuenta para todos."
          : "Antes de ver el menú de la casa: ¿tienes alguna alergia o intolerancia, o sigues alguna dieta (vegetariana, halal, sin cerdo…)? El menú de la casa las tendrá en cuenta para todos."
      }
    >
      <div data-testid="household-allergies" className="max-w-xl">
        {error && (
          <div role="alert" className="mt-4 rounded-2xl bg-warn-bg p-3 text-[14px] text-terracotta-deep">
            {error}
          </div>
        )}

        {offerRemake ? (
          <div data-testid="household-allergies-remake" className="mt-6 rounded-[20px] border border-border-soft bg-paper p-4">
            <p className="font-serif-text text-[18px] font-[650] text-ink">Guardado.</p>
            <p className="mt-1 text-[14px] leading-relaxed text-ink-mid">
              El menú de esta semana ya estaba hecho y puede llevar algo de lo que no tomas. ¿Lo rehacemos? Los platos
              fijados se quedan.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={() => void remakeWeek()} disabled={saving} className={PILL_INK}>
                {saving ? "Rehaciendo el menú…" : "Rehacer el menú de esta semana"}
              </button>
              <button type="button" onClick={() => leave(next)} disabled={saving} className={PILL_OUTLINE}>
                {fromProfile ? "Dejar el menú tal cual" : "Ver el menú tal cual"}
              </button>
            </div>
          </div>
        ) : (
          <>
            {marked.length > 0 && !consentState?.active && (
              <div
                data-testid="household-allergies-marked"
                className="mt-6 rounded-[20px] border border-border-soft bg-paper p-4 text-[14px] leading-relaxed text-ink"
              >
                Lo que le contaste a Mimo ya va marcado: <strong>{marked.join(", ")}</strong>. Para guardarlo, marca la
                casilla del consentimiento y pulsa «{saveLabel}».
              </div>
            )}
            {draftRestored && toSave.length > 0 && (
              <div
                data-testid="household-allergies-draft"
                className="mt-6 rounded-[20px] border border-border-soft bg-paper p-4 text-[14px] leading-relaxed text-ink"
              >
                Lo que marcaste sigue aquí, pero <strong>aún no está guardado</strong>. Pulsa «{saveLabel}» para que el
                menú lo tenga en cuenta.
              </div>
            )}
            <RestrictionsPicker
              consent={consent}
              onConsentChange={(v) => {
                touched.current = true
                setConsent(v)
              }}
              restrictions={restrictions}
              onChange={(list) => {
                touched.current = true
                setRestrictions(list)
              }}
              onTypingChange={(text) => {
                touched.current = true
                setTyped(text)
                if (text) {
                  setUnclear([])
                  setReadAs([])
                }
              }}
              typed={typed}
              religion={{ needed: needsReligion, checked: religionOk, onChange: setReligionOk }}
            />
            {readAs.length > 0 && (
              <div
                role="status"
                data-testid="household-allergies-read"
                className="mt-4 rounded-2xl bg-cream-deep p-3 text-[14px] leading-relaxed text-ink"
              >
                Lo que escribiste lo guardamos así:{" "}
                {readAs.map((r, i) => (
                  <span key={r.text}>
                    {i > 0 && "; "}«{r.text}» → <strong>{r.restrictions.join(", ")}</strong>
                  </span>
                ))}
                . Si está bien, pulsa «{saveLabel}»; si no, quítalo de la lista o escríbelo de otra forma.
              </div>
            )}
            {unclear.length > 0 && (
              <div
                role="alert"
                data-testid="household-allergies-unclear"
                className="mt-4 rounded-2xl bg-warn-bg p-3 text-[14px] leading-relaxed text-ink"
              >
                No hemos entendido {unclear.map((t) => `«${t}»`).join(", ")}. ¿Qué es lo que no puedes comer? Elígelo en
                la lista o escríbelo con otras palabras (p. ej. «sin gluten», «marisco», «pimiento»).
              </div>
            )}
            <div className="mt-8 flex flex-col gap-2">
              <button type="button" onClick={onPrimary} disabled={saving || !loaded} className={PILL_INK}>
                {saving ? "Guardando…" : primaryLabel}
              </button>
              {!consent && (
                <>
                  <button type="button" onClick={() => leave(next)} disabled={saving} className={PILL_OUTLINE}>
                    {fromProfile ? "Volver" : "Ahora no"}
                  </button>
                  <p className="text-center text-[13px] text-ink-muted">
                    Si tienes alguna y no nos la dices, el menú no sabrá lo que no puedes comer.
                  </p>
                </>
              )}
            </div>
            {mimo && (
              <div data-testid="nutritionist-diet" className="mt-8 flex flex-col gap-3 border-t border-border-soft pt-6">
                <p className="text-[14px] leading-relaxed text-ink">¿Sigues la dieta de un nutricionista? Mándasela a Mimo.</p>
                <button
                  type="button"
                  onClick={() => mimo.open({ draft: NUTRITIONIST_DIET_DRAFT, attach: true })}
                  className={PILL_OUTLINE}
                >
                  Mandársela a Mimo
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </SubPage>
  )
}
