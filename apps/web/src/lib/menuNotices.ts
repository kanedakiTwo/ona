/**
 * One notice at a time on /menu (reenfoque, 2026-12-11; specs/menus.md →
 * «One notice at a time»). Up to ten cards could stack over the day, each
 * with its own rule. Now each one says whether it wants to show and the menu
 * paints only the first of this fixed order; the next comes when that one is
 * closed or stops applying. Pure, so it can be unit-tested
 * (apps/api/src/tests/menuNotices.test.ts).
 *
 * The order: safety first (someone at home hasn't said their allergies — the
 * «semana tipo» card carries that warning —, no health-data consent, the
 * «Afina tu menú» fix), then what changes this week, then what can be closed,
 * and last what never closes (the plan's notices), so it doesn't hold the
 * others back for days.
 */
export const MENU_NOTICE_ORDER = [
  /** `WeekAdjustCard` while someone at home hasn't said their allergies (its `HouseholdAllergiesNotice`). */
  "allergies",
  /** `NoHealthDataNotice`. */
  "health",
  /** `AfinaNoticeCard`. */
  "afina",
  /** `AutoplanCard`: the week Mimo left done. */
  "autoplan",
  /** `WeekAdjustCard`: «¿Algo distinto esta semana?». */
  "adjust",
  /** `AccountAccessNotice` with a failed payment. */
  "payment",
  /** `PendingSignUpCard`. */
  "signup",
  /** `RepertoireMenuCard`. */
  "repertoire",
  /** `TasteMenuCard`. */
  "taste",
  /** `WhatsAppNudgeCard`. */
  "whatsapp",
  /** `SeanEllisCard`. */
  "sean-ellis",
  /** `EmailConfirmNotice`: the email still to confirm (soft; «Ahora no» hides it for a day). */
  "email",
  /** `AccountAccessNotice`: Gratis, the first charge, the founder price, the trial's last days. */
  "billing",
] as const

export type MenuNoticeId = (typeof MENU_NOTICE_ORDER)[number]

/** The notice the menu paints: the first of the order that wants to show, or none. */
export function menuNoticeOnTop(wanting: ReadonlySet<MenuNoticeId>): MenuNoticeId | null {
  return MENU_NOTICE_ORDER.find((id) => wanting.has(id)) ?? null
}
