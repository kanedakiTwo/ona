/**
 * What a user's restrictions ("sin gluten", "vegetariano", "marisco",
 * "cilantro"…) actually exclude.
 *
 * Until 2026-10-07 the matcher compared each restriction string with each
 * ingredient name for equality, so "sin gluten" only excluded an ingredient
 * literally called "sin gluten" — allergies filtered nothing. Now each entry
 * compiles to:
 *   - EU allergen tags (gluten, lactosa, huevo, frutos_secos…), checked against
 *     the recipe's allergen union, each ingredient's catalogue tags AND the
 *     name-based inference (conservative: a false positive costs a recipe, a
 *     false negative costs a reaction);
 *   - ingredient terms (whole-word, accent/case-insensitive, plural-tolerant),
 *     for diets (vegetariano, vegano, sin cerdo) and anything free-text;
 *   - two rules of their own: alcohol («sin alcohol») and halal (pork and
 *     its products, blood, gelatine and lard of unknown origin, alcohol).
 *
 * Spec: specs/menus.md ("Restrictions & allergies").
 */
import {
  ALLERGEN_TAGS,
  brandDependentAllergens,
  inferAllergenTagsFromName,
  ingredientStoredTags,
  nameHasTerm,
  recipeStoredAllergens,
  withoutPlantDairy,
  type AllergenTag,
} from './nutrition/allergens.js'
import type { DietCategory, DietMention } from './stepDietMentions.js'
import { hasAllergenDoubt } from './allergenDoubt.js'

export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const SEAFOOD: AllergenTag[] = ['marisco', 'crustaceos', 'moluscos']
const FISH_AND_SEAFOOD: AllergenTag[] = ['pescado', ...SEAFOOD]

/** Normalised alias → allergen tags. */
const ALLERGEN_ALIASES: Record<string, AllergenTag[]> = {
  gluten: ['gluten'],
  celiaco: ['gluten'],
  celiaca: ['gluten'],
  celiaquia: ['gluten'],
  trigo: ['gluten'],
  lactosa: ['lactosa'],
  huevo: ['huevo'],
  huevos: ['huevo'],
  'frutos secos': ['frutos_secos', 'cacahuetes'],
  'fruto seco': ['frutos_secos', 'cacahuetes'],
  nueces: ['frutos_secos'],
  almendras: ['frutos_secos'],
  avellanas: ['frutos_secos'],
  pistachos: ['frutos_secos'],
  anacardos: ['frutos_secos'],
  cacahuete: ['cacahuetes'],
  cacahuetes: ['cacahuetes'],
  mani: ['cacahuetes'],
  soja: ['soja'],
  pescado: ['pescado'],
  marisco: SEAFOOD,
  mariscos: SEAFOOD,
  crustaceos: ['crustaceos', 'marisco'],
  crustaceo: ['crustaceos', 'marisco'],
  moluscos: ['moluscos', 'marisco'],
  molusco: ['moluscos', 'marisco'],
  apio: ['apio'],
  mostaza: ['mostaza'],
  sesamo: ['sesamo'],
  altramuces: ['altramuces'],
  altramuz: ['altramuces'],
  sulfitos: ['sulfitos'],
}

/**
 * PRO-312 (Seguridad): allergy to milk (APLV, «leche (alergia)»,
 * «proteína de leche»…) is not «sin lactosa». The EU allergen is «leche y sus
 * derivados (incluida la lactosa)» (Reg. 1169/2011, annex II): lactose-free
 * milk, cheese or yoghurt still carry milk protein. These keys compile to the
 * `lactosa` allergen tag (every dairy by name — «leche sin lactosa» included —
 * and by catalogue tag) **plus** MILK_TERMS, dairy whose name doesn't say
 * so. «sin lactosa» / «intolerancia a la lactosa» stays the intolerance.
 *
 * PRO-333 (Miguel, 2026-10-22, A): «sin lácteos», «lácteos», «no tomo
 * lácteos» mean no dairy at all, so they are the milk allergy too. Nothing
 * stored is rewritten: only how it is read changes.
 */
const MILK_ALLERGY_KEYS = new Set([
  'leche',
  'leche de vaca',
  'proteina de leche',
  'proteina de la leche',
  'proteinas de la leche',
  'proteina de leche de vaca',
  'proteina de la leche de vaca',
  'aplv',
  'lacteos',
  'lacteo',
  'productos lacteos',
  'derivados lacteos',
  'leche y derivados',
  'leche y lacteos',
])

/** Dairy the `lactosa` name inference misses: named cheeses, kefir, ghee, milk proteins… */
export const MILK_TERMS = [
  'kefir', 'ghee', 'caseina', 'caseinato', 'lactosuero', 'suero lacteo', 'lactoalbumina', 'lactoglobulina',
  'burrata', 'ricotta', 'provolone', 'gouda', 'emmental', 'brie', 'camembert', 'cheddar', 'gorgonzola',
  'roquefort', 'pecorino', 'grana padano', 'idiazabal', 'cabrales', 'torta del casar', 'halloumi', 'paneer',
  'quark', 'skyr', 'labneh', 'bechamel', 'besamel', 'helado', 'flan',
]

/** True when one of the restrictions is the milk allergy (PRO-312), not just «sin lactosa». */
export function hasMilkAllergy(restrictions: readonly string[] | null | undefined): boolean {
  return (restrictions ?? []).some((r) => typeof r === 'string' && MILK_ALLERGY_KEYS.has(restrictionKey(r)))
}

// PRO-1548: «carne picada mixta» is beef and pork (the butcher's default,
// `buy/rules.ts`), so «sin cerdo» takes it out too, not only halal.
const PORK_TERMS = [
  'cerdo', 'jamon', 'chorizo', 'panceta', 'pancetta', 'bacon', 'beicon', 'tocino', 'lomo', 'salchichon', 'fuet',
  'sobrasada', 'morcilla', 'butifarra', 'lacon', 'cochinillo', 'secreto iberico', 'presa iberica',
  'pluma iberica', 'manteca de cerdo', 'costilla de cerdo', 'costillas de cerdo', 'carrillada', 'mortadela',
  'chistorra', 'longaniza', 'torrezno', 'chicharron', 'codillo', 'papada', 'careta', 'guanciale', 'lardo',
  'prosciutto', 'salami', 'espinazo', 'picada mixta', 'carne picada de cerdo y ternera',
]

// Halal (2026-10-25, Miguel: «que la app sea utilizable por musulmanes»).
// Beyond pork and alcohol: blood, wild boar, and what usually carries pork
// without saying so — gelatine, lard, sausages and cured or mixed minced
// meat. An ingredient whose name says «halal» («salchichas halal», «gelatina
// halal») is fine, and so are «lomos de salmón» or «manteca de cacao». Meat
// itself stays: whether it was slaughtered halal is decided at the butcher's
// (the shop order asks for it, `shopOrders/message.ts`).
const HARAM_TERMS = [
  ...PORK_TERMS, 'jabali', 'sangre', 'gelatina', 'manteca', 'salchicha', 'frankfurt', 'pepperoni', 'embutido',
]

const NOT_HARAM = [
  /(^|[^a-z0-9])lomos? (de |del )?(salmon|bacalao|atun|bonito|merluza|rape|corvina|lubina|dorada|caballa|pez espada|emperador|pescado|ternera|vaca|buey|cordero|pollo|pavo)/g,
  /(^|[^a-z0-9])manteca (de )?(cacao|cacahuete|karite|coco)/g,
  /(^|[^a-z0-9])manteca vegetal/g,
  /(^|[^a-z0-9])naranjas? (de )?sangre/g,
]

/** True when a normalised ingredient name is not halal (alcohol aside: `nameHasAlcohol`). */
export function nameIsHaram(normalizedName: string): boolean {
  if (nameHasTerm(normalizedName, 'halal')) return false
  let n = normalizedName
  for (const re of NOT_HARAM) n = n.replace(re, ' ')
  return HARAM_TERMS.some((t) => nameHasTerm(n, t))
}

// PRO-61 (2026-10-12, Miguel: «reglas prudentes»): cuts, offal and dishes
// whose name doesn't say which animal («Costillas», «Rabo», «Sobras del
// cocido») count as meat. «Cocido» only as the dish (start of the name or
// «del/de cocido»), so «garbanzos cocidos» is still vegetarian. A term that
// starts with ^ only matches at the start of the ingredient name.
const MEAT_TERMS = [
  ...PORK_TERMS,
  'carne', 'pollo', 'pavo', 'ternera', 'vaca', 'vacuno', 'buey', 'cordero', 'cabrito', 'conejo', 'pato',
  'codorniz', 'perdiz', 'ciervo', 'venado', 'jabali', 'cecina', 'salchicha', 'hamburguesa', 'albondiga',
  'chuleta', 'chuleton', 'entrecot', 'solomillo', 'filete de ternera', 'pechuga', 'muslo', 'contramuslo',
  'alitas', 'carrillera', 'rabo de toro', 'higado', 'mollejas', 'callos', 'magret', 'foie', 'pate',
  'caldo de pollo', 'caldo de carne', 'fondo de carne', 'gelatina', 'pepperoni', 'kebab', 'sesos',
  // Cuts and offal on their own.
  'costilla', 'rabo', 'oreja', 'morro', 'manitas', 'rinon', 'molleja', 'entrana', 'morcillo', 'jarrete',
  'osobuco', 'tuetano', 'hueso de cana', 'hueso de rodilla', 'hueso blanco', 'aguja', 'falda', 'babilla',
  'picana', 'lengua', 'casqueria', 'criadilla', 'menudillo', 'asadura', 'bistec', 'escalope', 'cachopo',
  'flamenquin', 'san jacobo', 'churrasco', '^gallina', 'cuarto de gallina', 'caldo de gallina', 'capon',
  'pularda', 'pichon', 'faisan', 'liebre', 'oca', 'ganso', 'embutido', 'fiambre', 'steak tartar',
  // Dishes made of meat.
  '^cocido', 'del cocido', 'de cocido', 'ropa vieja', 'pringa',
  // PRO-363: «caldo de ave». Whole word, so «avena» stays vegetarian.
  'ave',
]

const FISH_TERMS = [
  'pescado', 'atun', 'bonito', 'salmon', 'bacalao', 'merluza', 'lubina', 'dorada', 'caballa', 'sardina',
  'boqueron', 'anchoa', 'trucha', 'rape', 'rodaballo', 'emperador', 'pez espada', 'lenguado',
  'surimi', 'caviar', 'huevas', 'salsa de pescado', 'caldo de pescado', 'fumet', 'gamba', 'langostino',
  'cigala', 'langosta', 'cangrejo', 'bogavante', 'mejillon', 'almeja', 'berberecho', 'pulpo', 'calamar',
  'sepia', 'chipiron', 'vieira', 'ostra', 'navaja', 'marisco',
  'corvina', 'besugo', 'pescadilla', 'jurel', 'chicharro', 'mero', 'pargo', 'palometa', 'abadejo',
  'carbonero', 'arenque', 'angula', 'gula', 'cazon', 'raya', 'mojama', 'ventresca', 'kokotxa', 'cococha',
  'bacaladilla', 'tilapia', 'panga', 'perca', 'erizo', 'percebe', 'necora', 'centolla', 'carabinero',
  'quisquilla', 'camaron', 'zamburina', 'dashi', 'katsuobushi', 'worcestershire', 'perrins',
]

const ANIMAL_PRODUCT_TERMS = [
  'leche', 'queso', 'yogur', 'nata', 'mantequilla', 'ghee', 'requeson', 'kefir', 'cuajada', 'mascarpone',
  'mozzarella', 'parmesano', 'burrata', 'ricotta', 'feta', 'crema de leche', 'huevo', 'clara', 'yema',
  'miel', 'gelatina',
]

// PRO-144 (beta, 2026-10-16: «Riñones al jerez» to a household with a
// 3-year-old). «Sin alcohol» skips any recipe with an alcoholic drink among
// its ingredients — even the wine of a sofrito, which could be left out:
// better too many than too few. Whole words, so «ron» doesn't hit «ronqueta»
// nor «cava» «cavar». Vinegars («vinagre de vino / de jerez / de sidra») and
// brewer's yeast («levadura de cerveza») have no alcohol and don't count.
// Also checked against the recipe's name when the caller passes it
// («Carrilleras de ternera con vino tinto»).
export const ALCOHOL_TERMS = [
  'alcohol', 'vino', 'jerez', 'cerveza', 'sidra', 'brandy', 'conac', 'cognac', 'licor', 'ron', 'oporto',
  'vermut', 'vermu', 'cava', 'champan', 'champagne', 'whisky', 'whiskey', 'bourbon', 'ginebra', 'vodka',
  'tequila', 'orujo', 'aguardiente', 'pacharan', 'marsala', 'pedro ximenez', 'amontillado', 'sake', 'mirin',
  'calvados', 'armagnac', 'kirsch', 'amaretto', 'cointreau', 'grand marnier', 'triple seco',
  // Anise spirits (arak in «Jerusalem», 2026-10-25) and other liqueurs and wines.
  'arak', 'raki', 'ouzo', 'pernod', 'pastis', 'anisette', 'anis seco', 'anis dulce', 'sambuca', 'absenta',
  'limoncello', 'baileys', 'frangelico', 'kahlua', 'malibu', 'pisco', 'mezcal', 'grappa', 'cachaca', 'prosecco',
  'lambrusco', 'txakoli', 'sangria', 'tinto de verano', 'mistela', 'jagermeister', 'campari', 'aperol',
]

const NOT_ALCOHOL = [
  /(^|[^a-z0-9])vinagre(ta)?s?(( de| del| al)? (vino|vinos|jerez|sidra|cava|cerveza|oporto|pedro ximenez|moscatel|modena|manzana|arroz|blanco|tinto|rosado|balsamico))+/g,
  /(^|[^a-z0-9])levadura (de )?cerveza/g,
]

/** True when a normalised ingredient (or recipe) name has an alcoholic drink. */
export function nameHasAlcohol(normalizedName: string): boolean {
  let n = normalizedName
  for (const re of NOT_ALCOHOL) n = n.replace(re, ' ')
  return ALCOHOL_TERMS.some((t) => nameHasTerm(n, t))
}

// ─── Food categories (2026-11-19) ──────────────────────────────
// «Sin legumbres», «nada de casquería», «no me gusta el cerdo»: a category
// said as a dislike or a restriction excludes every food in it, as «marisco»
// does through its allergen tags. Before, «legumbres» only matched an
// ingredient literally called «legumbres», so a household that asked for no
// legumes got chili sin carne, hummus and lentejas the next week. Whole
// words, accent/case-insensitive, plural-tolerant (`nameHasTerm`); `unless`
// strips phrases that name something else first («salsa de soja»,
// «judías verdes», «lomos de salmón»).

export interface FoodGroup {
  /** The category word as said («legumbres»): a later «Me apetece» beats it by this key (PRO-1142). */
  key: string
  terms: readonly string[]
  unless?: readonly RegExp[]
}

/** Every legume, dried or fresh (peas, broad beans), and what is made of it (Miguel, 2026-11-19: «todo tipo de legumbres»); not «judías verdes». */
export const LEGUME_TERMS = [
  'legumbre', 'lenteja', 'garbanzo', 'alubia', 'judion', 'judias blancas', 'judia blanca', 'judias pintas', 'judia pinta',
  'judias rojas', 'judia roja', 'judias negras', 'judia negra', 'judias secas', 'judia seca', 'judias de careta',
  'frijol', 'frijoles', 'poroto', 'habichuela', 'faba', 'fabe', 'fabada', 'pocha', 'verdina', 'caparron', 'mongeta',
  'garrofon', 'guisante', 'haba', 'soja', 'edamame', 'tofu', 'tempeh',
  'azuki', 'adzuki', 'mungo', 'altramuz', 'altramuces', 'hummus', 'humus', 'falafel', 'dal', 'dahl', 'chana', 'masoor',
]
const NOT_LEGUME = [
  /(^|[^a-z0-9])(salsa|aceite|lecitina|brotes?|germinados?) de soja/g,
  /(^|[^a-z0-9])mongetes? tendres?/g,
]

/**
 * PRO-1285 (Seguridad, bebé): «sin embutidos» only matched an ingredient
 * called «embutido», so a household whose baby is «sin embutidos» got a
 * sándwich mixto (jamón de york) and guisantes with jamón serrano. Every
 * cured, cooked or smoked meat product counts: any «jamón» (york, cocido,
 * serrano, ibérico), sausages, bacon and cold cuts. Not fresh «lomo» nor
 * «jamoncitos de pollo» (whole words).
 */
export const CURED_MEAT_TERMS = [
  'embutido', 'fiambre', 'jamon', 'chorizo', 'chistorra', 'salchichon', 'fuet', 'longaniza', 'sobrasada', 'morcilla',
  'butifarra', 'mortadela', 'salami', 'pepperoni', 'cecina', 'lacon', 'salchicha', 'frankfurt', 'bacon', 'beicon',
  'panceta', 'pancetta', 'tocino', 'torrezno', 'guanciale', 'prosciutto', 'speck', 'lomo embuchado', 'cabeza de jabali',
  'pavo en lonchas', 'pavo cocido', 'fiambre de pavo', 'pechuga de pavo en lonchas', 'chopped', 'cabanossi', 'kabanos',
]

/**
 * PRO-1285: «sin sal» (a baby's ración, or a doctor's «poca sal») excluded
 * every recipe that lists salt — nearly all of them — so the review swapped
 * half a week and every new pick was whatever happened to list none. Salt
 * added while cooking is left out of that ración (Mimo's «Aparta la ración»
 * step); what can't be left out are foods that carry it: cured meat,
 * salted fish, stock cubes, soy sauce, olives and capers.
 */
const SALTY_TERMS = [
  ...CURED_MEAT_TERMS, 'anchoa', 'bacalao salado', 'bacalao en salazon', 'salazon', 'mojama', 'pastilla de caldo',
  'caldo en pastilla', 'cubito de caldo', 'cubito', 'avecrem', 'salsa de soja', 'tamari', 'aceituna', 'alcaparra',
]
export const SALT_KEYS = new Set(['sal', 'sal anadida', 'poca sal', 'sodio', 'bajo en sal', 'baja en sal'])

const RICE_TERMS =['arroz', 'arroces', 'risotto', 'paella', 'sushi', 'onigiri', 'biryani', 'pilaf', 'jambalaya']
const NOT_RICE = [/(^|[^a-z0-9])(vinagre|vino|papel|harina|leche|fideos) de arroz/g]

const POTATO_TERMS = ['patata', 'papa', 'bravas', 'parmentier', 'rosti']
const NOT_POTATO = [/(^|[^a-z0-9])(fecula|almidon|patata dulce|papa dulce)( de (patata|papa))?/g]

/** Offal (vísceras, casquería). */
export const OFFAL_TERMS = [
  'higado', 'higadillo', 'higaditos', 'rinon', 'callos', 'molleja', 'sesos', 'oreja', 'morro', 'manitas', 'lengua',
  'criadilla', 'asadura', 'menudillo', 'casqueria', 'visceras', 'careta', 'zarajo', 'entresijo', 'gallineja', 'tripa',
  'mondongo', 'foie', 'corazon de pollo', 'corazones de pollo', 'corazon de ternera', 'mollejas',
]
const NOT_OFFAL = [/(^|[^a-z0-9])lenguas? de gato/g, /(^|[^a-z0-9])morro fino/g]

const RED_MEAT_TERMS = [
  ...PORK_TERMS, 'ternera', 'vaca', 'vacuno', 'buey', 'cordero', 'cabrito', 'jabali', 'ciervo', 'venado', 'carne picada',
  'hamburguesa', 'chuleton', 'entrecot', 'rabo de toro', 'morcillo', 'carrillera', 'cecina', 'osobuco', 'jarrete',
  'chuleta', 'albondiga', 'roast beef', 'rosbif', 'steak tartar',
]
const NOT_RED_MEAT = [/(^|[^a-z0-9])(carne picada|hamburguesas?|albondigas?|chuletas?) de (pollo|pavo|pescado|atun|salmon|merluza|bacalao|garbanzos?|lentejas?|alubias?|tofu|soja|verduras?|quinoa)/g]

const SEAFOOD_TERMS = [
  'marisco', 'gamba', 'langostino', 'cigala', 'langosta', 'cangrejo', 'bogavante', 'mejillon', 'almeja', 'berberecho',
  'pulpo', 'calamar', 'sepia', 'chipiron', 'vieira', 'ostra', 'navaja', 'percebe', 'necora', 'centolla', 'carabinero',
  'quisquilla', 'camaron', 'zamburina', 'erizo', 'surimi', 'chopito', 'puntilla',
]

/**
 * PRO-1449 (D-1074): the three foods of the pregnancy offer, as cooking
 * rules. Raw-milk cheese: the cheeses usually made with it (a false
 * positive costs a recipe). Cured sausage: not the cooked ones (york,
 * pavo, mortadela, salchichas). Raw fish: sushi, ceviche, tartar,
 * marinated anchovies.
 */
const RAW_MILK_CHEESE_TERMS = [
  'leche cruda', 'brie', 'camembert', 'roquefort', 'cabrales', 'gorgonzola', 'torta del casar', 'queso azul',
  'queso de cabrales', 'idiazabal', 'reblochon', 'queso de tetilla curado',
]
const CURED_SAUSAGE_TERMS = [
  'embutido', 'jamon', 'chorizo', 'salchichon', 'fuet', 'longaniza', 'sobrasada', 'cecina', 'lomo embuchado',
  'salami', 'pepperoni', 'prosciutto', 'speck', 'cabanossi', 'kabanos',
]
const NOT_CURED = [/(^|[^a-z0-9])jamon (de )?(york|cocido|dulce)/g, /(^|[^a-z0-9])jamoncitos?/g]
const RAW_FISH_TERMS = [
  'pescado crudo', 'sushi', 'sashimi', 'nigiri', 'maki', 'uramaki', 'poke', 'ceviche', 'cebiche', 'tiradito', 'tartar',
  'carpaccio de salmon', 'carpaccio de atun', 'carpaccio de bacalao', 'boquerones en vinagre', 'salmon marinado', 'gravlax',
]

function group(key: string, terms: readonly string[], unless?: readonly RegExp[]): FoodGroup {
  return { key, terms, ...(unless ? { unless } : {}) }
}

/** Normalised category word → the foods it means. */
const FOOD_CATEGORIES: Record<string, Omit<FoodGroup, 'key'>> = (() => {
  const legume = { terms: LEGUME_TERMS, unless: NOT_LEGUME }
  const rice = { terms: RICE_TERMS, unless: NOT_RICE }
  const potato = { terms: POTATO_TERMS, unless: NOT_POTATO }
  const offal = { terms: OFFAL_TERMS, unless: NOT_OFFAL }
  const pork = { terms: PORK_TERMS, unless: NOT_HARAM }
  const red = { terms: RED_MEAT_TERMS, unless: [...NOT_HARAM, ...NOT_RED_MEAT] }
  const seafood = { terms: SEAFOOD_TERMS }
  const fish = { terms: FISH_TERMS.filter((t) => !SEAFOOD_TERMS.includes(t)) }
  const meat = { terms: MEAT_TERMS, unless: [...NOT_HARAM, ...NOT_RED_MEAT] }
  const cured = { terms: CURED_MEAT_TERMS }
  const rawMilkCheese = { terms: RAW_MILK_CHEESE_TERMS }
  const curedSausage = { terms: CURED_SAUSAGE_TERMS, unless: NOT_CURED }
  const rawFish = { terms: RAW_FISH_TERMS }
  return {
    embutido: cured, embutidos: cured, fiambre: cured, fiambres: cured, 'embutidos y fiambres': cured,
    'embutido y fiambre': cured, 'carne procesada': cured, 'carnes procesadas': cured, charcuteria: cured,
    legumbre: legume, legumbres: legume, 'legumbres secas': legume, 'legumbre seca': legume, 'platos de legumbre': legume, 'platos de legumbres': legume,
    arroz: rice, arroces: rice, 'platos de arroz': rice,
    patata: potato, patatas: potato, papa: potato, papas: potato,
    visceras: offal, viscera: offal, casqueria: offal, despojos: offal, menudencias: offal, 'carne de casqueria': offal,
    cerdo: pork, 'carne de cerdo': pork, porcino: pork, 'cerdo y derivados': pork,
    'carne roja': red, 'carnes rojas': red,
    marisco: seafood, mariscos: seafood,
    pescado: fish, pescados: fish,
    carne: meat, carnes: meat,
    'queso de leche cruda': rawMilkCheese, 'quesos de leche cruda': rawMilkCheese,
    'embutido curado': curedSausage, 'embutidos curados': curedSausage,
    'pescado crudo': rawFish, 'pescados crudos': rawFish,
  }
})()

/** Every category word («legumbres», «casqueria», «carne roja»…), normalised. */
export const FOOD_CATEGORY_WORDS: readonly string[] = Object.keys(FOOD_CATEGORIES)

/** «el arroz», «las legumbres» → «arroz», «legumbres». */
function categoryKey(key: string): string {
  return key.replace(/^(el|la|los|las|de|del|nada de|platos? con) /, '').trim()
}

/** The category a dislike or restriction word names («legumbres», «casquería»…), or null. */
export function foodCategory(entry: string): FoodGroup | null {
  const key = categoryKey(restrictionKey(entry))
  const found = FOOD_CATEGORIES[key]
  return found ? group(key, found.terms, found.unless) : null
}

/** A category, or the word itself as the only food («calabacín»). */
export function foodGroupFor(entry: string): FoodGroup | null {
  const key = categoryKey(restrictionKey(entry))
  if (!key) return null
  return foodCategory(key) ?? group(key, [key])
}

/** True when a normalised name has a food of the group. */
export function nameInGroup(normalizedName: string, g: FoodGroup): boolean {
  let n = normalizedName
  for (const re of g.unless ?? []) n = n.replace(re, ' ')
  return g.terms.some((t) => nameHasTerm(n, t))
}

/** True when the recipe's name or any ingredient (what a compound one contains too) has a food of the group. */
export function recipeHasFood(
  recipe: { name?: string | null; ingredients: ReadonlyArray<{ ingredientName: string; containsTags?: readonly string[] | null }> },
  g: FoodGroup,
): boolean {
  if (recipe.name && nameInGroup(normalizeText(recipe.name), g)) return true
  return recipe.ingredients.some((i) => nameInGroup(normalizeText(i.ingredientName), g) || (i.containsTags ?? []).some((t) => nameInGroup(normalizeText(t), g)))
}

interface DietRule {
  allergens: AllergenTag[]
  terms: string[]
  /** Also excludes alcoholic drinks (ALCOHOL_TERMS, vinegars excepted). */
  alcohol?: boolean
  /** Also excludes what is not halal (`nameIsHaram`). */
  halal?: boolean
}

const HALAL: DietRule = { allergens: [], terms: [], alcohol: true, halal: true }

const DIETS: Record<string, DietRule> = {
  vegetariano: { allergens: FISH_AND_SEAFOOD, terms: [...MEAT_TERMS, ...FISH_TERMS] },
  vegetariana: { allergens: FISH_AND_SEAFOOD, terms: [...MEAT_TERMS, ...FISH_TERMS] },
  ovolactovegetariano: { allergens: FISH_AND_SEAFOOD, terms: [...MEAT_TERMS, ...FISH_TERMS] },
  vegano: { allergens: [...FISH_AND_SEAFOOD, 'lactosa', 'leche', 'huevo'], terms: [...MEAT_TERMS, ...FISH_TERMS, ...ANIMAL_PRODUCT_TERMS] },
  vegana: { allergens: [...FISH_AND_SEAFOOD, 'lactosa', 'leche', 'huevo'], terms: [...MEAT_TERMS, ...FISH_TERMS, ...ANIMAL_PRODUCT_TERMS] },
  pescetariano: { allergens: [], terms: MEAT_TERMS },
  pescetariana: { allergens: [], terms: MEAT_TERMS },
  carne: { allergens: [], terms: MEAT_TERMS }, // "sin carne"
  cerdo: { allergens: [], terms: PORK_TERMS },
  halal: HALAL,
  'comida halal': HALAL,
  'carne halal': HALAL,
  'solo halal': HALAL,
  musulman: HALAL,
  musulmana: HALAL,
  musulmanes: HALAL,
  musulmanas: HALAL,
  alcohol: { allergens: [], terms: [], alcohol: true }, // "sin alcohol"
  'bebidas alcoholicas': { allergens: [], terms: [], alcohol: true },
}

const PREFIXES = [
  /^(soy |es )?(alergic[oa]|intolerante) (a los |a las |a la |al |a )?/,
  /^(alergia|intolerancia) (a los |a las |a la |al |a )?/,
  /^no (como|tomo|puedo tomar|puedo comer) /,
  /^nada de /,
  /^sin /,
  /^dieta /,
  // PRO-197: «soy celíaco», «soy vegetariana» (as told to Mimo) → the diet itself.
  /^(soy|somos|es) /,
  // PRO-312: the chip «leche (alergia)», or «marisco (alergia)» typed by hand.
  /\s*\((alergia|alergica|alergico|intolerancia)\)$/,
  // PRO-1511: the same, written in English («I'm allergic to shellfish»,
  // «gluten-free», «peanut allergy», «we're vegan», «no added salt»).
  /^(i ?['’]?m|i am|we ?['’]?re|we are|he ?['’]?s|he is|she ?['’]?s|she is|they ?['’]?re|they are) /,
  /^(severely |very |mildly )?(allergic|intolerant|sensitive) (to )?(the |any )?/,
  /^(an? |severe )?(allerg(y|ies)|intolerances?) (to )?(the |any )?/,
  /^(i |we |he |she |they )?(don ?['’]?t|do not|doesn ?['’]?t|does not|can ?['’]?t|cannot|can not) (eat|have|take|drink|tolerate) (any )?/,
  /^no (added )?/,
  /^(a |an )?(severe |mild )?/,
  /\s*\((allergy|allergic|intolerance)\)$/,
  /\s(allerg(y|ies)|intolerances?|intolerant|diet)$/,
  /[\s-]free$/,
]

/**
 * PRO-1511 (Seguridad de la dieta, before sign-ups in English): an English
 * word → the Spanish key that already means it, so «shellfish», «tree nuts»
 * or «coeliac» compile, dedupe and are stored as «marisco», «frutos secos»
 * and «sin gluten». Nothing stored changes. British and American spellings.
 * Cocina reviews the list (`specs/nutrition.md`).
 */
const ENGLISH_KEYS: Record<string, string> = {
  // Gluten (cereals containing gluten).
  gluten: 'gluten',
  wheat: 'trigo',
  coeliac: 'celiaco',
  celiac: 'celiaco',
  coeliacs: 'celiaco',
  celiacs: 'celiaco',
  'coeliac disease': 'celiaquia',
  'celiac disease': 'celiaquia',
  // Milk: the allergy (PRO-312) is not lactose intolerance.
  milk: 'leche',
  "cow's milk": 'leche de vaca',
  'cows milk': 'leche de vaca',
  "cows' milk": 'leche de vaca',
  'cow milk': 'leche de vaca',
  'milk protein': 'proteina de leche',
  'milk proteins': 'proteina de leche',
  'cows milk protein': 'proteina de leche de vaca',
  "cow's milk protein": 'proteina de leche de vaca',
  cmpa: 'aplv',
  dairy: 'lacteos',
  'dairy products': 'lacteos',
  'milk and dairy': 'lacteos',
  lactose: 'lactosa',
  // Eggs.
  egg: 'huevo',
  eggs: 'huevo',
  // Tree nuts and peanuts.
  nut: 'frutos secos',
  nuts: 'frutos secos',
  'tree nut': 'frutos secos',
  'tree nuts': 'frutos secos',
  walnut: 'nueces',
  walnuts: 'nueces',
  almond: 'almendras',
  almonds: 'almendras',
  hazelnut: 'avellanas',
  hazelnuts: 'avellanas',
  pistachio: 'pistachos',
  pistachios: 'pistachos',
  cashew: 'anacardos',
  cashews: 'anacardos',
  pecan: 'frutos secos',
  pecans: 'frutos secos',
  macadamia: 'frutos secos',
  macadamias: 'frutos secos',
  'brazil nut': 'frutos secos',
  'brazil nuts': 'frutos secos',
  peanut: 'cacahuetes',
  peanuts: 'cacahuetes',
  groundnut: 'cacahuetes',
  groundnuts: 'cacahuetes',
  // Soy.
  soy: 'soja',
  soya: 'soja',
  soybean: 'soja',
  soybeans: 'soja',
  'soy beans': 'soja',
  // Fish and shellfish: «shellfish» is crustaceans and molluscs.
  fish: 'pescado',
  shellfish: 'marisco',
  seafood: 'marisco',
  crustacean: 'crustaceos',
  crustaceans: 'crustaceos',
  prawn: 'crustaceos',
  prawns: 'crustaceos',
  shrimp: 'crustaceos',
  shrimps: 'crustaceos',
  mollusc: 'moluscos',
  molluscs: 'moluscos',
  mollusk: 'moluscos',
  mollusks: 'moluscos',
  // The rest of the 14.
  celery: 'apio',
  celeriac: 'apio',
  mustard: 'mostaza',
  sesame: 'sesamo',
  'sesame seed': 'sesamo',
  'sesame seeds': 'sesamo',
  sulphite: 'sulfitos',
  sulphites: 'sulfitos',
  sulfite: 'sulfitos',
  sulfites: 'sulfitos',
  'sulphur dioxide': 'sulfitos',
  'sulfur dioxide': 'sulfitos',
  lupin: 'altramuces',
  lupins: 'altramuces',
  lupine: 'altramuces',
  lupines: 'altramuces',
  // Diets.
  vegetarian: 'vegetariano',
  vegetarians: 'vegetariano',
  'lacto ovo vegetarian': 'ovolactovegetariano',
  'ovo lacto vegetarian': 'ovolactovegetariano',
  vegan: 'vegano',
  vegans: 'vegano',
  'plant based': 'vegano',
  pescatarian: 'pescetariano',
  pescetarian: 'pescetariano',
  pescatarians: 'pescetariano',
  meat: 'carne',
  pork: 'cerdo',
  muslim: 'musulman',
  muslims: 'musulman',
  'halal food': 'comida halal',
  'halal meat': 'carne halal',
  'halal only': 'solo halal',
  'only halal': 'solo halal',
  'alcoholic drinks': 'bebidas alcoholicas',
  salt: 'sal',
  'low salt': 'poca sal',
  'low-salt': 'poca sal',
  'low sodium': 'bajo en sal',
  'low-sodium': 'bajo en sal',
  'reduced salt': 'poca sal',
  sodium: 'sodio',
}

function strippedKey(entry: string): string {
  let s = normalizeText(entry)
  for (const re of PREFIXES) s = s.replace(re, '')
  return s.trim()
}

/** "Sin gluten" → "gluten", "alergia a los frutos secos" → "frutos secos", "shellfish allergy" → "marisco". */
export function restrictionKey(entry: string): string {
  const s = strippedKey(entry)
  return Object.hasOwn(ENGLISH_KEYS, s) ? ENGLISH_KEYS[s]! : s
}

/** PRO-1511: an English word («shellfish», «tree nuts») → its Spanish key; anything else as it is. */
export function fromEnglish(key: string): string {
  const k = normalizeText(key)
  return Object.hasOwn(ENGLISH_KEYS, k) ? ENGLISH_KEYS[k]! : k
}

/** PRO-1511: the entry is an allergen or a diet written in English («I'm allergic to shellfish», «gluten-free»). */
export function isEnglishRestriction(entry: string): boolean {
  return Object.hasOwn(ENGLISH_KEYS, strippedKey(entry))
}

/**
 * A user's restrictions live in two places: the profile (`users.restrictions`,
 * onboarding + /profile chips) and long-term memory (`user_memories.restrictions`,
 * written by the voice onboarding and by "soy celíaco" told to the assistant).
 * Every filter must apply both. Deduped by meaning ("Sin gluten" = "gluten").
 */
export function mergeRestrictions(
  profile: readonly string[] | null | undefined,
  memory?: { restrictions?: { value?: unknown } | null } | null,
): string[] {
  const fromMemory = Array.isArray(memory?.restrictions?.value) ? (memory!.restrictions!.value as unknown[]) : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const r of [...(profile ?? []), ...fromMemory]) {
    if (typeof r !== 'string') continue
    const key = restrictionKey(r)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(r)
  }
  return out
}

export interface CompiledRestrictions {
  /** Allergen tags the user must never be served. */
  allergens: Set<AllergenTag>
  /** Normalised ingredient terms (whole word, plural-tolerant). */
  terms: string[]
  /** «Sin alcohol» (or halal): no alcoholic drink in the ingredients or the name. */
  alcohol: boolean
  /** Halal: nothing `nameIsHaram` finds in the ingredients. */
  halal: boolean
  /**
   * PRO-1142: the dislikes' terms, also read against the recipe's name
   * («Oreja a la plancha» never matched «oreja de cerdo»).
   */
  dishTerms?: string[]
  /** Categories («legumbres», «casquería»…): every food in them, in the ingredients and the name. */
  groups?: FoodGroup[]
  /**
   * D-1037 audit: the rules come from an allergy or a diet (not only taste
   * vetoes), so a recipe whose allergens the import doubted is refused too.
   */
  doubtful?: boolean
}

/**
 * Compile restriction entries (allergies, diets, free text) and dislikes
 * (always free-text terms) into one predicate input.
 */
export function compileRestrictions(restrictions: readonly string[], dislikes: readonly string[] = []): CompiledRestrictions {
  const allergens = new Set<AllergenTag>()
  const terms = new Set<string>()
  let alcohol = false
  let halal = false
  const groups: FoodGroup[] = []
  for (const raw of restrictions) {
    const key = restrictionKey(raw)
    if (!key) continue
    // «cocinamos siempre sin alcohol», «nada con alcohol»…
    const diet = DIETS[key] ?? (nameHasTerm(key, 'alcohol') ? DIETS.alcohol : undefined)
    if (diet) {
      diet.allergens.forEach((a) => allergens.add(a))
      diet.terms.forEach((t) => terms.add(t))
      if (diet.alcohol) alcohol = true
      if (diet.halal) halal = true
      continue
    }
    if (MILK_ALLERGY_KEYS.has(key)) {
      allergens.add('lactosa')
      allergens.add('leche') // PRO-1538: lactose-free dairy
      MILK_TERMS.forEach((t) => terms.add(t))
      continue
    }
    const tags = ALLERGEN_ALIASES[key] ?? ((ALLERGEN_TAGS as readonly string[]).includes(key) ? [key as AllergenTag] : null)
    if (tags) {
      tags.forEach((a) => allergens.add(a))
      continue
    }
    if (SALT_KEYS.has(key)) {
      if (!groups.some((g) => g.key === 'sal')) groups.push(group('sal', SALTY_TERMS))
      continue
    }
    const category = foodCategory(key)
    if (category) {
      if (!groups.some((g) => g.key === category.key)) groups.push(category)
      continue
    }
    terms.add(key) // free text: "cilantro", "picante"…
  }
  const dishTerms = new Set<string>()
  for (const raw of dislikes) {
    const key = restrictionKey(raw)
    if (!key) continue
    const category = foodCategory(key)
    if (category) {
      if (!groups.some((g) => g.key === category.key)) groups.push(category)
      continue
    }
    terms.add(key)
    dishTerms.add(key)
  }
  const doubtful = restrictions.some((r) => !!restrictionKey(r))
  return { allergens, terms: [...terms], alcohol, halal, dishTerms: [...dishTerms], ...(groups.length ? { groups } : {}), ...(doubtful ? { doubtful } : {}) }
}

// nameHasTerm lives in nutrition/allergens.ts (PRO-160: the peanut rule
// uses it too); re-exported here for the existing callers.
export { nameHasTerm }

export interface RestrictableRecipe {
  /** Recipe name: the alcohol rule («Riñones al jerez») and the dislikes (PRO-1142) read it. */
  name?: string | null
  /**
   * PRO-1142: dislike terms (`restrictionKey`) a later «Me apetece», «Me
   * encanta» or 5 stars beats for this recipe's name (`dishDislikes.ts`).
   * Its ingredients still count.
   */
  dislikesOverridden?: readonly string[] | null
  /** Recipe-level allergen union (recipes.allergens). */
  allergens?: readonly string[] | null
  ingredients: ReadonlyArray<{
    ingredientName: string
    allergenTags?: readonly string[] | null
    /**
     * PRO-198: what a compound ingredient contains (`ingredients.contains_tags`:
     * «cerdo», «pollo», «gluten»…). Each tag counts as an allergen tag when it
     * is one, and as a word of the name for diets, dislikes and alcohol.
     */
    containsTags?: readonly string[] | null
  }>
  /**
   * PRO-346: meat, fish, shellfish or allergens the steps name and the
   * ingredients don't list (`unlistedDietMentions`, PRO-268's list for
   * Cocina). Until Cocina fixes the recipe, each one counts as an ingredient.
   */
  stepMentions?: ReadonlyArray<Pick<DietMention, 'term' | 'category'>> | null
  /** Hidden tags: `alergenos:duda` is refused with an allergy or a diet (D-1037 audit). */
  internalTags?: readonly string[] | null
}

/** What a step mention's category means for the filter: allergen tags and a word of the name. */
const STEP_CATEGORY: Record<DietCategory, { allergens: AllergenTag[]; word?: string }> = {
  carne: { allergens: [], word: 'carne' },
  pescado: { allergens: ['pescado'], word: 'pescado' },
  marisco: { allergens: SEAFOOD, word: 'marisco' },
  gluten: { allergens: ['gluten'] },
  lacteos: { allergens: ['lactosa'] },
  huevo: { allergens: ['huevo'], word: 'huevo' },
  frutos_secos: { allergens: ['frutos_secos'] },
  cacahuete: { allergens: ['cacahuetes'] },
  soja: { allergens: ['soja'] },
  sesamo: { allergens: ['sesamo'] },
  mostaza: { allergens: ['mostaza'] },
  apio: { allergens: ['apio'] },
  sulfitos: { allergens: ['sulfitos'] },
  altramuz: { allergens: ['altramuces'] },
}

/**
 * PRO-1116: the allergen tags of what the steps name unlisted, for a home
 * recipe saved with «Guardar así»: what the name says («gambas» →
 * crustáceos and marisco), else its category's tags.
 */
export function stepMentionAllergens(mentions: ReadonlyArray<Pick<DietMention, 'term' | 'category'>>): AllergenTag[] {
  const out = new Set<AllergenTag>()
  for (const m of mentions) {
    const named = inferAllergenTagsFromName(m.term)
    for (const tag of named.length > 0 ? named : STEP_CATEGORY[m.category]?.allergens ?? []) out.add(tag)
  }
  return [...out].sort()
}

/** A step mention as an ingredient: «huesos» (carne) → «hueso carne», no allergen tags. */
function stepMentionIngredients(recipe: RestrictableRecipe): RestrictableRecipe['ingredients'] {
  return (recipe.stepMentions ?? []).map((m) => {
    const cat = STEP_CATEGORY[m.category]
    // PRO-1574: «leche sin lactosa» in a step is `leche`, not `lactosa`.
    const allergenTags = m.category === 'lacteos' && inferAllergenTagsFromName(m.term).includes('leche') ? ['leche'] : cat?.allergens ?? []
    return { ingredientName: cat?.word ? `${m.term} ${cat.word}` : m.term, allergenTags }
  })
}

/** True when the recipe contains something the compiled restrictions exclude. */
export function violatesRestrictions(recipe: RestrictableRecipe, rules: CompiledRestrictions): boolean {
  if (rules.allergens.size === 0 && rules.terms.length === 0 && !rules.alcohol && !rules.halal && !rules.dishTerms?.length && !rules.groups?.length && !rules.doubtful) return false
  // D-1037 audit: with an allergy or a diet, never a recipe whose allergens are in doubt (`alergenos:duda`).
  if (rules.doubtful && hasAllergenDoubt(recipe)) return true
  if (rules.alcohol && recipe.name && nameHasAlcohol(normalizeText(recipe.name))) return true
  // A category («legumbres»): every food in it, in the name («Hummus») and the
  // ingredients («alubias rojas» of a chili sin carne), step mentions included.
  if (rules.groups?.length) {
    const withSteps = recipe.stepMentions?.length ? { ...recipe, ingredients: [...recipe.ingredients, ...stepMentionIngredients(recipe)] } : recipe
    for (const g of rules.groups) {
      if (recipe.dislikesOverridden?.includes(g.key)) {
        if (recipeHasFood({ ingredients: withSteps.ingredients }, g)) return true
      } else if (recipeHasFood(withSteps, g)) return true
    }
  }
  // PRO-1142: a dislike that names the dish keeps it out, unless the household
  // said it wants it after the dislike.
  if (rules.dishTerms?.length && recipe.name) {
    const name = normalizeText(recipe.name)
    if (rules.dishTerms.some((t) => nameHasTerm(name, t) && !recipe.dislikesOverridden?.includes(t))) return true
  }
  if (rules.allergens.size > 0) {
    // PRO-1538: a `lactosa` only «Leche sin lactosa» stored there reads `leche`.
    const stored = recipeStoredAllergens(recipe.allergens, recipe.ingredients.map((i) => ({ name: i.ingredientName, tags: i.allergenTags })))
    if (stored.some((a) => rules.allergens.has(a as AllergenTag))) return true
  }
  const ingredients = recipe.stepMentions?.length ? [...recipe.ingredients, ...stepMentionIngredients(recipe)] : recipe.ingredients
  for (const ing of ingredients) {
    if (rules.allergens.size > 0) {
      if (ingredientStoredTags(ing.ingredientName, ing.allergenTags).some((a) => rules.allergens.has(a as AllergenTag))) return true
      if (inferAllergenTagsFromName(ing.ingredientName).some((a) => rules.allergens.has(a))) return true
      // PRO-1407: an allergen that depends on the brand («chorizo»: milk, soy) is a doubt, refused like `alergenos:duda`.
      if (brandDependentAllergens(ing.ingredientName).some((a) => rules.allergens.has(a))) return true
    }
    if (rules.terms.length > 0 || rules.alcohol || rules.halal) {
      const name = normalizeText(ing.ingredientName)
      // Plant «milks» are not dairy for a vegan or a milk allergy («leche de coco», 2026-12-01).
      const termName = withoutPlantDairy(name)
      if (rules.terms.some((t) => nameHasTerm(termName, t))) return true
      if (rules.alcohol && nameHasAlcohol(name)) return true
      if (rules.halal && nameIsHaram(name)) return true
    }
    // PRO-198: what a compound ingredient contains counts as an allergen tag
    // and as a word of its name.
    for (const raw of ing.containsTags ?? []) {
      const tag = normalizeText(raw)
      if (!tag) continue
      if (rules.allergens.has(tag as AllergenTag)) return true
      if (rules.terms.some((t) => nameHasTerm(tag, t))) return true
      if (rules.alcohol && nameHasAlcohol(tag)) return true
      if (rules.halal && nameIsHaram(tag)) return true
    }
  }
  return false
}

/**
 * Ids of the recipes that break the user's allergies / diet (not dislikes).
 * Used by GET /recipes?fitsMe=1 — the menu's «Elegir otra receta» picker.
 */
export function recipeIdsBreakingRestrictions(
  recipes: ReadonlyArray<RestrictableRecipe & { id: string }>,
  restrictions: readonly string[],
): string[] {
  const rules = compileRestrictions(restrictions)
  if (rules.allergens.size === 0 && rules.terms.length === 0 && !rules.alcohol && !rules.halal && !rules.groups?.length) return []
  return recipes.filter((r) => violatesRestrictions(r, rules)).map((r) => r.id)
}
