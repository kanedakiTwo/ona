import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { db, pool } from './connection.js'
import { applyCatalogSourceLinks } from '../services/catalogSourceLinks.js'
import { applyCatalogRecipeFixes } from '../services/catalogRecipeFixes.js'
import { applyProfileFromMemories } from '../services/profileFromMemories.js'
import { applyCatalogRecipeTimes } from '../services/catalogRecipeTimes.js'
import { applyHouseholdRecipeTimes } from '../services/householdRecipeTimes.js'
import { applyCatalogTimeTrim } from '../services/recipeTimeTrim.js'
import { applyRecipeWaitTimes } from '../services/recipeWaitTime.js'
import { applyCatalogIngredientAisles } from '../services/catalogIngredientAisles.js'
import { applyNutritionCompleteness } from '../services/nutritionCompleteness.js'
import { applyEdibleFractions } from '../services/nutrition/edibleFraction.js'
<<<<<<< 3a8bf15c88de6629218763ea7b4b6a09d56ec2f7
import { applyIngredientRepairs } from '../services/nutrition/ingredientRepairs.js'
=======
import { applyWrongUsdaMatchFixes } from '../services/nutrition/wrongUsdaMatches.js'
>>>>>>> b534122b7b75907fb4b944e52094a38ffce632b8
import { applyCompoundIngredientTags } from '../services/compoundIngredients.js'
import { applyNameAllergenTags } from '../services/nutrition/allergenBackfill.js'
import { logRecipeAllergenMismatches } from '../services/nutrition/recipeAllergenSync.js'
import { applyRecipeDishTypes } from '../services/dishTypes.js'
import { applyWeekTypeMigration } from '../services/weekType.js'
import { applyUndercookedMarks } from '../services/undercookedRecipes.js'
import { applyEverydayTags } from '../services/everydayRecipes.js'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

async function main() {
  console.log('Running migrations...')
  await migrate(db, { migrationsFolder: path.join(__dirname, 'migrations') })
  console.log('Migrations complete.')
  // Idempotent data backfill (PRO-57): catalogue recipes get their Notion
  // source link. Runs on every boot; a failure is logged, never blocks it.
  try {
    await applyCatalogSourceLinks(db)
  } catch (err) {
    console.error('[catalog-source-links] failed:', err)
  }
  // Idempotent data fix (PRO-78): «Arroz al caldero» gets its real
  // ingredients while it still only has «Arroz, Ajo».
  try {
    await applyCatalogRecipeFixes(db)
  } catch (err) {
    console.error('[catalog-recipe-fixes] failed:', err)
  }
  // Idempotent data copy (PRO-150): `user_memories` → the household's ficha.
  try {
    await applyProfileFromMemories(db)
  } catch (err) {
    console.error('[profile-from-memories] failed:', err)
  }
  // Idempotent data fix (PRO-138): system recipes get the total and hands-on
  // times the menu's time limits need (only empty fields).
  try {
    await applyCatalogRecipeTimes(db)
  } catch (err) {
    console.error('[catalog-recipe-times] failed:', err)
  }
  // Idempotent data fix (PRO-1037): household recipes saved without minutes
  // (Mimo's, before PRO-308) get them estimated from their steps.
  try {
    await applyHouseholdRecipeTimes(db)
  } catch (err) {
    console.error('[household-recipe-times] failed:', err)
  }
  // Idempotent (PRO-284): realistic totals — prep done while something goes
  // by itself, realistic prep once per recipe; cook time never touched.
  try {
    await applyCatalogTimeTrim(db)
  } catch (err) {
    console.error('[catalog-time-trim] failed:', err)
  }
  // Idempotent (PRO-1078): every recipe's total counts its waits (resting,
  // rising, the fridge…) and no longer a soak the night before.
  try {
    await applyRecipeWaitTimes(db)
  } catch (err) {
    console.error('[recipe-wait-time] failed:', err)
  }
  // Idempotent data fix (PRO-177): eggs and tofu leave «Carnes y pescados»
  // for «Lácteos y huevos» (only exact names still in `proteinas`).
  try {
    await applyCatalogIngredientAisles(db)
  } catch (err) {
    console.error('[catalog-ingredient-aisles] failed:', err)
  }
  // Idempotent (PRO-194): bone-in cuts get their edible fraction (only rows
  // still at the default 1) and the recipes that use them are recomputed.
  try {
    await applyEdibleFractions(db)
  } catch (err) {
    console.error('[edible-fraction] failed:', err)
  }
<<<<<<< 3a8bf15c88de6629218763ea7b4b6a09d56ec2f7
  // Idempotent (PRO-1047): the ingredients auto-create saved with another
  // food's USDA entry («pechuga de pollo» = dulce de leche) get their values,
  // only while they still hold the wrong ones, and their recipes are recomputed.
  try {
    await applyIngredientRepairs(db)
  } catch (err) {
    console.error('[ingredient-repairs] failed:', err)
=======
  // Idempotent (PRO-1399): rows that took another food's values from USDA
  // («pechuga de pollo» = dulce de leche) get the right ones, or none for
  // Cocina's fill; the recipes that use them are recomputed.
  try {
    await applyWrongUsdaMatchFixes(db)
  } catch (err) {
    console.error('[wrong-usda-match] failed:', err)
>>>>>>> b534122b7b75907fb4b944e52094a38ffce632b8
  }
  // Idempotent (PRO-198): the obvious compound ingredients («Sobras del
  // cocido», «Caldo de cocido», generic sausages…) get what they contain,
  // only while they have no contains tag.
  try {
    await applyCompoundIngredientTags(db)
  } catch (err) {
    console.error('[compound-tags] failed:', err)
  }
  // Idempotent, additive (PRO-332): cheeses called by their name, kéfir,
  // ghee… get the milk tag, in the ingredient and in the recipes that use it;
  // PRO-363: broths get celery and raisins sulphites, the same way.
  try {
    await applyNameAllergenTags(db)
  } catch (err) {
    console.error('[allergen-names] failed:', err)
  }
  // Read-only (PRO-1118): count the recipes whose stored allergens don't
  // match their ingredients' union; the list is in Admin → Alérgenos sugeridos.
  try {
    await logRecipeAllergenMismatches(db)
  } catch (err) {
    console.error('[recipe-allergens] failed:', err)
  }
  // Idempotent (PRO-176): recompute only the «nutrición incompleta» mark of
  // every recipe; the cached figures are left as they are.
  try {
    await applyNutritionCompleteness(db)
  } catch (err) {
    console.error('[nutrition-completeness] failed:', err)
  }
  // Idempotent («Semana tipo», D-182): every recipe still without its dish
  // types gets them (`dishTypesOf`).
  try {
    await applyRecipeDishTypes(db)
  } catch (err) {
    console.error('[dish-types] failed:', err)
  }
  // Once and repeatable (D-182 §7): every household without a week type gets
  // the one its plantilla, fixed meals, tápers and ficha gave the menu.
  try {
    await applyWeekTypeMigration(db)
  } catch (err) {
    console.error('[week-type] failed:', err)
  }
  // Idempotent, additive (PRO-1181, D-1009): Cocina's runny-yolk and
  // pink-mince recipes get their hidden tag and the «Para embarazo o bebés»
  // line in their steps.
  try {
    await applyUndercookedMarks(db)
  } catch (err) {
    console.error('[undercooked-marks] failed:', err)
  }
  // Idempotent, additive (D-1037): Cocina's «de diario» recipes (COC-513) get
  // their hidden tag `diario`, read by the menu (PRO-1200) and the repertoire deck.
  try {
    await applyEverydayTags(db)
  } catch (err) {
    console.error('[everyday-tags] failed:', err)
  }
  await pool.end()
}

main().catch((err) => {
  console.error('Migration failed:', err)
  process.exit(1)
})
