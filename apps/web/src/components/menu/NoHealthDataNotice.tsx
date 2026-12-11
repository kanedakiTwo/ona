"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { NO_HEALTH_DATA_NOTICE, type HealthConsentState } from "@ona/shared"
import { useAuth } from "@/lib/auth"
import { api } from "@/lib/api"
import { useMenuNoticeTurn } from "@/components/menu/MenuNoticeSlot"

const SEEN_KEY = "ona.health.notice.seen"

/**
 * Without the health-data consent (PRO-21) Mimoia doesn't know the user's
 * allergies, so /menu says so once: "No tenemos tus alergias: revisa los
 * ingredientes de cada receta". Shown a single time per device: marked as
 * seen when it is on screen (one notice at a time, `lib/menuNotices.ts`).
 */
export function NoHealthDataNotice() {
  const { user } = useAuth()
  const [show, setShow] = useState(false)
  // While it asks the API, it keeps its place: no notice below it shows and then gives way.
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    if (!user?.id) return
    let seen = false
    try {
      seen = localStorage.getItem(SEEN_KEY) === "1"
    } catch {}
    if (seen) return setChecking(false)
    let cancelled = false
    api
      .get<HealthConsentState>(`/user/${user.id}/health-consent`)
      .then((s) => {
        if (cancelled || !s || s.active || s.needsPrompt) return
        setShow(true)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setChecking(false)
      })
    return () => {
      cancelled = true
    }
  }, [user?.id])

  const turn = useMenuNoticeTurn("health", show || (checking && !!user?.id))
  // Seen only once it is really on screen: while it checks it holds its place but hasn't shown
  // (a failed check, or the consent question first, and it has to be able to show later).
  useEffect(() => {
    if (!turn || !show) return
    try {
      localStorage.setItem(SEEN_KEY, "1")
    } catch {}
  }, [turn, show])

  if (!show || !turn) return null
  return (
    <div
      role="status"
      data-testid="no-health-data-notice"
      className="mx-5 mt-3 flex items-start gap-3 rounded-2xl border border-[#E8C9BB] bg-[#FDF3EE] px-4 py-3 text-[13px] text-[#1A1612] lg:mx-0"
    >
      <p className="flex-1">
        {NO_HEALTH_DATA_NOTICE}.{" "}
        <Link href="/profile" className="underline">
          Añadirlas en tu perfil
        </Link>
      </p>
      <button type="button" onClick={() => setShow(false)} className="text-[12px] font-semibold text-[#7A7066]">
        Entendido
      </button>
    </div>
  )
}
