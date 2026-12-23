import { z } from 'zod'
import { DIFFICULTIES, MEALS, SEASONS, UNITS } from '../constants/enums.js'
import { isIsoDay } from './recipeOfTheDay.js'
import { COURSES } from './recipe.js'

/**
 * Catalogue import from the admin page «Recetas pendientes»
 * (specs/catalog-import.md). Shared so the page checks Cocina's batch file
 * with the very same schema `POST /admin/catalog-import/jobs` uses — the
 * contract test (apps/api/src/tests/catalogImportFile.test.ts) runs
 * `buildCatalogImportPayload`'s output through `catalogImportRequestSchema`
 * and the importer (`draftsFromCocinaJson`).
 *
 * The file is Cocina's hand-authored shape: `{ source?, recipes: [...] }` or a
 * bare list, ingredients by name with `qty`/`unit`, steps as text or
 * `{ text }`, and `source` (origin, book, page, credit) for the file or per
 * recipe. Nothing here is ever shown to households.
 */

export const CATALOG_ORIGINS = ['cocina', 'miguel'] as const
export type CatalogOriginName = (typeof CATALOG_ORIGINS)[number]

/** Batch id: what `import_batch` holds and the CLI's `--batch=`. */
export const CATALOG_BATCH_ID_RE = /^[a-z0-9][a-z0-9-]{0,59}$/
export const CATALOG_IMPORT_MAX_RECIPES = 200
/** Characters of JSON text the page accepts (the API's body limit is above it). */
export const CATALOG_IMPORT_MAX_CHARS = 1_500_000
const MAX_PROBLEMS = 25

const UNIT_LIST = 'g, ml, u, cda, cdita, pizca o al_gusto'

/** PRO-1312: why a batch without `reescrita: true` doesn't go in. */
export const NOT_REWRITTEN =
  'La tanda no viene reescrita: el fichero tiene que ser { "reescrita": true, "recipes": [...] }, con los pasos en palabras de la casa y las etiquetas de cada receta. Sin reescribir ya no se importa (gastaba la API de Mimoia).'

const toStepObject = (v: unknown) => (typeof v === 'string' ? { text: v } : v)
const toFileObject = (v: unknown) => (Array.isArray(v) ? { recipes: v } : v)

const sourceSchema = z.object({
  origin: z.enum(CATALOG_ORIGINS).optional(),
  book: z.string().max(200).nullish(),
  page: z.union([z.string().max(40), z.number()]).nullish(),
  file: z.string().max(200).nullish(),
  credit: z.string().max(300).nullish(),
  url: z.string().max(500).url().nullish(),
})

const ingredientSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    qty: z.number().optional(),
    quantity: z.number().optional(),
    unit: z.enum(UNITS),
    note: z.string().max(300).nullish(),
    optional: z.boolean().optional(),
    section: z.string().max(80).nullish(),
    /** «Cocinar ahora»: true = without it it isn't the dish; false = it can be left out. Absent = automatic rule. */
    imprescindible: z.boolean().optional(),
    /** «Cocinar ahora»: catalogue ingredient names that can stand in for this one (nata → leche). */
    sustitutos: z.array(z.string().trim().min(1).max(120)).max(5).optional(),
    /**
     * PRO-1312: the catalogue ingredient this line is — its id or its exact
     * name (accents, case and spacing aside). The import matches it without
     * the AI; a line that doesn't match stays in the audit.
     */
    catalogo: z.string().trim().min(1).max(120).optional(),
  })
  .superRefine((i, ctx) => {
    const key = i.qty == null && i.quantity != null ? 'quantity' : 'qty'
    const q = i.qty ?? i.quantity
    if (q == null) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'missing' })
    else if (!Number.isFinite(q) || q < 0 || (q === 0 && i.unit !== 'al_gusto' && i.unit !== 'pizca')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'positive' })
    }
  })

const stepSchema = z.preprocess(
  toStepObject,
  z.object({
    text: z.string().trim().min(1).max(2000),
    /** PRO-1097: only read when the batch is `reescrita` (the house steps, as the rewriter returns them). */
    durationMin: z.number().int().min(0).max(1440).nullish(),
    temperature: z.number().int().min(0).max(350).nullish(),
    technique: z.string().max(60).nullish(),
    /** 0-based indexes into the recipe's ingredient list. */
    ingredientRefs: z.array(z.number().int().min(0)).max(80).optional(),
  }),
)

/**
 * PRO-373: a base the recipe uses (sofrito, verduras asadas…), by the name of
 * a catalogue recipe or one of the same batch, and how many of its servings
 * for the recipe's `servings`. A name that isn't found rejects the recipe.
 */
const baseSchema = z.object({
  name: z.string().trim().min(1).max(150),
  servings: z.number().positive().max(100),
  /**
   * PRO-1341 (D-1033): how a household starts with this base in this dish,
   * «la hago» or «la compro», decided by Cocina recipe by recipe. Absent =
   * «la hago». A «solo casera» base is always «la hago».
   */
  empieza: z.enum(['la hago', 'la compro']).optional(),
})

/**
 * PRO-1341: «Si no la haces», on a base: the product to buy (a catalogue
 * ingredient, by name), what to look for on its label (never a brand) and
 * whether a serving of 100 is grams or ml (caldos: ml).
 */
const boughtBaseSchema = z.object({
  producto: z.string().trim().min(1).max(150),
  etiqueta: z.string().trim().max(300).nullish(),
  unidad: z.enum(['g', 'ml']).optional(),
})

/**
 * PRO-1097 (D-150, C): the labels `catalogRewriter` gives a recipe, written
 * by Cocina (Claude Code, on the subscription) in a batch with
 * `reescrita: true`, so the import saves it without calling the model.
 * `difficulty`, `meals`, `seasons`, `freezable` and `fridgeDays` are the
 * recipe's own fields above. Since PRO-1312 (D-164) a batch without
 * `reescrita: true` is refused (`NOT_REWRITTEN`).
 */
export const catalogRewriteLabelsSchema = z.object({
  course: z.enum(COURSES).nullish(),
  dishType: z.string().trim().max(60).nullish(),
  protein: z.string().trim().max(60).nullish(),
  techniques: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  cuisine: z.string().trim().max(60).nullish(),
  activeTime: z.number().int().min(0).max(1440).nullish(),
  totalTime: z.number().int().min(0).max(2880).nullish(),
  allergenDoubt: z.boolean().optional(),
  allergenNote: z.string().max(300).nullish(),
  tips: z.string().max(600).nullish(),
})

export const cocinaRecipeSchema = catalogRewriteLabelsSchema.extend({
  name: z.string().trim().min(1).max(150),
  servings: z.number().int().positive().max(100).optional(),
  prepTime: z.number().int().min(0).max(1440).nullish(),
  cookTime: z.number().int().min(0).max(1440).nullish(),
  difficulty: z.enum(DIFFICULTIES).nullish(),
  meals: z.array(z.enum(MEALS)).optional(),
  seasons: z.array(z.enum(SEASONS)).optional(),
  tags: z.array(z.string().max(60)).max(30).optional(),
  equipment: z.array(z.string().max(60)).max(30).optional(),
  ingredients: z.array(ingredientSchema).min(1).max(80),
  steps: z.array(stepSchema).min(1).max(60),
  /** PRO-372: «Se puede congelar» / «No se congela». Absent = the rewriter guesses it. */
  freezable: z.boolean().nullish(),
  /** PRO-372: «Aguanta N días en nevera». Absent = the rewriter guesses it. */
  fridgeDays: z.number().int().min(1).max(30).nullish(),
  /** D-1028: «Y si tienes más tiempo…», how the quick version gets better with more time. */
  moreTime: z.string().trim().max(2000).nullish(),
  /** PRO-1099: the day (AAAA-MM-DD) it is «la receta del día»; one recipe per day. */
  featuredOn: z
    .string()
    .nullish()
    .refine((v) => v == null || isIsoDay(v), { message: 'la fecha de la receta del día (featuredOn) tiene que ser un día AAAA-MM-DD (por ejemplo, 2026-11-05)' }),
  source: sourceSchema.optional(),
  bases: z.array(baseSchema).max(10).optional(),
  /**
   * PRO-1312: what the plated dish looks like, for its house photo (what
   * `describeDish` would answer). With it, the photo doesn't ask the model.
   */
  photoDescription: z.string().trim().min(1).max(500).nullish(),
  /** PRO-1341: a base only made at home (the sofrito): no «la compro». */
  soloCasera: z.boolean().optional(),
  /** PRO-1341: «Si no la haces», on a base. */
  siNoLaHaces: boughtBaseSchema.nullish(),
  /** D-1045: the catador's opinion (its «veredicto» and «porque»), shown at La mesa de la Yaya. */
  catador: z.object({ verdict: z.string().trim().min(1).max(60), why: z.string().trim().max(600).nullish() }).nullish(),
})

export const cocinaBatchFileSchema = z.preprocess(
  toFileObject,
  z.object({
    source: sourceSchema.optional(),
    /**
     * PRO-1097: the steps are already the house's (written by Cocina, never
     * the source's text) and the labels come in each recipe: the import
     * doesn't call the rewriter.
     */
    reescrita: z.boolean().optional(),
    recipes: z.array(cocinaRecipeSchema).min(1).max(CATALOG_IMPORT_MAX_RECIPES),
  }).superRefine((file, ctx) => {
    // PRO-1312 (D-164): the import no longer rewrites with the API; Cocina does.
    if (file.reescrita !== true && file.recipes.length > 0) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['reescrita'], message: NOT_REWRITTEN })
    // PRO-1099: one recipe of the day per day, inside the file too.
    const firstOn = new Map<string, number>()
    file.recipes.forEach((r, i) => {
      if (!r.featuredOn) return
      const first = firstOn.get(r.featuredOn)
      if (first == null) return void firstOn.set(r.featuredOn, i)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['recipes', i, 'featuredOn'],
        message: `la fecha de la receta del día (featuredOn) ${r.featuredOn} ya es la de la receta ${first + 1}; solo hay una receta del día por día`,
      })
    })
    // PRO-1341: a «solo casera» base is never bought.
    const fold = (name: string) => name.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ')
    const homeMadeOnly = new Set(file.recipes.filter((r) => r.soloCasera).map((r) => fold(r.name)))
    file.recipes.forEach((r, i) => {
      if (r.soloCasera && r.siNoLaHaces) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['recipes', i, 'siNoLaHaces'],
          message: 'es «solo casera» (soloCasera): no lleva «Si no la haces»; quita una de las dos',
        })
      }
      ;(r.bases ?? []).forEach((b, k) => {
        if (b.empieza !== 'la compro' || !homeMadeOnly.has(fold(b.name))) return
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['recipes', i, 'bases', k, 'empieza'],
          message: `«${b.name}» es «solo casera»: empieza en «la hago»`,
        })
      })
    })
  }),
)
export type CocinaBatchFile = z.infer<typeof cocinaBatchFileSchema>

/** Body of `POST /admin/catalog-import/check` and `/jobs`. */
export const catalogImportRequestSchema = z.object({
  batch: z.string().regex(CATALOG_BATCH_ID_RE),
  fileName: z.string().max(200).nullish(),
  file: cocinaBatchFileSchema,
})
export type CatalogImportRequest = z.infer<typeof catalogImportRequestSchema>

// ─── Checking a file, in Spanish ────────────────────────────────

export type CocinaBatchCheck =
  | { ok: true; file: CocinaBatchFile; origin: CatalogOriginName; book: string | null; names: string[]; warnings: string[] }
  | { ok: false; problems: string[] }

const FIELDS: Record<string, { label: string; plural?: boolean }> = {
  name: { label: 'el nombre' },
  servings: { label: 'las raciones (servings)', plural: true },
  prepTime: { label: 'el tiempo de preparación (prepTime)' },
  cookTime: { label: 'el tiempo de cocción (cookTime)' },
  difficulty: { label: 'la dificultad (difficulty)' },
  meals: { label: 'las comidas (meals)', plural: true },
  seasons: { label: 'las temporadas (seasons)', plural: true },
  tags: { label: 'las etiquetas (tags)', plural: true },
  equipment: { label: 'el equipo (equipment)' },
  qty: { label: 'la cantidad (qty)' },
  quantity: { label: 'la cantidad (quantity)' },
  unit: { label: 'la unidad' },
  note: { label: 'la nota (note)' },
  optional: { label: 'optional' },
  section: { label: 'la sección (section)' },
  text: { label: 'el texto' },
  freezable: { label: 'si se congela (freezable)' },
  fridgeDays: { label: 'los días en nevera (fridgeDays)', plural: true },
  featuredOn: { label: 'la fecha de la receta del día (featuredOn)' },
  moreTime: { label: '«Y si tienes más tiempo…» (moreTime)' },
  source: { label: 'source' },
  origin: { label: 'el origen (source.origin)' },
  book: { label: 'el libro (source.book)' },
  page: { label: 'la página (source.page)' },
  file: { label: 'el fichero (source.file)' },
  credit: { label: 'el crédito (source.credit)' },
  url: { label: 'el enlace al original (source.url)' },
  reescrita: { label: 'reescrita' },
  durationMin: { label: 'los minutos del paso (durationMin)', plural: true },
  temperature: { label: 'la temperatura (temperature)' },
  technique: { label: 'la técnica del paso (technique)' },
  ingredientRefs: { label: 'los ingredientes del paso (ingredientRefs)', plural: true },
  course: { label: 'el tipo de plato del menú (course)' },
  dishType: { label: 'el tipo de plato (dishType)' },
  protein: { label: 'la proteína (protein)' },
  techniques: { label: 'las técnicas (techniques)', plural: true },
  cuisine: { label: 'la cocina (cuisine)' },
  activeTime: { label: 'el tiempo activo (activeTime)' },
  totalTime: { label: 'el tiempo total (totalTime)' },
  allergenDoubt: { label: 'la duda de alérgenos (allergenDoubt)' },
  allergenNote: { label: 'la nota de alérgenos (allergenNote)' },
  tips: { label: 'el consejo (tips)' },
  bases: { label: 'las bases (bases)', plural: true },
  catalogo: { label: 'el ingrediente del catálogo (catalogo)' },
  photoDescription: { label: 'la descripción para la foto (photoDescription)' },
  empieza: { label: 'con qué empieza («la hago» o «la compro», empieza)' },
  soloCasera: { label: '«solo casera» (soloCasera)' },
  siNoLaHaces: { label: '«Si no la haces» (siNoLaHaces)' },
  producto: { label: 'el producto de «Si no la haces» (producto)' },
  etiqueta: { label: 'qué mirar en la etiqueta (etiqueta)' },
  unidad: { label: 'la unidad de la base (unidad)' },
}

const TYPE_NAMES: Record<string, string> = {
  string: 'un texto',
  number: 'un número',
  integer: 'un número entero',
  boolean: 'verdadero o falso (true/false)',
  array: 'una lista',
  object: 'un objeto',
}

function joinOptions(options: readonly (string | number)[]): string {
  const list = options.map(String)
  return list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} o ${list[list.length - 1]}`
}

function textOf(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ') : null
}

function recipesOf(json: unknown): unknown[] {
  if (Array.isArray(json)) return json
  const list = (json as { recipes?: unknown } | null)?.recipes
  return Array.isArray(list) ? list : []
}

/** «Receta 2 («Bizcocho»), ingrediente 3 («huevo»), paso 1» for a path into the file. */
function locate(path: ReadonlyArray<string | number>, json: unknown): { where: string; rest: Array<string | number> } {
  if (path[0] !== 'recipes' || typeof path[1] !== 'number') return { where: '', rest: [...path] }
  const i = path[1]
  const recipe = recipesOf(json)[i] as Record<string, unknown> | undefined
  const name = textOf(recipe?.name)
  let where = `Receta ${i + 1}${name ? ` («${name}»)` : ''}`
  let rest = path.slice(2)
  if (rest[0] === 'ingredients' && typeof rest[1] === 'number') {
    const ing = (Array.isArray(recipe?.ingredients) ? recipe!.ingredients : [])[rest[1]] as Record<string, unknown> | undefined
    const ingName = textOf(ing?.name)
    where += `, ingrediente ${rest[1] + 1}${ingName ? ` («${ingName}»)` : ''}`
    rest = rest.slice(2)
  } else if (rest[0] === 'steps' && typeof rest[1] === 'number') {
    where += `, paso ${rest[1] + 1}`
    rest = rest.slice(2)
  } else if (rest[0] === 'bases' && typeof rest[1] === 'number') {
    const b = (Array.isArray(recipe?.bases) ? recipe!.bases : [])[rest[1]] as Record<string, unknown> | undefined
    const baseName = textOf(b?.name)
    where += `, base ${rest[1] + 1}${baseName ? ` («${baseName}»)` : ''}`
    rest = rest.slice(2)
  }
  return { where, rest }
}

/** What went wrong; `field` (an element of a list such as `meals`) goes with the location. */
function phrase(issue: z.ZodIssue, rest: Array<string | number>, path: ReadonlyArray<string | number>): string | { field: string; text: string } {
  const last = rest[rest.length - 1]
  const key = typeof last === 'string' ? last : typeof rest[rest.length - 2] === 'string' ? (rest[rest.length - 2] as string) : null
  const field = key ? FIELDS[key] : undefined
  const label = field?.label ?? (key ? `«${key}»` : '')
  const verb = (one: string, many: string) => (field?.plural ? many : one)
  const elementOf = typeof last === 'number' && key != null
  const parentKey = path[path.length - 2]

  switch (issue.code) {
    case z.ZodIssueCode.invalid_type: {
      if (rest.length === 0) {
        if (parentKey === 'steps') return 'tiene que ser un texto'
        if (parentKey === 'ingredients') return 'tiene que ser un objeto con name, qty y unit'
        return 'tiene que ser un objeto'
      }
      if (issue.received === 'undefined' || issue.received === 'null') return `${verb('falta', 'faltan')} ${label}`
      const expected = TYPE_NAMES[issue.expected] ?? issue.expected
      return elementOf ? { field: key!, text: `cada elemento tiene que ser ${expected}` } : `${label} ${verb('tiene', 'tienen')} que ser ${expected}`
    }
    case z.ZodIssueCode.invalid_enum_value: {
      const options = key === 'unit' ? UNIT_LIST : joinOptions(issue.options)
      const got = `«${String(issue.received)}» no vale; usa ${options}`
      return elementOf ? { field: key!, text: got } : `${label} ${got}`
    }
    case z.ZodIssueCode.too_small: {
      if (issue.type === 'array' && key === 'ingredients') return 'no tiene ingredientes'
      if (issue.type === 'array' && key === 'steps') return 'no tiene pasos'
      if (issue.type === 'string') return `${label} ${verb('está vacío', 'están vacíos')}`
      if (issue.type === 'number') {
        return Number(issue.minimum) <= 0 && issue.inclusive
          ? `${label} no ${verb('puede', 'pueden')} ser negativo`
          : `${label} ${verb('tiene', 'tienen')} que ser mayor que 0`
      }
      return `${label} se ${verb('queda', 'quedan')} corto`
    }
    case z.ZodIssueCode.too_big: {
      if (issue.type === 'string') return `${label} es demasiado largo (máximo ${issue.maximum} caracteres)`
      if (issue.type === 'array') return `${label} ${verb('trae', 'traen')} demasiados elementos (máximo ${issue.maximum})`
      return `${label} es demasiado grande (máximo ${issue.maximum})`
    }
    case z.ZodIssueCode.invalid_union:
      return `${label} no tiene un formato válido`
    case z.ZodIssueCode.invalid_string:
      return issue.validation === 'url' ? `${label} no es un enlace (empieza por https://)` : `${label} no tiene un formato válido`
    case z.ZodIssueCode.custom:
      if (issue.message === 'missing') return `falta ${label}`
      if (issue.message === 'positive') return `${label} tiene que ser mayor que 0`
      return issue.message
    default:
      return issue.message
  }
}

/** Root-level issues: the file's shape as a whole. */
function rootProblem(issue: z.ZodIssue): string | null {
  const p = issue.path
  if (p.length === 0) return 'El fichero tiene que ser una lista de recetas o un objeto con «recipes».'
  if (p.length === 1 && p[0] === 'recipes') {
    if (issue.code === z.ZodIssueCode.invalid_type) {
      return issue.received === 'undefined' ? 'Falta la lista «recipes» (o pon directamente una lista de recetas).' : '«recipes» tiene que ser una lista de recetas.'
    }
    if (issue.code === z.ZodIssueCode.too_small) return 'El fichero no trae ninguna receta.'
    if (issue.code === z.ZodIssueCode.too_big) {
      return `La tanda trae demasiadas recetas: el máximo por tanda es ${CATALOG_IMPORT_MAX_RECIPES}. Pártela en dos ficheros.`
    }
  }
  return null
}

/** Pure: the schema's issues as sentences for Miguel, capped at 25 (+ «y N problemas más»). */
export function cocinaBatchProblems(error: z.ZodError, json: unknown): string[] {
  const out: string[] = []
  for (const issue of error.issues) {
    const root = rootProblem(issue)
    if (root) {
      out.push(root)
      continue
    }
    const located = locate(issue.path, json)
    const said = phrase(issue, located.rest, issue.path)
    const where = typeof said === 'string' ? located.where : [located.where, said.field].filter(Boolean).join(', ')
    const what = typeof said === 'string' ? said : said.text
    const sentence = where ? `${where}: ${what}` : what.charAt(0).toUpperCase() + what.slice(1)
    out.push(sentence.endsWith('.') ? sentence : `${sentence}.`)
  }
  const unique = [...new Set(out)]
  if (unique.length <= MAX_PROBLEMS) return unique
  return [...unique.slice(0, MAX_PROBLEMS), `…y ${unique.length - MAX_PROBLEMS} problemas más.`]
}

function foldName(s: string): string {
  return s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Pure: check a parsed batch file. */
export function checkCocinaBatch(json: unknown): CocinaBatchCheck {
  const parsed = cocinaBatchFileSchema.safeParse(json)
  if (!parsed.success) return { ok: false, problems: cocinaBatchProblems(parsed.error, json) }
  const file = parsed.data
  const origin: CatalogOriginName = file.source?.origin ?? 'cocina'
  const names = file.recipes.map((r) => r.name)
  const warnings: string[] = []
  const seen = new Map<string, string>()
  for (const name of names) {
    const key = foldName(name)
    const first = seen.get(key)
    if (first) warnings.push(`«${first}» sale dos veces en el fichero: la segunda se saltará como repetida.`)
    else seen.set(key, name)
  }
  const fromMiguel = origin === 'miguel' || file.recipes.some((r) => r.source?.origin === 'miguel')
  if (fromMiguel) {
    warnings.push('El fichero dice que hay recetas de tus fuentes (origin «miguel»): esas se pueden publicar sin pasar por tu revisión, en cuanto pasen la auditoría.')
  }
  return { ok: true, file, origin, book: textOf(file.source?.book), names, warnings }
}

/** Pure: check the text of a batch file (pasted or read from disk). */
export function checkCocinaBatchText(text: string): CocinaBatchCheck {
  if (!text.trim()) return { ok: false, problems: ['Pega el JSON de la tanda o sube el fichero.'] }
  if (text.length > CATALOG_IMPORT_MAX_CHARS) {
    return { ok: false, problems: [`El fichero es demasiado grande (más de ${Math.round(CATALOG_IMPORT_MAX_CHARS / 1_000_000 * 10) / 10} MB). Pártelo en dos tandas.`] }
  }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (err) {
    const msg = (err as Error)?.message ?? ''
    const lc = /line (\d+) column (\d+)/.exec(msg)
    let where = lc ? `la línea ${lc[1]}, columna ${lc[2]}` : null
    const pos = /position (\d+)/.exec(msg)
    if (!where && pos) {
      const before = text.slice(0, Number(pos[1]))
      const line = before.split('\n').length
      where = `la línea ${line}, columna ${before.length - before.lastIndexOf('\n')}`
    }
    return {
      ok: false,
      problems: [`No es un JSON válido${where ? `: revisa ${where}` : ''} (suele ser una coma de más o de menos, o unas comillas sin cerrar).`],
    }
  }
  return checkCocinaBatch(json)
}

/** Pure: batch id from the file name, without the date in front («2026-10-20-cocina-01.json» → «cocina-01»). */
export function suggestCatalogBatchId(fileName: string | null | undefined): string {
  if (!fileName) return ''
  return foldName(fileName.replace(/\.[^.]+$/, ''))
    .replace(/^\d{4}-\d{2}-\d{2}[-_ ]+/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')
}

/** Pure: what the page sends to the API, or why it can't send it yet. */
export function buildCatalogImportPayload(input: { text: string; fileName?: string | null; batch: string }):
  | { ok: true; payload: CatalogImportRequest; check: Extract<CocinaBatchCheck, { ok: true }> }
  | { ok: false; problems: string[] } {
  const batch = input.batch.trim().toLowerCase()
  const batchProblem = CATALOG_BATCH_ID_RE.test(batch)
    ? []
    : [batch ? 'El nombre de la tanda: solo minúsculas, números y guiones, hasta 60 (por ejemplo, cocina-02).' : 'Ponle nombre a la tanda (por ejemplo, cocina-02).']
  const check = checkCocinaBatchText(input.text)
  if (!check.ok) return { ok: false, problems: [...batchProblem, ...check.problems] }
  if (batchProblem.length) return { ok: false, problems: batchProblem }
  return { ok: true, payload: { batch, fileName: input.fileName?.trim() || null, file: check.file }, check }
}

// ─── What the admin page reads ──────────────────────────────────

/** Where a draft stands under the publish rule (rule of Miguel 2026-10-16, D-099). */
export type CatalogDraftDecision = 'publicable' | 'auditoria' | 'sin_revisar' | 'rechazada' | 'sin_foto'

export const CATALOG_DRAFT_DECISION_LABELS: Record<CatalogDraftDecision, string> = {
  publicable: 'Lista para publicar',
  auditoria: 'Espera por la auditoría',
  sin_revisar: 'Sin revisar',
  rechazada: 'Descartada',
  sin_foto: 'Esperando su foto',
}

export interface CatalogDraftView {
  id: string
  name: string
  batch: string
  origin: CatalogOriginName
  book: string | null
  page: string | null
  file: string | null
  /** The line the ficha will show under the title (D-067), or null. */
  credit: string | null
  imageUrl: string | null
  servings: number
  totalTime: number | null
  difficulty: string | null
  /** Ingredient names, in order. */
  ingredients: string[]
  stepCount: number
  tips: string | null
  tags: string[]
  allergenDoubt: boolean
  auditIssues: Array<{ code: string; label: string }>
  /** Miguel's verdict: 'ok', 'no' (descartada) or null (not given). */
  verdict: 'ok' | 'no' | null
  reviewedAt: string | null
  decision: CatalogDraftDecision
  /** Publishing was asked for: it goes out by itself once its photo is made. */
  waitingPhoto: boolean
  createdAt: string | null
}

export interface CatalogDraftBatchView {
  batch: string
  origins: CatalogOriginName[]
  /** Drafts still to decide (and approved ones waiting), allergen doubts first. */
  pending: CatalogDraftView[]
  /** Drafts Miguel turned down: never published, kept so a re-import skips them. */
  discarded: CatalogDraftView[]
  publishedCount: number
  /** How many «Publicar las aprobadas» would publish: now, or once their photo is made. */
  publishable: number
  lastImportedAt: string | null
}

/** D-1065: a published recipe the Yaya sent to the kitchen («Hay que mirarla»), with her reason. */
export interface MesaFixView {
  id: string
  name: string
  /** The first of her MESA_NO_REASONS (older rows carry only this one). */
  reason: string | null
  /** All she chose (17-dic: several at once); `[reason]` on older rows. */
  reasons: string[]
  note: string | null
  at: string | null
}

export interface CatalogDraftsView {
  pending: number
  batches: CatalogDraftBatchView[]
  /** D-1065: what the Yaya asked the kitchen to fix, oldest first. Cocina's fix (PATCH /admin/catalog-recipes/:id) sends it back to her. */
  mesaMirar: MesaFixView[]
}

export type CatalogImportJobStatus = 'running' | 'done' | 'failed' | 'interrupted'

export const CATALOG_IMPORT_JOB_STATUS_LABELS: Record<CatalogImportJobStatus, string> = {
  running: 'En curso',
  done: 'Terminada',
  failed: 'Falló',
  interrupted: 'Interrumpida',
}

export const CATALOG_IMPORT_REJECT_LABELS: Record<string, string> = {
  no_es_receta: 'no parece una receta',
  copia_del_libro: 'copia frases de la fuente',
  ingredientes: 'ingredientes que no casan con el catálogo',
  bases: 'usa una base que no está en el catálogo ni en la tanda',
  revisor: 'el revisor la rechaza',
  error: 'error al importarla',
}

export interface CatalogImportOutcomeView {
  name: string
  status: 'draft' | 'duplicate' | 'rejected'
  recipeId?: string
  duplicateOf?: string
  reason?: string
  detail?: string
  allergenDoubt?: boolean
  auditIssues?: string[]
}

export interface CatalogImportJobView {
  id: string
  batch: string
  origin: CatalogOriginName
  fileName: string | null
  status: CatalogImportJobStatus
  total: number
  done: number
  counts: { draft: number; duplicate: number; rejected: number }
  outcomes: CatalogImportOutcomeView[]
  error: string | null
  createdAt: string
  finishedAt: string | null
}

/** Answer of `POST /admin/catalog-import/check`: the file is fine; this is what an import would do. */
export interface CatalogImportCheckView {
  batch: string
  origin: CatalogOriginName
  book: string | null
  recipes: Array<{ name: string; duplicateOf: string | null }>
  warnings: string[]
  /** Recipes already in this batch (a re-run skips them as repeated). */
  alreadyInBatch: number
}
