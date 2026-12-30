# Pantry

**Status:** PR 11 shipped.

The household-shared register of "what we have at home" — with real quantities, units, and optional expiry dates. Each entry is either tied to a catalog ingredient (`ingredient_id` set, enabling auto-decrement on cook) or a free-text item the user typed in.

This is separate from the legacy `inStock` boolean inside `shopping_lists.items`, which only said "yes/no" without quantities. Pre-PR-11 pantry behaviour is unchanged; PR 11 layers a real register on top.

## User Capabilities

- A logged-in user can open the pantry on the «Cocinar» page (`/cocinar#despensa`, PRO-1107; out of the bar since 2026-12-11; `/profile/pantry` redirects there and Perfil's «Despensa» links there) and see every item in the household pantry with current quantity + unit + (optional) expiry.
- Add a manual item via the inline form (name + qty/unit + optional expiry).
- Add a catalog-linked item by providing `ingredientId` — the second add for the same (household, ingredient) **adds to the existing quantity** instead of duplicating the row (real upsert via manual SELECT-then-UPDATE because Postgres `ON CONFLICT` won't bind to a partial unique index).
- Edit qty inline in the row (blur to save, Enter to commit). Expiry is edited from the row's "···" sheet (date field, saved on blur or when the sheet closes).
- Delete any row (row "···" sheet → "Quitar de la despensa", with a confirm).
- **Auto-decrement on cook**: when anyone in the household calls `POST /cook-logs` for recipe X, the pantry row of every recipe ingredient (its catalogue row, else a hand-written row with its name, PRO-1550) is deducted by `recipeIngredient.quantity × scaleFactor`, converted to the row's unit, where `scaleFactor = cookedServings / recipe.servings`. `cookedServings` is the body's `servings`; without it, a meal of the menu (`menuId` + `dayIndex` + `meal`: the web's «Ya la hemos hecho», Mimo's `log_cooked`) cooks the rations the menu shows for it (`batchServingsOf`), and a leftover or táper meal deducts nothing; otherwise 1 (the recipe as written). Rows of ingredients not in the recipe are never touched. Best-effort: the decrement runs in a `try/catch` and never blocks the cook-log insert; the response includes a `pantry: { updatedRowIds, skipped }` summary.
- **Mimo** (PRO-1550): a cooked or eaten dish is `log_cooked` (the recipe's amounts), never `update_pantry`. `update_pantry` `remove` with a quantity takes out only that amount (same unit, or g/ml from a kg/l row; another unit changes nothing); without one («se acabó el aceite») it takes the row out.
- **Where it is** (PRO-228, D-069): every row is in the **Nevera**, the **Congelador** or the **Despensa** (`location`, default «despensa»; rows from before are «despensa»), with the date it went in (`storedAt`; older rows show `created_at`). The add form has **«Dónde está»**; the list is **grouped by place** (Nevera → Congelador → Despensa, empty groups hidden, `groupPantryByLocation` in `@ona/shared`; header «En casa · N»); a freezer row says «En el congelador desde el 2 de octubre»; the row's «···» sheet has «Dónde está» chips to move it. A real move restarts its date; choosing the place it's already in keeps it. Mimo does the same: `update_pantry` and `mark_in_stock` take `location` («he congelado 4 pechugas»), and `get_pantry_stock` says «[congelador desde …]» / «[nevera]».
- **Repaso mensual del congelador** (PRO-228): once a month (calendar month, Madrid), on a Sunday 11:00–13:59, when something has been in the freezer for **4 weeks or more** (`freezerItemsDue`, `FREEZER_REVIEW_MIN_DAYS` = 28, used-up rows out), Mimo writes by WhatsApp «En el congelador tienes: - Merluza (4 u), desde el 2 de octubre … ¿Lo meto en el menú de estas semanas?» [Sí, mételo] [Ahora no] (kind `freezer_review`, written from its guide, see [WhatsApp](./whatsapp.md)). It is **priority 2** of the weekly cap of messages (`FREEZER_REVIEW_PRIORITY`, PRO-215: «lo que se estropea») and spends one message of it like any proactive message. «Sí, mételo» → Mimo's `plan_freezer_items`: one thing per day from tomorrow over the next 14 days, in the dinner (else lunch) of an existing menu — never a locked meal, a leftover, a freezer dish or a skipped day. A catalogue ingredient gets a recipe that uses it and fits the household (`findRecipesWithWhatIHave`: allergies, diets, dislikes), which replaces that meal's dish (`PUT …/meal/:meal { recipeId }`); a hand-written cooked táper («táper de lentejas», or exactly a recipe's name) goes in as that recipe «Del congelador» (adds nothing to the list). Weeks with no menu are said, never generated; things with no recipe or no free meal are listed as not placed.
- **What's left in the fridge** (PRO-229): before generating the week, «¿Qué te queda en la nevera?» (the /menu step and the Sunday WhatsApp message, text or photo) is read by Claude (PRO-295) into foods with quantity linked to the catalogue, and each goes in as a «nevera» row («pollo asado» 0.5 u, «huevos» 4 u); what isn't food («pues mira», «me sienta fatal») never enters, and a linked food already in the despensa gets the quantity said now and moves to the fridge. An allergy or intolerance in that text is asked about before generating (see [Menus](./menus.md)). For a week those rows weigh in the menu (see [Menus](./menus.md) → «¿Qué te queda en la nevera?»).
- Expiry pill on each row: solid terracotta-deep ("Caducado dd mmm") if past, pale terracotta ("Caduca dd mmm") if within 3 days, neutral otherwise.

## Data Model

`pantry_items`:

| column | type | notes |
|---|---|---|
| `id` | uuid pk | |
| `household_id` | uuid → households | scope key, NOT NULL |
| `ingredient_id` | uuid? → ingredients | NULL for manual free-text rows; ON DELETE SET NULL |
| `name` | text | required, ≤ 80 chars |
| `quantity` | real | non-negative; default 0 |
| `unit` | text | `g \| ml \| u \| cda \| cdita` (also accepts `kg \| l` at the route for convenience; stored as-given) |
| `expires_at` | date? | YYYY-MM-DD, null = no expiry |
| `location` | text | `nevera` / `congelador` / `despensa` (PRO-228, migration `0079_pantry_location`), NOT NULL default `despensa` |
| `stored_at` | timestamptz? | when it went into that place (PRO-228); null = `created_at` |
| `last_updated_at` | timestamptz | bumped on every edit + every auto-decrement |
| `created_at` | timestamptz | bookkeeping |

Indexes:
- `idx_pantry_items_household` on `(household_id)`.
- `uq_pantry_items_household_ingredient` — **partial unique** on `(household_id, ingredient_id) WHERE ingredient_id IS NOT NULL`. Prevents catalog-ingredient duplicates per household; free-text rows (NULL `ingredient_id`) can repeat by name.

## REST Surface

| Method | Path | Notes |
|---|---|---|
| GET | `/pantry` | List household pantry rows, ordered by name. `?location=nevera`, `congelador` or `despensa` filters by place (400 otherwise) |
| POST | `/pantry` | Add. Body: `{ name, quantity?, unit?, ingredientId?, expiresAt?, location? }` (a merge into an existing catalogue row with another `location` moves it). When `ingredientId` is present, idempotently merges into the existing row (adds quantities); otherwise inserts a new free-text row |
| PATCH | `/pantry/:id` | Partial update: `name?`, `quantity?`, `unit?`, `expiresAt?`, `location?`, `storedAt?` (YYYY-MM-DD) |
| DELETE | `/pantry/:id` | Hard delete |

All four routes are auth-only and household-scoped. Any household member can read or write.

## Auto-decrement Algorithm

When `POST /cook-logs` is called:

1. Resolve `householdId = getPrimaryHouseholdId(userId)`. Bail silently if missing.
2. Resolve `cookedServings`: the body's `servings`; else, for a menu meal, `menuMealCook` (the menu's rations for it; a leftover or táper → nothing deducted); else none.
3. Resolve `scaleFactor = cookedServings / recipe.servings`. Defaults to `1` without `cookedServings`.
4. Load every `(ingredient_id, name, quantity, unit, density, unit_weight)` from `recipe_ingredients × ingredients` for the recipe, and every pantry row of the household.
5. `planPantryDeduct` (pure): for each recipe ingredient, its row (`pantryRowForIngredient`: same `ingredient_id`, else a row with no `ingredient_id` and the same name, plural and a trailing «(…)» aside). No row → `skipped`. The amount goes to the row's unit (`amountInPantryUnit`: kg/l rows count in g/ml; g ↔ ml ↔ u ↔ cda/cdita through density and unit weight, as the shopping list does); `pizca`, `al_gusto` or no conversion → `skipped`, the row untouched. Then `applyPantryDeduct` on what is left (an ingredient in two sections takes both).
6. UPDATE the changed rows; return `{ updatedRowIds, skipped }`.

### `applyPantryDeduct` rules (pure, unit-tested)

| Case | Result |
|---|---|
| `deduct.quantity ≤ 0` | no-op (`changed: false`) |
| `current.quantity ≤ 0` | no-op ("pantry empty") |
| `current.unit !== deduct.unit` | no-op ("unidad X no coincide con la despensa (Y)"); the caller converts first (PRO-1550) |
| units match, `deduct < current` | `newQuantity = round3(current - deduct)`, `changed: true` |
| units match, `deduct ≥ current` | `newQuantity = 0`, `changed: true` |

Numeric rounding uses `Math.round(x * 1000) / 1000` to dodge 0.999… artefacts from JS floats.

## Constraints

- Auto-decrement is **silently lossy** when the units don't convert (no density or unit weight, `pizca`, `al_gusto`). The cook-log response surfaces `skipped`; the UI ignores it.
- The cook-log insert always succeeds even if the pantry update throws (`try/catch` around the decrement block). Pantry consistency is best-effort; the cook log is canonical.
- One row per catalogue ingredient (partial unique index): «pollo» can't be in the fridge and the freezer at once; adding it with another place moves the row.
- The partial unique index means `onConflictDoUpdate` doesn't bind — we do a manual SELECT-then-INSERT-or-UPDATE in `addPantryForUser`. Two round-trips, totally fine for this surface volume.
- `unit` is validated against the buyable-unit set + `kg` + `l` at the route. The schema stores whatever the client sends (no normalization); the cook-time deduction converts (PRO-1550).

## Related specs

- [Household](./household.md) — scope policy.
- [Cook Log](./cook-log.md) — the trigger surface for auto-decrement; cook-log POST returns the pantry diff in its response body.
- [Shopping](./shopping.md) — the legacy `inStock` boolean inside `shoppingLists.items` is independent of `pantry_items`. A future PR will reconcile them ("cook from pantry" — PR 12).

## Source

- `apps/api/src/db/schema.ts` — `pantryItems`
- `apps/api/src/db/migrations/0016_pr11_pantry_items.sql` — table + partial unique index
- `apps/api/src/services/pantryStore.ts` — `applyPantryDeduct`, `decrementPantryForRecipe`, `resolveCookScale`, CRUD helpers
- `apps/api/src/routes/pantry.ts` — REST surface
- `packages/shared/src/types/pantry.ts` — `PANTRY_LOCATIONS`, `groupPantryByLocation`, `freezerItemsDue` (PRO-228)
- `apps/api/src/db/migrations/0079_pantry_location.sql` — `location` + `stored_at`
- `apps/api/src/services/whatsapp/freezerReview.ts` — monthly review message · `apps/api/src/services/assistant/freezerSkills.ts` — `plan_freezer_items`
- `apps/api/src/tests/pantryFreezer.test.ts`, `pantryLocationRoute.smoke.ts`, `apps/web/e2e/pantry-locations.spec.ts`
- `apps/api/src/routes/cookLogs.ts` — calls `decrementPantryForRecipe` post-insert
- `apps/api/src/tests/pantryDeduct.test.ts` — 6 cases for the pure helper
- `apps/api/src/tests/pantryCookDeduct.test.ts`, `cookLogPantry.smoke.ts`, `mimoPantryUse.test.ts` — what cooking takes out (PRO-1550)
- `apps/web/src/hooks/usePantry.ts` — TanStack hooks
- `apps/web/src/components/pantry/PantryManager.tsx` — management UI, shown in `apps/web/src/app/cocinar/page.tsx`
- `apps/web/src/app/profile/pantry/page.tsx` — redirect to `/cocinar#despensa`
- `apps/web/src/app/cocinar/page.tsx` — the pantry's only home (Perfil has no link to it since PRO-1202)
