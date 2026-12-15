# Cooking Mode

Hands-free, fullscreen step-by-step cooking experience driven from a recipe.

## User Capabilities

- Users can enter cooking mode from any recipe detail view via the "Empezar a cocinar" button (sticky bottom action bar on mobile, action row on desktop)
- Cooking mode opens fullscreen, hides bottom navigation, and keeps the screen on while active (Wake Lock)
- Users see one preparation step at a time, in large readable type
- Users can swipe (or tap arrows) to advance to the next step or go back
- Users see the index of the current step ("3 / 6") and a thin progress bar
- Users see the ingredients used in the current step inline, with the live-scaled quantity (e.g. "cebolla · 200 g")
- Users can tap any ingredient in the current step to mark it as added (visual checkmark, persists for the cooking session)
- Users can start a per-step countdown timer when the step has a duration; the timer announces completion with sound + haptic and unlocks the swipe to the next step visually
- Users can pause/resume the timer
- Users see the step temperature and technique (when present) as small badges next to the step header
- Users can switch the diners count from inside cooking mode without losing their place; quantities re-scale live
- Users can exit cooking mode at any time; the wake lock is released and the app returns to the recipe detail — going back to it when cook mode was opened from it, so the recipe's «Volver» then goes where the recipe came from (the menu on its week…), not back into cook mode (2026-12-11); opened from elsewhere (Mimo, «Cocinar»), the recipe takes cook mode's place. «Terminar» from the menu goes back to the menu the same way (see [PWA](./pwa.md), «its own way back»)
- On the last step «Siguiente» becomes **«Terminar»** (PRO-110): it records the dish as cooked (`POST /cook-logs` with the servings, so the pantry auto-decrement applies), asks «¿Qué tal?» when the API says so (see [Cook log](./cook-log.md)) and returns to the recipe detail. **From the menu** (`?menu=&day=&meal=` in the URL, `lib/cookHref.ts`, PRO-1108): the log carries that `menuId` / `dayIndex` / `meal`, the slot is marked eaten (`PATCH /menu/:menuId/day/:day/meal/:meal` `{ eaten: true }`, «✓ Comido» on /menu) and «Terminar» (or closing «¿Qué tal?») goes back to `/menu`; the X still returns to the recipe. It's the growth line's «primer acierto» (D-158), seen as `meal_cooked` with `fromMenu`
- A persistent "ingredients checklist" panel is reachable with one tap and shows the full ingredient list with checkmarks across all steps

## Display

- Step text uses display typography sized for at-arm's-length reading (≥ 1.4rem on mobile)
- Skin: "D · Luz y foto" (see [Design System](./design-system.md)) — paper background, a large solid-terracotta step number ("03") above a small "Paso 3 / 6" label, ink timer pills, no green
- Each step's `temperature` (e.g. "180 °C") and `technique` (e.g. "sofreír") render as compact pills above the text, next to the timer
- Inline ingredient chips are derived from `step.ingredientRefs` and look like the recipe detail's chips: name, then the quantity ("cebolla · 200 g"). When an ingredient is referenced multiple times in the recipe, the chip shows the quantity intended for that step (split equally across step references unless otherwise specified). A checked chip is struck through with an ink check
- The diners control is the same pill stepper as the recipe detail ("− 4 raciones +")
- The next-step preview is hinted (faded next instruction below the active one) so the user can read ahead while finishing the current task
- On desktop (`lg+`) the step splits into two columns (max 1180 px): step number, pills and text on the left; a card with the step's ingredients and "A continuación" on the right. The ingredients checklist opens as a centred dialog there (bottom sheet on mobile)

## Timers

- A timer button appears only on steps with `step.durationMin` set
- Multiple timers can run concurrently (e.g. step 3 says "hornear 30 min", step 4 starts in parallel) — visible as floating chips at the top
- When a timer fires:
  - The phone vibrates (Vibration API)
  - A soft chime plays (respects the OS silent switch — no override)
  - A persistent banner appears at the top until the user dismisses it
- Timers persist if the user backgrounds the app and resumes (timestamp-based; not interval-based)

## Scaling Inside Cooking Mode

- The diners count carried over from the recipe detail is the source of truth
- Adjusting it inside cooking mode immediately re-renders all inline quantities and the ingredients panel
- Already-checked ingredients stay checked (the user's intent doesn't change just because they recalibrated)

## Wake Lock

- A `screen` Wake Lock is requested on entry; released on exit, on backgrounding the tab for > 30 s, or on user-initiated exit
- Failure to acquire the lock is silently tolerated (older browsers); the rest of the experience still works

## Constraints

- Cooking mode is **read-only**: it never mutates the underlying recipe
- The session state (current step, timers, checklist) is held in memory; closing the tab discards it (no persistence)
- The user must have at least one step in the recipe; recipes with zero steps cannot enter cooking mode
- Cooking mode does not require auth: signed out it works for catalogue recipes (public chrome, no Mimo hands-free button — there is no MimoProvider, `useOptionalMimo`); signed in, any user with access to the recipe can use it
- Cooking mode must remain fully usable in landscape and with one hand (large hit targets, primary controls within thumb reach)

## Voice control integration

The assistant can drive the cooking shell hands-free via three skills: `start_cooking_mode` (navigates to `/recipes/:id/cook`), `set_timer` (starts a per-step timer through the existing `useStepTimers` API), and `cooking_step` (advances or repeats the current step). The bridge is a tiny pub/sub bus at [`apps/web/src/lib/cookingCommands.ts`](../apps/web/src/lib/cookingCommands.ts) that `CookingShell` subscribes to on mount; if no shell is active when a command is emitted, it silently drops (the assistant has already given the confirmation). The producer is Mimo (`components/mimo/MimoProvider.tsx`): typed or spoken, any reply with `uiHint: 'cooking_navigate'` routes to the cook page, and `cooking_timer` / `cooking_step` are emitted on the bus.

In cook mode the Mimo button sits above the step controls (`z-110`) and the panel suggests «Siguiente paso», «Pon un temporizador de 10 minutos», «¿Por qué paso voy?». Mimo knows which recipe is being cooked (hidden page-context note, see [Advisor](./advisor.md) → Page context). For hands-free cooking, the shell's scaler row has a **«Mimo, manos libres»** pill (`data-testid="cook-handsfree"`, `aria-pressed`; ink when on, signed-in users with a mic only). It opens Mimo listening in hands-free mode (`open({ listen: true, handsFree: true })`). In cook mode a silence does **not** end hands-free: Mimo listens again after each reply and after each silence, without sending empty audio to transcribe. It ends when the user taps the pill or the panel's «Manos libres» again, taps «Parar» (in the panel or, with the panel closed, in Mimo's hands-free bar above the step controls, PRO-1034), or leaves `/cook` (any navigation, including the back button) when it was started there. A «Parar» tapped right after opening (before the mic starts, 150 ms later) cancels that start, so the mic never turns on (PRO-79). A broken mic (no permission, no device) also ends it. Outside cook mode hands-free ends after 5 minutes of silence (PRO-1034). The rule lives in `lib/mimoHandsFree.ts` (see [Voice (Mimo)](./voice-mode.md)).

## Related specs

- [Recipes](./recipes.md) — the data model that drives cooking mode (`step.durationMin`, `ingredientRefs`, scaling)
- [Voice (Mimo)](./voice-mode.md) — talking to Mimo hands-free while cooking
- [Advisor](./advisor.md) — the skills (`start_cooking_mode`, `set_timer`, `cooking_step`) and the bus the shell subscribes to
- [PWA](./pwa.md) — Wake Lock and Vibration are scoped to PWA-class features
- [Design System](./design-system.md) — typography and chip styles

## Source

- [apps/web/src/app/recipes/[id]/cook/page.tsx](../apps/web/src/app/recipes/[id]/cook/page.tsx) — cooking mode route
- [apps/web/src/components/cooking/CookingShell.tsx](../apps/web/src/components/cooking/CookingShell.tsx) — fullscreen shell, gestures, wake lock, vibration + Web Audio chime on timer expiry
- [apps/web/src/components/cooking/StepCard.tsx](../apps/web/src/components/cooking/StepCard.tsx) — large-type step view with badges + inline ingredient chips
- [apps/web/src/components/cooking/StepTimer.tsx](../apps/web/src/components/cooking/StepTimer.tsx) — per-step countdown with pause/resume
- [apps/web/src/components/cooking/ChecklistPanel.tsx](../apps/web/src/components/cooking/ChecklistPanel.tsx) — full-recipe ingredient checklist drawer
- [apps/web/src/hooks/useWakeLock.ts](../apps/web/src/hooks/useWakeLock.ts)
- [apps/web/src/lib/mimoHandsFree.ts](../apps/web/src/lib/mimoHandsFree.ts) — «Manos libres» rules in cook mode (silence → listen again, leaving `/cook` → off)
- Tests: `apps/api/src/tests/mimoHandsFreeCook.test.ts`; e2e `apps/web/e2e/cook-handsfree.spec.ts`
- [apps/web/src/hooks/useStepTimers.ts](../apps/web/src/hooks/useStepTimers.ts)
