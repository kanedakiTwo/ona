/**
 * «Lo cocináis»: the recipe is in the household's repertoire («A menudo» /
 * «A veces» of «Lo que ya cocináis», or «Lo cocinamos en casa» on the
 * recipe). A small quiet mark for the catalogue cards, the recipe and the
 * menu's dishes; the API sends `repertoire` only to a signed-in reader.
 */
import { House } from "lucide-react"

const FREQUENCY = { often: "a menudo", sometimes: "a veces", weekend: "en fin de semana" } as const

export function RepertoireMark({
  repertoire,
  className = "",
}: {
  repertoire: keyof typeof FREQUENCY | null | undefined
  className?: string
}) {
  if (!repertoire) return null
  return (
    <span
      data-testid="repertoire-mark"
      title={`Lo cocináis ${FREQUENCY[repertoire]}`}
      className={`inline-flex w-fit items-center gap-1 text-[12px] font-medium leading-none text-forest ${className}`}
    >
      <House size={12} strokeWidth={2} aria-hidden="true" />
      Lo cocináis
    </span>
  )
}
