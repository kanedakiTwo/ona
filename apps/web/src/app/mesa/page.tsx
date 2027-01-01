"use client"

/**
 * /mesa — La mesa de la Yaya (D-1045, specs/mesa-yaya.md): the «revisora»
 * (or an admin) says yes or no to the catalogue drafts from her iPad. Full
 * screen (no tab bar, no sidebar, no Mimo). Anyone else goes to /menu.
 */
import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth"
import { MesaProbar } from "@/components/mesa/MesaProbar"

export default function MesaPage() {
  const { user, isLoading } = useAuth()
  const router = useRouter()
  const allowed = user?.role === "reviewer" || user?.role === "admin"

  useEffect(() => {
    if (!isLoading && user && !allowed) router.replace("/menu")
  }, [isLoading, user, allowed, router])

  if (!allowed) return <div className="min-h-[100dvh] bg-cream" />
  return <MesaProbar />
}
