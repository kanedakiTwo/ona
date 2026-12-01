/**
 * Allergen helpers.
 *
 * Pure functions:
 *
 *   - `allergenUnion(ingredients, catalog)` — returns the deduped, sorted
 *     union of the allergen tags carried by every ingredient on a recipe
 *     (optional rows included — the badge is conservative).
 *
 *   - `inferAllergenTagsFromName(name)` — staple-collapse rule engine
 *     used by the seed script to pre-fill `ingredient.allergenTags` from
 *     a Spanish ingredient name. Case- and accent-insensitive.
 *
 *   - `effectiveAllergens(stored, ingredientNames)` — what the recipe ficha
 *     shows: stored union + name inference, additive.
 *
 * Spec: ../../../../../specs/nutrition.md ("Allergens")
 */

// ─── Tag catalogue ──────────────────────────────────────────────

export const ALLERGEN_TAGS = [
  'gluten',
  'lactosa',
  'huevo',
  'frutos_secos',
  'cacahuetes',
  'soja',
  'pescado',
  'marisco',
  'crustaceos',
  'moluscos',
  'apio',
  'mostaza',
  'sesamo',
  'altramuces',
  'sulfitos',
] as const

export type AllergenTag = (typeof ALLERGEN_TAGS)[number]

const ALLERGEN_TAG_SET: ReadonlySet<string> = new Set(ALLERGEN_TAGS)

// ─── allergenUnion ──────────────────────────────────────────────

/**
 * Union of allergen tags across all ingredients on a recipe.
 *
 * Optional ingredients are included by design: the recipe-level allergen
 * badge is the worst case the eater might encounter.
 *
 * Tags not in `ALLERGEN_TAGS` are dropped silently — keeps callers from
 * leaking stray strings into the recipe payload.
 */
export function allergenUnion(
  ingredients: Array<{ ingredientId: string }>,
  catalog: Map<string, { allergenTags?: string[] | null }>,
): AllergenTag[] {
  const seen = new Set<AllergenTag>()
  for (const ing of ingredients) {
    const entry = catalog.get(ing.ingredientId)
    if (!entry) continue
    const tags = entry.allergenTags
    if (!tags || tags.length === 0) continue
    for (const tag of tags) {
      if (ALLERGEN_TAG_SET.has(tag)) {
        seen.add(tag as AllergenTag)
      }
    }
  }
  return Array.from(seen).sort()
}

// ─── inferAllergenTagsFromName ─────────────────────────────────

/**
 * Strip diacritics and lowercase: "Salmón" → "salmon", "ALMENDRA" → "almendra".
 */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}+/gu, '')
    .toLowerCase()
    .trim()
}

/**
 * Case- and accent-insensitive substring match. Only used for the
 * «gluten-free base» check, which removes a tag: keeping it substring there
 * never drops a gluten tag that the old rules gave.
 */
function containsAny(haystack: string, needles: readonly string[]): boolean {
  for (const n of needles) {
    if (haystack.includes(n)) return true
  }
  return false
}

const termRegexCache = new Map<string, RegExp>()

/**
 * Whole-word, plural-tolerant match of a normalised term in a normalised name.
 * A term starting with ^ only matches at the start of the name. A term ending
 * with * is a word stem: it matches any word that starts with it
 * («empanad*» → empanadilla, empanado; «ques*» → quesito, quesadilla).
 */
export function nameHasTerm(normalizedName: string, term: string): boolean {
  let re = termRegexCache.get(term)
  if (!re) {
    const anchored = term.startsWith('^')
    const stem = term.endsWith('*')
    const body = term.slice(anchored ? 1 : 0, stem ? -1 : undefined)
    const escaped = body.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const tail = stem ? '' : '(e?s)?($|[^a-z0-9])'
    re = new RegExp(`${anchored ? '^' : '(^|[^a-z0-9])'}${escaped}${tail}`)
    termRegexCache.set(term, re)
  }
  return re.test(normalizedName)
}

/** True when any term of the list is in the name (see `nameHasTerm`). */
function hasAnyTerm(normalizedName: string, terms: readonly string[]): boolean {
  return terms.some((t) => nameHasTerm(normalizedName, t))
}

/** Remove phrases that name something else («nuez moscada» is a spice). */
function stripPhrases(normalizedName: string, phrases: readonly string[]): string {
  let s = normalizedName
  for (const p of phrases) s = s.split(p).join(' ')
  return s
}

// Each rule's keyword list is stored already normalized (no diacritics,
// lowercase) so we only normalize the input once.
//
// PRO-193 (2026-10-17): every list matches **whole words** (with their
// plural) instead of substrings, so «panceta» is not «pan» and «manitas» is
// not «maní». Compounds that used to be caught as substrings are listed
// explicitly, as a whole word or as a stem ending in * («panko»,
// «empanad*», «apionabo», «salmonete», «natill*», «ques*»…), so no tag the
// substring rules gave on a real ingredient is lost. A few phrases that
// name something else are removed before matching («pasta de tomate» is not
// pasta, «leche de coco» is not milk, «nuez moscada» is not a nut).
//
// Gluten is conservative on purpose (PRO-61, Miguel 2026-10-12, «reglas
// prudentes»): for a coeliac a missed tag is a reaction, an extra one only
// costs a recipe. Rules:
//   - cereals with gluten and their products always count;
//   - any flour / pasta / noodle counts unless it names a gluten-free base
//     (arroz, maíz, garbanzo, almendra, trigo sarraceno, mandioca);
//   - soy sauce (salsa de soja, tamari, shoyu) counts — it is usually brewed
//     with wheat — unless it says «sin gluten»; so do oyster sauce and
//     Shaoxing wine, usually made or thickened with wheat;
//   - anything labelled «sin gluten» never counts.
const GLUTEN_KEYWORDS = [
  'trigo',
  'cebada',
  'centeno',
  'avena',
  'espelta',
  'kamut',
  'cuscus',
  'bulgur',
  'seitan',
  'pan',
  'panko',
  'panecill*',
  'panettone',
  'panetone',
  'empanad*',
  'cervez*',
  'malta',
  'worcestershire',
  'perrins',
  'gallet*',
  'bizcoch*',
  'hojaldr*',
  'rebozad*',
  'tempura',
  'picatost*',
  // PRO-399: green wheat and emmer (the freekeh of 2026-11-12 went out without gluten).
  'freekeh',
  'frikeh',
  'farro',
]

/** Flour-like products: gluten unless they name a gluten-free base. */
const GLUTEN_FLOUR_LIKE = [
  'harina',
  'pasta',
  'fideo',
  'noodle',
  'espagueti',
  'spaghetti',
  'macarron',
  'tallarin',
  'lasana',
  'canelon',
  'noqui',
  'gnocchi',
  'semola',
  'masa',
]

/** «Pasta de …» that is a paste, not pasta (PRO-193). */
const NOT_PASTA_PHRASES = ['pasta de tomate', 'pasta de curry', 'pasta de sesamo']

const GLUTEN_FREE_BASES = ['arroz', 'maiz', 'garbanzo', 'almendra', 'trigo sarraceno', 'mandioca', 'shirataki']

const SOY_SAUCE_KEYWORDS = ['salsa de soja', 'tamari', 'shoyu']
/** Usually made or thickened with wheat: oyster sauce, Shaoxing wine, teriyaki and hoisin (soy-based too). */
const USUALLY_WHEAT_KEYWORDS = ['salsa de ostras', 'shaoxing', 'teriyaki', 'hoisin']

function hasGluten(n: string): boolean {
  if (n.includes('sin gluten')) return false
  // Buckwheat is not wheat: drop it before looking for "trigo".
  const s = n.replace(/trigo sarraceno/g, ' ')
  if (hasAnyTerm(s, GLUTEN_KEYWORDS)) return true
  if (hasAnyTerm(n, SOY_SAUCE_KEYWORDS)) return true
  if (hasAnyTerm(n, USUALLY_WHEAT_KEYWORDS)) return true
  const flour = stripPhrases(n, NOT_PASTA_PHRASES)
  if (hasAnyTerm(flour, GLUTEN_FLOUR_LIKE) && !containsAny(n, GLUTEN_FREE_BASES)) return true
  return false
}

/**
 * PRO-332: cheeses called only by their name, and other dairy that doesn't
 * say «leche» («mantequilla clarificada» is already «mantequill*»). Exported
 * so the boot step (`allergenBackfill.ts`) only revisits the names these words
 * catch.
 */
export const PRO332_MILK_TERMS = [
  'gouda',
  'emmental',
  'emmenthal',
  'emental',
  'gruyere',
  'brie',
  'camembert',
  'cheddar',
  'edam',
  'gorgonzola',
  'roquefort',
  'cabrales',
  'ricotta',
  'burrata',
  'provolone',
  'pecorino',
  'grana padano',
  'parmigiano',
  'manchego',
  'idiazabal',
  'halloumi',
  'scamorza',
  'stracciatella',
  'paneer',
  'quark',
  'skyr',
  'labneh',
  'kefir',
  'ghee',
  'suero lacteo',
  'lactosuero',
  'caseina',
  'caseinato',
  'bechamel',
] as const

const LACTOSE_KEYWORDS = [
  'leche',
  'ques*',
  'yogur*',
  'mantequill*',
  'nata',
  'natill*',
  'crema',
  'requeson',
  'mascarpone',
  'parmesano',
  'mozzarella',
  'feta',
  'cuajada',
  // PRO-399: ice cream is made with milk or cream («helado de vainilla»,
  // «helado de turrón», 2026-11-12). Only at the start: «té helado» is tea.
  '^helado',
  ...PRO332_MILK_TERMS,
]

/** Plant drinks called «leche de …» (PRO-193). */
const NOT_MILK_PHRASES = [
  'leche de coco',
  'leche de almendras',
  'leche de almendra',
  'leche de avena',
  'leche de soja',
  'leche de arroz',
  // PRO-332: water kefir is not dairy; «pisto manchego» is a vegetable stew.
  'kefir de agua',
  'pisto manchego',
  // PRO-399: plant yogurts, cheeses, creams and butters (Cocina, 2026-11-11:
  // «yogur de soja», «yogur de coco» and «queso vegano rallado» hid vegan
  // recipes from people who don't take milk) and nut butters.
  'yogur de soja',
  'yogures de soja',
  'yogur de coco',
  'yogures de coco',
  'yogur de avena',
  'yogur de almendra',
  'yogur vegetal',
  'yogures vegetales',
  'yogur vegano',
  'queso vegano',
  'quesos veganos',
  'queso vegetal',
  'nata vegetal',
  'nata de coco',
  'nata de soja',
  'nata de avena',
  'helado vegano',
  'mantequilla vegetal',
  'mantequilla de cacahuete',
  'mantequilla de almendra',
  'crema de cacahuete',
  'crema de almendra',
]

/**
 * Pure: the name with its plant «milks» read as what they are made of
 * («leche de coco» → «coco», «yogur de soja» → «soja», «queso vegano» →
 * «vegano»), so a diet or allergy term like «leche» or «yogur» doesn't take
 * them for dairy (simulación del alta 2026-12-01: a vegan household lost its
 * coconut curry). Real dairy in the same name is kept. Normalised input.
 */
export function withoutPlantDairy(normalizedName: string): string {
  let s = normalizedName
  for (const p of NOT_MILK_PHRASES) {
    if (!s.includes(p)) continue
    const rest = p.replace(/^(leche|yogur|yogures|nata|queso|quesos|mantequilla|crema|helado|kefir)\s+(de\s+)?/, '')
    s = s.split(p).join(` ${rest} `)
  }
  return s
}

const EGG_KEYWORDS = ['huevo', 'clara', 'yema', 'mayonesa']

const TREE_NUT_KEYWORDS = [
  'almendr*',
  'nuez de macadamia',
  'nuez',
  'nueces',
  'avellan*',
  'pistach*',
  'anacard*',
  'pecana',
  'castana',
  'frutos secos',
  // PRO-399: turrón is almonds (or hazelnuts) with honey and egg white.
  'turron',
]

/** Nutmeg is a spice, not a nut (PRO-193). */
const NOT_NUT_PHRASES = ['nuez moscada']

// Peanut: whole word since PRO-160 («manitas de cerdo», «mandarina»).
const PEANUT_KEYWORDS = ['cacahuete', 'mani']

const SOY_KEYWORDS = [
  'soja',
  'tofu',
  'tempeh',
  'edamame',
  'tamari',
  'miso',
  'teriyaki',
  'hoisin',
]

const FISH_KEYWORDS = [
  'pescad*',
  'salmon',
  'salmonete',
  'bacalao',
  'atun',
  'merluza',
  'lubina',
  'dorada',
  'caballa',
  'sardin*',
  'boqueron',
  'anchoa',
  'trucha',
  'corvina',
  'rape',
  'rodaballo',
  'lenguado',
  'besugo',
  'jurel',
  'emperador',
  'pez espada',
  'bonito',
  'surimi',
  'fumet',
  'worcestershire',
  'perrins',
  'cabracho',
  'mero',
  'dashi',
  'katsuobushi',
  // PRO-399: crab sticks are surimi, made of fish (Cocina, 2026-11-11).
  'palito de cangrejo',
  'palitos de cangrejo',
]

const CRUSTACEAN_KEYWORDS = [
  'gamba',
  'langostin*',
  'cigala',
  'langosta',
  'cangrejo',
  'bogavante',
  'galera',
  'carabinero',
  'necora',
  'centollo',
  'percebe',
  'buey de mar',
]

const MOLLUSC_KEYWORDS = [
  'mejillon',
  'almeja',
  'berberecho',
  'pulpo',
  'calamar',
  'sepia',
  'chipiron',
  'vieira',
  'ostra',
  'chirla',
  'navaja',
  'zamburina',
  'coquina',
  'bigaro',
  'caracol',
]

const CELERY_KEYWORDS = ['apio', 'apionabo']

// PRO-363 (2026-10-24): a broth, stock or concentrate of meat, poultry, ham,
// cocido, vegetables or fish counts as celery unless the name says «sin
// apio» — bought broths almost always carry it, so we are prudent. Fumet and
// dashi say no broth word, so they stay as they were; «huesos para caldo» are
// the bones you make it with, not the broth. «Fondo» needs a base so the
// «fondos de alcachofa» stay out.
const BROTH_WORDS = ['caldo', 'fondo', 'concentrado']
const BROTH_BASES = [
  'carne',
  'ave',
  'pollo',
  'gallina',
  'jamon',
  'cocido',
  'ternera',
  'verdura',
  'vegetal',
  'pescado',
  'marisco',
  'hueso',
]
/** «X para caldo» is what you make the broth with, not the broth. */
const NOT_BROTH_PHRASES = ['para caldo', 'para fondo']

/** True when the name is a broth that counts as celery (PRO-363). Exported for the boot step. */
export function isCeleryBroth(normalizedName: string): boolean {
  if (normalizedName.includes('sin apio')) return false
  const s = stripPhrases(normalizedName, NOT_BROTH_PHRASES)
  return hasAnyTerm(s, BROTH_WORDS) && hasAnyTerm(s, BROTH_BASES)
}

const MUSTARD_KEYWORDS = ['mostaza']
/**
 * PRO-1096 (2026-11-03): za'atar in its spellings (the bought blend carries
 * sesame seeds) and the blends that almost always carry sesame. Exported so
 * the admin list of ingredients that still lack «sesamo» uses the same words.
 */
export const PRO1096_SESAME_TERMS = [
  "za'atar",
  'za’atar',
  'zaatar',
  'zatar',
  'zahtar',
  'dukkah',
  'dukka',
  'gomasio',
  'halva',
  'halwa',
] as const
const SESAME_KEYWORDS = ['sesamo', 'tahini', 'tahina', 'shichimi', ...PRO1096_SESAME_TERMS]

/**
 * True when the name has a PRO-1096 sesame word and the stored tags lack
 * «sesamo» — the rows the admin list shows so they can be fixed by hand.
 */
export function lacksPro1096Sesame(name: string, stored: readonly string[] | null | undefined): boolean {
  if ((stored ?? []).includes('sesamo')) return false
  const n = normalize(name)
  return PRO1096_SESAME_TERMS.some((t) => nameHasTerm(n, t))
}
/**
 * Sauces and preparations whose name doesn't say what they are made of.
 * Bought versions carry these allergens almost always, so the rule is
 * prudent: an extra tag only hides a recipe, a missing one is a reaction.
 *
 * - PRO-399: mole (the Mexican sauce or paste) is ground with peanuts, nuts,
 *   sesame and bread or biscuits — the «mole rojo» of 2026-11-12 went out
 *   with none of them. Whole word, so «guacamole» stays out.
 * - 2026-12-01: «alioli» reached production without egg and «Butifarra con
 *   judías» was offered to a household allergic to egg. Same review for the
 *   other mayonnaise-based sauces, bechamel (flour and milk), pesto (pine
 *   nuts or cashews and cheese), romesco (almonds, hazelnuts and fried
 *   bread), salsa brava (thickened with flour) and tzatziki (yogurt).
 *
 * Gluten is dropped when the name says «sin gluten», as everywhere else.
 * Exported for the boot step (`allergenBackfill.ts`), which adds the tags a
 * stored row lacks, and for the test that keeps them.
 */
export const COMPOUND_PREPARATIONS: ReadonlyArray<{ terms: readonly string[]; tags: readonly AllergenTag[] }> = [
  { terms: ['mole'], tags: ['cacahuetes', 'frutos_secos', 'gluten', 'sesamo'] },
  { terms: ['alioli', 'allioli', 'ali oli', 'ali-oli', 'all i oli', 'aioli'], tags: ['huevo'] },
  { terms: ['mayonesa', 'mahonesa', 'salsa rosa', 'salsa golf'], tags: ['huevo'] },
  { terms: ['tartara'], tags: ['huevo', 'mostaza'] },
  { terms: ['salsa cesar'], tags: ['huevo', 'lactosa', 'pescado'] },
  { terms: ['salsa holandesa', 'bearnesa'], tags: ['huevo', 'lactosa'] },
  { terms: ['bechamel', 'besamel'], tags: ['gluten', 'lactosa'] },
  { terms: ['pesto'], tags: ['frutos_secos', 'lactosa'] },
  { terms: ['romesco'], tags: ['frutos_secos', 'gluten'] },
  { terms: ['salsa brava', 'salsa de bravas'], tags: ['gluten'] },
  { terms: ['tzatziki', 'tsatsiki', 'tzatsiki'], tags: ['lactosa'] },
]

/** Tags the compound preparations in a normalised name carry. */
export function compoundPreparationTags(normalizedName: string): AllergenTag[] {
  const out = new Set<AllergenTag>()
  for (const c of COMPOUND_PREPARATIONS) {
    if (!c.terms.some((t) => nameHasTerm(normalizedName, t))) continue
    for (const t of c.tags) if (t !== 'gluten' || !normalizedName.includes('sin gluten')) out.add(t)
  }
  return [...out].sort()
}

const LUPIN_KEYWORDS = ['altramuz', 'altramuces']
/** PRO-363: raisins («pasas», «uvas pasas») are usually kept with sulphites. Exported for the boot step. */
export const PRO363_SULFITE_TERMS = ['pasa'] as const
const SULFITE_KEYWORDS = ['vino', 'vinagre', 'vinagret*', ...PRO363_SULFITE_TERMS]

/**
 * Infer EU-labelling allergen tags from a Spanish ingredient name.
 *
 * Used by the seed script (Task 7) to pre-fill the catalog, by ingredient
 * auto-create, by the restriction filter (dietaryRestrictions.ts) and by
 * `effectiveAllergens` below. The output is deduped and alphabetically
 * sorted for deterministic snapshots.
 */
/**
 * Cache of `inferAllergenTagsFromName` by name: it is pure and the menu
 * generator asks it for the same ingredient names thousands of times per week
 * (every relaxed pass over the pool). Bounded so a long-lived API can't grow it.
 */
const inferredByName = new Map<string, readonly AllergenTag[]>()
const INFERRED_CACHE_MAX = 20_000

export function inferAllergenTagsFromName(name: string): AllergenTag[] {
  const hit = inferredByName.get(name)
  if (hit) return [...hit]
  const tags = inferAllergenTagsUncached(name)
  if (inferredByName.size >= INFERRED_CACHE_MAX) inferredByName.clear()
  inferredByName.set(name, tags)
  return [...tags]
}

function inferAllergenTagsUncached(name: string): AllergenTag[] {
  const tags = new Set<AllergenTag>()
  const n = normalize(name)
  if (n.length === 0) return []

  if (hasGluten(n)) tags.add('gluten')
  if (hasAnyTerm(stripPhrases(n, NOT_MILK_PHRASES), LACTOSE_KEYWORDS)) tags.add('lactosa')
  if (hasAnyTerm(n, EGG_KEYWORDS)) tags.add('huevo')
  if (hasAnyTerm(stripPhrases(n, NOT_NUT_PHRASES), TREE_NUT_KEYWORDS)) tags.add('frutos_secos')
  if (hasAnyTerm(n, PEANUT_KEYWORDS)) tags.add('cacahuetes')
  if (hasAnyTerm(n, SOY_KEYWORDS)) tags.add('soja')
  if (hasAnyTerm(n, FISH_KEYWORDS)) tags.add('pescado')
  if (hasAnyTerm(n, CRUSTACEAN_KEYWORDS)) {
    tags.add('crustaceos')
    tags.add('marisco')
  }
  if (hasAnyTerm(n, MOLLUSC_KEYWORDS)) {
    tags.add('moluscos')
    tags.add('marisco')
  }
  if (hasAnyTerm(stripPhrases(n, ['sin apio']), CELERY_KEYWORDS) || isCeleryBroth(n)) tags.add('apio')
  if (hasAnyTerm(n, MUSTARD_KEYWORDS)) tags.add('mostaza')
  if (hasAnyTerm(n, SESAME_KEYWORDS)) tags.add('sesamo')
  if (hasAnyTerm(n, LUPIN_KEYWORDS)) tags.add('altramuces')
  for (const t of compoundPreparationTags(n)) tags.add(t)
  if (hasAnyTerm(n, SULFITE_KEYWORDS)) tags.add('sulfitos')

  return Array.from(tags).sort()
}

/**
 * The allergens a recipe's ficha shows: the stored union (`recipes.allergens`,
 * computed from catalogue tags when the recipe was saved) plus what the
 * ingredient names say today. Additive only — a stored tag is never dropped.
 *
 * PRO-61 (2026-10-12): stored unions went stale when the name rules were
 * missing words («Harina de fuerza», «Salsa de soja» → no gluten). Computing
 * this when the recipe is read fixes every recipe at once without touching
 * the database, and stays right as the rules improve.
 */
export function effectiveAllergens(
  stored: readonly string[] | null | undefined,
  ingredientNames: readonly string[],
): AllergenTag[] {
  const seen = new Set<AllergenTag>()
  for (const t of stored ?? []) if (ALLERGEN_TAG_SET.has(t)) seen.add(t as AllergenTag)
  for (const name of ingredientNames) for (const t of inferAllergenTagsFromName(name)) seen.add(t)
  return Array.from(seen).sort()
}
