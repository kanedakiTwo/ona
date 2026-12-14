"use client"

/**
 * /repertorio — «Lo que ya cocináis» for households that signed up before it
 * (D-1037, specs/taste.md), opened from «Contárselo» on the one-time card
 * of /menu. Full screen like /afinar (no tab bar, no Mimo button), with its
 * own «‹ Menú» back (to the menu it came from, on its week: hooks/useBack.ts).
 * When it ends, back to /menu with «Listo: tu próximo menú saldrá de vuestros
 * platos»; «Saltar» goes back without it.
 * `?mas=1` («¿Añadimos más platos de los que cocináis?» on /menu): straight
 * to new cards, never one the household already answered.
 */
import { useEffect, useState } from "react"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { useBack, useLeave } from "@/hooks/useBack"
import { RepertoireIntake } from "@/components/taste/RepertoireIntake"
import { queueMenuNotice } from "@/components/menu/ChangeFailedNotice"

const MENU = { href: "/menu", label: "Menú" }

export default function RepertorioPage() {
  const back = useBack(MENU)
  const leave = useLeave()
  // Read once on the client (avoids a Suspense boundary for useSearchParams).
  const [more, setMore] = useState<boolean | null>(null)
  useEffect(() => {
    setMore(new URLSearchParams(window.location.search).get("mas") === "1")
  }, [])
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
        {more !== null && (
          <RepertoireIntake
            source={more ? "mas" : "menu"}
            onDone={(end) => {
              if (end === "hecho") queueMenuNotice(more ? "Listo: lo tendré en cuenta en el próximo menú" : "Listo: tu próximo menú saldrá de vuestros platos")
              leave("/menu")
            }}
          />
        )}
      </div>
    </div>
  )
}
