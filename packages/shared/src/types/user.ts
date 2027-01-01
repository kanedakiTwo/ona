import { z } from 'zod'
import { WEEKDAY_COOKING_CHOICES } from './cookingTime.js'
import { COOKING_STYLES } from './cookingStyle.js'
import { FREEZE_ANSWERS } from './freezeHabit.js'
import { SHOPPERS } from './shopper.js'
import type { ActivityLevel, CookingFrequency, HouseholdSize, Priority, Sex } from '../constants/enums.js'
import { cleanAttributionText, normalizeReferralCode, normalizeSource } from './waitlist.js'

/** `reviewer` = «revisora» of La mesa de la Yaya (D-1045, specs/mesa-yaya.md): no admin powers. */
export const ROLES = ['user', 'admin', 'reviewer'] as const
export type Role = (typeof ROLES)[number]

export interface User {
  id: string
  username: string
  email: string
  /** Authorization role. `admin` / `reviewer` are bootstrapped at login from `ADMIN_EMAILS` / `REVIEWER_EMAILS`. */
  role: Role
  /** When set, the account is suspended and login + privileged endpoints reject. */
  suspendedAt?: Date | null
  sex?: Sex
  age?: number
  weight?: number
  height?: number
  activityLevel: ActivityLevel
  /**
   * Number of adults (and children > 10 years) in the household. Drives the
   * shopping-list multiplier together with `kidsCount`.
   */
  adults?: number
  /**
   * Number of children aged 2 to 10. Children <2 are not counted; children
   * >10 are counted as adults. Each kid adds 0.5 portions for shopping.
   */
  kidsCount?: number
  /** @deprecated Use `adults` + `kidsCount`. Kept for legacy reads only. */
  householdSize?: HouseholdSize
  cookingFreq?: CookingFrequency
  restrictions: string[]
  favoriteDishes: string[]
  priority?: Priority
  onboardingDone: boolean
  createdAt: Date
}

export interface UserSettings {
  id: string
  userId: string
  template: DayTemplate[]
}

export interface DayTemplate {
  [meal: string]: boolean
}

export interface OnboardingAnswers {
  adults: number
  kidsCount: number
  cookingFreq: CookingFrequency
  restrictions: string[]
  favoriteDishes: string[]
  priority: Priority
}

// Zod schemas for validation
export const registerSchema = z.object({
  username: z.string().min(3).max(30),
  /** Trimmed and lowercased (PRO-1271): one account per email whatever its capitals. */
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6),
  /** «Tengo 14 años o más» (LOPDGDD art. 7, PRO-23): required, must be ticked. */
  ageConfirmed: z.literal(true, {
    errorMap: () => ({ message: 'Para usar Mimoia tienes que tener 14 años o más.' }),
  }),
  /** Campaign invitation code from `mimoia.com/i/<code>` (PRO-27). */
  inviteCode: z.string().trim().toLowerCase().max(32).optional(),
  /** Household invitation token when signing up from `/invites/<token>` (PRO-27). */
  householdInviteToken: z.string().trim().max(128).optional(),
  /** One-time link from the waitlist invitation email, `/entrar/<token>` (PRO-97). */
  waitlistToken: z.string().trim().max(128).optional(),
  /** «Quiero recibir cada viernes el menú de la semana por email» (PRO-95): separate, optional, unticked. */
  newsletterOptIn: z.boolean().optional(),
  /**
   * Attribution carried from the landing (PRO-162): `?invita=<code>` of whoever
   * invited them, `?ref=` and `utm_*`. Bad values are dropped, never an error.
   */
  invitedBy: z.unknown().transform(normalizeReferralCode).optional(),
  signupSource: z.unknown().transform(normalizeSource).optional(),
  utmSource: z.unknown().transform((v) => cleanAttributionText(v, 100)).optional(),
  utmMedium: z.unknown().transform((v) => cleanAttributionText(v, 100)).optional(),
  utmCampaign: z.unknown().transform((v) => cleanAttributionText(v, 100)).optional(),
})

export const loginSchema = z.object({
  username: z.string(),
  password: z.string(),
})

export const onboardingSchema = z.object({
  adults: z.number().int().min(1).max(20),
  kidsCount: z.number().int().min(0).max(20),
  /**
   * Not asked since 2026-11-03: it comes from `cookingStyle`
   * (`cookingFreqForStyle`). Still accepted from a cached older app.
   */
  cookingFreq: z.enum(['daily', '3_4_times', 'rarely']).optional(),
  restrictions: z.array(z.string()),
  /**
   * Legacy (PRO-146): «Afina tu menú» replaced the three favourite dishes on the
   * web; Mimo's WhatsApp sign-up asks for a few only when the cards got no
   * «Me apetece» or «Me encanta». No cap of 5 any more (PRO-155): 30 is only a
   * sanity bound.
   */
  favoriteDishes: z.array(z.string()).max(30).default([]),
  /** Not asked since 2026-11-03 (it barely changed the menu). Still accepted from a cached older app. */
  priority: z.enum(['quick', 'varied', 'healthy', 'cheap']).optional(),
  /**
   * The separate, unticked health-data box (RGPD art. 9, PRO-21). Without it
   * `restrictions` is not stored.
   */
  healthConsent: z.boolean().optional(),
  /**
   * PRO-138: «Entre semana, ¿cómo te gusta cocinar?» — stored as
   * `time_available` in the memory. Optional: Mimo's WhatsApp onboarding
   * doesn't ask it.
   */
  weekdayCooking: z.enum(WEEKDAY_COOKING_CHOICES).optional(),
  /**
   * Prueba de cero (2026-12-11): «¿Cuánto rato quieres estar cocinando?»
   * (20 / 30 / 60) and «¿Puede quedarse algo haciéndose solo?» → Monday to
   * Friday in `time_available` (`timeAvailableForAnswers`). Both or neither;
   * they win over `weekdayCooking`.
   */
  cookMinutes: z.union([z.literal(20), z.literal(30), z.literal(60)]).optional(),
  leaveCooking: z.boolean().optional(),
  /**
   * «¿Qué soléis cocinar en casa?» (the one free box since 2026-12-11; before,
   * «¿Algo más? Cuéntanos tu caso»): the AI reads the habits and the
   * different days into the memory and the week type. 2000 like the box.
   */
  cookingNote: z.string().trim().max(2000).optional(),
  /** «¿Y algo que no os guste nada?» → the `dislikes` memory (no permission: not health data). */
  dislikes: z.array(z.string().trim().min(1).max(80)).max(40).optional(),
  /**
   * PRO-217 «¿Cómo cocináis en casa?» — stored in the household's ficha
   * (`cooking_style`) and, since 2026-11-03, where `cookingFreq` comes from.
   * One of the two is required.
   */
  cookingStyle: z.enum(COOKING_STYLES).optional(),
  /**
   * PRO-221 «¿Congeláis la carne o el pescado cuando compráis?» → a habit in
   * `prep_habits` (freezeHabit.ts). Optional: «No» or absent saves nothing.
   */
  freezesMeatFish: z.enum(FREEZE_ANSWERS).optional(),
  /**
   * PRO-383 «¿Quién hace la compra?» (only with 2 adults or more) → the
   * household's ficha (`shopper`). Optional: absent saves nothing.
   */
  shopper: z.enum(SHOPPERS).optional(),
}).refine((b) => b.cookingStyle !== undefined || b.cookingFreq !== undefined, {
  message: 'Falta cómo cocináis en casa.',
  path: ['cookingStyle'],
})

/**
 * The web sign-up in progress (PRO-178): the step reached and the answers so
 * far, saved on every «Siguiente» so the next visit (any device) resumes
 * there. Never carries allergies or restrictions (health data, PRO-21): they
 * are only stored with the consent, when the sign-up is finished.
 */
export const onboardingDraftSchema = z.object({
  /**
   * 1…6, 7 «¿Quién hace la compra?» / 8 its invitation (PRO-383, gone since
   * 2026-12-11), 9 «¿Qué soléis cocinar en casa?» and 10 the cards
   * (apps/web/src/lib/onboardingSteps.ts).
   */
  step: z.number().int().min(1).max(10),
  adults: z.number().int().min(1).max(20),
  kidsCount: z.number().int().min(0).max(20),
  /** No longer asked (2026-11-03); optional so drafts saved before still resume. */
  cookingFreq: z.enum(['daily', '3_4_times', 'rarely']).nullable().optional(),
  /** PRO-217. Optional so a draft saved before the question still resumes. */
  cookingStyle: z.enum(COOKING_STYLES).nullable().optional(),
  /** PRO-221. Optional for the same reason. */
  freezesMeatFish: z.enum(FREEZE_ANSWERS).nullable().optional(),
  /** PRO-383. Optional so a draft saved before the question still resumes. */
  shopper: z.enum(SHOPPERS).nullable().optional(),
  weekdayCooking: z.enum(WEEKDAY_COOKING_CHOICES).nullable(),
  /** 2026-12-11: the two time questions. Optional so drafts saved before still resume. */
  cookMinutes: z.union([z.literal(20), z.literal(30), z.literal(60)]).nullable().optional(),
  leaveCooking: z.boolean().nullable().optional(),
  /** «¿Qué soléis cocinar en casa?» as written so far (the cards' deck is built from it again after a reload). */
  cookingNote: z.string().max(2000),
  /** «¿Y algo que no os guste nada?» (not health data). Optional for drafts saved before. */
  dislikes: z.array(z.string().max(80)).max(40).optional(),
  /** No longer asked (2026-11-03); optional for the same reason. */
  priority: z.enum(['quick', 'varied', 'healthy', 'cheap']).nullable().optional(),
}).strict()

export type OnboardingDraft = z.infer<typeof onboardingDraftSchema>

export const updateProfileSchema = z.object({
  sex: z.enum(['male', 'female']).optional(),
  age: z.number().int().min(1).max(120).optional(),
  weight: z.number().min(20).max(300).optional(),
  height: z.number().min(50).max(250).optional(),
  activityLevel: z.enum(['none', 'light', 'moderate', 'high']).optional(),
  adults: z.number().int().min(1).max(20).optional(),
  kidsCount: z.number().int().min(0).max(20).optional(),
  restrictions: z.array(z.string()).optional(),
  priority: z.enum(['quick', 'varied', 'healthy', 'cheap']).optional(),
})
