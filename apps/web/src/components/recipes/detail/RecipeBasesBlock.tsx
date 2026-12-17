"use client"

import { useState } from "react"
import Link from "next/link"
import { formatBaseAmount, recipePath, type RecipeBaseInfo, type RecipeBaseUse } from "@ona/shared"
import { useSetBaseChoice } from "@/hooks/useRecipes"

/**
 * PRO-1341 (D-1033) «hazla o cómprala»: each base the dish uses, as a line of
 * its ingredients — «Salsa de tomate · 400 g», the two buttons («La hago ·
 * +10 min» / «La compro») and, when it can be bought, what to look for on the
 * label («Si la compras: …», never a brand). The choice is the household's,
 * one per base, for all its dishes (`PUT /recipes/:baseId/base-choice`); the
 * shopping list follows it. A «solo casera» base (the sofrito) has no
 * buttons. Signed out: the line and how it starts, no buttons.
 */
export function RecipeBasesBlock({ bases, signedIn }: { bases?: RecipeBaseUse[]; signedIn: boolean }) {
  const setChoice = useSetBaseChoice()
  const [said, setSaid] = useState<string | null>(null)
  if (!bases?.length) return null

  const choose = (b: RecipeBaseUse, choice: "make" | "buy") => {
    if ((b.choice ?? "make") === choice && b.chosen) return
    setChoice.mutate(
      { baseId: b.id, choice },
      {
        onSuccess: () => setSaid(`Apuntado: ${b.name.toLowerCase()}, ${choice === "buy" ? "comprada" : "hecha en casa"}. Cambia en todos tus platos y en la lista.`),
        onError: () => setSaid("No se ha podido guardar. Prueba otra vez."),
      },
    )
  }

  return (
    <section data-testid="recipe-bases" aria-label="Bases del plato" className="mt-5 border-t border-[#E8E0D2] pt-4">
      <div className="text-eyebrow mb-2 text-[#7A7066]">{bases.length === 1 ? "Su base" : "Sus bases"}</div>
      <ul className="space-y-4">
        {bases.map((b) => {
          const choice = b.choice ?? "make"
          return (
            <li key={b.id} data-testid="recipe-base" className="text-[15px] leading-snug text-[#1A1612]">
              <div>
                <Link href={recipePath(b)} className="font-medium underline decoration-[#C65D38] underline-offset-2 hover:text-[#C65D38]">
                  {b.name}
                </Link>
                {b.amount != null && b.amount > 0 && <span className="text-[#4A4239]"> · {formatBaseAmount(b.amount, b.unit ?? "g")}</span>}
              </div>
              {b.canBuy && signedIn ? (
                <div role="group" aria-label={`${b.name}: la hago o la compro`} className="mt-2 flex flex-wrap gap-2">
                  <ChoiceButton pressed={choice === "make"} disabled={setChoice.isPending} onClick={() => choose(b, "make")}>
                    La hago{b.makeMinutes ? ` · +${b.makeMinutes} min` : ""}
                  </ChoiceButton>
                  <ChoiceButton pressed={choice === "buy"} disabled={setChoice.isPending} onClick={() => choose(b, "buy")}>
                    La compro
                  </ChoiceButton>
                </div>
              ) : b.canBuy ? (
                <p className="mt-1 text-[14px] text-[#4A4239]">
                  {choice === "buy" ? "Se compra hecha" : `Se hace en casa${b.makeMinutes ? ` · ${b.makeMinutes} min` : ""}`}, o al revés: tú eliges.
                </p>
              ) : (
                <p className="mt-1 text-[14px] text-[#4A4239]">
                  {b.homeMadeOnly ? "Se hace siempre en casa" : "Se hace en casa"}
                  {b.makeMinutes ? ` · ${b.makeMinutes} min` : ""}
                </p>
              )}
              {b.canBuy && b.bought && (
                <p data-testid="recipe-base-bought" className="mt-1.5 text-[13px] italic leading-snug text-[#6E655B]">
                  Si la compras: {b.bought.name.toLowerCase()}
                  {b.bought.label ? `. Mira la etiqueta: ${b.bought.label}` : ""}
                </p>
              )}
            </li>
          )
        })}
      </ul>
      <p aria-live="polite" data-testid="recipe-base-said" className="mt-3 text-[13px] text-[#2D6A4F] empty:hidden">
        {said ?? ""}
      </p>
    </section>
  )
}

function ChoiceButton({ pressed, disabled, onClick, children }: { pressed: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 rounded-full border px-4 text-[14px] transition-colors disabled:opacity-60 ${
        pressed ? "border-[#1A1612] bg-[#1A1612] text-[#FAF6EE]" : "border-[#D9CFBF] bg-transparent text-[#1A1612] hover:border-[#1A1612]"
      }`}
    >
      {children}
    </button>
  )
}

/**
 * PRO-1341: the ficha of a base — «Base · la usan N platos» and their list,
 * what a batch makes («1,3 kg, unas 13 raciones de 100 g»), «Haz el doble y
 * congela» when it freezes, and «Si no la haces» (the product and what to
 * look for on the label) or «Se hace siempre en casa».
 */
export function BaseInfoBlock({ info, freezable }: { info?: RecipeBaseInfo; freezable?: boolean | null }) {
  if (!info) return null
  const n = info.usedBy.length
  const portions = Math.round(info.batchServings)
  return (
    <section data-testid="recipe-base-info" aria-label="Sobre esta base" className="mt-2 space-y-2 text-[15px] leading-snug text-[#4A4239]">
      <p className="font-medium text-[#1A1612]">
        Base{n > 0 ? ` · la usa${n === 1 ? "" : "n"} ${n} plato${n === 1 ? "" : "s"}` : ""}
      </p>
      {n > 0 && (
        <ul data-testid="recipe-base-used-by" className="flex flex-wrap gap-x-3 gap-y-1">
          {info.usedBy.map((d) => (
            <li key={d.id}>
              <Link href={recipePath(d)} className="underline decoration-[#C65D38] underline-offset-2 hover:text-[#C65D38]">
                {d.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {info.batchAmount > 0 && (
        <p data-testid="recipe-base-batch">
          Una tanda: {formatBaseAmount(info.batchAmount, info.unit)}, unas {portions} {portions === 1 ? "ración" : "raciones"} de 100 {info.unit}.
          {freezable ? " Haz el doble y congela en tarros de 400 " + info.unit + "." : ""}
        </p>
      )}
      {info.homeMadeOnly ? (
        <p>Se hace siempre en casa: no hay una hecha que la sustituya.</p>
      ) : info.bought ? (
        <p data-testid="recipe-base-if-not">
          <span className="font-medium text-[#1A1612]">Si no la haces:</span> {info.bought.name.toLowerCase()}
          {info.bought.label ? `. Mira la etiqueta: ${info.bought.label}` : "."}
        </p>
      ) : null}
    </section>
  )
}
