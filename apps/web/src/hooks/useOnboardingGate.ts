"use client"

/**
 * PRO-178: /menu without the sign-up finished goes to /onboarding (where the
 * sign-up resumes on the step it was left). Accounts the browser already
 * knows as onboarded pass straight through, with no extra request. Otherwise
 * the server decides (`GET /user/:id` → `onboardingRequired`): finished on
 * another device or by WhatsApp → the page shows; a member who joined
 * someone else's household by invitation → the page shows; still pending →
 * `/onboarding`. A failed check never blocks the menu, and neither does one
 * still unanswered after API_SLOW_MS (8 s): it used to leave /menu on a
 * near-empty «Cargando...» for good (Windows app, 2026-10-21). If the late
 * answer says the sign-up is pending, it still goes to `/onboarding`.
 * With a menu already made (by Mimo, PRO-1042) the server doesn't require
 * it: the page shows the menu and `PendingSignUpCard` offers the sign-up.
 *
 * Only the answer fetched for this visit counts (2026-10-22). A disabled query
 * still hands back what an earlier visit cached: an account that reached
 * /menu before finishing the sign-up (logging in lands there) kept «pending»
 * in the cache, and after finishing it /menu sent it back to /onboarding,
 * which sent it to /menu, for good. Finishing the sign-up also writes the new
 * state into the gate's cache (`markOnboardedInCache`).
 */
import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useQuery, type QueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { REVISION_LAUNCH_KEY, reviewerHome, revisionOnLaunch } from "@/lib/mesa"
import { useSlowLoad } from "@/components/profile/SubLoadError"

interface OnboardingStatus {
  onboardingDone?: boolean | null
  onboardingRequired?: boolean
  /** PRO-1042: still to do, though a menu is already there (made by Mimo). */
  onboardingPending?: boolean
}

function useGateStatus() {
  const { user } = useAuth()
  const knownDone = Boolean(user?.onboardingDone)
  const status = useQuery({
    queryKey: ["onboarding-gate", user?.id],
    queryFn: () => api.get<OnboardingStatus>(`/user/${user!.id}`),
    enabled: Boolean(user) && !knownDone,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
  return { knownDone, status }
}

export function useOnboardingGate(): "ok" | "checking" {
  const { user, isLoading, updateUser } = useAuth()
  const router = useRouter()
  const { knownDone, status } = useGateStatus()

  // What the server said for this visit; never an earlier visit's cached answer.
  const fresh = !knownDone && status.isFetchedAfterMount ? status.data : undefined
  const required = fresh?.onboardingRequired === true
  const { slow } = useSlowLoad(Boolean(user) && !knownDone && !fresh && !status.isError)
  // The revisora with a household (17-dic): her icon opens /menu; the first time each launch, her review.
  useEffect(() => {
    if (!user) return
    let launched = true
    try {
      launched = sessionStorage.getItem(REVISION_LAUNCH_KEY) === "1"
      sessionStorage.setItem(REVISION_LAUNCH_KEY, "1")
    } catch {}
    if (revisionOnLaunch(user.role, launched)) router.replace("/mesa")
  }, [user, router])
  useEffect(() => {
    if (!fresh) return
    // A revisora without a household sign-up (La mesa de la Yaya): her icon opens /menu, her app is /mesa.
    if (fresh.onboardingRequired) router.replace(reviewerHome(user?.role) ?? "/onboarding")
    else if (fresh.onboardingDone) updateUser({ onboardingDone: true })
  }, [fresh, router, updateUser, user?.role])

  if (isLoading || !user) return "checking"
  if (knownDone || status.isError) return "ok"
  if (slow && !required) return "ok"
  if (!fresh || required) return "checking"
  return "ok"
}

/**
 * PRO-1042: the sign-up is still to do, but the menu is already there (Mimo
 * made it by WhatsApp or the account came through the API): /menu shows the
 * menu and offers the sign-up apart. Same request as the gate's.
 */
export function usePendingSignUp(): boolean {
  const { knownDone, status } = useGateStatus()
  const fresh = !knownDone && status.isFetchedAfterMount ? status.data : undefined
  return Boolean(fresh?.onboardingPending && !fresh.onboardingRequired)
}

/**
 * The sign-up just finished: the gate's cached answer says so. Only the gate's: /onboarding
 * still shows what comes after (the WhatsApp sign-up's «Tu menú está listo») and leaves by itself.
 */
export function markOnboardedInCache(queryClient: QueryClient, userId: string): void {
  queryClient.setQueryData(["onboarding-gate", userId], (prev: object | undefined) => ({ ...(prev ?? {}), onboardingDone: true, onboardingRequired: false }))
}
