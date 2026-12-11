/**
 * D-1037 (2026-11-30) · The «de diario» tag in production. Cocina's list of
 * everyday recipes (COC-513, `departments/cocina/diario.md` in Mimoia HQ, close
 * of 2026-11-30, E-133: «Comida o cena», «Cena ligera» and «Desayuno o
 * merienda», 139) gets the hidden tag `diario` (`EVERYDAY_RECIPE_TAG`), which
 * the menu reads since PRO-1200 (`everydayMenu.ts`) and the repertoire deck
 * since D-1037 (`repertoire.ts`). Internal tags never leave the API.
 *
 * Catalogue recipes are found by production id, else by name (staging and
 * fresh databases have other ids). Runs on every boot after `db:migrate`, like
 * `undercookedRecipes.ts` (PRO-1181), and is idempotent: it adds the tag to
 * the list, takes it off Cocina's «Bajas» (`EVERYDAY_DROPPED`, E-168: an
 * additive-only boot kept putting it back) and retires `RETIRED_RECIPES`
 * (`retirada`: out of the catalogue and the menu, still open by id).
 */
import { eq, isNull } from 'drizzle-orm'
import { EVERYDAY_RECIPE_TAG, RETIRED_RECIPE_TAG } from '@ona/shared'
import { recipes } from '../db/schema.js'
import { normalizeRecipeName } from './catalogSourceLinks.js'

/** [name, production id] — Cocina's list, in its order. */
export const EVERYDAY_RECIPES: ReadonlyArray<readonly [string, string]> = [
  // main
  ['Albóndigas en salsa española', '779b6983-c3df-45a0-8939-56ebe18e3a20'],
  ['Alitas de pollo al horno', '3e8f9067-d48d-4096-9ffe-87c5ef00709d'],
  ['Alubias con huevo y pimentón', '0edaa727-88c8-46c5-a015-f9891b2ad7fb'],
  ['Arroz a la cubana', '253cb93c-9400-4872-9611-5c862cc7dc13'],
  ['Arroz al horno', '1e102c00-e1f0-44cf-909a-6afdbd4ab6a8'],
  ['Arroz con bacalao', '82e6cadc-3cd3-463d-b170-7f527f56a160'],
  ['Arroz con pollo', 'ca6d5045-116a-4ea8-9bbf-c750a794dd21'],
  ['Arroz tres delicias', 'fdbd1244-1f11-46ca-88f6-54cca31a0add'],
  ['Atún en salsa verde', '2a1ad40e-4fa6-4edc-a863-2ebf2f7173ac'],
  ['Bacalao a la riojana', '3b4d6f65-8497-4452-b654-5bfc67afcc8a'],
  ['Bacalao con tomate', '364b48fa-d920-4a82-ac3b-7150e8b3594f'],
  ['Bacalao dorado (bacalhau à Brás)', 'b160104c-5929-432e-8dff-ad87c1ac2f6b'],
  ['Balilah (garbanzos tibios con comino y limón)', 'cb6d38de-f45b-484f-a7b3-18642f98837d'],
  ['Berenjenas rellenas', '964f3b58-88bf-4c95-be25-d2ad68a205c0'],
  ['Bonito encebollado', '6aedca10-aa1c-4200-bbb4-d729072cbec9'],
  ['Boquerones fritos', 'b3cf7bdd-aacf-4bf6-93da-65bec4e14fed'],
  ['Butifarra con judías (botifarra amb seques)', '0ab877b9-5fbd-45a6-8a2f-95951d1cdf4d'],
  ['Caballa al horno con verduras', 'abb3d985-82d4-47e2-9fe1-2f6dae2291af'],
  ['Calabacines rellenos de carne', '26c74755-bac5-42c8-916f-8950ae87bdb4'],
  ['Calamares guisados con guisantes', 'd9633a6c-2bbb-4d55-aebc-98c378d017f3'],
  ['Chipirones a la plancha con ajo, perejil y limón', '1c7a9039-761c-4856-854b-116fb884909b'],
  ['Cintas a la carbonara', '07a66de1-628f-4137-99be-b571dd31e0f6'],
  ['Contramuslos de pollo al horno con coliflor y champiñones', 'e88acba1-f1ae-43b0-8764-918e73c9f231'],
  ['Contramuslos de pollo guisados', 'b5249e05-14dd-47fa-8b93-180f576c3ee7'],
  ['Costillas de cerdo con salsa barbacoa', '6450da84-3234-46b9-907b-85bf4356108e'],
  ['Cuscús con tomate y cebolla, con costra crujiente', 'de741306-2aa1-4dba-a3ef-d8ac6e462d11'],
  ['Dorada al horno con patatas panaderas', 'f4f8ec1f-1058-4ea4-8f08-253835c66a7e'],
  ['Espaguetis a la boloñesa', '4aa8ba44-5813-4a20-9dfc-f1caf5ba3b9a'],
  ['Espaguetis con ajo y aceite', '12883885-100b-4508-b6b5-af00ed2f8994'],
  ['Espaguetis con tomate y albahaca', '5aadf3e1-01f4-4e2c-b9ac-ba4a57709fd7'],
  ['Fabes con pollo', '163c7192-8f67-435f-bd7e-7b24e4343591'],
  ['Filetes rusos con tomate', 'd5f506a3-fd91-4be4-82b0-ebd1e20c6ab1'],
  ['Garbanzos con chorizo', 'ac6871d1-642c-483d-9c55-d72770a115db'],
  ['Garbanzos con espinacas', '0e3b7022-554a-46cf-a267-0c35c555b435'],
  ['Garbanzos con espinacas y huevo', '19d50a8e-ea7d-4eba-aba9-668a05cbc489'],
  ['Garbanzos con langostinos', 'f34c074b-38ae-452b-8e45-ebce883e4d96'],
  ['Hamburguesa casera', 'c881bf3e-ebae-4fe7-9637-5c43520a24df'],
  ['Lentejas con chorizo', '9c72ee9f-af78-4998-a233-bb2ad637665f'],
  ['Lentejas estofadas', 'b01c57bf-fad2-4d81-9d56-4ba60cc689be'],
  ['Lentejas guisadas', '15e1f1c7-e084-4a44-8d1b-25ef8fce4d3b'],
  ['Lomo de cerdo a la plancha con pimiento asado', 'cc58c142-fc6f-4d29-9fe4-750aed2fba66'],
  ['Lubina a la plancha con verduras salteadas', 'f7917325-aa24-4979-9c2a-625da03868a0'],
  ['Lubina al horno', 'c6d15854-3a82-4cdb-a1fe-a96b349fc13a'],
  ['Lubina en papillote con verduras', 'd392118b-fe4c-4a72-9b31-36f083941318'],
  ['Macarrones con chorizo y tomate', '6d231e3e-930e-40b3-a8c0-99c28f442665'],
  ['Mejillones a la marinera', '4ac2e725-0e4a-449f-8ad4-f004d60eca19'],
  ['Menestra de verduras con carne', '0a914784-677c-49af-b884-764f259450c6'],
  ['Merluza a la gallega', '36b4f962-56ae-4532-bdd0-60affb280daf'],
  ['Merluza a la sidra con patatas', '3a69c712-06c2-4a12-afb5-2ce8a783e454'],
  ['Merluza rebozada con ensalada', '08e5e184-0bde-4e86-b9b6-8ea2a9b8dfbf'],
  ['Muslos de pollo en salsa', 'c34f7ce3-a8cc-4e64-a81b-b6e9f0ba0735'],
  ['Patatas a la riojana rápidas', 'd2f9c4bd-7775-45f9-b23e-6a2af2698b7b'],
  ['Patatas guisadas con pollo', '226244bb-81e4-4588-8c76-59769750e723'],
  ['Patatas viudas con huevo escalfado', 'b0090f5c-0d05-4ad2-97cf-2223f73c4d0b'],
  ['Pavo en salsa con champiñones', '9db3d186-e91d-4a29-b7fb-8e15c83deb41'],
  ['Pescadilla en salsa verde', '7ac7e481-fb6b-496d-849a-c74b8e2feefd'],
  ['Pescado del día a la plancha con refrito de ajos', 'ca782859-13d4-4a7c-b464-68843a749e7c'],
  ['Pollo a l\'ast con patatas paja', '335549f9-c720-41f5-a028-d461c5a3b478'],
  ['Pollo a la plancha con brócoli', '3e538dd1-464c-4cde-a20b-8ac2676fec7e'],
  ['Pollo al ajillo', 'e53515a6-5ee8-4594-92c1-8273905d990a'],
  ['Pollo asado con patatas y limón', '9f45ccc3-b16e-46bd-a9d2-d9b2393979ba'],
  ['Pollo empanado', 'c810a40e-7f8e-4f80-abed-d3445af3c458'],
  ['Pollo empanado al horno con patatas', '5729c0a9-55c1-4bfe-865a-7e6a49b04d9b'],
  ['Pollo sofrito con patatas y ajos fritos', 'a250ccb5-bf66-41d5-903d-880511a86813'],
  ['Salchichas con salsa de tomate', 'f8bb3ae9-1813-4b4e-87ff-c87b8e7a0b7d'],
  ['Salmón al horno con patatas', '716b70d5-c7de-4c70-b09c-9cfc0e8e2963'],
  ['Salmón en papillote con verduras', 'b54cdadd-b11f-4a6f-9852-229c5f1dd810'],
  ['Sardinas y berenjenas a la plancha', '7907a3ee-18cc-40ec-9f08-8ccbe1c3230e'],
  ['Sepia con guisantes', '74abff71-46d8-4273-b691-a58a5798506d'],
  ['Shakshuka', 'b180ad84-d7f4-425f-9ae4-66701b296be7'],
  ['Solomillo de cerdo guisado con patatas', '125eb86e-a38f-4897-906a-c3071d9c9e2d'],
  ['Ternera a la jardinera', '67a6557a-b829-4b99-a449-749a833eed1a'],
  ['Ternera con pimientos', 'a71bebd9-482f-462a-a962-c06db9731f74'],
  ['Tortilla de patatas', '084172d5-c6fc-45e7-be25-13f61d728e8a'],
  // light
  ['Acelgas rehogadas', '0a3a4035-c60f-45bd-b4fe-6e22db370d54'],
  ['Alcachofas con jamón', '60bb4388-fdf6-4646-90c8-9d4cf8110e22'],
  ['Berenjenas con queso', 'ceb747e8-131b-4bfb-9ccc-5b83fc22db71'],
  ['Bocadillo de atún con tomate', 'f3d0177f-8490-4729-9aef-fa704622374d'],
  ['Bocadillo de tortilla francesa', '285ea5a5-02ef-4ec9-a007-4b4859df09d6'],
  ['Coliflor gratinada', '701b0145-76a3-47fd-87cf-074b846afd21'],
  ['Crema de alubias blancas con picatostes', '2cc03335-57dd-4567-86f8-a7a2e6f96f91'],
  ['Crema de calabacín', '97aaa08f-5c7b-4e5b-a9ad-81435cc603c6'],
  ['Crema de calabaza', 'be605c92-2a4e-4f37-b1ff-0a66aef0f7d3'],
  ['Crema de champiñones de la Yaya', 'efc636de-d0b0-4f3e-adbd-55e8143dd39b'],
  ['Crema de espinacas rápida', '5eae1e43-d1b9-4853-b631-87c0097cff99'],
  ['Crema de puerro y patata con jamón crujiente', '93ae0cb4-2a7c-4811-954e-3f142ef0b99a'],
  ['Ensalada de atún', 'ee67516e-0d15-4cc2-934e-6c237b83e551'],
  ['Ensalada de lentejas', 'eeafda0c-c44e-4888-91a5-11095af9f4dc'],
  ['Ensalada de tomate con albahaca', '4a030838-8b8e-484e-bcf8-c465b4da1a4a'],
  ['Ensalada griega', '4a84abe8-ab59-43f1-a7cd-b611a9c29f86'],
  ['Ensaladilla rusa', '050238f1-8945-495f-909d-f1a8490a437b'],
  ['Escalibada', '3512c65b-3579-47ee-b30a-8ac7e710acb1'],
  ['Espinacas a la crema', '04cbf6f7-926e-4d1b-884d-d5603b99bc64'],
  ['Gazpacho', '5b33e833-d285-4069-a103-c9857a68fca6'],
  ['Guisantes con jamón', '29c3c55c-f936-4742-99b5-0e9600b78516'],
  ['Huevo frito con espárragos', '7a6809f7-5eea-4a33-9fae-21ce97e49d59'],
  ['Huevos al plato con tomate y guisantes', '05193c38-d577-4501-874d-1304bfd940b7'],
  ['Huevos rellenos de bonito con tomate', '32f59245-2adf-44f8-9f88-7404b4296a85'],
  ['Huevos rotos con patatas y jamón', '9fe881bf-138e-4d73-9f91-810b1659a9c6'],
  ['Judías verdes rehogadas', '4a108a5e-06c3-4859-930a-c0c208304f7e'],
  ['Melón con jamón', '78a3796e-0bf6-43db-bf57-0809c01801af'],
  ['Pizza margarita casera', '21affe34-d5df-4d8d-b35b-bcd286a1f3b9'],
  ['Repollo salteado con huevos', '2eb93b55-5550-49c8-9f92-efa38164dc9f'],
  ['Revuelto de calabacín', 'bb99c444-4701-4351-8115-bec7fe11e15c'],
  ['Revuelto de espinacas y atún', 'd2ece593-180a-4593-bab3-0e8f047a5567'],
  ['Revuelto de espinacas y queso fresco', 'db4b85ba-a4ca-4046-85d1-245e26667f88'],
  ['Revuelto de setas', '363fe9e4-a8b1-4e20-8654-b5d88e58b759'],
  ['Salmorejo', '58427401-880f-4f53-83d7-324ea956417a'],
  ['Sopa de pan y ajo', '4ac9650f-0225-4b69-bbd9-6238f749b88d'],
  ['Sopa de pollo con fideos', '726320e4-3455-4613-91f8-7f862a4becf1'],
  ['Sopa de tomate y pan de masa madre', '39b79cb5-3f4c-4b19-9521-907e03c24cd1'],
  ['Sopa juliana', 'e4538954-676d-4a4c-b9e6-92c33cfa62b9'],
  ['Sándwich de pavo, queso fresco y tomate', '7dbc764d-1e23-4f3a-a720-6d613c7195bf'],
  ['Sándwich mixto', 'd5ffddfe-9ff8-4e00-9259-640d351921df'],
  ['Tomates a la sartén con ajo', '39349eb6-3e02-4a1f-9dba-dfbeb1b770af'],
  ['Tortilla de champiñones y cebolla', 'db88cdcc-6693-405c-ac7c-9923be5564d8'],
  ['Tortilla de patatas chips', '189c06fe-cda9-487d-a207-cc1ac687b2c9'],
  ['Verduras estofadas', 'f307fcb5-26ec-401b-b3db-a7ec54246666'],
  ['Vichyssoise', '11e19a26-836a-433d-b2cc-378bb8b7f605'],
  // breakfast
  ['Batido de fresa y yogur', 'e6d3cb16-fa3c-430b-9eb1-b33f3feaf2fc'],
  ['Batido de plátano, avena y cacao', '819ba35d-738c-4304-ba6f-22bae61bbd05'],
  ['Bizcocho de plátano', '8a5afc7c-1e7f-4598-a1bc-8c15d7953a03'],
  ['Bizcocho de yogur y limón', '9d8ec3b4-7b86-431f-afe8-b6bfade280b2'],
  ['Bocadillo de queso curado y membrillo', '4de01edf-98ff-4137-ae44-8e839ea6f749'],
  ['Gachas de avena con pera y canela', 'f3af1c93-956a-49fd-9197-3b8918892104'],
  ['Huevos pasados por agua con soldaditos', '27820116-5c3f-44d9-aed6-1febe775a48d'],
  ['Huevos revueltos con tostada', '50a5cf47-563c-4465-acf9-8689e3dc4a10'],
  ['Macedonia de frutas', 'ca0fd808-9066-43b0-945a-ef5f79dd58b0'],
  ['Magdalenas caseras', 'e019c7ce-936b-46ed-8f6e-407aadd9cef2'],
  ['Pan con chocolate y aceite de oliva', 'ac6cc37e-056e-4d80-8ab1-d4cf325d8ec8'],
  ['Pan con tomate y jamón serrano', '08e8f105-5530-4d78-a9d0-f7e21aa27224'],
  ['Porridge de avena con plátano', '597be4c1-4b8c-4b82-9b3c-6b3a59c84c71'],
  ['Tostadas con aguacate y huevo', 'a3e9d08a-a96e-4eda-805b-75865471f7b9'],
  ['Tostadas con crema de cacao y avellanas casera', '3c809792-61ce-4e25-9479-0ea70b9a091d'],
  ['Tostadas con requesón y mermelada de fresa casera', '806601bc-a66c-4e72-94e4-98591802d86e'],
  ['Tostadas de queso fresco con miel y nueces', '98437548-9975-4ee9-b29b-bb20097959ad'],
  ['Yogur con avena y manzana', '4abec2e1-753e-417e-95cc-ef62abd2cebb'],
  ['Yogur con fresas y copos de avena tostados', 'f4c18405-b390-4fd0-a0c7-6078c04283ca'],
  ['Yogur con granola casera', 'e69e628a-114a-43dc-a5ae-478b4b5d3511'],
]

/** [name, production id] — Cocina's «Bajas» of 2026-11-30: never `diario`, even if someone tags them by hand. */
export const EVERYDAY_DROPPED: ReadonlyArray<readonly [string, string]> = [
  ['Albóndigas de pollo con tomate', '90cd5a3c-aa0b-4d91-aa76-9718eabb6af9'],
  ['Albóndigas express', '4649d0b9-129b-497f-8378-8104ff50c786'],
  ['Lasaña de verduras', 'b4a9753a-4bc7-40f0-ad5c-1ddc28db10bf'],
  ['Macarrones de casa', '117835cd-13bc-4cda-a589-57e3898b6ea6'],
  ['Pasta boloñesa vegetal', '6bdde1e1-4b7a-4daf-a519-72e683b0f007'],
  ['Pasta carbonara', '0dbae611-91f9-43e2-ad3c-00c076ffac50'],
  ['Crema de champiñones', '3ea68756-43e8-4d51-a24e-649f763dfde6'],
  ['Pisto con huevo frito a la Thermomix', 'aba51442-4e48-4220-9fa6-1a033e599dfd'],
  ['Sopa de cocido con fideos', '986e3683-da9f-41c5-90b5-927f94890b08'],
]

/** [name, production id] — out of the catalogue (`retirada`): soja texturizada, «no es de casa» (E-165). */
export const RETIRED_RECIPES: ReadonlyArray<readonly [string, string]> = [
  ['Pasta boloñesa vegetal', '6bdde1e1-4b7a-4daf-a519-72e683b0f007'],
]

const nameKey = (name: string) => normalizeRecipeName(name.replace(/\s*\([^)]*\)\s*$/, ''))
const index = (list: ReadonlyArray<readonly [string, string]>) => ({
  ids: new Set(list.map(([, id]) => id)),
  names: new Set(list.map(([name]) => nameKey(name))),
})
const LISTED = index(EVERYDAY_RECIPES)
const DROPPED = index(EVERYDAY_DROPPED)
const RETIRED = index(RETIRED_RECIPES)

/** By id first; by name (exact, without accents, case or a trailing «(…)») only when the id is in neither list. */
function inList(r: { id: string; name: string }, list: typeof LISTED, other: typeof LISTED): boolean {
  return list.ids.has(r.id) || (!other.ids.has(r.id) && list.names.has(nameKey(r.name)))
}

/** Pure: a catalogue recipe of Cocina's list (by id, else by name). */
export function isListedEveryday(r: { id: string; name: string }): boolean {
  return inList(r, LISTED, DROPPED)
}

/** Pure: one of Cocina's «Bajas» (by id, else by name). */
export function isDroppedEveryday(r: { id: string; name: string }): boolean {
  return inList(r, DROPPED, LISTED)
}

/** Pure: a catalogue recipe to retire (by id, else by name). */
export function isRetiredByCocina(r: { id: string; name: string }): boolean {
  return RETIRED.ids.has(r.id) || RETIRED.names.has(nameKey(r.name))
}

/** Pure: the internal tags with `diario` added, or null when it already has it or isn't listed. */
export function withEverydayTag(r: { id: string; name: string; internalTags?: readonly string[] | null }): string[] | null {
  if (!isListedEveryday(r) || (r.internalTags ?? []).includes(EVERYDAY_RECIPE_TAG)) return null
  return [...(r.internalTags ?? []), EVERYDAY_RECIPE_TAG]
}

/**
 * Pure: the internal tags after Cocina's lists — `diario` on the listed, off
 * the dropped and the retired, `retirada` on the retired — or null when
 * nothing changes.
 */
export function everydayInternalTags(r: { id: string; name: string; internalTags?: readonly string[] | null }): string[] | null {
  const tags = [...(r.internalTags ?? [])]
  const retire = isRetiredByCocina(r)
  let next = tags
  if (isDroppedEveryday(r) || retire) next = next.filter((t) => t !== EVERYDAY_RECIPE_TAG)
  else if (isListedEveryday(r) && !next.includes(EVERYDAY_RECIPE_TAG)) next = [...next, EVERYDAY_RECIPE_TAG]
  if (retire && !next.includes(RETIRED_RECIPE_TAG)) next = [...next, RETIRED_RECIPE_TAG]
  return next.length === tags.length && next.every((t, i) => t === tags[i]) ? null : next
}

type Db = typeof import('../db/connection.js').db

export async function applyEverydayTags(
  db: Db,
  log: (line: string) => void = console.log,
): Promise<{ tagged: number; untagged: number; retired: number; missing: number }> {
  const catalogue = await db
    .select({ id: recipes.id, name: recipes.name, internalTags: recipes.internalTags })
    .from(recipes)
    .where(isNull(recipes.authorId))
  let tagged = 0
  let untagged = 0
  let retired = 0
  const found = new Set<string>()
  for (const r of catalogue) {
    if (isListedEveryday(r)) found.add(LISTED.ids.has(r.id) ? r.id : nameKey(r.name))
    const next = everydayInternalTags(r)
    if (!next) continue
    const had = r.internalTags ?? []
    if (next.includes(EVERYDAY_RECIPE_TAG) && !had.includes(EVERYDAY_RECIPE_TAG)) tagged++
    if (!next.includes(EVERYDAY_RECIPE_TAG) && had.includes(EVERYDAY_RECIPE_TAG)) untagged++
    if (next.includes(RETIRED_RECIPE_TAG) && !had.includes(RETIRED_RECIPE_TAG)) retired++
    await db.update(recipes).set({ internalTags: next }).where(eq(recipes.id, r.id))
  }
  const missing = EVERYDAY_RECIPES.filter(([name, id]) => !found.has(id) && !found.has(nameKey(name))).length
  log(
    `[everyday-tags] ${tagged} recetas con la etiqueta «${EVERYDAY_RECIPE_TAG}», ${untagged} sin ella (bajas), ` +
      `${retired} retiradas; ${missing} de la lista sin encontrar`,
  )
  return { tagged, untagged, retired, missing }
}
