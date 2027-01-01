// Types
export type { User, UserSettings, DayTemplate, OnboardingAnswers, Role } from './types/user.js'
export { ROLES } from './types/user.js'
export type { Ingredient, PrepMethod, PrepRequirement } from './types/ingredient.js'
export { PREP_METHODS, PREP_METHOD_HOURS_BEFORE, prepRequirementSchema } from './types/ingredient.js'
export type {
  Recipe,
  RecipeShoppingIssue,
  RecipeReviewNote,
  RecipeBaseUse,
  RecipeBaseInfo,
  RecipeIngredient,
  RecipeIngredientInput,
  RecipeStep,
  NutritionPerServing,
  CreateRecipeInput,
  UpdateRecipeInput,
  ExtractedRecipe,
  ExtractedIngredient,
  IngredientOverride,
  FitLevel,
  MealFitMap,
  SeasonFitMap,
  RecipeFrequency,
  Course,
} from './types/recipe.js'
export type { Menu, DayMenu, MealSlot, LockedSlots, MealDishCounts, MenuFit, MenuFitLevel, MenuFitMissReason, RecipeAddMethod } from './types/menu.js'
export { menuFitLevel } from './types/menu.js'
export type { Dish, RecipeDish, NoteDish, DishReplacedReason, FromWeekType } from './types/menuDish.js'
export { isRecipeDish, isNoteDish, isTaperDish, isTaperVariant, recipeDishesOf, replacedDishLine, isFixedDish, weekTypeChipOf } from './types/menuDish.js'
export { INGREDIENT_ROLES, ingredientRoleMarkSchema, ingredientRolesUpdateSchema } from './types/ingredientRole.js'
export type { IngredientRole, IngredientRoleMark } from './types/ingredientRole.js'
export {
  COOK_NOW_MINUTES,
  cookNowMeal,
  plannedRecipeDishes,
  displaceTargets,
  cookNowHitLine,
  cookNowProposalSchema,
  cookNowChooseSchema,
  cookNowPhraseSchema,
} from './cookNow.js'
export type { CookNowMeal, DisplaceTarget, CookNowHitFacts, CookNowProposalRequest, CookNowChooseRequest } from './cookNow.js'
export type {
  MemoryKey,
  MemorySource,
  MemoryFact,
  UserMemory,
} from './types/userMemory.js'
export {
  MEMORY_KEYS,
  MEMORY_SOURCES,
  MEMORY_VALUE_SCHEMAS,
  validateMemoryFactValue,
  buildMemoryDigestText,
} from './types/userMemory.js'
export type {
  CookingWeekday,
  TimeBudgetMode,
  DayTimeBudget,
  WeekdayCookingChoice,
  CookMinutesChoice,
  RecipeTimes,
} from './types/cookingTime.js'
export {
  COOKING_WEEKDAYS,
  TIME_BUDGET_MODES,
  dayTimeBudgetSchema,
  toDayTimeBudget,
  dayTimeBudget,
  timeBudgetsByDay,
  formatDayTimeBudget,
  sameDayTimeBudget,
  scaleDayTimeBudget,
  WEEKDAY_COOKING_CHOICES,
  WEEKDAY_COOKING_LABELS,
  MINIMAL_ACTIVE_MINUTES,
  QUICK_TOTAL_MINUTES,
  LITTLE_WORK_ACTIVE_MINUTES,
  timeAvailableForChoice,
  COOK_MINUTES_CHOICES,
  COOK_MINUTES_LABELS,
  LEAVE_COOKING_LABELS,
  timeAvailableForAnswers,
  weekTimeBudgets,
  timeAvailableWithDay,
  mergeTimeAvailable,
  recipeTotalMinutes,
  recipeActiveMinutes,
  fitsTimeBudget,
  EVERYDAY_WORK_MINUTES,
  fitsEverydayWork,
  workTimeLabel,
  WAIT_SLACK_MINUTES,
  workTotalLabel,
  dishTimeLabel,
  prepCookShort,
  weekWorkMinutes,
  minutesText,
  advancePrepLabel,
} from './types/cookingTime.js'
export type { CookingStyle } from './types/cookingStyle.js'
export {
  COOKING_STYLES,
  COOKING_STYLE_QUESTION,
  COOKING_STYLE_PATH,
  COOKING_STYLE_LABELS,
  cookingStyleParts,
  cookingFreqForStyle,
  isCookingStyle,
  cookingStyleSchema,
  cookingStyleFactValueSchema,
  setCookingStyleSchema,
} from './types/cookingStyle.js'
export type { Shopper } from './types/shopper.js'
export {
  SHOPPERS,
  SHOPPER_QUESTION,
  SHOPPER_LABELS,
  isShopper,
  asksShopper,
  shopperInvites,
  shopperSchema,
  shopperFactValueSchema,
  shopperInviteText,
} from './types/shopper.js'
export type { FreezeAnswer } from './types/freezeHabit.js'
export {
  FREEZE_ANSWERS,
  FREEZE_QUESTION,
  FREEZE_ANSWER_LABELS,
  FREEZE_HABIT_ALWAYS,
  FREEZE_HABIT_SOMETIMES,
  THAW_CONDITIONAL_TEXT,
  freezeAnswerSchema,
  applyFreezeAnswer,
  freezeAnswerFromHabits,
  thawIsConditional,
  habitTurnsOn,
} from './types/freezeHabit.js'
export type { ShoppingItem, ShoppingList, BuyableUnit } from './types/shopping.js'
export { missingQuantity, activeShoppingItems } from './types/shopping.js'
export type {
  ShopKind,
  ShopChannel,
  ShopFulfilment,
  ShopOrderStatus,
  EstimateSource,
  LineQuote,
  LineQuoteStatus,
  LineVerdict,
  LineDecision,
  ShopOrderLine,
  QuoteSummary,
  ShopSnapshot,
  ShopOrderLinks,
  ShopOrder,
  Shop,
  ShopInput,
  ShopFormState,
  DeliveryCheck,
} from './types/shopOrders.js'
export {
  SHOP_KINDS,
  SHOP_KIND_LABELS,
  SHOP_CHANNELS,
  SHOP_CHANNEL_LABELS,
  SHOP_FULFILMENTS,
  SHOP_ORDER_STATUSES,
  SHOP_ORDER_STATUS_LABELS,
  EMPTY_SHOP_FORM,
  normalizePhone,
  shopInputSchema,
  buildShopPayload,
  approveShopOrderSchema,
  patchShopOrderSchema,
} from './types/shopOrders.js'
export {
  BASKET_CONSENT_GENERIC_RISK,
  BASKET_CONSENT_WEB_VERSION,
  BASKET_EXTENSION_PROTOCOL,
  BASKET_LINE_ORIGINS,
  BASKET_LINE_STATES,
  BASKET_SEND_ERRORS,
  BASKET_SEND_MAX_DURATION_MS,
  basketConsentSchema,
  basketConsentVersion,
  basketSendResultSchema,
  extensionForHost,
  parseExtensionIds,
  pingAviso,
} from './types/basketExtension.js'
export type {
  BasketConsent,
  BasketConsentInput,
  BasketLine,
  BasketLineOrigin,
  BasketMessage,
  BasketPing,
  BasketLineState,
  BasketSendError,
  BasketSendResult,
  BasketSnapshotLine,
  BasketUndoResult,
  StoredBasketResult,
} from './types/basketExtension.js'
export {
  RED_KINDS,
  RED_ORDER_STATUSES,
  RED_HOUSEHOLD_CANCELLABLE,
  DEFAULT_RED_SETTINGS,
  isRedKind,
  isPostalCode,
  postalCodeSchema,
  redChoiceSchema,
  placeRedOrderSchema,
  redMaxBody,
} from './types/red.js'
export type { RedKind, RedOrderStatus, RedSettings, RedOrderView, RedPrepareInfo, RedShopRef, RedStatus } from './types/red.js'
export type { Macros, Vitamins, Minerals, AminoAcids, FatAcids, CarbTypes, NutrientBalance } from './types/nutrition.js'
export type {
  Meal,
  Season,
  ActivityLevel,
  Sex,
  HouseholdSize,
  CookingFrequency,
  Priority,
  Unit,
  Difficulty,
  Aisle,
  SourceType,
} from './constants/enums.js'

// Zod schemas
export { registerSchema, loginSchema, onboardingSchema, onboardingDraftSchema, updateProfileSchema } from './types/user.js'
export type { OnboardingDraft } from './types/user.js'
export { createIngredientSchema, updateIngredientSchema } from './types/ingredient.js'
export {
  advancePrepSchema,
  type AdvancePrep,
  createRecipeSchema,
  updateRecipeSchema,
  recipeIngredientSchema,
  recipeStepSchema,
  nutritionPerServingSchema,
  ingredientOverrideSchema,
  fitLevelSchema,
  mealFitMapSchema,
  seasonFitMapSchema,
  FIT_LEVELS,
  FIT_WEIGHT,
  FREQUENCY_LEVELS,
  FREQUENCY_WEIGHT,
  recipeFrequencySchema,
  COURSES,
  COURSE_LABELS,
  courseSchema,
} from './types/recipe.js'
export { generateMenuSchema, lockMealSchema } from './types/menu.js'
export { PANTRY_LOCATIONS, PANTRY_LOCATION_LABELS, isPantryLocation, groupPantryByLocation, freezerItemsDue, FREEZER_REVIEW_MIN_DAYS } from './types/pantry.js'
export type { PantryLocation } from './types/pantry.js'
export { weekPlanSchema, weekPlanAdjustSchema, weekPlanIsEmpty, parseWeekPlanAnswer, splitFridgeAnswer, fridgeTerm, fridgeTextOf, FRIDGE_HEALTH_QUESTION_CODE } from './types/weekPlan.js'
export type { WeekPlan, WeekPlanMealOut, WeekPlanGuests, FridgeItem, FridgeHealthAnswer, FridgeHealthQuestion } from './types/weekPlan.js'

// Constants
export {
  MEALS,
  SEASONS,
  ACTIVITY_LEVELS,
  SEXES,
  HOUSEHOLD_SIZES,
  COOKING_FREQUENCIES,
  PRIORITIES,
  HOUSEHOLD_MULTIPLIER,
  UNITS,
  DIFFICULTIES,
  AISLES,
  SOURCE_TYPES,
} from './constants/enums.js'
export {
  DISH_TYPES,
  DISH_TYPE_KEYS,
  DISH_TYPE_FAMILIES,
  DISH_TYPE_FAMILY_LABELS,
  isDishType,
  dishTypeInfo,
} from './constants/dishTypes.js'
export type { DishType, DishTypeFamily, DishTypeInfo } from './constants/dishTypes.js'
export {
  WEEK_TYPE_MAX_OPTIONS,
  weekTypeOptionSchema,
  weekTypeSlotSchema,
  defaultWeekTypeSlot,
  weekTypeSlotAt,
  fullWeekTypeDays,
  taperAllowedAt,
  weekTypeSlotError,
  weeksBetween,
  weekTypeOptionsFor,
  weekTypeOptionLabel,
  stableSlotJson,
  PLANTILLA_DAYS,
  PLANTILLA_MEALS,
  plantillaFromWeekType,
  plantillaEdits,
  weekTypeDishLines,
  slotWithoutOptions,
  weekTypeSlotView,
  weekTypeSlotFromView,
  addWeeksTo,
  weekTypePreview,
} from './types/weekType.js'
export type { WeekTypeOption, WeekTypeSlot, WeekTypeDays, PlantillaView, WeekTypeSlotView } from './types/weekType.js'
export { summarizeWeekType, weekTypeCell, weekTypeDayLine, schoolWeekdays, dayLettersLabel } from './types/weekTypeSummary.js'
export type { WeekTypeCell, WeekTypeCellKind, WeekTypeSummary } from './types/weekTypeSummary.js'
export { TARGET_MACROS, MACRO_RANGES, ACTIVITY_FACTORS, MENU_GENERATION, EMA_WEIGHTS, MINERALS_RDA, VITAMINS_RDA } from './constants/nutrition.js'
export { ONA_PRINCIPLES } from './constants/philosophy.js'
<<<<<<< 646488d2398fc97cf995991f2eed07acee1deccf
export { AI_DISCLOSURE, AI_DISCLOSURE_FIRST_PERSON, AI_DISCLOSURE_FIRST_PERSON_EN, AI_DISCLOSURE_SHORT, AI_SIGNATURE, AI_TEMPLATE_FOOTER } from './constants/aiDisclosure.js'
=======
export { AI_DISCLOSURE, AI_DISCLOSURE_FIRST_PERSON, AI_DISCLOSURE_RETURN, AI_DISCLOSURE_SHORT, AI_SIGNATURE, AI_TEMPLATE_FOOTER } from './constants/aiDisclosure.js'
>>>>>>> b7c23339a7f2c6416cb2fa1fb3b15a77d72d596e
export { KITCHEN_APPLIANCES, BASIC_UTENSILS, foldEquipment, classifyEquipment, appliancesIn, unknownEquipmentCounts } from './constants/equipment.js'
export type { EquipmentKind } from './constants/equipment.js'
export {
  HEALTH_CONSENT_VERSION,
  HEALTH_CONSENT_TEXT,
  NO_HEALTH_DATA_NOTICE,
  HEALTH_PROFILE_FIELDS,
  HEALTH_MEMORY_KEYS,
  isHealthMemoryKey,
  isHealthConsentActive,
  needsHealthConsentPrompt,
  consentCoversReligiousDiet,
  isReligiousDiet,
  HALAL_HINT,
  RELIGION_CONSENT_NOTE,
  HEALTH_CONSENT_SHORT_VERSION,
  HEALTH_CONSENT_LINE,
  HEALTH_CONSENT_MORE,
  HEALTH_CONSENT_DECLINED,
  RELIGION_CONSENT_VERSION,
  RELIGION_CONSENT_LINE,
  RELIGION_CONSENT_MORE,
  RELIGION_CONSENT_DECLINED,
  PHYSICAL_CONSENT_VERSION,
  PHYSICAL_CONSENT_LINE,
  PHYSICAL_CONSENT_MORE,
  consentCoversPhysical,
} from './constants/healthConsent.js'
export type { HealthConsentState } from './constants/healthConsent.js'
export { silencesSafety, stripSilencing, SAFETY_FIRST_RULE } from './constants/safetyFirst.js'
export { RESTRICTION_PRESETS, HOUSEHOLD_DIETS, ALLERGY_PRESETS, NO_CONSENT_DIETS, isNoConsentDiet, needsHealthConsent, dislikeKind, saysNone, unionRestrictions } from './constants/restrictions.js'
export type { DislikeKind } from './constants/restrictions.js'
export type { RestrictionPreset } from './constants/restrictions.js'

// Utils
export { calculateBMR, getActivityFactor, calculateTDEE, calculateMenuTargetCalories } from './utils/bmr.js'
export { ingredientCalories, recipeCalories, dayCalories, menuCalories } from './utils/calories.js'
export { ingredientNutrients, sumNutrients, nutrientsToPercentages, updateNutrientBalance, normalizeDeviation } from './utils/nutrients.js'
export { firstMenuWeeks, pastDayIndexes, pastMealsOn, MEAL_CUTOFFS } from './utils/firstMenuWeeks.js'
export type { FirstMenuWeeks } from './utils/firstMenuWeeks.js'
export { FOLD_FROM, foldIngredientName, hasSameIngredientName } from './utils/ingredientSearch.js'
export { RECIPE_SEARCH_STOPWORDS, recipeSearchWords, matchesRecipeSearch, recipeSearchRank } from './utils/recipeSearch.js'
export { detectSeason, isInSeason } from './utils/seasons.js'
export { canonicalEmail, mailboxDomains, suggestEmailFix } from './utils/email.js'
export {
  SEASONAL_PRODUCE,
  SEASONAL_PRODUCE_MIN_RECIPES,
  produceInSeason,
  findProduce,
  ingredientMatchesProduce,
  normalizeProduceName,
} from './constants/seasonalProduce.js'
export type { SeasonalProduce, SeasonalProduceCount } from './constants/seasonalProduce.js'
export {
  isCuratedRecipe,
  isAllYearRecipe,
  recipeMinutes,
  filterCatalogRecipes,
  pickFeaturedRecipes,
  CATALOG_INTENTS,
  QUICK_DINNER_MAX_TIME,
  isQuickDinner,
  isNibbles,
  isGlutenFree,
  matchesCatalogIntent,
} from './utils/catalog.js'
export type { CatalogScope, CatalogRecipeLike, CatalogFilterState, CatalogIntent } from './utils/catalog.js'
export { parseRecipeRef, pickRecipeByRef, recipeIdRange, recipePath, recipeSlug } from './utils/recipePath.js'
export type { RecipeRef } from './utils/recipePath.js'
export { madeWithMimoLine, menuShareText, recipeSharePayload, shortInviteLink, shoppingListShareText, shoppingListShareUrl, withOnaFooter } from './utils/sharePayloads.js'
export { shoppingProgress, parseShoppingAmount } from './utils/shoppingProgress.js'
export type { ShoppingProgress } from './utils/shoppingProgress.js'
export type { SharePayload } from './utils/sharePayloads.js'
export {
  householdMultiplier,
  householdToDiners,
  householdSizeToCounts,
  KID_PORTION_FRACTION,
  MIN_SERVINGS_MAX,
  minServingsFloor,
  minServingsStart,
  stepMinServings,
} from './utils/household.js'
export { FIRST_STEP_KEYS, firstStepKeysFor, isFirstStepKey } from './firstSteps.js'
export type { FirstStepKey } from './firstSteps.js'
export type { HouseholdSnapshot } from './utils/household.js'

export { formatQty, prettyName, capitalize, ingredientDisplayName } from './utils/shopFormat.js'
export { BUY_RULES, LIST_SPLIT_RULES } from './buy/rules.js'
export type { BuyRule, BuyShop, BuyBy, BuyTier, BuyChoice } from './buy/rules.js'
export { toOrderQty, resolveBuyRule, buyRuleByKey, splitCompound, normalizeBuyName, weightPhrase, orderQtyInGrams } from './buy/convert.js'
export type { OrderQty, OrderQtyInput, ResolvedRule } from './buy/convert.js'
export { CARREFOUR_SEARCH_URL, carrefourSearchUrl, carrefourLinks } from './buy/carrefour.js'
export type { CarrefourLineInput } from './buy/carrefour.js'
export { buyableUnitFor, unitAfterQuantity, quantityHintFor, RECIPE_UNIT_LABELS } from './buy/recipeUnits.js'
export { shoppingGroupOf, isNotBought, catalogAisleFix, sameListProduct, proteinAisleByName, listAisleFor, exactBuyRule, listPieceGrams, listBuyAs } from './buy/listGroup.js'
export type { ShoppingGroup } from './buy/listGroup.js'
export { basketBaseName, basketLineOrigin, basketMayBeInCart, basketSearch, basketSnapshot, extensionKey, isLiveBasketSend, orderMembers, buildExtensionBasket, sourceItemsForBasketKey } from './buy/extensionBasket.js'
export type { OrderMember, OrderMemberInput } from './buy/extensionBasket.js'

export { buildRecipePayload, moreTimePayload } from './recipeFormPayload.js'
export type { IngredientRowState, RecipeFormState } from './recipeFormPayload.js'
export { RATING_PROMPT_CHOICES, RATING_PROMPT_COOLDOWN_DAYS, shouldAskRating } from './ratingPrompt.js'
export { FEATURED_RECIPES, RETIRED_RECIPE_TAG, BASE_RECIPE_TAG, isBaseRecipe, EVERYDAY_RECIPE_TAG, isEverydayRecipe } from './featuredRecipes.js'
export { SIDE_RECIPE_TAG, SIDE_SKIP_CHOICE, isSideRecipe, sideSkipPrefKey, withSideTimes } from './recipeSides.js'
export type { RecipeSideUse } from './recipeSides.js'
export { BASE_CHOICES, BASE_CHOICE_SOURCES, BASE_SERVING_AMOUNT, isBaseChoice, baseChoicePrefKey, baseIdOfPrefKey, canBuyBase, baseChoiceProblem, effectiveBaseChoice, baseSlug, formatBaseAmount } from './recipeBases.js'
export type { BaseChoice, BaseChoiceSource, BaseBuyability } from './recipeBases.js'

// Units
export { normalizeTerm } from './units/normalize.js'
export { VOCABULARY, getTermBySynonym } from './units/vocabulary.js'
export type { VocabularyTerm, UnitFactor } from './units/vocabulary.js'
export { resolveFromTable } from './units/resolve.js'
export type { ResolveInput, ResolveResult } from './units/resolve.js'
export { formatScaled, formatFraction, formatCanonical, isCulinaryClean } from './units/format.js'
export type { FormatScaledInput, FormatScaledOutput } from './units/format.js'
export {
  parseIngredientLine,
  ingredientLineToRow,
  formatIngredientLine,
  formatLineQuantity,
  parseIngredientText,
  formatIngredientText,
} from './units/ingredientLine.js'
export type { ParsedIngredientLine, IngredientLineAmount, IngredientLineRow, IngredientTextLine } from './units/ingredientLine.js'
export { splitSteps } from './utils/splitSteps.js'

// In-house error tracker (specs/errors.md)
export {
  CLIENT_ERROR_LIMITS,
  clientErrorReportSchema,
  buildClientErrorReport,
  clientErrorDedupeKey,
  isIgnorableClientError,
  API_SLOW_MS,
  MAX_API_PROBLEM_REPORTS_PER_SESSION,
  apiPathPattern,
  buildApiProblemMessage,
  shouldReportApiStatus,
  CHUNK_RELOAD_WINDOW_MS,
  isChunkLoadError,
  shouldReloadForChunkError,
} from './types/clientErrors.js'
export type { ClientErrorReport, ClientErrorInput, ApiProblem } from './types/clientErrors.js'

// Founder pricing signal on the waitlist (PRO-26)
export {
  PRICE_QUESTIONS,
  FOUNDER_PLAN_IDS,
  FOUNDER_PLANS,
  FOUNDER_TITLE,
  FOUNDER_SUBTITLE,
  FOUNDER_HOUSEHOLD,
  FOUNDER_CTA,
  FOUNDER_RESERVE_NOTE,
  FOUNDER_FOOTER,
  FOUNDER_FOOTER_BETA,
  FOUNDER_NONE,
  FOUNDER_DECLINE_REASONS,
  FOUNDER_DECLINE_LABELS,
  waitlistPricingSchema,
  waitlistReservationSchema,
  founderPlanById,
  founderPlanId,
  PRICE_SURVEY_AFTER_DAYS,
  PRICE_SURVEY_TITLE,
  PRICE_SURVEY_INTRO,
  priceSurveySchema,
} from './types/founderPricing.js'
export type {
  PriceQuestionKey,
  FounderPlanId,
  FounderPlan,
  FounderDeclineReason,
  WaitlistPricingAnswers,
  WaitlistReservation,
  PriceSurveyAnswers,
} from './types/founderPricing.js'

// Plans + subscription (specs/billing.md)
export {
  PLAN_KEYS,
  BILLING_PERIODS,
  LAUNCH_DATE,
  LAUNCH_DATE_LABEL,
  TRIAL_DAYS,
  BETA_FIRST_CHARGE_DATE,
  BETA_FIRST_CHARGE_LABEL,
  MIN_DAYS_CARD_TO_CHARGE,
  CREATOR_TRIAL_DAYS,
  CREATOR_BETA_FIRST_CHARGE_DATE,
  CREATOR_BETA_FIRST_CHARGE_LABEL,
  isCreatorRef,
  trialDaysFor,
  PLANS,
  PLAN_HOUSEHOLD,
  PLAN_CAPS_NOTE,
  PLAN_FEATURE_GROUPS,
  planByKey,
  planLabel,
  stripeLookupKey,
  checkoutRequestSchema,
  FOUNDING_HOUSEHOLD_LABEL,
  isFoundingHousehold,
  subscriptionSummary,
  TRIAL_ENDING_NOTICE_DAYS,
  PAID_ACCESS_STATUSES,
  PAST_DUE_GRACE_DAYS,
  paymentDueBy,
  hasPaidAccess,
  trialEndsAt,
  accountAccess,
  PLAN_GRATIS_MESSAGE,
  PLAN_GRATIS_ORDERS_MESSAGE,
  PLAN_GRATIS_IMPORTS_MESSAGE,
  FREE_PLAN_KEY,
  FREE_PLAN,
  PAID_PLANS,
  GRATIS_EXCLUDED,
  planAllows,
  trialLastDayLabel,
  trialDaysLeftLabel,
  trialHubLabel,
  FOUNDER_OFFER_FALLBACK_DAY,
  founderPriceIfSubscribing,
  founderOfferStands,
  founderOfferFires,
  founderOfferText,
  founderPriceAmounts,
  euros,
  PLAN_GRANT_SEATS,
  GRANT_MONTHS,
  PLAN_GRANT_IDLE_DAYS,
  PLAN_GRANT_PLAN,
  grantDefaultStart,
  grantEndsAt,
  isGrantActive,
  grantLastDayLabel,
  grantSummary,
  MIMO_CREDITS_PER_EUR,
  MIMO_PLAN_CAP_EUR,
  MIMO_PLAN_CREDITS,
  MIMO_UNCONFIRMED_CAP_EUR,
  MIMO_UNCONFIRMED_CREDITS,
  mimoCreditsFromEur,
  mimoCreditsFromMicros,
  formatMimoCredits,
} from './types/plans.js'
export type {
  PlanKey,
  PlanTier,
  PaidPlan,
  FreePlan,
  PlanFeatureKey,
  BillingPeriod,
  Plan,
  PlanPrice,
  PlanFeature,
  PlanFeatureGroup,
  FeatureValue,
  CheckoutRequest,
  SubscriptionStatus,
  BillingState,
  MimoCredits,
  SubscriptionSummary,
  AccessState,
  AccountAccess,
} from './types/plans.js'

export { LEGAL_OWNER } from './constants/legal.js'

// Open registration (PRO-167, D-057)
export { REGISTRATION_MODES, OPEN_SIGNUP_CTA_LABEL, openRegistrationHref } from './types/registration.js'
export {
  SIGNUP_ATTRIBUTION_MAX_AGE_MS,
  OWN_SIGNUP_REFS,
  signupAttributionFromParams,
  isOwnSignupRef,
  freshSignupAttribution,
  signupAttributionToRemember,
  signupAttributionToSend,
  waitlistAttributionToSend,
} from './types/signupAttribution.js'
export type { SignupAttribution, SavedSignupAttribution } from './types/signupAttribution.js'
export type { RegistrationMode, PublicConfig } from './types/registration.js'

// Public brand (D-012) + pre-launch waitlist (specs/waitlist.md)
export {
  BRAND_NAME,
  ASSISTANT_NAME,
  BRAND_SUPPORT_EMAIL,
  BRAND_SOCIAL_LINKS,
  SUPPORT_PHONE_HOURS,
  supportPhone,
  supportPhoneLine,
  supportPhoneNote,
} from './constants/brand.js'
export {
  WAITLIST_HOUSEHOLD_SIZES,
  WAITLIST_PLANNER_ROLES,
  WAITLIST_CURRENT_METHODS,
  WAITLIST_PLATFORMS,
  WAITLIST_STATUSES,
  WAITLIST_HOUSEHOLD_SIZE_LABELS,
  WAITLIST_PLANNER_ROLE_LABELS,
  WAITLIST_CURRENT_METHOD_LABELS,
  WAITLIST_PLATFORM_LABELS,
  WAITLIST_CONSENT_VERSION,
  WAITLIST_NEWSLETTER_CONSENT_VERSION,
  NEWSLETTER_OPT_IN_LABEL,
  NEWSLETTER_OPT_IN_HINT,
  REFERRAL_CODE_ALPHABET,
  REFERRAL_CODE_LENGTH,
  REFERRAL_CODE_RE,
  normalizeReferralCode,
  normalizeSource,
  readWaitlistAttribution,
  waitlistSignupSchema,
  waitlistUnsubscribeSchema,
  EMPTY_WAITLIST_FORM,
  isWaitlistFormComplete,
  buildWaitlistPayload,
  waitlistReferralUrl,
  waitlistStatusPath,
  waitlistUnsubscribePath,
  waitlistShareText,
  whatsappShareHref,
  inviteHouseholdShareText,
} from './types/waitlist.js'
export type {
  WaitlistHouseholdSize,
  WaitlistPlannerRole,
  WaitlistCurrentMethod,
  WaitlistPlatform,
  WaitlistStatus,
  WaitlistAttribution,
  WaitlistSignup,
  WaitlistSignupResponse,
  WaitlistStatusResponse,
  WaitlistFormState,
  WaitlistSignupPayload,
} from './types/waitlist.js'
export {
  TASTE_VERDICTS,
  TASTE_REASON_KINDS,
  TASTE_PROTEIN_GROUPS,
  TASTE_STARTER_DECK,
  TASTE_BATCH_SIZE,
  TASTE_PREFETCH_AT,
  TASTE_WHY_EVERY,
  TASTE_PROTEIN_STREAK,
  tasteReasonSchema,
  tasteVerdictSchema,
} from './types/taste.js'
export type {
  TasteVerdict,
  TasteReasonKind,
  TasteReason,
  TasteVerdictInput,
  TasteProteinGroup,
  TasteCard,
  TasteNextResponse,
  TasteStatus,
  TasteVerdictRow,
} from './types/taste.js'
export {
  REPERTOIRE_SOURCES,
  REPERTOIRE_ANSWERS,
  REPERTOIRE_FREQUENCIES,
  isRepertoireFrequency,
  REPERTOIRE_ANSWER_LABELS,
  REPERTOIRE_ANSWER_VERDICT,
  REPERTOIRE_CARD_ANSWERS,
  REPERTOIRE_CARD_LABELS,
  COOKING_FORMATS,
  COOKING_FORMAT_LABELS,
  REPERTOIRE_REASON_KIND,
  repertoireDeckRequestSchema,
  repertoireAnswerSchema,
  repertoireFormatsSchema,
  repertoireDismissSchema,
  repertoireAnswerOf,
} from './types/repertoire.js'
export type {
  RepertoireSource,
  RepertoireAnswer,
  CookingFormat,
  RepertoireDeckRequest,
  RepertoireCard,
  RepertoireDeckResponse,
  RepertoireAnswerInput,
  RepertoireFormatsInput,
  RepertoireStatus,
  RepertoireVerdictReason,
  RepertoireFrequency,
  RepertoireMarkResponse,
} from './types/repertoire.js'
export type {
  ProfileFactOrigin,
  ProfileFactStatus,
  ProfileQuestionStatus,
  ProfileChangeAction,
  PersonAgeBand,
  ProfileFactType,
  HouseholdPersonInput,
  ProfileSubject,
  ProfileEvidence,
  ProfileFactInput,
  ProfileFact,
  ProfileWriteChannel,
  HouseholdPortrait,
  ProfileQuestion,
  ProfileChange,
  ProfileViewer,
  ProfileFactVisibilityRow,
} from './types/householdProfile.js'
export {
  PROFILE_FACT_ORIGINS,
  PROFILE_FACT_STATUSES,
  PROFILE_QUESTION_STATUSES,
  PROFILE_CHANGE_ACTIONS,
  PERSON_AGE_BANDS,
  isMinorAgeBand,
  MAX_AGE_MONTHS,
  birthMonthFor,
  ageMonthsOf,
  mayBeUnderOneYear,
  NEW_PROFILE_FACT_TYPES,
  PROFILE_FACT_TYPES,
  NEW_PROFILE_FACT_VALUE_SCHEMAS,
  PROFILE_FACT_VALUE_SCHEMAS,
  HEALTH_PROFILE_FACT_TYPES,
  isHealthProfileFactType,
  MULTI_VALUED_PROFILE_FACT_TYPES,
  isMultiValuedProfileFactType,
  MINOR_ALIASES,
  isAllowedMinorAlias,
  householdPersonSchema,
  profileSubjectSchema,
  profileEvidenceSchema,
  profileFactSchema,
  canWriteProfileFact,
  PORTRAIT_MAX_WORDS,
  countPortraitWords,
  householdPortraitSchema,
  profileQuestionSchema,
  profileChangeSchema,
  canSeeProfileFact,
  visibleProfileFacts,
  MEMORY_SOURCE_TO_ORIGIN,
  HOUSEHOLD_LEVEL_MEMORY_KEYS,
  memoryKeyIsHouseholdLevel,
} from './types/householdProfile.js'
export { scaleIngredientNote, noteStartsWithCount, noteStartsWithNumber, formatHalves } from './utils/ingredientNote.js'
export { roundPieces, formatPieces, pieceFractionLabel, scaleYieldText } from './utils/pieceAmount.js'
export type { FixedMeal, FixedMealItem, FixedMealType, FixedItemUnit } from './types/fixedMeals.js'
export {
  FIXED_MEALS,
  FIXED_MEAL_LABELS,
  FIXED_ITEM_UNITS,
  FIXED_UNIT_LABELS,
  FIXED_LABEL_MAX,
  FIXED_ITEMS_MAX,
  fixedMealItemSchema,
  fixedMealSchema,
  fixedMealsSchema,
  fixedMealsFromTemplate,
  fixedMealFor,
  fixedNoteText,
  fixedItemsText,
} from './types/fixedMeals.js'
export type { FoodGroup, SchoolLunch, SchoolMenuSave } from './types/schoolMenu.js'
export {
  FOOD_GROUPS,
  FOOD_GROUP_LABELS,
  isFoodGroup,
  schoolLunchSchema,
  schoolMenuSaveSchema,
  SCHOOL_DISH_MAX,
  SCHOOL_MENU_MAX_DAYS,
  dishFoodGroup,
  recipeFoodGroup,
  NotASchoolMenuError,
  SchoolMenuFileError,
  schoolLunchLines,
} from './types/schoolMenu.js'
export type { SchoolMenuFileProblem } from './types/schoolMenu.js'
export type { SpanishRegion, PublicHoliday } from './constants/holidays.js'
export {
  SPANISH_REGIONS,
  SPANISH_REGION_CODES,
  isSpanishRegion,
  HOLIDAY_YEARS,
  PUBLIC_HOLIDAYS,
  holidayOn,
  weekHolidays,
} from './constants/holidays.js'
export type { FeatureKind, FeatureScope, FeatureEventRule, FeatureCatalogEntry, FeatureId } from './constants/featureCatalog.js'
export { FEATURE_CATALOG, FEATURE_IDS } from './constants/featureCatalog.js'
export {
  HOUSEHOLD_INVITE_TTL_DAYS,
  HOUSEHOLD_INVITE_SOURCES,
  isHouseholdInviteSource,
  householdInviteExpiresAt,
  householdInvitePath,
  familyInviteShareText,
} from './types/familyInvite.js'
export type { HouseholdInviteSource } from './types/familyInvite.js'
export {
  ALERT_KINDS,
  ALERT_LABELS,
  ALERT_OPT_IN_KINDS,
  alertKindOn,
  buildAlertRows,
  isAlertKind,
  WEEKLY_NUDGE_AUTOPLAN_NOTE,
  ALERT_TIME_KINDS,
  ALERT_TIME_RANGE,
  DEFAULT_BREAKFAST_TIME,
  DEFAULT_DINNER_TIME,
  isAlertTimeKind,
  normalizeAlertTime,
  alertTimeError,
  resolveAlertTimes,
  type AlertTime,
  type AlertTimeKind,
  type AlertChannel,
  type AlertKind,
  type AlertRow,
  type AlertsOverview,
  type AutoplanNotice,
  type AutoplanHighlight,
  autoplanHighlightOf,
  autoplanHighlightLine,
} from './types/alerts.js'
export type {
  FichaTopic,
  FichaOrigin,
  FichaSubject,
  FichaPersonKey,
  FichaFactView,
  FichaPersonView,
  FichaQuestionView,
  FichaChangeAction,
  FichaChangeView,
  FichaView,
  FichaWhyView,
  FichaAskView,
} from './types/fichaView.js'
export { FICHA_PATH, FICHA_FACTS_PATH, FICHA_QUESTION_ASK_PATH, FICHA_QUESTION_EVERY_DAYS, FICHA_TOPICS, FICHA_TOPIC_LABELS, fichaConfidenceWord } from './types/fichaView.js'

// Catalogue import from the admin page «Recetas pendientes» (specs/catalog-import.md)
export {
  CATALOG_ORIGINS,
  CATALOG_BATCH_ID_RE,
  CATALOG_IMPORT_MAX_RECIPES,
  CATALOG_IMPORT_MAX_CHARS,
  CATALOG_DRAFT_DECISION_LABELS,
  CATALOG_IMPORT_JOB_STATUS_LABELS,
  CATALOG_IMPORT_REJECT_LABELS,
  NOT_REWRITTEN,
  cocinaRecipeSchema,
  cocinaBatchFileSchema,
  catalogImportRequestSchema,
  cocinaBatchProblems,
  checkCocinaBatch,
  checkCocinaBatchText,
  suggestCatalogBatchId,
  buildCatalogImportPayload,
} from './types/catalogImport.js'
export type {
  CatalogOriginName,
  CocinaBatchFile,
  CatalogImportRequest,
  CocinaBatchCheck,
  CatalogDraftDecision,
  CatalogDraftView,
  CatalogDraftBatchView,
  CatalogDraftsView,
  MesaFixView,
  CatalogImportJobStatus,
  CatalogImportOutcomeView,
  CatalogImportJobView,
  CatalogImportCheckView,
} from './types/catalogImport.js'
// Catalogue collections (PRO-374, specs/recipes.md → «Colecciones»)
export {
  CATALOG_COLLECTION_SLUG_RE,
  CATALOG_COLLECTION_MAX_RECIPES,
  CATALOG_COLLECTION_PATH,
  HEALTH_CLAIM_WORDS,
  healthClaimWordsIn,
  catalogCollectionFileSchema,
  checkCatalogCollection,
} from './types/catalogCollections.js'
export type {
  CatalogCollectionFile,
  CatalogCollectionCheck,
  CatalogCollectionCard,
  CatalogCollectionAdminView,
} from './types/catalogCollections.js'
// La receta del día (PRO-1099, specs/recipe-of-the-day.md)
export { ISO_DAY_RE, isIsoDay, RECIPE_OF_THE_DAY_PHOTO_SIZES, RECIPE_OF_THE_DAY_PATH } from './types/recipeOfTheDay.js'
export type { RecipeOfTheDayPhotoFormat, RecipeOfTheDayView } from './types/recipeOfTheDay.js'
export { leftoverShares, slotServingsOverride, batchServingsOf } from './utils/leftoverBatch.js'
export { BATCH_MAX_DAYS_BEFORE, addDaysIso, weekdayOfIso, weekdayNameOfIso, isValidBatchDate, isBatchCooked, batchCookingOn, batchForLabel, batchCookLine } from './utils/batchDay.js'
export type { BatchCookItem } from './utils/batchDay.js'
export { moveSlotInWeek, dishKey, slotKey, MENU_CHANGED_CODE, withLock, swapLocks } from './utils/menuSlots.js'
export type { MenuSheetName, MenuSheetAction } from './constants/menuSheets.js'
export { MENU_SHEETS, MENU_SHEET_ACTIONS, isMenuSheetAction } from './constants/menuSheets.js'
// El código postal del hogar (PRO-1124, D-179, specs/household.md)
export { POSTAL_CODE_QUESTION, POSTAL_CODE_WHY, POSTAL_CODE_INVALID, normalizePostalCode } from './utils/postalCode.js'
export { MESA_NO_REASONS, MESA_NO_REASON_LABEL, MESA_OK_TAG, MESA_FIX_TAG, MESA_RETIRED_TAG, MESA_TIME_FIELDS, mesaNoSchema, mesaNoMotivos, mesaNoMotivosText, mesaTagsPatchSchema, mesaCambioSchema, mesaArreglarSchema, mesaGuardarArregloSchema } from './types/mesa.js'
export type { MesaNoReason, MesaNoInput, MesaTagsPatch, MesaRecipe, MesaRecipeKind, MesaQueue, MesaTimeField, MesaCambio, MesaCambioVisto, MesaPropuesta, MesaArreglarInput, MesaGuardarArregloInput, MesaArreglo } from './types/mesa.js'
