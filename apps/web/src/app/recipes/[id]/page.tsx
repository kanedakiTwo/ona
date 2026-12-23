"use client"

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { useParams, useRouter } from "next/navigation"
import { motion } from "motion/react"
import {
  useCopyRecipe,
  useRecipe,
  useRegenerateRecipeImage,
} from "@/hooks/useRecipes"
import { useUser } from "@/hooks/useUser"
import { useIsDesktop } from "@/hooks/useMediaQuery"
import { useAuth } from "@/lib/auth"
import { FavoriteButton } from "@/components/recipes/FavoriteButton"
import { ShoppingIssues } from "@/components/recipes/ShoppingIssues"
import { ReviewNotes } from "@/components/recipes/ReviewNotes"
import { DietNotices } from "@/components/recipes/DietNotices"
import { StorageSeals, hasStorageSeals } from "@/components/recipes/StorageSeals"
import { CookedBadge } from "@/components/recipes/CookedBadge"
import { RepertoireMark } from "@/components/recipes/RepertoireMark"
import { RepertoireControl } from "@/components/recipes/RepertoireControl"
import { RecipeNotesSection } from "@/components/recipes/RecipeNotesSection"
import { AddToCookbookButton } from "@/components/recipes/AddToCookbookButton"
import { RecipePhotoGallery } from "@/components/recipes/RecipePhotoGallery"
import { ServingsScaler } from "@/components/recipes/ServingsScaler"
import { IngredientsSection } from "@/components/recipes/detail/IngredientsSection"
import { BaseInfoBlock, RecipeBasesBlock } from "@/components/recipes/detail/RecipeBasesBlock"
import { useRecipeNotes, useSaveRecipeNotes } from "@/hooks/useRecipeNotes"
import type { IngredientOverride, Recipe } from "@ona/shared"
import { applyIngredientOverrides } from "@/lib/ingredientOverrides"
import { StepsSection } from "@/components/recipes/detail/StepsSection"
import { NutritionCard, NutritionUnavailable } from "@/components/recipes/detail/NutritionCard"
import {
  RecipeTabs,
  recipePanelId,
  recipeTabId,
  type RecipeTab,
} from "@/components/recipes/detail/RecipeTabs"
import { RecipeActionBar } from "@/components/recipes/detail/RecipeActionBar"
import { AddToMenuSheet } from "@/components/recipes/detail/AddToMenuSheet"
import { RecipeHeroPhoto } from "@/components/recipes/detail/RecipeHeroPhoto"
import { haptic } from "@/lib/pwa/haptics"
import { share } from "@/lib/pwa/share"
import { trackUsage } from "@/lib/usageEvents"
import {
  BookmarkPlus,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  Clock,
  ExternalLink,
  Pencil,
  Play,
  Share2,
  Sparkles,
  Wrench,
  Youtube,
} from "lucide-react"
import Link from "next/link"
import {
  allergenLabel,
  householdToDinersOrNull,
  publicTagsOf,
  recipeEyebrow,
} from "@/lib/recipeView"
import { DIFFICULTY_LABELS, SEASON_LABELS } from "@/lib/labels"
import { BRAND_NAME, advancePrepLabel, normalizeReferralCode, recipeSharePayload, withSideTimes, workTimeLabel } from "@ona/shared"
import { RecipeSidesBlock } from "@/components/recipes/detail/RecipeSidesBlock"
import { ApiError } from "@/lib/api"
import { loginHrefFor } from "@/lib/routeAccess"
import { recipeBackTarget } from "@/lib/menuReturn"
import { useBack } from "@/hooks/useBack"
import { RecipeWaitlistCta } from "@/components/recipes/RecipeWaitlistCta"
import { createdStripText } from "@/lib/recipeQuickSummary"
import { useReferralLink } from "@/components/referrals/InviteHouseholdButton"
import { rememberSignupAttribution } from "@/lib/signupAttribution"
import { MesaRevisarLink } from "@/components/mesa/MesaRevisarLink"

/**
 * Recipe detail — "D · Luz y foto" (2026-10-08).
 *
 * Mobile (< lg): 390 px hero photo, cream sheet with eyebrow + title, a
 * tablist (Ingredientes · Pasos · Notas) and a sticky bottom
 * action bar with "Empezar a cocinar" (the bottom tab bar hides on this
 * route). Desktop (lg+): two columns — sticky rounded photo on the left,
 * long-scroll column on the right with every section in order.
 *
 * Both layouts render the same section blocks; only the chrome differs.
 *
 * Reenfoque (2026-12-11), the first screen with less: nutrition is a folded
 * «Nutrición por ración» line at the end of Ingredientes (no tab, no kcal in
 * the header); «¿Lo cocináis en casa?» (the repertoire, still collected) is
 * a folded line at the end of the ficha; one time format, with «min».
 * The allergens stay in sight under the ingredients.
 *
 * The one recipe page (specs/recipes.md): catalogue recipes open here without
 * an account too — RootShell gives signed-out visitors the public chrome, the
 * personal bits are behind `user &&`, and a waitlist block closes the page.
 * `/recipes-ona/<id>` redirects here (next.config.ts); the catalogue it goes
 * back to is `/recipes`, public too.
 */

type TabKey = "ingredientes" | "pasos" | "notas"
const TAB_KEYS: TabKey[] = ["ingredientes", "pasos", "notas"]
const TAB_ID_PREFIX = "receta"

export default function RecipeDetailPage() {
  const params = useParams<{ id: string }>()
  const { user, isLoading: authLoading } = useAuth()
  const isDesktop = useIsDesktop()
  // «Volver» goes back to the page the recipe was opened from (menu on its
  // week and day, catalogue with its filters, a cookbook, Mimo's page…:
  // hooks/useBack.ts). Opened directly (a shared link, a reload), to the menu
  // when the link came from it (`?desde=menu`, Miguel 2026-11-05) or the
  // catalogue; `?desde=` is read after mount, like `?servings=`.
  const [parent, setParent] = useState(() => recipeBackTarget(""))
  useEffect(() => setParent(recipeBackTarget(window.location.search)), [])
  const back = useBack({ href: parent.href, label: parent.label })
  // `?creada=1`: just created in /recipes/new — «Lista. He puesto…» (PRO-1114).
  const [justCreated, setJustCreated] = useState(false)
  useEffect(() => setJustCreated(new URLSearchParams(window.location.search).get("creada") === "1"), [])
  // Signed out this page wears the public chrome (RootShell): a fixed
  // PublicNavbar on top, so the photo, sticky tabs and sticky hero start
  // below it, and a waitlist block closes the page (specs/recipes.md).
  const publicChrome = !authLoading && !user
  // PRO-1016 (D-132): a share carries the household's invitation. Signed in,
  // our own code goes into the shared link; signed out, a link that came with
  // `?invita=<code>` is remembered for the sign-up and shown at the foot.
  const referral = useReferralLink(!!user)
  const [invitedBy, setInvitedBy] = useState<string | null>(null)
  useEffect(() => {
    const code = normalizeReferralCode(new URLSearchParams(window.location.search).get("invita"))
    // A household's share or a campaign (`?ref=pinterest`, `utm_*`: D-1067) is
    // remembered for the sign-up; a plain visit keeps what was saved.
    rememberSignupAttribution()
    setInvitedBy(code)
  }, [])

  const [servings, setServings] = useState<number | null>(null)
  // Once we know the recipe's authored servings, the scaler "seeds" itself.
  const seededRef = useRef(false)

  const { data: recipe, isLoading, error } = useRecipe(
    params.id,
    servings ?? undefined,
  )

  // Seed the scaler once the recipe loads. Prefer the user's household
  // size (clamped to the [1, recipe.servings × 6] range the API accepts);
  // fall back to the recipe's authored servings.
  useEffect(() => {
    if (seededRef.current) return
    if (!recipe) return
    const userDiners = householdToDinersOrNull({
      adults: user?.adults,
      kidsCount: user?.kidsCount,
      householdSize: user?.householdSize,
    })
    // `?servings=N` (from the menu, PRO-75): open at the batch the menu cooks,
    // táper included, and don't let "al menos N" bump it.
    const fromUrl = Number(new URLSearchParams(window.location.search).get("servings"))
    const maxServings = Math.max(1, (recipe.servings ?? 2) * 6)
    if (Number.isInteger(fromUrl) && fromUrl >= 1) {
      setServings(Math.min(fromUrl, maxServings))
      scalerTouchedRef.current = true
      seededRef.current = true
      return
    }
    const initial = userDiners ?? recipe.servings ?? 2
    setServings(initial)
    seededRef.current = true
  }, [recipe, user?.householdSize])

  // Per-household ingredient overrides (struck-through / highlighted in the
  // section). The hook short-circuits when unauthed.
  // By the recipe's own id: the address may be the one with its name.
  const { data: notes } = useRecipeNotes(user ? recipe?.id : undefined)
  const saveNotes = useSaveRecipeNotes(recipe?.id)
  // "Siempre la cocino para al menos N": start the scaler there (until the
  // user moves it), since that's what they'll actually cook.
  const scalerTouchedRef = useRef(false)
  useEffect(() => {
    const min = notes?.minServings
    if (!min || scalerTouchedRef.current || servings == null) return
    if (servings < min) setServings(Math.min(min, 12))
  }, [notes?.minServings, servings])
  const overrides: IngredientOverride[] = notes?.ingredientOverrides ?? []

  // ─── Tabs (mobile). The active tab mirrors the URL hash (#pasos, #notas…)
  // so a reload or a shared link reopens the same section. ───
  const [tab, setTab] = useState<TabKey>("ingredientes")
  const [addToMenuOpen, setAddToMenuOpen] = useState(false)
  // The hero URL that failed to load (deleted file, dead third-party link):
  // the photo slot then shows the placeholder instead of a broken image.
  const [heroFailedSrc, setHeroFailedSrc] = useState<string | null>(null)
  const tabsAnchorRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const fromHash = window.location.hash.slice(1) as TabKey
    if (TAB_KEYS.includes(fromHash)) setTab(fromHash)
  }, [])
  const selectTab = (key: TabKey) => {
    setTab(key)
    const url = `${window.location.pathname}${window.location.search}${key === "ingredientes" ? "" : `#${key}`}`
    window.history.replaceState(window.history.state, "", url)
    // If the (sticky) tablist is stuck at the top, jump back to where the
    // panels start so the new tab is read from its beginning.
    const anchor = tabsAnchorRef.current
    if (anchor) {
      const top = anchor.getBoundingClientRect().top
      if (top < 0) window.scrollTo({ top: window.scrollY + top })
    }
  }

  // ─── Derived state (must be declared before any early return so hook order is stable) ───
  const tags = useMemo(() => (recipe ? publicTagsOf(recipe) : []), [recipe])
  // PRO-1342: the side's minutes add to the dish's time (unless taken off).
  const timed = useMemo(() => (recipe ? withSideTimes(recipe, recipe.sides) : undefined), [recipe])
  // The same words as the header («Preparación 10 min · Cocción 20 min»), not a second format.
  const timeLine = useMemo(() => (timed ? workTimeLabel(timed) : ""), [timed])

  if (isLoading || !recipe) {
    if (error) {
      // Signed out, a 404 is usually someone else's private recipe (the API
      // answers 404, not 403, so it never confirms it exists).
      if (publicChrome && error instanceof ApiError && error.status === 404) {
        return <PrivateRecipeNotice />
      }
      // Signed in, a 404 is a recipe that was deleted or a broken link
      // (PRO-181: a malformed id is a 404 too, not a server error).
      if (error instanceof ApiError && error.status === 404) {
        return <RecipeGoneNotice />
      }
      return (
        <div className={`min-h-screen bg-[#FAF6EE] px-5 text-center ${publicChrome ? "pt-32" : "pt-12"}`}>
          <p className="font-display text-2xl text-[#1A1612]">Receta no encontrada.</p>
          <button
            onClick={back.goBack}
            className="mt-4 text-sm text-[#2D6A4F] underline"
          >
            Volver
          </button>
        </div>
      )
    }
    return (
      <div className={`min-h-screen bg-[#FAF6EE] lg:mx-auto lg:grid lg:max-w-[calc(var(--page-max)+100px)] lg:grid-cols-2 lg:gap-10 lg:px-8 lg:pr-12 ${publicChrome ? "pt-20 lg:pt-[104px]" : "lg:pt-7"}`}>
        <div className="h-[390px] w-full animate-pulse bg-[#EFE8D8] lg:h-[calc(100dvh-56px)] lg:rounded-[24px]" />
        <div className="space-y-4 px-5 pt-6 lg:px-0 lg:pt-2">
          <div className="h-3 w-1/3 animate-pulse rounded bg-[#EFE8D8]" />
          <div className="h-8 w-3/4 animate-pulse rounded bg-[#EFE8D8] lg:h-12" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-[#EFE8D8]" />
        </div>
      </div>
    )
  }

  // Append `?v=<updatedAt>` ONLY for images we serve ourselves (the Railway
  // volume under `IMAGE_PUBLIC_URL_BASE`). Adding a query to third-party
  // hosts like `i.ytimg.com` makes them serve a generic placeholder instead
  // of the real frame — that was the "import desde YouTube no muestra foto"
  // bug. Same-URL-new-bytes only matters for our own regenerated heroes
  // anyway; external URLs are immutable so the cache is fine as-is.
  const isOwnImage = recipe.imageUrl?.includes("ona-api") ?? false
  const cacheBust = recipe.imageUrl
    ? isOwnImage
      ? `${recipe.imageUrl}${recipe.imageUrl.includes("?") ? "&" : "?"}v=${new Date(recipe.updatedAt).getTime()}`
      : recipe.imageUrl
    : null
  // No photo → the slot shows a neutral placeholder (RecipeHeroPhoto), never a
  // stock photo of another dish: it read as this recipe's photo.
  const heroSrc = cacheBust && cacheBust !== heroFailedSrc ? cacheBust : null
  const onHeroError = () => setHeroFailedSrc(cacheBust)

  // The live scaler value when seeded, falling back to the recipe's own value.
  const displayServings = servings ?? recipe.servings
  const cookHref = `/recipes/${recipe.id}/cook?servings=${displayServings}`
  const onServingsChange = (n: number) => {
    scalerTouchedRef.current = true
    setServings(n)
  }

  const handleShare = async () => {
    haptic.light()
    // "Pásalo": catalogue recipes share this very page's link (it opens
    // without an account, with the waitlist block); private ones go as text
    // + a link to Mimoia. Either way with this household's invitation.
    const shared = await share(
      recipeSharePayload(recipe, typeof window !== "undefined" ? window.location.origin : "", referral.data?.code),
    )
    if (shared.success) trackUsage("content_shared", { what: "receta" })
  }

  const stepCount = recipe.steps?.length ?? 0
  const tabs: RecipeTab<TabKey>[] = [
    { key: "ingredientes", label: "Ingredientes" },
    { key: "pasos", label: stepCount > 0 ? `Pasos · ${stepCount}` : "Pasos" },
    { key: "notas", label: "Notas" },
  ]
  const activeTab: TabKey = tab

  // ─── Section blocks (shared by the mobile panels and the desktop column) ───

  // PRO-32: servings the importer had to guess (the source didn't say) carry
  // a discreet "Estimado" tag next to the stepper.
  const servingsEstimated = recipe.servingsConfidence === "estimated"
  const servingsStepper = (
    <span className="flex items-center gap-2">
      {servingsEstimated && (
        <span
          data-testid="servings-estimated"
          title="La receta original no decía para cuántas personas; lo hemos calculado."
          className="rounded-full bg-[#F2EDE0] px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[#7A7066]"
        >
          Estimado
        </span>
      )}
      <ServingsScaler
        variant="pill"
        value={displayServings}
        onChange={onServingsChange}
        min={1}
        max={12}
      />
    </span>
  )

  const ingredientsList =
    recipe.ingredients?.length > 0 ? (
      <>
        {/* PRO-196: «Elige embutido sin gluten» for a coeliac household. */}
        <DietNotices notices={recipe.dietNotices} />
        <IngredientsSection
          variant="plain"
          columns={isDesktop ? 2 : 1}
          ingredients={recipe.ingredients as any}
          targetServings={displayServings}
          overrides={overrides}
          onOverridesChange={
            user
              ? (next) => saveNotes.mutate({ ingredientOverrides: next })
              : undefined
          }
          saving={saveNotes.isPending}
        />
        {/* PRO-1342: «Acompáñalo con…», with «Sin acompañamiento». */}
        {recipe.sides && recipe.sides.length > 0 && (
          <RecipeSidesBlock recipeId={recipe.id} sides={recipe.sides} canChoose={!!user} />
        )}
        {/* PRO-373 / PRO-1341: the bases it uses — «la hago» o «la compro». */}
        <RecipeBasesBlock bases={recipe.bases} signedIn={!!user} />
        {/* "Para hacer la compra" — only sent to the author / admins. */}
        <ShoppingIssues issues={recipe.shoppingIssues} editHref={`/recipes/${recipe.id}/edit`} />
        {/* PRO-1116: «Revisa» — what the reviewer found and didn't stop the save. */}
        <ReviewNotes notes={recipe.reviewNotes} editHref={`/recipes/${recipe.id}/edit`} />
      </>
    ) : (
      <EmptyLine>Esta receta aún no tiene ingredientes.</EmptyLine>
    )

  const stepsBlock = (
    <>
      {timeLine && (
        <p className={`${recipe.advancePrep?.length ? "mb-1.5" : "mb-5"} flex items-center gap-1.5 text-[13px] text-[#4A4239]`}>
          <Clock size={14} className="text-[#7A7066]" aria-hidden />
          {timeLine}
        </p>
      )}
      {/* PRO-402: what goes the day before (a soak, a marinade) is not in the time above. */}
      {recipe.advancePrep && recipe.advancePrep.length > 0 && (
        <ul className="mb-5 flex flex-col gap-0.5 text-[13px] text-[#4A4239]" data-testid="recipe-advance-prep">
          {recipe.advancePrep.map((p) => (
            <li key={`${p.hoursBefore}-${p.text}`}>{advancePrepLabel(p)}</li>
          ))}
        </ul>
      )}
      {stepCount > 0 ? (
        <StepsSection
          variant="plain"
          steps={recipe.steps}
          ingredients={applyIngredientOverrides(recipe.ingredients ?? [], overrides)}
        />
      ) : (
        <EmptyLine>Esta receta aún no tiene pasos.</EmptyLine>
      )}
      {/* D-1028: the slower, better version, after the last step. Only with text. */}
      {recipe.moreTime?.trim() && (
        <section className="mt-8 border-t border-[#DDD6C5] pt-5" data-testid="recipe-more-time" aria-label="Y si tienes más tiempo…">
          <h3 className="font-display mb-2 text-[20px] font-semibold! leading-tight text-[#1A1612]">Y si tienes más tiempo…</h3>
          <div className="space-y-2 text-[15px] leading-relaxed text-[#1A1612]">
            {recipe.moreTime
              .split(/\n{2,}/)
              .map((p) => p.trim())
              .filter(Boolean)
              .map((p, i) => (
                <p key={i}>{p}</p>
              ))}
          </div>
        </section>
      )}
    </>
  )

  const extras = (
    <RecipeExtras
      recipe={recipe}
      tags={tags}
      headingAs={isDesktop ? "h2" : "h3"}
    />
  )
  const hasExtras =
    (recipe.equipment?.length ?? 0) > 0 ||
    (recipe.allergens?.length ?? 0) > 0 ||
    (recipe.allergenDoubts?.length ?? 0) > 0 ||
    (recipe.seasons?.length ?? 0) > 0 ||
    tags.length > 0

  // PRO-176: with an ingredient that couldn't be counted the figures are
  // short, so the ficha shows none.
  const nutritionBlock = recipe.nutritionIncomplete ? (
    <NutritionUnavailable />
  ) : recipe.nutritionPerServing ? (
    <NutritionCard nutrition={recipe.nutritionPerServing} />
  ) : null
  // Reenfoque (2026-12-11): folded at the end of Ingredientes, not a tab.
  const nutritionFold = nutritionBlock ? (
    <FoldedLine testId="recipe-nutrition" summary="Nutrición por ración" className="mt-8">
      {nutritionBlock}
    </FoldedLine>
  ) : null

  const canEdit = !!user && (recipe.authorId === user.id || user.role === "admin")
  // Pencil on the photo: the quick way into the editor for whoever may edit
  // (author or admin), same rule as "Editar receta" under Notas.
  const heroEdit = canEdit ? (
    <Link
      href={`/recipes/${recipe.id}/edit`}
      aria-label="Editar receta"
      data-testid="recipe-hero-edit"
      className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FFFEFA] text-[#1A1612] shadow-sm transition-transform active:scale-95"
    >
      <Pencil size={18} />
    </Link>
  ) : null
  const addToMenuSheet = user ? (
    <AddToMenuSheet
      open={addToMenuOpen}
      onClose={() => setAddToMenuOpen(false)}
      userId={user.id}
      recipeId={recipe.id}
      recipeName={recipe.name}
    />
  ) : null
  // «¿Lo cocináis en casa?»: the household's repertoire (catalogue recipes, like the cards),
  // folded at the end of the ficha (reenfoque, 2026-12-11; it was under the title).
  const repertoireControl =
    user && recipe.authorId == null ? (
      <RepertoireControl recipeId={recipe.id} repertoire={recipe.repertoire} className="mt-10" />
    ) : null
  const seals = hasStorageSeals(recipe)
  const notesBlock = (
    <div>
      {/* Quick personal actions: log a cook, file it in a cookbook. */}
      {user && (
        <div className="flex flex-wrap items-center gap-2">
          <CookedBadge recipeId={recipe.id} variant="button" className="min-h-11 px-4" />
          <AddToCookbookButton recipeId={recipe.id} className="min-h-11 px-4" />
        </div>
      )}

      {/* The recipe's own notes / tips / substitutions / storage. Notes are
          persisted as a single text blob with paragraph breaks (`\n\n`);
          legacy `tips` content is merged in beneath so nothing the author
          typed disappears. */}
      {(recipe.notes || recipe.tips || recipe.substitutions || recipe.storage || seals) && (
        <section className={`${user ? "mt-8" : ""} space-y-5`} aria-label="Notas de la receta">
          {(recipe.notes || recipe.tips) && (
            <div>
              <div className="text-eyebrow mb-2 text-[#7A7066]">Notas de la receta</div>
              <div className="space-y-2 text-[15px] leading-relaxed text-[#1A1612]">
                {[recipe.notes, recipe.tips]
                  .filter((v): v is string => !!v)
                  .flatMap((blob) => blob.split(/\n{2,}/))
                  .map((p) => p.trim())
                  .filter((p) => p.length > 0)
                  .map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
              </div>
            </div>
          )}
          {recipe.substitutions && (
            <div>
              <div className="text-eyebrow mb-2 text-[#7A7066]">Sustituciones</div>
              <p className="text-[15px] leading-relaxed text-[#1A1612]">{recipe.substitutions}</p>
            </div>
          )}
          {(recipe.storage || seals) && (
            <div>
              <div className="text-eyebrow mb-2 text-[#7A7066]">Conservación</div>
              <StorageSeals freezable={recipe.freezable} fridgeDays={recipe.fridgeDays} />
              {recipe.storage && (
                <p className={`${seals ? "mt-3 " : ""}text-[15px] leading-relaxed text-[#1A1612]`}>{recipe.storage}</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Tus notas: valoración, raciones mínimas, notas, sustituciones,
          etiquetas propias — household-shared. */}
      {user && <RecipeNotesSection recipeId={recipe.id} />}

      {/* Household photo gallery — distinct from the hero shot. */}
      {user && <RecipePhotoGallery recipeId={recipe.id} canSetMain={canEdit} />}

      {/* Author + admin: edit + regenerate-image affordances. Admins can
          curate the whole catalogue so they see the same controls. */}
      {user && canEdit && (
        // Both pills share the row and its top edge (PRO-86): the regenerate
        // counter floats above its own button, so it never pushes it down.
        <section className="mt-12 flex items-start gap-3" aria-label="Tu receta">
          <Link
            href={`/recipes/${recipe.id}/edit`}
            className={`${OWNER_PILL} flex-1 md:flex-none`}
          >
            <Pencil size={14} />
            Editar receta
          </Link>
          {recipe.authorId === user.id && (
            <RegenerateImageButton recipeId={recipe.id} userId={user.id} />
          )}
          {recipe.authorId !== user.id && user.role === "admin" && (
            <span className="rounded-full bg-[#C65D38]/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[#C65D38]">
              Admin
            </span>
          )}
        </section>
      )}

      {/* Non-author + non-admin: copy into "Mis recetas" to get an editable version. */}
      {user && recipe.authorId !== user.id && user.role !== "admin" && (
        <CopyToMineButton recipeId={recipe.id} />
      )}

      {!user && !(recipe.notes || recipe.tips || recipe.substitutions || recipe.storage || seals) && (
        <EmptyLine>Esta receta no tiene notas.</EmptyLine>
      )}
    </div>
  )

  const header = (
    <>
      <RecipeHeader recipe={timed ?? recipe} tags={tags} isDesktop={isDesktop} />
      {user?.role === "reviewer" && !recipe.authorId && <MesaRevisarLink recipeId={recipe.id} />}
      {justCreated && canEdit && <CreatedStrip recipe={recipe} />}
    </>
  )

  // ─── Desktop (lg+): sticky photo left, long-scroll column right ───
  if (isDesktop) {
    return (
      <div
        // Signed out the columns sit on the public grid (same x as the PublicNavbar logo).
        className={`grid min-h-screen grid-cols-2 items-start gap-10 bg-[#FAF6EE] pb-10 ${
          publicChrome ? "public-container pt-[104px]" : "mx-auto max-w-[calc(var(--page-max)+100px)] pl-8 pr-12 pt-7"
        }`}
      >
        <div
          className={`sticky max-h-[960px] min-h-[480px] overflow-hidden rounded-[24px] bg-[#EFE8D8] ${
            publicChrome ? "top-[104px] h-[calc(100dvh-132px)]" : "top-7 h-[calc(100dvh-56px)]"
          }`}
        >
          <RecipeHeroPhoto src={heroSrc} alt={recipe.name} initialScale={1.04} onError={onHeroError} />
          {heroSrc && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#1A1612]/40 to-transparent" />
          )}
          <Link
            href={back.href}
            data-testid="recipe-back"
            onClick={back.onClick}
            className="absolute left-4 top-4 flex h-11 items-center gap-1 rounded-full bg-[#FFFEFA] pl-2.5 pr-4 text-[14px] font-semibold text-[#1A1612] shadow-sm transition-transform active:scale-95"
          >
            <ChevronLeft size={20} aria-hidden />
            {back.label}
          </Link>
          {heroEdit && <div className="absolute right-4 top-4">{heroEdit}</div>}
          <div
            className={`pointer-events-none absolute bottom-5 left-5 text-[10px] uppercase tracking-[0.25em] ${
              heroSrc ? "text-[#FAF6EE]/85" : "text-ink-muted"
            }`}
          >
            Mimoia · Receta
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.6 }}
          className="flex min-w-0 flex-col gap-[18px] pt-2"
        >
          {header}

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href={cookHref}
              className="flex h-[50px] items-center gap-2 rounded-full bg-[#1A1612] px-6 text-[16px] font-semibold text-[#FAF6EE] transition-colors hover:bg-[#2D6A4F]"
            >
              <Play size={16} fill="currentColor" strokeWidth={0} aria-hidden />
              Empezar a cocinar
            </Link>
            <button
              type="button"
              onClick={handleShare}
              aria-label="Compartir receta"
              className="flex h-[50px] w-[50px] items-center justify-center rounded-full border border-[#DDD6C5] bg-[#FFFEFA] text-[#1A1612] transition-colors hover:border-[#1A1612]"
            >
              <Share2 size={18} />
            </button>
            {user && (
              <FavoriteButton
                recipeId={recipe.id}
                userId={user.id}
                isFavorite={recipe.is_favorite ?? false}
                tone="ink"
                className="relative flex h-[50px] w-[50px] items-center justify-center rounded-full border border-[#DDD6C5] bg-[#FFFEFA] transition-colors hover:border-[#1A1612]"
              />
            )}
            {user && (
              <button
                type="button"
                onClick={() => setAddToMenuOpen(true)}
                className="flex h-[50px] items-center gap-2 rounded-full border border-[#DDD6C5] bg-[#FFFEFA] px-5 text-[15px] font-semibold text-[#1A1612] transition-colors hover:border-[#1A1612]"
              >
                <CalendarPlus size={18} aria-hidden />
                Añadir al menú
              </button>
            )}
          </div>
          {addToMenuSheet}

          <DesktopSection title="Ingredientes" aside={servingsStepper}>
            {ingredientsList}
            {nutritionFold}
          </DesktopSection>

          <DesktopSection title="Preparación">{stepsBlock}</DesktopSection>

          {hasExtras && <section className="border-t border-[#DDD6C5] pt-[18px]">{extras}</section>}

          <DesktopSection title="Notas">{notesBlock}</DesktopSection>

          {repertoireControl}

          {publicChrome && <RecipeWaitlistCta recipeName={recipe.name} inviteCode={invitedBy} className="mt-6" />}
        </motion.div>
      </div>
    )
  }

  // ─── Mobile / tablet (< lg): hero, tabs, sticky action bar ───
  const panel = (key: TabKey, title: string, children: ReactNode) => (
    <div
      role="tabpanel"
      id={recipePanelId(TAB_ID_PREFIX, key)}
      aria-labelledby={recipeTabId(TAB_ID_PREFIX, key)}
      hidden={activeTab !== key}
      tabIndex={0}
      className="pt-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1A1612]/20"
    >
      <h2 className="sr-only">{title}</h2>
      {children}
    </div>
  )

  return (
    // Bottom room for the action bar: <main> already pads 80 px (pb-20, sized
    // for the tab bar this route hides); 24 px more + the home-indicator
    // inset clears the 84 px bar with a little air.
    <div
      className={`min-h-screen bg-[#FAF6EE] pb-[calc(var(--safe-bottom)+24px)] md:mx-auto md:max-w-[640px] ${
        publicChrome ? "pt-20" : ""
      }`}
    >
      {/* Hero photo */}
      <div className="relative h-[390px] overflow-hidden bg-[#EFE8D8]">
        <RecipeHeroPhoto src={heroSrc} alt={recipe.name} initialScale={1.05} onError={onHeroError} />
        {heroSrc && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#1A1612]/45 to-transparent" />
        )}

        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-4">
          <BackButton href={back.href} onClick={back.onClick} />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              aria-label="Compartir receta"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FFFEFA] text-[#1A1612] shadow-sm transition-transform active:scale-95"
            >
              <Share2 size={18} />
            </button>
            {user && (
              <FavoriteButton
                recipeId={recipe.id}
                userId={user.id}
                isFavorite={recipe.is_favorite ?? false}
                tone="ink"
                className="relative flex h-11 w-11 items-center justify-center rounded-full bg-[#FFFEFA] shadow-sm transition-transform active:scale-95"
              />
            )}
          </div>
        </div>

        {heroEdit && <div className="absolute bottom-[40px] right-4">{heroEdit}</div>}

        <div
          className={`pointer-events-none absolute bottom-[44px] left-5 text-[10px] uppercase tracking-[0.25em] ${
            heroSrc ? "text-[#FAF6EE]/85" : "text-ink-muted"
          }`}
        >
          Mimoia · Receta
        </div>
      </div>

      {/* Cream sheet */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2, duration: 0.6 }}
        className="relative -mt-7 rounded-t-[24px] bg-[#FAF6EE] px-5 pt-5"
      >
        {header}

        <div ref={tabsAnchorRef} aria-hidden className="h-0" />
        <RecipeTabs
          tabs={tabs}
          active={activeTab}
          onChange={selectTab}
          idPrefix={TAB_ID_PREFIX}
          className={`sticky z-20 -mx-5 mt-3 bg-[#FAF6EE] px-5 ${publicChrome ? "top-20" : "top-[var(--safe-top)]"}`}
        />

        {panel(
          "ingredientes",
          "Ingredientes",
          <>
            <div className="mb-1 flex items-center justify-between gap-3">
              <span className="text-[14px] text-[#4A4239]">Para</span>
              {servingsStepper}
            </div>
            {ingredientsList}
            {hasExtras && <div className="mt-8">{extras}</div>}
            {nutritionFold}
          </>,
        )}
        {panel("pasos", "Preparación", stepsBlock)}
        {panel("notas", "Notas", notesBlock)}

        {repertoireControl}

        {publicChrome && <RecipeWaitlistCta recipeName={recipe.name} inviteCode={invitedBy} className="mt-12" />}
      </motion.div>

      <RecipeActionBar
        cookHref={cookHref}
        onAddToMenu={user ? () => setAddToMenuOpen(true) : undefined}
        withSidebar={!publicChrome}
      />
      {addToMenuSheet}
    </div>
  )
}

/* ─────────────────────────────────────────────
   Header: eyebrow · title · meta / source / cook history
   ───────────────────────────────────────────── */
function RecipeHeader({
  recipe,
  tags,
  isDesktop,
}: {
  recipe: Recipe
  tags: string[]
  isDesktop: boolean
}) {
  const eyebrow = recipeEyebrow(
    { ...recipe, tags },
    { withTimeAndDifficulty: !isDesktop },
  )
  // «Preparación 25 min · Cocción 40 min» (2026-12-03; D-1028 put the cook's time first).
  const total = workTimeLabel(recipe)
  const difficulty = recipe.difficulty ? DIFFICULTY_LABELS[recipe.difficulty] : ""
  // No kcal here (reenfoque, 2026-12-11): the figures are in «Nutrición por ración».
  const metaParts = [total, difficulty].filter(Boolean)

  return (
    <div className={`flex flex-col ${isDesktop ? "gap-1.5" : "gap-1"}`}>
      {eyebrow && (
        <div
          className={`${isDesktop ? "text-[12px]" : "text-[11px]"} font-semibold uppercase tracking-[0.16em] text-[#6E655B]`}
          data-testid="recipe-eyebrow"
        >
          {eyebrow}
        </div>
      )}
      <h1
        className={`font-display font-semibold! text-[#1A1612] ${
          isDesktop ? "text-[48px] leading-[1.02]" : "text-[30px] leading-[1.1]"
        }`}
      >
        {recipe.name}
      </h1>
      {recipe.sourceCredit && (
        <p
          className={`font-italic text-ink-muted ${isDesktop ? "text-[21px]" : "text-[18px]"} leading-[1.25]`}
          data-testid="recipe-credit"
        >
          {/* PRO-1075: with the original's link, the credit is the link. */}
          {recipe.sourceUrl ? (
            <a
              href={recipe.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-2 hover:underline active:underline"
            >
              {recipe.sourceCredit}
            </a>
          ) : (
            recipe.sourceCredit
          )}
        </p>
      )}
      {/* PRO-1341: a base's ficha — the dishes that use it, a batch, «Si no la haces». */}
      <BaseInfoBlock info={recipe.baseInfo} freezable={recipe.freezable} />
      {isDesktop && metaParts.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-[18px] gap-y-1 text-[15px] text-[#4A4239]">
          {metaParts.map((p) => (
            <span key={p}>{p}</span>
          ))}
        </div>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 empty:hidden">
        {recipe.yieldText && (
          <span className="font-italic text-[14px] italic text-[#7A7066]">Rinde {recipe.yieldText}</span>
        )}
        {recipe.sourceUrl && (
          <a
            href={recipe.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-8 items-center gap-1.5 text-[11px] uppercase tracking-[0.12em] text-[#7A7066] transition-colors hover:text-[#C65D38]"
          >
            {recipe.sourceType === "youtube" ? <Youtube size={12} /> : <ExternalLink size={12} />}
            Ver fuente
            {recipe.sourceType === "youtube" ? " (vídeo)" : ""}
          </a>
        )}
        <RepertoireMark repertoire={recipe.repertoire} />
        <CookedBadge recipeId={recipe.id} />
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────
   Equipo · Alérgenos · Temporada · Etiquetas
   ───────────────────────────────────────────── */
function RecipeExtras({
  recipe,
  tags,
  headingAs,
}: {
  recipe: Recipe
  tags: string[]
  headingAs: "h2" | "h3"
}) {
  const H = headingAs
  const headingCls = "mb-2.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6E655B]"
  const chip = "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px]"
  const blocks: ReactNode[] = []

  if (recipe.equipment?.length > 0) {
    blocks.push(
      <div key="equipo">
        <H className={headingCls}>Equipo</H>
        <div className="flex flex-wrap gap-1.5">
          {recipe.equipment.map((tool) => (
            <span key={tool} className={`${chip} border border-[#DDD6C5] bg-[#FFFEFA] text-[#4A4239]`}>
              <Wrench size={11} className="text-[#7A7066]" aria-hidden />
              {tool}
            </span>
          ))}
        </div>
      </div>,
    )
  }
  // PRO-1407: «Según la marca, puede llevar…» — the brand-dependent allergens.
  const allergenDoubts = recipe.allergenDoubts ?? []
  if (recipe.allergens?.length > 0 || allergenDoubts.length > 0) {
    blocks.push(
      <div key="alergenos">
        <H className={headingCls}>Alérgenos</H>
        {recipe.allergens?.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {recipe.allergens.map((a) => (
              <span key={a} className={`${chip} bg-[#FDEEE8] font-medium text-[#B5451B]`}>
                {allergenLabel(a)}
              </span>
            ))}
          </div>
        )}
        {allergenDoubts.length > 0 && (
          <p data-testid="allergen-doubts" className="mt-2 text-[13px] leading-snug text-[#4A4239]">
            Según la marca, puede llevar: {allergenDoubts.map((a) => allergenLabel(a).toLocaleLowerCase("es")).join(", ")}. Revisa la etiqueta.
          </p>
        )}
      </div>,
    )
  }
  if (recipe.seasons?.length > 0) {
    blocks.push(
      <div key="temporada">
        <H className={headingCls}>Temporada</H>
        <p className="flex items-center gap-1.5 text-[14px] text-[#4A4239]">
          <Sparkles size={13} className="text-[#7A7066]" aria-hidden />
          {recipe.seasons
            .map((s: string) => SEASON_LABELS[s as keyof typeof SEASON_LABELS] ?? s)
            .join(" · ")}
        </p>
      </div>,
    )
  }
  if (tags.length > 0) {
    blocks.push(
      <div key="etiquetas">
        <H className={headingCls}>Etiquetas</H>
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-[#F2EDE0] px-2.5 py-1 text-[11px] uppercase tracking-[0.1em] text-[#4A4239]"
            >
              {tag}
            </span>
          ))}
        </div>
      </div>,
    )
  }
  if (blocks.length === 0) return null
  return <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-x-8">{blocks}</div>
}

/**
 * Right after /recipes/new (PRO-1114): what Mimo filled in by itself, with
 * «Cambiar» → the editor with «Más opciones» open.
 */
function CreatedStrip({ recipe }: { recipe: Recipe }) {
  return (
    <div
      role="status"
      data-testid="recipe-created-strip"
      className="mt-4 flex items-start justify-between gap-3 rounded-2xl border border-[#DDD6C5] bg-[#F2EDE0] px-4 py-3"
    >
      <p className="min-w-0 text-[14px] leading-snug text-[#1A1612]">{createdStripText(recipe)}</p>
      <Link
        href={`/recipes/${recipe.id}/edit?mas=1`}
        className="-my-1.5 inline-flex min-h-11 shrink-0 items-center px-1 text-[14px] font-semibold text-[#1A1612] underline underline-offset-4"
      >
        Cambiar
      </Link>
    </div>
  )
}

function DesktopSection({
  title,
  aside,
  children,
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="border-t border-[#DDD6C5] pt-[18px]">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="font-display text-[1.75rem] leading-tight text-[#1A1612]">
          <span className="font-italic italic">{title}</span>
        </h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** A folded line (closed at first) with its content below: «Nutrición por ración». */
function FoldedLine({ summary, testId, className = "", children }: { summary: string; testId: string; className?: string; children: ReactNode }) {
  return (
    <details data-testid={testId} className={`group border-t border-[#DDD6C5] ${className}`}>
      <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-medium text-[#1A1612] [&::-webkit-details-marker]:hidden">
        {summary}
        <ChevronDown size={18} aria-hidden className="shrink-0 text-[#7A7066] transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-2 pt-1">{children}</div>
    </details>
  )
}

function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="py-4 text-[14px] italic text-[#7A7066]">{children}</p>
}

/**
 * Signed out, a 404 from `GET /recipes/:id` means a private recipe (or one
 * that no longer exists): say so plainly and offer sign-in and the catalogue.
 */
function PrivateRecipeNotice() {
  const { id } = useParams<{ id: string }>()
  return (
    <div className="min-h-[70vh] bg-[#FAF6EE] px-6 pb-24 pt-32 text-center" data-testid="recipe-private">
      <div className="text-eyebrow text-[#7A7066]">Receta privada</div>
      <h1 className="mx-auto mt-5 max-w-md font-display text-[30px] leading-tight text-[#1A1612]">
        Esta receta es privada.
      </h1>
      <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-[#4A4239]">
        Solo la ve el hogar que la guardó en {BRAND_NAME} (o ya no existe). Si es tuya, entra con tu cuenta para verla.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href={loginHrefFor(`/recipes/${id}`)}
          className="inline-flex min-h-11 items-center rounded-full bg-[#1A1612] px-6 text-[15px] font-semibold text-[#FAF6EE] transition-colors hover:bg-[#2D6A4F]"
        >
          Entrar
        </Link>
        <Link
          href="/recipes"
          className="inline-flex min-h-11 items-center rounded-full border border-[#DDD6C5] bg-[#FFFEFA] px-6 text-[15px] font-semibold text-[#1A1612] transition-colors hover:border-[#1A1612]"
        >
          Ver el catálogo
        </Link>
      </div>
    </div>
  )
}

/**
 * Signed in, a 404 from `GET /recipes/:id`: the recipe was deleted, isn't
 * shared with this household, or the link is broken (PRO-181). One way out:
 * the menu.
 */
function RecipeGoneNotice() {
  return (
    <div className="min-h-[70vh] bg-[#FAF6EE] px-6 pb-24 pt-16 text-center" data-testid="recipe-gone">
      <div className="text-eyebrow text-[#7A7066]">Receta no encontrada</div>
      <h1 className="mx-auto mt-5 max-w-md font-display text-[30px] leading-tight text-[#1A1612]">
        Esta receta ya no está.
      </h1>
      <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-[#4A4239]">
        Puede que se haya borrado o que el enlace esté incompleto.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/menu"
          className="inline-flex min-h-11 items-center rounded-full bg-[#1A1612] px-6 text-[15px] font-semibold text-[#FAF6EE] transition-colors hover:bg-[#2D6A4F]"
        >
          Ir al menú
        </Link>
      </div>
    </div>
  )
}

/**
 * Hero back button (mobile). Goes back in history when the recipe was opened
 * from an app page (menu, catalogue, cookbook…); a link opened cold
 * (WhatsApp, a new tab, a reload) has nothing in the app to go back to — the
 * browser's history may hold another site — so it opens `href`: the menu for
 * a recipe opened from it, the catalogue otherwise (`/recipes`, public signed
 * out too). Decided by hooks/useBack.ts, not by `history.length`.
 */
function BackButton({ href, onClick }: { href: string; onClick: (e: MouseEvent<HTMLElement>) => void }) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-label="Volver"
      className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FFFEFA] text-[#1A1612] shadow-sm transition-transform active:scale-95"
    >
      <ChevronLeft size={20} aria-hidden />
    </Link>
  )
}

/** Pill shared by «Editar receta» and «Regenerar imagen»: same height, so
 *  the two line up; tighter padding on mobile so both fit in one row. */
const OWNER_PILL =
  "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#DDD6C5] bg-[#F2EDE0] px-3 text-[11px] uppercase tracking-[0.1em] text-[#1A1612] transition-all hover:border-[#1A1612] sm:px-5 sm:text-[12px] sm:tracking-[0.12em]"

/* ─────────────────────────────────────────────
   Regenerate image button (author-only)
   ───────────────────────────────────────────── */
function RegenerateImageButton({
  recipeId,
  userId,
}: {
  recipeId: string
  userId: string
}) {
  const regen = useRegenerateRecipeImage(recipeId, userId)
  const { data: profile } = useUser(userId)
  const quota = regen.data?.quota ?? profile?.imageGenQuota
  const exhausted = quota ? quota.used >= quota.limit : false

  return (
    <div className="relative flex flex-1 flex-col gap-1 md:flex-none">
      {/* Counter above the button, eyebrow style, out of the flow so the
          button keeps the same top as «Editar receta» (PRO-86). */}
      {quota && !regen.error ? (
        <span className="text-eyebrow absolute bottom-full left-0 mb-1.5 whitespace-nowrap pl-1 text-[#7A7066]">
          {quota.used}/{quota.limit} este mes
        </span>
      ) : null}
      <button
        type="button"
        onClick={() => regen.mutate()}
        disabled={regen.isPending || exhausted}
        className={`${OWNER_PILL} w-full disabled:cursor-not-allowed disabled:opacity-40`}
      >
        <Sparkles size={14} />
        {regen.isPending ? "Generando…" : "Regenerar imagen"}
      </button>
      {regen.error ? (
        <span className="text-[11px] italic text-[#C65D38]">
          {regen.error.message}
        </span>
      ) : null}
    </div>
  )
}

/* ─────────────────────────────────────────────
   Copy-to-mine button
   ───────────────────────────────────────────── */
function CopyToMineButton({ recipeId }: { recipeId: string }) {
  const router = useRouter()
  const copy = useCopyRecipe()
  const [error, setError] = useState<string | null>(null)
  return (
    <section className="mt-8 flex flex-col gap-2">
      <button
        type="button"
        onClick={() => {
          setError(null)
          copy.mutate(recipeId, {
            onSuccess: (created) => router.push(`/recipes/${created.id}`),
            onError: (err: any) => {
              setError(err?.message ?? "No se pudo copiar la receta.")
            },
          })
        }}
        disabled={copy.isPending}
        className="inline-flex min-h-11 items-center gap-2 self-start rounded-full border border-[#DDD6C5] bg-[#F2EDE0] px-5 text-[12px] uppercase tracking-[0.12em] text-[#1A1612] transition-all hover:border-[#1A1612] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <BookmarkPlus size={14} />
        {copy.isPending ? "Haciendo tu versión…" : "Hacer mi versión"}
      </button>
      <p className="text-[12px] leading-snug text-[#7A7066]">
        Te haces una copia para retocarla a tu gusto. La original no cambia.
      </p>
      {error && <p className="text-[12px] italic text-[#C65D38]">{error}</p>}
    </section>
  )
}
