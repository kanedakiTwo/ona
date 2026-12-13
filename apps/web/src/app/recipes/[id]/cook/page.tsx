"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { useLeave } from "@/hooks/useBack"
import { useRecipe } from "@/hooks/useRecipes"
import { useRecipeNotes } from "@/hooks/useRecipeNotes"
import { applyIngredientOverrides } from "@/lib/ingredientOverrides"
import { useAuth } from "@/lib/auth"
import { api } from "@/lib/api"
import { householdToDinersOrNull } from "@/lib/recipeView"
import { menuContextFromSearch } from "@/lib/cookHref"
import { CookingShell } from "@/components/cooking/CookingShell"

/**
 * Cooking-mode route entry point.
 *
 * URL: `/recipes/[id]/cook?servings=N`, plus `&menu=&day=&meal=` when it
 * cooks a menu meal (lib/cookHref.ts): «Terminar» then marks it eaten.
 *
 * The route is rendered as a fullscreen overlay by `<CookingShell>`
 * (`fixed inset-0 z-[100]`), which sits on top of the global bottom
 * navigation. We chose this over a per-segment `layout.tsx` because
 * `Navbar` is mounted from the root `app/layout.tsx`; nested layouts
 * can't suppress siblings of the root layout. Cooking shell's z-index
 * is the cheapest, most local fix.
 */
export default function CookPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const leave = useLeave()
  const { user } = useAuth()

  // We avoid `useSearchParams` (which forces a Suspense boundary at
  // build time and broke a sibling route in 5c1af4c). Reading from
  // `window.location.search` is safe because this page is inside a
  // dynamic `[id]` segment and is rendered as `"use client"`.
  const urlServings = useMemo(() => {
    if (typeof window === "undefined") return null
    const raw = new URLSearchParams(window.location.search).get("servings")
    if (!raw) return null
    const n = parseInt(raw, 10)
    return Number.isFinite(n) && n > 0 ? n : null
  }, [])

  const menuContext = useMemo(
    () => (typeof window === "undefined" ? null : menuContextFromSearch(window.location.search)),
    [],
  )

  const [servings, setServings] = useState<number | null>(urlServings)
  const seededRef = useRef(urlServings != null)

  const { data: recipe, isLoading, error } = useRecipe(
    params.id,
    servings ?? undefined,
  )

  // PRO-1402: cook what the household left in «Editar ingredientes» — a
  // removed ingredient is not on the checklist nor in the steps.
  const { data: notes } = useRecipeNotes(user ? params.id : undefined)
  const cooked = useMemo(
    () =>
      recipe && notes?.ingredientOverrides?.length
        ? { ...recipe, ingredients: applyIngredientOverrides(recipe.ingredients ?? [], notes.ingredientOverrides) }
        : recipe,
    [recipe, notes?.ingredientOverrides],
  )

  // Seed the scaler once we know the recipe and the user (only if the
  // URL didn't already pin a value). Preference order matches the spec:
  //   URL ?servings → user.householdSize → recipe.servings → 2.
  useEffect(() => {
    if (seededRef.current) return
    if (!recipe) return
    const fromHousehold = householdToDinersOrNull({
      adults: user?.adults,
      kidsCount: user?.kidsCount,
      householdSize: user?.householdSize,
    })
    const initial = fromHousehold ?? recipe.servings ?? 2
    setServings(initial)
    seededRef.current = true
  }, [recipe, user?.adults, user?.kidsCount, user?.householdSize])

  // «Ha cocinado» counts opening cook mode on the web too (PRO-188): one
  // light ping per open, no body. Analytics never breaks cooking.
  const pingedRef = useRef(false)
  useEffect(() => {
    if (pingedRef.current || !user) return
    pingedRef.current = true
    api.post("/usage/cook-mode-started").catch(() => {})
  }, [user])

  // Keep the URL in sync with the live scaler value so refresh / share
  // preserves the chosen portion size.
  useEffect(() => {
    if (servings == null) return
    if (typeof window === "undefined") return
    const next = new URLSearchParams(window.location.search)
    if (next.get("servings") === String(servings)) return
    next.set("servings", String(servings))
    router.replace(`/recipes/${params.id}/cook?${next.toString()}`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servings, params.id])

  if (error) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-paper px-6 text-center">
        <div className="max-w-sm">
          <p className="font-serif-text text-2xl font-[650] leading-tight text-ink">
            No hemos podido cargar la receta.
          </p>
          <button
            onClick={() => leave(`/recipes/${params.id}`)}
            className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-6 text-[15px] font-semibold text-paper active:scale-95"
          >
            Volver
          </button>
        </div>
      </div>
    )
  }

  if (isLoading || !recipe || servings == null) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-paper">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-ink" />
      </div>
    )
  }

  return (
    <CookingShell
      recipe={cooked ?? recipe}
      servings={servings}
      onServingsChange={setServings}
      menuContext={menuContext}
    />
  )
}
