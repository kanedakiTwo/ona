"use client"

/**
 * /repertorio — «Lo que ya cocináis» for households that signed up before it
 * (D-1037, specs/taste.md), opened from «Contárselo» on the one-time card
 * of /menu. Full screen like /afinar (no tab bar, no Mimo button), with its
 * own «‹ Menú» back (to the menu it came from, on its week: hooks/useBack.ts).
 * `?week=` is the menu week the card was opened from: every way back lands
 * on it, also when the page was entered directly (a reload), never on
 * today's week without saying so (prueba de cero, 2026-12-11).
 * When the cards end, «¿Rehago la semana que viene con vuestros platos?»:
 * next week is redone with them (what is cooked or locked stays) and the menu
 * opens on it; «Ahora no, volver al menú» goes back to the week with
 * «Listo: tu próximo menú saldrá de vuestros platos». «Saltar» goes back
 * without either.
 * `?mas=1` («¿Añadimos más platos de los que cocináis?» on /menu): straight
 * to new cards, never one the household already answered.
 */
import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronLeft, Loader2 } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { useBack, useLeave } from "@/hooks/useBack"
import { useGenerateMenu } from "@/hooks/useMenu"
import { noteReplace } from "@/lib/navHistory"
import { currentWeekStart } from "@/lib/utils"
import { RepertoireIntake } from "@/components/taste/RepertoireIntake"
import { Accent, OnboardingHeader } from "@/components/onboarding/OnboardingShell"
import { queueMenuNotice } from "@/components/menu/ChangeFailedNotice"

/** A Monday as `YYYY-MM-DD`, or null. */
function weekParam(raw: string | null): string | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  const [y, m, d] = raw.split("-").map(Number)
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d && date.getDay() === 1 ? raw : null
}

/** The Monday after this week's. */
function nextWeekStart(): string {
  const [y, m, d] = currentWeekStart().split("-").map(Number)
  return currentWeekStart(new Date(y, m - 1, d + 7))
}

/** /menu on that week (today's week: plain /menu, as the menu writes it). */
function menuHref(week: string | null): string {
  return week && week !== currentWeekStart() ? `/menu?week=${week}` : "/menu"
}

const PILL =
  "flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-ink px-6 py-3 text-center text-[16px] font-semibold leading-snug text-cream transition-colors hover:bg-ink-mid active:scale-[0.98] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
const BAR =
  "sticky bottom-0 z-10 -mx-4 border-t border-border-soft bg-cream/95 px-4 pt-3 pb-[calc(var(--safe-bottom)+12px)] backdrop-blur-sm lg:mx-0 lg:border-t-0 lg:px-0 lg:pb-4"

export default function RepertorioPage() {
  const { user } = useAuth()
  const router = useRouter()
  const leave = useLeave()
  // Read once on the client (avoids a Suspense boundary for useSearchParams).
  const [params, setParams] = useState<{ more: boolean; week: string | null } | null>(null)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    setParams({ more: q.get("mas") === "1", week: weekParam(q.get("week")) })
  }, [])
  const week = params?.week ?? null
  const back = useBack({ href: menuHref(week), label: "Menú" })
  const [finished, setFinished] = useState(false)
  const redo = useGenerateMenu()
  const doneLine = params?.more ? "Listo: lo tendré en cuenta en el próximo menú" : "Listo: tu próximo menú saldrá de vuestros platos"

  function backToMenu(line?: string) {
    if (line) queueMenuNotice(line)
    leave(menuHref(week))
  }

  function redoNextWeek() {
    if (!user || redo.isPending) return
    const next = nextWeekStart()
    redo.mutate(
      { userId: user.id, weekStart: next, repertoireRedo: params?.more ? "mas" : "menu" },
      {
        onSuccess: () => {
          queueMenuNotice("Listo: he rehecho la semana que viene con vuestros platos")
          // Came from that very week: back to it. Otherwise the menu opens on it, in this page's place.
          if (week === next) return leave(menuHref(next))
          noteReplace(menuHref(next))
          router.replace(menuHref(next))
        },
      },
    )
  }

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-cream text-ink md:left-[var(--sidebar-width)]" data-testid="repertorio">
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-[560px] flex-col pt-[var(--safe-top)]">
        <nav aria-label="Volver" className="px-3 pt-2">
          <Link
            href={back.href}
            onClick={back.onClick}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-2 text-[14px] text-ink-mid transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
          >
            <ChevronLeft size={16} strokeWidth={1.8} aria-hidden="true" />
            {back.label}
          </Link>
        </nav>
        {params !== null && !finished && (
          <RepertoireIntake
            source={params.more ? "mas" : "menu"}
            onDone={(end) => {
              if (end === "hecho") setFinished(true)
              else backToMenu()
            }}
          />
        )}
        {finished && (
          <div className="flex flex-1 flex-col px-4 lg:px-0" data-testid="repertoire-redo">
            <div className="flex-1 pb-8 pt-6 lg:pt-10">
              <OnboardingHeader eyebrow="Tu menú">
                Ya tengo <Accent>vuestros platos</Accent>
              </OnboardingHeader>
              <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
                Puedo rehacer ahora la semana que viene con ellos. Lo que ya esté cocinado o fijado se queda como está.
              </p>
              {redo.isError && (
                <p role="alert" className="mt-4 text-[14px] leading-snug text-terracotta-deep">
                  No he podido rehacer la semana. Prueba otra vez.
                </p>
              )}
            </div>
            <div className={BAR}>
              <button type="button" onClick={redoNextWeek} disabled={redo.isPending} className={PILL}>
                {redo.isPending && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
                {redo.isPending ? "Rehaciendo la semana…" : "¿Rehago la semana que viene con vuestros platos?"}
              </button>
              <button
                type="button"
                onClick={() => backToMenu(doneLine)}
                disabled={redo.isPending}
                className="mt-1 flex h-11 w-full items-center justify-center rounded-full text-[15px] font-medium text-ink-muted transition-colors hover:text-ink disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                Ahora no, volver al menú
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
