"use client"

/**
 * «Revisarla» (17-dic): on a recipe of the catalogue, for the revisora, the
 * way to answer it from her review (/mesa?receta=<id>): quitarla, mandarla a
 * la cocina o arreglarla. Not inside her review's own preview frame.
 */
import { useEffect, useState } from "react"
import Link from "next/link"
import { ClipboardCheck } from "lucide-react"

export function MesaRevisarLink({ recipeId }: { recipeId: string }) {
  const [embedded, setEmbedded] = useState(true)
  useEffect(() => setEmbedded(window.self !== window.top), [])
  if (embedded) return null
  return (
    <Link
      href={`/mesa?receta=${recipeId}`}
      data-testid="mesa-revisarla"
      className="inline-flex min-h-[48px] w-fit items-center gap-2 rounded-full border-2 border-ink bg-paper px-5 text-[17px] font-semibold text-ink"
    >
      <ClipboardCheck size={20} aria-hidden="true" />
      Revisarla
    </Link>
  )
}
