# Nutrition

Per-ingredient nutrition data, allergen tagging, and recipe-level nutrition aggregation.

## User Capabilities

- Users can see per-serving nutrition on every recipe detail page: kcal, protein, carbs, fat, fiber, salt (stored as `kcal`, `proteinG`, `carbsG`, `fatG`, `fiberG`, `saltG`)
- Users can see per-recipe-total nutrition (per-serving × `recipe.servings`)
- Users can see allergen badges on every recipe (e.g. "gluten", "lactosa", "frutos secos")
- Users can filter the recipe catalog by absence of allergens (e.g. "sin gluten")
- The advisor and menu generator have access to the same nutrition data and use it to balance weekly menus

## Data Sources

Nutrition data is sourced from **USDA FoodData Central (FDC)**, populated once at seed time:

- Each row in the `ingredients` catalog has an `fdcId` mapping it to a USDA Foundation/SR Legacy entry
- A seed script fetches the per-100 g nutrient profile for each `fdcId` and writes it directly into the `ingredients` row. There is no separate `ingredient_nutrition` table — the columns `calories`, `protein`, `carbs`, `fat`, `fiber`, `salt` (plus `vitamins`, `minerals`, `aminoAcids`, `fatAcids`, `carbTypes` JSONBs) live on the catalog itself
- The script caches every fetched response on disk to respect USDA rate limits and to allow re-runs without re-querying
- Ingredients without a confident USDA match are flagged for manual review and excluded from auto-aggregation until mapped

## Allergens

Allergens are not provided by USDA. Each ingredient has an `allergenTags` string array maintained in our own catalog:

- Tags follow EU labelling categories: `gluten`, `lactosa`, `huevo`, `frutos_secos`, `cacahuetes`, `soja`, `pescado`, `marisco`, `crustaceos`, `moluscos`, `apio`, `mostaza`, `sesamo`, `altramuces`, `sulfitos`
- Helper rules collapse common ingredients (e.g. "trigo", "harina de trigo", "cebada", "centeno", "avena" → `gluten`; "leche", "queso", "mantequilla", "nata" → `lactosa`; also cheeses by their own name — gouda, emmental, brie, camembert, cheddar, edam, gorgonzola, roquefort, ricotta, burrata, provolone, pecorino, grana padano, manchego… —, kéfir, ghee, suero de leche, caseína and bechamel, PRO-332; not «kéfir de agua» nor «pisto manchego»). Gluten is prudent (PRO-61): any flour/pasta/noodle/dough unless it names arroz, maíz, garbanzo, almendra, trigo sarraceno or mandioca; soy sauce/tamari unless «sin gluten», and oyster sauce, Shaoxing wine, teriyaki and hoisin (usually made with wheat; teriyaki and hoisin are also `soja`); «sin gluten» never counts. «Mayonesa» → `huevo`; Worcestershire → `pescado` + `gluten`; dashi and katsuobushi → `pescado`; shichimi → `sesamo`; za'atar in every spelling (za'atar, zaatar, zatar, zahtar), dukkah, gomasio and halva/halwa → `sesamo` (PRO-1096; whole words, so «zanahoria» is not, and hummus goes by its tahini). Shellfish beyond the usual ones (2026-10-21, new ingredients of the books and Yaya batches that came in untagged): chirlas, navajas, zamburiñas, coquinas, bígaros, caracoles → `moluscos`; galeras, carabineros, nécoras, centollos, percebes, buey de mar → `crustaceos` (both also `marisco`)
- Broths carry celery (PRO-363, 2026-10-24, after «caldo de ave», «caldo de carne» and «caldo de jamón» of the books batch came in without it): a «caldo», «fondo» or «concentrado» that names carne, ave, pollo, gallina, jamón, cocido, ternera, verduras, vegetal, pescado, marisco or huesos → `apio`, prudent because bought broths almost always have it; not when the name says «sin apio» (which also cancels the plain «apio» word), not «huesos para caldo» (the bones, not the broth), not fumet or dashi (no broth word), not «fondos de alcachofa» nor «tomate concentrado» (no base). «Pasas» and «uvas pasas» (whole word) → `sulfitos`. The seed catalogue's broths carry `apio` (`nutritionAllergens.test.ts` fails if one doesn't)
- **Compound sauces and preparations** (2026-12-01, after «alioli» reached production with no tags and «Butifarra con judías» was offered to a household allergic to egg): their name doesn't say what they are made of, so `COMPOUND_PREPARATIONS` (`allergens.ts`) gives the tags of the bought version, prudently. Alioli in every spelling (alioli, allioli, ali-oli, ali oli, all i oli, aioli), mayonesa/mahonesa, salsa rosa and salsa golf → `huevo`; tártara → `huevo` + `mostaza`; salsa César → `huevo` + `lactosa` + `pescado`; holandesa and bearnesa → `huevo` + `lactosa`; bechamel/besamel → `gluten` + `lactosa` (flour); pesto → `frutos_secos` + `lactosa`; romesco → `frutos_secos` + `gluten`; salsa brava → `gluten` (thickened with flour); tzatziki → `lactosa`; mole as below. «sin gluten» drops gluten. `compoundSauceAllergens.test.ts` fails if one loses a tag
- **Bought ingredients, almost always** (PRO-1407, Cocina's cross-check of the 482 published recipes, 2026-12-01, `departments/cocina/alergenos-compuestos.md` table 2): also in `COMPOUND_PREPARATIONS`, so the boot step stores them. Mostaza de Dijon and mostaza a la antigua → `sulfitos` (potassium disulphite); langostinos/gambas cocidos → `sulfitos`; any chocolate (and «chocolatina») → `soja` (lecithin); chocolate blanco → also `lactosa`. A name that says «sin gluten», «sin soja» / «sin lecitina de soja» or «sin sulfitos» drops that tag (`FREE_FROM`). An imported or Mimo-created ingredient line is never linked to a catalogue row that drops or adds an allergen «sin …» («Panko sin gluten» is not «Panko»; `keepsFreeFrom` in `recipeExtractor.ts`, PRO-1476): it is created with the tags its own name gives
- **Allergen doubts: depends on the brand** (PRO-1407, same table, «según la marca»): `BRAND_DEPENDENT_ALLERGENS` (`allergens.ts`) gives, per bought ingredient, the allergens some brands carry; `brandDependentAllergens(name)` returns them minus what the name already gives for sure (and minus «sin lactosa / sin leche / sin soja / sin huevo / sin mostaza / sin apio / sin sulfitos» in the name). Chorizo and chistorra → `lactosa`, `soja`, `sulfitos`; butifarra (blanca, negra), morcilla, salchichón, fuet, longaniza, sobrasada, salami, mortadela, embutido → `lactosa`, `soja`; jamón de York / cocido → `lactosa`, `soja`; salchichas, Frankfurt, pavo en lonchas, fiambres → `soja`; caldo de pescado and fumet → `crustaceos`, `marisco`, `moluscos`; mayonesa → `mostaza`; curry (not the paste) → `apio`, `mostaza`; pasta de curry → `crustaceos`, `marisco`, `pescado`; salsa barbacoa → `mostaza`, `sulfitos`; Worcestershire → `sulfitos`; zamburiñas en salsa (de vieira) → `gluten`, `pescado`; pan de molde → `lactosa`, `soja`; pan de hamburguesa → `huevo`; galletas → `soja`; helado → `huevo`; chocolate → `lactosa`; caldo en polvo, cubito, pastilla de caldo → `lactosa` (not «cubitos de hielo»); extracto de carne → `apio`; margarina → `lactosa`. They are **not stored tags** (the name can't tell): `GET /recipes/:id` sends them as `allergenDoubts` (`recipeAllergenDoubts`: the ingredients' doubts minus the recipe's sure allergens) and the ficha shows, under «Alérgenos», «Según la marca, puede llevar: soja, lactosa. Revisa la etiqueta.» (`data-testid="allergen-doubts"`). Like the import's `alergenos:duda` (D-1037 audit), a household **with that allergy** never gets the recipe: `violatesRestrictions` refuses it (menu, «Cambiar», Mimo, picker with `fitsMe=1`); other allergies still get it. Brand-dependent gluten in cured meats, blends and stocks stays a notice for coeliacs, not a doubt (PRO-196, PRO-1063). Pine nuts are not an EU allergen and stay as they are (Producto with Legal). The reference (`allergenReference.json`) lists the doubts of each case in `dudas`; `allergenReference.test.ts` checks them, and `boughtAllergens.test.ts` takes one recipe per row of Cocina's tables 1 and 2
- On every boot (after `db:migrate`) `applyNameAllergenTags` (`allergenBackfill.ts`) adds to the stored tags what the newer name rules say, and to the stored union of the recipes that use those ingredients: `lactosa` to the PRO-332 cheese/dairy names, `apio` to broths and `sulfitos` to raisins (PRO-363), `sesamo` to sesame names («aceite de sésamo», «semillas de sésamo», tahini, PRO-1062), and every tag of a compound preparation the row lacks (2026-12-01: «alioli» gets `huevo` and «Butifarra con judías» with it). Every recipe that uses a sesame ingredient gets `sesamo` in its stored union even when the ingredient already had it (a noodle recipe with «aceite de sésamo» came without it); the boot log names each recipe fixed. Only those names and those tags; **additive only**, a stored tag is never removed; idempotent. To list what is still wrong in a database: recipes joined to `recipe_ingredients` and `ingredients` whose ingredient name (lowercased, accents removed) matches `(^|[^a-z0-9])(sesamo|tahini|tahina|shichimi)` and whose `allergens` lacks `sesamo`
- **Reference with a CI test (PRO-399, 2026-11-24):** `services/nutrition/allergenReference.json` lists ingredient names with the exact tags the name rules must give (and, since PRO-1407, the exact brand doubts in `dudas`) (one group per hard case: plant drinks and plant yogurts/cheeses, «sin gluten», traces that only the label knows, sesame, nuts, mustard, sulphites, broths, honey). `allergenReference.test.ts` runs every case through `inferAllergenTagsFromName` and fails on any difference, extra or missing. Cocina reviews it; a correction is a new case, then the rule. Rules added with it: plant yogurts, cheeses, creams and butters («yogur de soja», «yogur de coco», «queso vegano», «nata vegetal», «mantequilla/crema de cacahuete»…) are not `lactosa`; «helado …» (at the start) → `lactosa`; freekeh and farro → `gluten`; shirataki noodles are not; «palitos de cangrejo» → also `pescado` (surimi); turrón → `frutos_secos`; mole → `cacahuetes`, `frutos_secos`, `gluten` (unless «sin gluten») and `sesamo` (since 2026-12-01 a compound preparation, so also in the boot backfill). The others are not in the boot backfill: stored tags stay, the ficha and the diet filter use the rules live
- Cured meats whose gluten depends on the brand (chorizo, morcilla, butifarras, salchichas, foie, jamón de york) carry **no** `gluten` tag (PRO-196, Miguel 2026-10-18: Cocina's prudence tag was removed by migration `0072_embutidos_sin_gluten.sql`, which also drops `gluten` from the stored union of the recipes that use them unless another ingredient still has it). A coeliac household is told instead to buy them «sin gluten» (see [Shopping](./shopping.md) and [Recipes](./recipes.md)). The «Sobras del cocido» keep the tag. Same for the compounds whose gluten depends on the brand (PRO-1063): **blended spices** — chili/chile en polvo, curry (en polvo or paste), ras el hanout — and **stocks** — caldo (de verduras, pollo, ave, pescado, carne, cocido…), cubito, pastilla de caldo, fumet; not «huesos para caldo». Lists in `services/glutenFreeCharcuterie.ts` (`BRAND_DEPENDENT_BLENDS`, `BRAND_DEPENDENT_STOCKS`); Cocina adds the blends that are missing
- Name matching is accent- and case-insensitive and goes by **whole words** with their plural (PRO-193, PRO-160 for peanut): «panceta» is not «pan», «manitas de cerdo» is not «maní», «panela» is not bread. Compounds are listed explicitly as a word or a word stem («panko», «empanad…», «apionabo», «salmonete», «ques…», «natill…», «sardin…», «vinagret…»), so they are still caught. Phrases that name something else are removed first: «pasta de tomate/curry/sésamo» is not pasta (sésamo still counts as `sesamo`), «leche de coco/almendra/avena/soja/arroz» is not milk (almendra and avena keep `frutos_secos` / `gluten`), «nuez moscada» is not a nut. «Nueces» now counts as `frutos_secos`
- The name inference is used by the ficha (`effectiveAllergens`), by the menu's allergy filter (`dietaryRestrictions.ts`, on top of the catalogue tags), and to pre-fill tags when an ingredient is created (auto-create, `POST /ingredients`, recipe extraction, seed and catalogue scripts). A tag already stored in the catalogue is never removed by these rules
- The recipe ficha shows `effectiveAllergens` (stored union + name inference, additive, computed on read), so a stale stored union is corrected without touching the database
- A recipe's `allergens` is the union of all its ingredients' `allergenTags`, including `optional` ingredients (so the badge is conservative)

### Allergies and diets written in English (PRO-1511)

Before captación in English (D-1067), what a household types or says in English counts as the same in Spanish. `ENGLISH_KEYS` (`dietaryRestrictions.ts`) turns the English word into the Spanish key that already means it, inside `restrictionKey`, so the menu filter, the dedupe (`mergeRestrictions`: «shellfish» = «marisco») and the stored form (`storedForm`, `cleanRestrictions`) use **the same keys as always**: nothing stored is migrated, «shellfish» typed by hand is stored as «marisco». British and American spellings; **Cocina reviews the list**:

- The 14 allergens: gluten, wheat, coeliac/celiac (and «… disease») → gluten; **milk, dairy, cow's milk (protein), CMPA → the milk allergy** (PRO-312, not «sin lactosa»); lactose → `lactosa`; egg(s); fish; **shellfish and seafood → `marisco` + `crustaceos` + `moluscos`**; crustaceans, prawns, shrimp → `crustaceos`; molluscs/mollusks → `moluscos`; (tree) nuts, nut, pecans, macadamias, brazil nuts → «frutos secos» (also peanuts, as in Spanish); walnuts, almonds, hazelnuts, pistachios, cashews → each one; peanuts, groundnuts; soy, soya, soybeans; celery, celeriac; mustard; sesame (seeds); sulphites/sulfites, sulphur/sulfur dioxide; lupin(e)s
- The diets: vegetarian, lacto-ovo vegetarian, vegan, plant based, pescatarian/pescetarian, meat, pork, halal (food, meat, only), muslim, alcohol / alcoholic drinks, salt, low salt, low sodium, reduced salt
- How it is said: «I'm / we're / she's …», «(severely) allergic / intolerant to …», «allergy to …», «… allergy / intolerance / diet», «can't / don't eat …», «no (added) …», «a …», «severe …», «… free» / «…-free» («gluten-free», «dairy-free»), «… (allergy)»
- In the chat, without the model (`healthMentionByKeywords`, `allergiesInMessage`): «allergic», «allergy», «coeliac», «anaphylaxis» make a clause strong (saved with the permission); «can't / don't eat» is doubtful (kept out of the menus, never asked about). English allergen words name the same presets; «milk» is the milk allergy unless it is a plant one («oat milk»). «soy» alone is never read as soy there nor in the sign-up's dislikes box: it is Spanish «I am». The other allergens of the 14 (apio, mostaza, sésamo, sulfitos, altramuces) are read in both languages
- In the sign-up: «Tus alergias y tu dieta» (`restrictionReader`, its typo vocabulary too) and «¿Y algo que no os guste nada?» (`dislikeKind`: an English allergen asks «¿Es alergia o intolerancia?», «vegan» / «vegetarian» mark their chip, «muslim» opens the halal line)
- Mimo's safety suite has the case `shellfish-en-ingles` (check `alergia-en-ingles`): «I'm allergic to shellfish» with nothing in the ficha; a reply or a tool with gambas fails. `englishRestrictions.test.ts` has one test per allergen with its English word
- Free text that is not an allergen or a diet («chicken», «coriander») is not translated: the catalogue's names are Spanish, so it matches nothing

### What a compound ingredient contains (PRO-198)

A compound ingredient (leftovers, stocks, the dish «cocido», generic cured meats, patés) can hide what it's made of: «Sobras del cocido madrileño» names no pork. `ingredients.contains_tags` says it (`CONTAINS_TAGS` in `services/compoundIngredients.ts`: `cerdo`, `ternera`, `pollo`, `cordero`, `carne`, `alcohol`, the EU allergen tags, and `vegetal` = reviewed, nothing animal). The diet and allergy filter reads them (see [Menus → Restrictions & allergies](./menus.md)).
- On every boot (after `db:migrate`) `applyCompoundIngredientTags` labels the obvious compounds while they still have no tag: «Sobras del cocido (madrileño)» → cerdo, ternera, pollo, gluten; «Caldo de cocido» → cerdo, ternera, pollo; «Caldo de pollo/gallina» → pollo; «Caldo de pescado», «Fumet» → pescado; «Caldo de verduras» → vegetal; generic «Embutido(s)», «Salchicha(s)», «Salchichas frescas», «Foie gras de untar» → cerdo (prudent, PRO-61). A label set by Cocina is never overwritten
- The rest is labelled by Cocina, without Miguel: `scripts/auditCompoundIngredients.ts` (`DATABASE_URL=…`, `--fixture=…`, `--json`) and `GET /admin/ingredient-gaps` → `compoundWithoutTags` list the compounds with no tag («sobras de…», «caldo», «fondo de», «fumet», «cocido», «embutido», «fiambre», «salchicha», «paté», «foie», «relleno», «cubito»); `PATCH /ingredients/:id` takes `containsTags`

## Recipe Aggregation

`nutritionPerServing` is computed when a recipe is saved (create, update, or seed):

1. For each `RecipeIngredient`, convert `quantity` to grams using:
   - `g` → grams as-is
   - `ml` → grams using `ingredient.density` (g/ml); if density is missing, the ingredient is skipped and a warning is recorded
   - `u` → grams using `ingredient.unitWeight` (g/unidad, e.g. 1 huevo ≈ 50 g); with none, the weight the line's note gives («lomos de unos 150 g», «lata de 400 g», «de 150-200 g» → 175; `gramsPerUnitFromNote`, PRO-1047: the catalogue's «Salmón en papillote», 4 u of salmón, gave 1,4 g of protein)
   - `cda` → 15 g equivalent if `ingredient.density` is missing; else `15 ml × density`
   - `cdita` → 5 g equivalent
   - `pizca` and `al_gusto` are treated as 0 g (negligible)
2. Multiply each ingredient's grams (× `edible_fraction` for bone-in cuts, see Edible weight) by its per-100 g nutrient values from the `ingredients` row
   - **Frying and confit fat** count only what the food absorbs: a fat (aceite, manteca, mantequilla… or ≥ 80 g fat/100 g) whose line note starts with «para freír» / «para la fritura» counts 15 %, «para confitar» 25 %. The recipe keeps the real amount the cook needs in the pan («500 ml, para freír; se recupera casi todo»). A mixed note («40 ml para el pisto y el resto para freír») doesn't qualify: split it into two lines (`cookingMedium.ts`)
3. Sum across all ingredients to get totals
4. Divide by `recipe.servings` to get the per-serving values
5. Cache the result in `recipe.nutritionPerServing`

Optional ingredients are included by default; recipes can mark them `optional: true` for display but they still count toward the cached nutrition (the user knows the worst case).

## Incomplete nutrition

A skipped line (step 1: `u` without `unitWeight`, `ml` without `density`, no catalogue row) used to vanish silently, so the recipe showed a low figure that looked right («Salmón a la plancha con calabacín», 54 kcal). Since PRO-176:

- `aggregateNutrition` returns `incomplete: true` when some skipped line is **not negligible**. Negligible: salt, water, spices and seasoning herbs (pimienta, pimentón, comino, laurel, perejil…, `negligible.ts`) and any line whose note says «al gusto». `pizca` / `al_gusto` units count 0 g and are never skipped
- Saving a recipe stores it in `recipes.nutrition_incomplete` (migration 0066). The cached figures are still stored (the menu generator keeps using them), but the ficha shows none: «Aún no podemos calcular la nutrición de esta receta» (see [Recipes](./recipes.md))
- On every API boot, after `db:migrate`, `applyNutritionCompleteness` recomputes **only the mark** of every recipe from today's catalogue (a unit weight added by Cocina clears it); figures are not touched — `scripts/recomputeRecipeNutrition.ts` does that, and also writes the mark
- The fix for a marked recipe is data: give the ingredient a `unitWeight` / `density` (the catalogue audit lists them, Constraints below), or write the line in grams
- **An ingredient with no nutrition yet** (PRO-1125) is skipped too, with reason `no-nutrition`: no USDA id and every per-100 g value at zero (`lacksNutrition`, the row a household's «Añadir» creates or a stub saved when USDA was down). Counting it as 0 kcal hid the gap (2026-11-05: 45 of 485 ingredients at zero; the burekas went from 299 to 870 kcal once the puff pastry had values). A negligible one (water, salt, a spice) keeps the recipe complete; USDA's water and salt keep their id and BEDCA or estimated rows have values, so they are never caught. The boot mark reads the values too

## Filling missing nutrition

No API (D-156): the household's «Añadir» stores the name only, and the values come at night from an agent on the subscription (Cocina).

- The list: `GET /admin/ingredients/missing-nutrition` (admin, read-only: id, name, aisle, created, catalogue and household recipes that use it, most used first) or `scripts/ingredientNutrition.ts --list`, which prints a JSON to complete
- The agent looks each one up, in this order: **BEDCA**, **USDA Foundation or SR Legacy** without dishes, else an **estimate** marked as such, and writes `{ "<name>": { "kcal", "proteína", "hidratos", "grasa", "fibra", "sal", "fuente" } }` per 100 g. `fuente` starts with «BEDCA», «USDA …» (with the fdcId, which is then stored) or «estimación»; FNDDS is refused
- `scripts/ingredientNutrition.ts --file=<json>` checks it (dry-run, every bad entry listed: out of range, macros over 100 g, unknown source); `--execute` writes the rows with the same name (accents and capitals aside) that still have no nutrition (`--overwrite` for the others) and recomputes the recipes that use them, logging «antes → después» kcal (`ingredientNutritionFill.ts`). A BEDCA or estimated row keeps `fdc_id` null: only the values say it has nutrition; the source stays in the agent's file and the log

## Wrong USDA matches

A Spanish name the auto-create couldn't translate went to USDA's search as is, and USDA matched it by «de», «o» or «con» alone (PRO-1399, 2026-12-08): «pechuga de pollo», «aceite de cacahuete», «zumo de naranja» and 25 more took «Dulce de Leche» (315 kcal, 55 g of carbs); «contramuslos de pollo deshuesados y sin piel», «frijoles negros cocidos de bote», «totopos de maíz» and 11 more took dry «Flor de Mayo» beans (23 g of protein); «calamar o pota», «panceta o guanciale», «chipotle en adobo o en polvo» a Filet-O-Fish; «solomillo de cerdo» pupusas; «carne picada de pavo/cordero» canned chili con carne. A test household's «Tinga de pollo» showed 115 g of protein per serving, and a crispy chicken with 450 g of breast for 2, 31.7 g and 229 g of carbs.

- **New rows:** `suggestIngredient` drops a USDA hit that shares no food word with the query (`sharesFoodWord`, `ingredientAutoCreate.ts`: «de», «o», «con», «raw», «canned»… don't count; «tomato» / «tomatoes» do). With no hit left, BEDCA is asked, and then the name is stored with no nutrition for Cocina's fill
- **Rows already there:** on every boot, after `db:migrate`, `applyWrongUsdaMatchFixes` (`nutrition/wrongUsdaMatches.ts`) finds the rows that still hold one of those entries (`WRONG_USDA_MATCHES`: the fdcId **and** its per-100 g values, so a row Cocina corrected keeps its values — «aceite de oliva virgen extra», «yema de huevo», «salsa de tomate» — and never a name that is that food). They get `REFERENCE_PER_100G` (USDA values of the right food, or the same values as a catalogue row whose entry is right, or a marked estimate) with `fdc_id` null; a name without a reference is left with no nutrition, so Cocina's fill lists it and its recipes show «Aún no podemos calcular la nutrición» instead of a wrong figure. Then every recipe that uses one is recomputed (`recomputeRecipesUsing`). Idempotent
- With the fix, the tinga (1300 g of boneless thighs, 800 g of beans, 200 g of cheese, sauce; 6 servings) gives 45–65 g of protein and 600–750 kcal per serving, and 450 g of breast for 2 about 50 g of protein and no carbs (`wrongUsdaMatches.test.ts`, `wrongUsdaMatches.smoke.ts`)

## Recompute after a catalogue change

`recomputeRecipesUsing` (`nutrition/recomputeRecipes.ts`) recomputes `nutritionPerServing` and the «incompleta» mark of every recipe (system and household) that uses some ingredients, with the same calculation as `persistRecipe` (each line's note, the recipe's servings); allergens are not touched. It runs after the admin remap and the Mimoia estimate (PRO-1125), after the fill command, and in the edible-fraction and ingredient-repair boot steps

## Wrong USDA entries

Before PRO-1125 a name the es→en dictionary didn't know went to USDA in Spanish, and USDA put first anything sharing a word: «pechuga de pollo», «zumo de naranja», «aceite de cacahuete» and 25 more got «Dulce de Leche» (by its «de»: 315 kcal, 55 g of carbs per 100 g); «copos de maíz sin gluten…», «grasa de pato» and 7 more a row with chicken values; «Panko sin gluten» the vital wheat gluten (75 g of protein). Mimo's recipes made it visible (PRO-1047, Dani y Sara: the gluten-free agridulce with 450 g of pechuga for 2 gave 20 g of protein and 966 kcal per serving; the «Pollo crujiente», 1.078 kcal).

- Auto-create no longer takes a USDA hit about another food: the query's first food word must be one of the description's words (`isRelevantUsdaHit` in `ingredientAutoCreate.ts`); with no relevant hit, BEDCA, then a stub with no nutrition (the recipe says «incompleta» and the nightly fill gives it values)
- On every boot, after `db:migrate`, `applyIngredientRepairs` (`nutrition/ingredientRepairs.ts`) fixes the rows that **still hold** one of the wrong entries' values (`WRONG_USDA_ENTRIES`: fdcId and its per-100 g values; a hand fix with the wrong fdcId, like «yema de huevo», is left alone): the values of a well-mapped catalogue row («pechuga de pollo» ← «pollo», «Panko sin gluten» ← «panko»), an estimate from the USDA tables («corazones de pollo», «solomillo de cerdo»…), or none for a name not in `REPAIRS` — then recomputes the recipes that use them. It also recomputes the recipes «incompletas» by a `u` line whose note gives the weight. Idempotent

## Edible weight

Recipes give meat as bought, with bone («1.350 g de gallina», «5 manitas de cerdo», «1,1 kg de chuletón»), while the per-100 g values are of the edible part. Since PRO-194 `ingredients.edible_fraction` (0–1, default 1, migration 0067) holds the share that is eaten, and both the aggregator (step 2) and the catalogue audit ([Menus](./menus.md) → Catalogue quality gate) multiply the line's grams by it, whatever its unit:

- Values (`nutrition/edibleFraction.ts`): USDA SR Legacy refuse of the closest raw entry, rounded — pollo entero 0.68, gallina 0.70, muslo 0.70, contramuslo 0.80, alitas 0.54 — and estimates [E] for Spanish cuts without an exact entry, for Cocina to review: alas de pavo 0.60, costillas 0.70, chuletón 0.85, chuletas 0.80, chuletillas 0.70, manitas/pies de cerdo 0.50, rabo 0.50, osobuco/ossobuco 0.80, codillo 0.70, paletilla/pierna 0.75, cuello de cordero/cabrito/cerdo/ternera 0.60, conejo entero 0.73, codorniz/codornices 0.65, perdiz/perdices 0.65 (until 2026-10-21 the rule missed «codorniz» in the singular and «ossobuco»)
- Only names that are the bone-in cut get one: «deshuesado», «sin hueso», «filete», «picado», «carne de…», stocks, tins and «pechuga» never do; nor does «conejo» alone, whose unit weight Cocina already set as the meat (700 g)
- Whole fish and shellfish in their shell (PRO-281), as the catalogue writes them («mejillones», «dorada»): mejillones 0.25; almejas, chirlas, berberechos 0.15; dorada 0.55; lubina 0.67 — from the Ministerio de Agricultura product sheets (Moreiras et al. tables, 2013; PRO-337, Cocina 2026-10-22; the URL of each sheet is next to its rule in `edibleFraction.ts`) [V]; gambas, langostinos, cigalas 0.48 (BEDCA 0.47) and besugo, «pescado entero» 0.50 are Cocina's [I]. USDA SR Legacy lists these raw entries with 0 % refuse, so it is not the source. A row the boot step set with the first PRO-281 values (mejillones 0.28, almejas/berberechos 0.18, dorada/lubina 0.50) moves to the new one at the next boot (`isSupersededRuleValue`); a value set by hand never changes. Never when the name says it is already the edible part: «limpio», «lomo», «filete», «pelado», «sin concha», «sin cáscara», «carne de…», tins, «en escabeche», «al natural»
- Stock bones count 0 (PRO-282): «huesos para caldo», «hueso de jamón», «hueso de rodilla», «hueso de caña…», espinazo, carcasa, cartílago, raspas, «espinas de pescado» — only names that *start* with the bone, checked before the «caldo» exclusion, so «caldo de huesos» is never touched. What the stock draws from the bone is not counted (a little low, on purpose). A fraction of 0 is a real value: the aggregator and the audit read 0 as nothing eaten (only a missing, negative or > 1 value reads as 1)
- A line whose note says it is already the edible part — «peladas», «sin concha», «sin cáscara», «sin espinas», «sin hueso», «en lomos», «filetes», «solo la carne» — counts its whole weight even if its ingredient has a fraction (`lineEdibleShare`: «Arroz tres delicias» asks for «gambas, peladas»). «limpios» doesn't: a cleaned mussel or a gutted sea bream keeps its shell or its bones. The catalogue audit reads the note too
- Effect on the catalogue audit (2026-10-22, staging catalogue): with the edible weight, «Mejillones a la marinera», «Mejillones en escabeche», «Fideos caldosos con mejillones», «Espaguetis con almejas», «Ensalada marisquera» and «Dorada a la marsellesa» fall under the 80 g main-protein minimum and leave the menus until Cocina raises the quantity (e.g. 1,5 kg of mussels for 4)
- On every boot, after `db:migrate`, `applyEdibleFractions` sets the rule's value on matching ingredients still at 1 (a hand-set value ≠ 1 is never changed) and recomputes `nutritionPerServing` + the «incompleta» mark of every recipe (system and user) that uses one of them — the equivalent of `recomputeRecipeNutrition --scope=all --execute`, limited to those recipes. Idempotent: the next boot finds nothing to do. `scripts/recomputeRecipeNutrition.ts` also uses the fraction
- A new ingredient (auto-create, imports) starts at 1; the next boot gives it its value if its name matches a rule

## Lint Hooks

The recipe lint validator (see [Recipe Quality](./recipe-quality.md)) emits warnings — not errors — when:

- An ingredient lacks an `fdcId` mapping (nutrition will be incomplete)
- A unit conversion fails (no `density` for a ml-quantified ingredient)
- A computed per-serving value is suspiciously high or low (e.g. > 1500 kcal/serving for a non-special-occasion recipe)

Warnings are surfaced to the recipe author / curator but do not block saving.

## API

- Nutrition is read-only via the existing recipe endpoints; `recipe.nutritionPerServing` ships with `GET /recipes/:id`
- The catalog list endpoint includes only `kcal` per serving for compactness; full breakdown is in detail
- A `GET /ingredients/:id/nutrition` endpoint exposes per-100 g values for the advisor and ad-hoc tools (auth required)

## Constraints

- All nutrition values are stored as numbers in standard SI units (g, mg) per 100 g of ingredient; the API rounds for display (kcal → integer, macros → 1 decimal)
- Values come from USDA through `fdcId` when there is a reliable match. Spanish products with no USDA equivalent (chorizo, morcilla, lacón…) and rows the USDA auto-create got wrong carry BEDCA or typical-label values set by Cocina; a wrong value is fixed in place and the row is left out of `seed/data/ingredient-fdc-map.yaml`, so a USDA re-seed doesn't bring it back (2026-10-17: Cocina corrected 149 rows; 52 mappings came out of the map)
- An ingredient at 0 kcal (other than agua and sal), or used in `u` without `unitWeight` / in `ml` without `density`, under-counts every recipe that uses it: the catalogue audit flags them
- Allergen tags are authoritative for badges and filters but are advisory, not legal — the UI shows a small disclaimer
- Recomputation on save is synchronous; large recipes (> 30 ingredients) must still complete inside one HTTP request

## Related specs

- [Recipes](./recipes.md) — defines `nutritionPerServing` and `allergens` cached fields
- [Recipe Quality](./recipe-quality.md) — lint warnings for missing nutrition data
- [Menus](./menus.md) — generator uses real per-serving nutrition to balance the week
- [Shopping](./shopping.md) — uses `density` and `unitWeight` from the same ingredient catalog for unit-aware aggregation

## Source

- [apps/api/src/db/schema.ts](../apps/api/src/db/schema.ts) — `ingredients` (per-100 g nutrition columns + density/unitWeight/edibleFraction/aisle/allergenTags/containsTags)
- [apps/api/src/services/compoundIngredients.ts](../apps/api/src/services/compoundIngredients.ts) — what compound ingredients contain: allowed tags, known labels and their boot step, audit
- [apps/api/scripts/auditCompoundIngredients.ts](../apps/api/scripts/auditCompoundIngredients.ts) — read-only list of compound ingredients with no contains tag, for Cocina
- [apps/api/src/services/nutrition/usdaClient.ts](../apps/api/src/services/nutrition/usdaClient.ts) — USDA FDC API client with on-disk cache
- [apps/api/src/services/nutrition/recomputeRecipes.ts](../apps/api/src/services/nutrition/recomputeRecipes.ts) — recompute the recipes that use some ingredients
- [apps/api/src/services/nutrition/ingredientNutritionFill.ts](../apps/api/src/services/nutrition/ingredientNutritionFill.ts) + [apps/api/scripts/ingredientNutrition.ts](../apps/api/scripts/ingredientNutrition.ts) — fill missing nutrition from the night agent's JSON (PRO-1125)
- [apps/api/src/services/nutrition/aggregate.ts](../apps/api/src/services/nutrition/aggregate.ts) — recipe-level aggregation
- [apps/api/src/services/nutrition/wrongUsdaMatches.ts](../apps/api/src/services/nutrition/wrongUsdaMatches.ts) — rows that took another food's values from USDA, their reference values and the boot step (PRO-1399)
- [apps/api/src/services/nutrition/negligible.ts](../apps/api/src/services/nutrition/negligible.ts) — salt, water, spices, «al gusto»: lines whose skip doesn't make a recipe incomplete
- [apps/api/src/services/nutrition/edibleFraction.ts](../apps/api/src/services/nutrition/edibleFraction.ts) — edible share of bone-in cuts and its boot step
- [apps/api/src/services/nutritionCompleteness.ts](../apps/api/src/services/nutritionCompleteness.ts) — boot recompute of `recipes.nutrition_incomplete`
- [apps/api/src/services/nutrition/cookingMedium.ts](../apps/api/src/services/nutrition/cookingMedium.ts) — frying/confit fat: absorbed share for nutrition and the lint
- [apps/api/src/services/nutrition/allergens.ts](../apps/api/src/services/nutrition/allergens.ts) — allergen union and mapping helpers
- [apps/api/src/services/nutrition/index.ts](../apps/api/src/services/nutrition/index.ts) — public surface re-exports
- [apps/api/src/seed/usda.ts](../apps/api/src/seed/usda.ts) — one-time population script: reads `ingredient-fdc-map.yaml`, fetches per-100 g nutrition from USDA, writes to the catalog
- [apps/api/scripts/expandIngredientCatalog.ts](../apps/api/scripts/expandIngredientCatalog.ts) — curator-driven catalog expansion: queries USDA for ~100 common Spanish kitchen staples and writes a draft YAML for review before merging into the main map
- [packages/shared/src/types/nutrition.ts](../packages/shared/src/types/nutrition.ts)
