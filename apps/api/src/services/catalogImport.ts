/**
 * Catalogue import by batches (PRO-154, D-065, specs/catalog-import.md).
 *
 * One recipe at a time, every recipe of a batch goes through:
 *
 *   source (page photo / PDF page / Cocina JSON)
 *     → duplicate check against the catalogue (published + drafts) and the batch
 *     → frying/confit oil: note «para freír…» / «para confitar…», mixed
 *       lines split in two (PRO-195)
 *     → quantities for 4
 *     → steps rewritten in the house's own words (never the book's text) +
 *       tags (meal, season, dish type, protein, technique, cuisine, active and
 *       total time, difficulty) + allergen doubts — one AI call; a Cocina
 *       batch with `reescrita: true` brings them already written and makes
 *       no call (PRO-1097, D-150)
 *     → phrase check: a step that keeps 7 words in a row of the source is
 *       rewritten once more, then the recipe is rejected (never saved)
 *     → ingredients matched to the catalogue, new ones created automatically;
 *       a rewritten batch matches without the AI (the line's `catalogo`, its
 *       exact name, the token match) and what doesn't match stays in the
 *       audit (PRO-1312, D-164)
 *     → audit (catalogRecipeAudit) and reviewer (recipeLint, inside
 *       persistRecipe), nutrition and allergens (persistRecipe)
 *     → saved as a `draft` with its source (book + page, no text).
 *
 * Publishing is a separate step (`planBatchPublish`): Miguel's sources go out
 * when they pass the audit; Cocina's go out one by one, only those Miguel
 * has seen and said OK to (D-099: he sees all of them, PRO-290).
 *
 * Everything that talks to the AI or the database is injected (`CatalogImportDeps`)
 * so the orchestration is tested without either.
 */
import type { BaseChoice, Difficulty, IngredientRole, Meal, Season, Unit } from '@ona/shared'
import { COURSES, DIFFICULTIES, MEALS, SEASONS, UNITS, NOT_REWRITTEN, isIsoDay } from '@ona/shared'
import { auditCatalogRecipe, type CatalogAuditIssue } from './catalogRecipeAudit.js'
import { dishKey } from './catalogWishes.js'
import { levenshtein, normalize } from './recipeLint.js'
import { isCookingMediumNote, isFatName } from './nutrition/cookingMedium.js'
import { unlistedDietMentions } from './stepDietMentions.js'
import type { CatalogSourceInfo } from '../db/schema.js'

export type CatalogOrigin = 'miguel' | 'cocina'

export interface CatalogSourceRef {
  origin: CatalogOrigin
  /** Book or collection title («Recetario de mamá»). */
  book?: string | null
  /** Page (or pages) in that book. */
  page?: string | null
  /** File the recipe came from, relative to the batch folder. */
  file?: string | null
  /**
   * The line the recipe page shows under the title, as it must read (D-067):
   * «Receta de la Yaya», «Inspirada en una receta de <autor>, «<libro>»».
   * Without it, `catalogSourceCredit` falls back to the book for Miguel's sources.
   */
  credit?: string | null
  /**
   * The original's web address (a creator's blog post or video). It goes to
   * `recipes.source_url`, so the ficha links it («Ver fuente» and the credit
   * line, PRO-1075) — not to `catalog_source`.
   */
  url?: string | null
}

export interface DraftIngredient {
  name: string
  quantity: number
  unit: string
  note?: string | null
  optional?: boolean
  section?: string | null
  /** «Cocinar ahora»: Cocina's `imprescindible` (true → essential, false → secondary); absent = the automatic rule. */
  role?: IngredientRole
  /** Cocina's `sustitutos`: catalogue ingredient names that can stand in for this one. */
  substitutes?: string[]
  /** PRO-1312: Cocina's `catalogo` — the catalogue ingredient's id or exact name. */
  catalogRef?: string
}

/** PRO-373: a base the recipe uses, by name, and how many of its servings (for the recipe's `servings`). */
export interface DraftBase {
  name: string
  servings: number
  /** PRO-1341: «la hago» / «la compro», as Cocina set it on the link. Absent = «la hago». */
  startsWith?: BaseChoice
}

/** PRO-1341: «Si no la haces», on a base: the product (a catalogue ingredient, by name) and its label. */
export interface DraftBoughtBase {
  product: string
  label: string | null
  unit: 'g' | 'ml'
}

/** A recipe as read from its source, before the house rewrite. */
export interface CatalogDraftInput {
  name: string
  servings: number
  prepTime?: number | null
  cookTime?: number | null
  difficulty?: string | null
  meals?: string[]
  seasons?: string[]
  tags?: string[]
  equipment?: string[]
  /** PRO-372: from the batch when Cocina sets it; else the rewrite's guess. */
  freezable?: boolean | null
  fridgeDays?: number | null
  /** PRO-1099: the day (AAAA-MM-DD) it is «la receta del día», from the batch. */
  featuredOn?: string | null
  /** D-1028: «Y si tienes más tiempo…», from the batch as Cocina wrote it. */
  moreTime?: string | null
  ingredients: DraftIngredient[]
  /** The source's steps. Read to rewrite them; never saved. */
  sourceSteps: string[]
  source: CatalogSourceRef
  /**
   * PRO-1097 (D-150, C): steps and labels Cocina already wrote in the house's
   * words (a batch with `reescrita: true`). Saved as they come: no rewrite,
   * so no AI call; `sourceSteps` is empty.
   */
  rewritten?: CatalogRewrite | null
  /** D-1045: the catador's opinion from the batch, for La mesa de la Yaya. */
  catador?: { verdict: string; why: string | null } | null
  /** PRO-373: bases it uses, resolved by name against the catalogue or the same batch. */
  bases?: DraftBase[]
  /** PRO-1312: what the plated dish looks like, for its photo (no «describir» call). */
  photoDescription?: string | null
  /** PRO-1341: on a base, «solo casera» (never «la compro»). */
  homeMadeOnly?: boolean
  /** PRO-1341: on a base, «Si no la haces». */
  bought?: DraftBoughtBase | null
}

export interface RewrittenStep {
  text: string
  durationMin?: number | null
  temperature?: number | null
  technique?: string | null
  /** 0-based indexes into the recipe's ingredient list. */
  ingredientRefs?: number[]
}

/** What the house rewrite returns. */
/** What a second try of the house rewrite is told to avoid. */
export interface RewriteOptions {
  /** Runs of words the first try copied from the source. */
  avoidPhrases?: string[]
  /** Words the first try used that read as an ingredient the recipe doesn't have. */
  avoidWords?: string[]
}

export interface CatalogRewrite {
  steps: RewrittenStep[]
  meals: string[]
  seasons: string[]
  course: string | null
  /** «guiso», «crema», «ensalada», «arroz»… */
  dishType: string | null
  /** Main protein: «pollo», «legumbre», «pescado blanco», «ninguna»… */
  protein: string | null
  techniques: string[]
  cuisine: string | null
  activeTime: number | null
  totalTime: number | null
  difficulty: string | null
  /** True when an allergen can't be ruled out from the ingredients (trazas, «salsa al gusto»…). */
  allergenDoubt: boolean
  allergenNote?: string | null
  /** Short house note (optional), in our words. */
  tips?: string | null
  /** PRO-372: can it be frozen, and how many days it keeps in the fridge (null = unsure). */
  freezable?: boolean | null
  fridgeDays?: number | null
}

export interface MatchedIngredient {
  ingredientId: string | null
  name: string
  quantity: number
  unit: Unit
  unitWeight?: number | null
  density?: number | null
  edibleFraction?: number | null
}

export interface PersistDraftInput {
  name: string
  servings: number
  prepTime: number | null
  cookTime: number | null
  /** PRO-1459: the batch's «tiempo de trabajo», as Cocina wrote it (null: computed at boot from the steps). */
  activeTime?: number | null
  difficulty: Difficulty
  meals: Meal[]
  seasons: Season[]
  course: string | null
  equipment: string[]
  tags: string[]
  internalTags: string[]
  tips: string | null
  /** PRO-372: the ficha's storage seals; null = no data. */
  freezable: boolean | null
  fridgeDays: number | null
  /** PRO-1099: «la receta del día» of that day (AAAA-MM-DD); null = none. */
  featuredOn?: string | null
  /** D-1028: «Y si tienes más tiempo…»; null = none. */
  moreTime?: string | null
  ingredients: Array<{
    ingredientId: string
    quantity: number
    unit: Unit
    note: string | null
    optional: boolean
    section: string | null
    displayOrder: number
    role: IngredientRole | null
    substituteIngredientIds: string[]
  }>
  steps: Array<{ index: number; text: string; durationMin: number | null; temperature: number | null; technique: string | null; ingredientRefs: string[] }>
  catalogSource: CatalogSourceRef & {
    batch: string
    auditIssues: CatalogAuditIssue[]
    allergenDoubt: boolean
    catador?: { verdict: string; why: string | null } | null
    /** PRO-1312: the batch's lines that matched no catalogue ingredient (left out). */
    unmatchedIngredients?: string[]
    photoDescription?: string | null
  }
  /** PRO-373: rows of `recipe_bases` (servings for the house's 4); PRO-1341: with Cocina's «la hago» / «la compro». */
  bases?: Array<{ baseRecipeId: string; servingsUsed: number; startsWith?: BaseChoice | null }>
  /** PRO-1341: «Si no la haces», the product resolved to a catalogue ingredient. */
  baseBought?: { ingredientId: string; label: string | null; unit: 'g' | 'ml' } | null
  baseHomeMadeOnly?: boolean
}

export interface CatalogImportDeps {
  /** Names already in the catalogue (published and drafts). */
  catalogNames: () => Promise<string[]>
  rewrite: (draft: CatalogDraftInput, opts: RewriteOptions) => Promise<CatalogRewrite>
  /** Same order as the input; ingredientId null = couldn't match nor create. */
  matchIngredients: (recipeName: string, ings: DraftIngredient[]) => Promise<MatchedIngredient[]>
  /**
   * PRO-1312: the same, without the AI and without creating anything — the
   * line's `catalogRef` (id or exact name), else its own name; ingredientId
   * null = no match. Used for a rewritten batch; without it, `matchIngredients`.
   */
  matchFromCatalog?: (ings: DraftIngredient[]) => Promise<MatchedIngredient[]>
  /** Substitute names → catalogue ingredient ids, same order (null = no match). Never creates ingredients. */
  findIngredientIds: (names: string[]) => Promise<Array<string | null>>
  persistDraft: (input: PersistDraftInput) => Promise<{ ok: true; recipeId: string } | { ok: false; errors: string[] }>
  /**
   * PRO-373: the catalogue recipe (published or draft) with this name, accents,
   * case and spacing aside, or null. Only asked for recipes that use bases.
   */
  findCatalogRecipe?: (name: string) => Promise<{ id: string; name: string } | null>
  log?: (line: string) => void
  /**
   * After each recipe, with how many are done of how many: the admin page's
   * background import saves its progress here. A failure in it is logged and
   * never stops the batch.
   */
  onOutcome?: (outcome: ImportOutcome, done: number, total: number) => void | Promise<void>
}

export type ImportOutcome =
  | { name: string; source: CatalogSourceRef; status: 'draft'; recipeId: string; auditIssues: CatalogAuditIssue[]; allergenDoubt: boolean }
  | { name: string; source: CatalogSourceRef; status: 'duplicate'; duplicateOf: string }
  | { name: string; source: CatalogSourceRef; status: 'rejected'; reason: 'no_es_receta' | 'copia_del_libro' | 'ingredientes' | 'bases' | 'revisor' | 'error'; detail?: string }

export const HOUSE_SERVINGS = 4
/** Words in a row shared with the source that count as copying. */
export const COPY_RUN_WORDS = 7

// ─── Pure helpers ───────────────────────────────────────────────

function words(text: string): string[] {
  return normalize(text).split(/[^a-z0-9]+/).filter(Boolean)
}

/**
 * Pure: runs of `n` words in a row that a written text shares with the
 * source (accents and punctuation ignored). Empty = written in our words.
 */
/**
 * Pure: meat, fish, shellfish or allergen words the rewrite uses and neither
 * the ingredients nor the source steps account for (a «chorizo» the book
 * doesn't name; «saca la carne» of an aubergine, «el hueso» of a peach and
 * «galletas» in a cookie recipe read right since PRO-401). The
 * reviewer would reject them (PRO-268); being the rewrite's own words, one
 * more try avoiding them usually fixes it. A word the source already uses is
 * the source's problem and stays for the reviewer.
 */
export function strayDietWords(
  sourceSteps: readonly string[],
  rewrite: CatalogRewrite,
  ingredientNames: readonly string[],
  recipeName?: string,
): string[] {
  const inSource = new Set(unlistedDietMentions(sourceSteps, ingredientNames, recipeName).map((m) => m.term))
  const inRewrite = unlistedDietMentions(rewrite.steps.map((s) => s.text), ingredientNames, recipeName).map((m) => m.term)
  return [...new Set(inRewrite)].filter((t) => !inSource.has(t))
}

export function copiedPhrases(source: readonly string[], written: readonly string[], n: number = COPY_RUN_WORDS): string[] {
  const grams = new Set<string>()
  for (const s of source) {
    const w = words(s)
    for (let i = 0; i + n <= w.length; i++) grams.add(w.slice(i, i + n).join(' '))
  }
  const out = new Set<string>()
  for (const t of written) {
    const w = words(t)
    for (let i = 0; i + n <= w.length; i++) {
      const g = w.slice(i, i + n).join(' ')
      if (grams.has(g)) out.add(g)
    }
  }
  return [...out]
}

/**
 * Pure: the catalogue recipe this one repeats, or null. Same dish when the
 * significant words match (accents, plurals, order and filler words aside:
 * «Tortilla de patatas» = «Tortilla de patata») or the names are one or two
 * letters apart.
 */
export function findDuplicate(name: string, catalog: readonly string[]): string | null {
  const key = dishKey(name)
  const norm = normalize(name)
  if (!key) return null
  for (const other of catalog) {
    if (dishKey(other) === key) return other
    const o = normalize(other)
    if (norm.length >= 8 && Math.abs(o.length - norm.length) <= 2 && levenshtein(o, norm) <= 2) return other
  }
  return null
}

function roundQty(q: number, unit: string): number {
  if (unit === 'u') return Math.max(0.5, Math.round(q * 2) / 2)
  if (unit === 'cda' || unit === 'cdita') return Math.max(0.25, Math.round(q * 4) / 4)
  if (q >= 10) return Math.round(q)
  return Math.round(q * 10) / 10
}

/** Pure: quantities for 4 people. «al gusto» and «pizca» don't scale. */
export function scaleToHouseServings(ings: readonly DraftIngredient[], servings: number): DraftIngredient[] {
  const from = Number.isFinite(servings) && servings > 0 ? servings : HOUSE_SERVINGS
  if (from === HOUSE_SERVINGS) return ings.map((i) => ({ ...i }))
  const k = HOUSE_SERVINGS / from
  return ings.map((i) => (i.unit === 'al_gusto' || i.unit === 'pizca' || !(i.quantity > 0) ? { ...i } : { ...i, quantity: roundQty(i.quantity * k, i.unit) }))
}

// ─── Frying / confit oil (PRO-195) ──────────────────────────────

const ML_PER: Record<string, number> = { ml: 1, cda: 15, cdas: 15, cucharada: 15, cucharadas: 15, cdita: 5, cditas: 5, cucharadita: 5, cucharaditas: 5 }
const MEDIUM_PHRASE = /\bpara\s+(?:freir|la\s+fritura|confitar)\b|\b(?:freir|fritura|confitar)\b/
const NAME_MEDIUM = /\s*,?\s*para\s+(?:freír|freir|la\s+fritura|confitar)\b.*$/i
const MIXED_NOTE = /^\s*(\d+(?:[.,]\d+)?)\s*(ml|g|cdas?|cucharadas?|cditas?|cucharaditas?)\s+(para\s+[^,;]+?)\s*(?:,|\by\b)\s*(?:el\s+resto|lo\s+dem[aá]s)\s+(para\s+(?:freír|freir|la\s+fritura|confitar)\b[^;]*)$/i

function foldText(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '').trim()
}

/** «para freír» or «para confitar», by what the text says. */
function mediumLabel(text: string): string {
  return /confitar/.test(foldText(text)) ? 'para confitar' : 'para freír'
}

/** Amount of `qty unitFrom` expressed in `unitTo`, or null when they don't convert. */
function convertAmount(qty: number, unitFrom: string, unitTo: string): number | null {
  const from = unitFrom.toLowerCase()
  if (from === unitTo) return qty
  if (from === 'g' || unitTo === 'g') return null
  const a = ML_PER[from]
  const b = ML_PER[unitTo]
  return a && b ? (qty * a) / b : null
}

/**
 * Pure (PRO-195): the oil that is only the frying or confit medium gets a
 * note that starts with «para freír» / «para confitar», so nutrition counts
 * only what the food absorbs (`cookingMedium.ts`) and the reviewer accepts
 * the amount. A mixed line («540 ml, 40 ml para el sofrito y el resto para
 * freír») is split into two lines. Lines that aren't a fat, notes that
 * already start right, and mixed notes it can't read are left as they are.
 */
export function markCookingMediumLines(ings: readonly DraftIngredient[]): DraftIngredient[] {
  const out: DraftIngredient[] = []
  for (const ing of ings) {
    let name = ing.name
    let note = ing.note?.trim() || null
    if (!isFatName(name)) {
      out.push({ ...ing })
      continue
    }
    // «Aceite de girasol para freír» as the name: the purpose goes to the note.
    if (NAME_MEDIUM.test(name)) {
      const purpose = name.match(NAME_MEDIUM)![0].replace(/^\s*,?\s*/, '')
      name = name.replace(NAME_MEDIUM, '').trim()
      note = note ? `${mediumLabel(purpose)}; ${note}` : mediumLabel(purpose)
    }
    if (!note || isCookingMediumNote(note)) {
      out.push({ ...ing, name, note })
      continue
    }
    const mixed = note.match(MIXED_NOTE)
    if (mixed) {
      const other = convertAmount(Number(mixed[1].replace(',', '.')), mixed[2], ing.unit)
      const rest = other != null ? ing.quantity - other : 0
      if (other != null && other > 0 && rest > 0) {
        out.push({ ...ing, name, quantity: roundQty(other, ing.unit), note: mixed[3].trim() })
        out.push({ ...ing, name, quantity: roundQty(rest, ing.unit), note: mixed[4].trim() })
        continue
      }
      out.push({ ...ing, name, note })
      continue
    }
    const folded = foldText(note)
    // Only the medium: «abundante para freír», «para la fritura», «de freír».
    const purposes = (folded.match(/\bpara\b/g) ?? []).length
    if (MEDIUM_PHRASE.test(folded) && purposes <= 1) {
      // «abundante para freír las patatas» → «para freír las patatas; abundante»
      const tail = note.match(/para\s+(?:freír|freir|la\s+fritura|confitar)\b.*$/i)
      const before = (tail ? note.slice(0, tail.index) : note.replace(/\s*,?\s*(?:de\s+|para\s+)?(?:freír|freir|la\s+fritura|fritura|confitar)\b/i, ''))
        .replace(/^[\s,;]+|[\s,;]+$/g, '')
      const head = tail ? tail[0].trim() : mediumLabel(note)
      out.push({ ...ing, name, note: before ? `${head}; ${before}` : head })
      continue
    }
    out.push({ ...ing, name, note })
  }
  return out
}

const pick = <T extends string>(allowed: readonly T[], vals: readonly string[] | undefined, fallback: T[]): T[] => {
  const out = (vals ?? []).filter((v): v is T => (allowed as readonly string[]).includes(v))
  return out.length > 0 ? [...new Set(out)] : fallback
}

function slug(s: string): string {
  return normalize(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

/** Pure: the rewrite's labels as public tags + hidden tags. */
export function catalogTags(r: CatalogRewrite, extra: readonly string[] = []): { tags: string[]; internalTags: string[] } {
  const tags = new Set<string>(extra.map((t) => t.trim().toLowerCase()).filter(Boolean))
  if (r.dishType) tags.add(r.dishType.toLowerCase())
  if (r.cuisine) tags.add(r.cuisine.toLowerCase())
  const internal = new Set<string>(['catalogo-tanda'])
  if (r.dishType) internal.add(`tipo:${slug(r.dishType)}`)
  if (r.protein) internal.add(`proteina:${slug(r.protein)}`)
  for (const t of r.techniques ?? []) if (t) internal.add(`tecnica:${slug(t)}`)
  if (r.cuisine) internal.add(`cocina:${slug(r.cuisine)}`)
  if (r.allergenDoubt) internal.add('alergenos:duda')
  return { tags: [...tags], internalTags: [...internal] }
}

/**
 * Pure: the recipe's minutes (persistRecipe derives the total from prep + cook).
 * PRO-1459: a batch Cocina already rewrote (`draft.rewritten`) keeps its own
 * prepTime and cookTime when it brings them, and its activeTime (the «tiempo
 * de trabajo» the catador reviewed) is saved as it is. Otherwise, as before:
 * active + total minutes → prep + cook, and no activeTime (the API boot
 * computes it from the steps, catalogRecipeTimes.ts).
 */
export function timesFrom(r: CatalogRewrite, draft: CatalogDraftInput): { prepTime: number | null; cookTime: number | null; activeTime: number | null } {
  const activeTime = draft.rewritten ? r.activeTime ?? null : null
  if (draft.rewritten && (draft.prepTime != null || draft.cookTime != null)) {
    return { prepTime: draft.prepTime ?? null, cookTime: draft.cookTime ?? null, activeTime }
  }
  const active = r.activeTime ?? draft.prepTime ?? null
  const total = r.totalTime ?? (draft.prepTime != null || draft.cookTime != null ? (draft.prepTime ?? 0) + (draft.cookTime ?? 0) : null)
  if (active == null && total == null) return { prepTime: null, cookTime: null, activeTime }
  if (active == null) return { prepTime: null, cookTime: total, activeTime }
  if (total == null || total < active) return { prepTime: active, cookTime: null, activeTime }
  return { prepTime: active, cookTime: total - active || null, activeTime }
}

/** Most days a cooked dish is told to keep in the fridge (PRO-372). */
export const MAX_FRIDGE_DAYS = 30

/** Pure: a fridge-days figure we trust (whole days, 1–30), or null. */
export function cleanFridgeDays(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  const d = Math.round(v)
  return d >= 1 && d <= MAX_FRIDGE_DAYS ? d : null
}

/** Pure (PRO-372): the storage seals — what the batch says wins, key by key; else the rewrite's. */
export function storageFrom(r: CatalogRewrite, draft: CatalogDraftInput): { freezable: boolean | null; fridgeDays: number | null } {
  const freezable = typeof draft.freezable === 'boolean' ? draft.freezable : typeof r.freezable === 'boolean' ? r.freezable : null
  return { freezable, fridgeDays: cleanFridgeDays(draft.fridgeDays) ?? cleanFridgeDays(r.fridgeDays) }
}

// ─── Where the recipe comes from (D-067) ────────────────────────

function cleanText(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.replace(/\s+/g, ' ').trim()
  return s || null
}

/**
 * Pure (D-067): the line the recipe page shows under the title, from
 * `recipes.catalog_source`. The `credit` as written («Receta de la Yaya»,
 * «Inspirada en una receta de <autor>, «<libro>»»); without one, a book of
 * Miguel's (`origin: 'miguel'`) reads «Inspirada en <libro>». Cocina's
 * recipes (found or written by Cocina) and every other recipe: null.
 */
export function catalogSourceCredit(source: { origin?: unknown; book?: unknown; credit?: unknown } | null | undefined): string | null {
  if (!source || typeof source !== 'object') return null
  const credit = cleanText(source.credit)
  if (credit) return credit
  const book = cleanText(source.book)
  return book && source.origin === 'miguel' ? `Inspirada en ${book}` : null
}

/** Pure: what is kept in `recipes.catalog_source` — the reference (never the text), the batch and the audit. */
export function catalogSourceRecord(src: PersistDraftInput['catalogSource']): CatalogSourceInfo {
  return {
    origin: src.origin,
    book: src.book ?? null,
    page: src.page ?? null,
    file: src.file ?? null,
    credit: cleanText(src.credit),
    batch: src.batch,
    auditIssues: src.auditIssues,
    allergenDoubt: src.allergenDoubt,
    ...(src.unmatchedIngredients?.length ? { unmatchedIngredients: [...src.unmatchedIngredients] } : {}),
    ...(src.photoDescription ? { photoDescription: src.photoDescription } : {}),
    ...(src.catador ? { catador: src.catador } : {}),
  }
}

// ─── Bases (PRO-373) ────────────────────────────────────────────

/** Key a base is looked up by: accents, case and spacing aside. */
export function baseNameKey(name: string): string {
  return normalize(name).replace(/\s+/g, ' ').trim()
}

/**
 * The recipes of this batch already saved (or found repeated in the
 * catalogue), by `baseNameKey`: a base the batch brings resolves to them.
 */
export type BatchRecipeIds = Map<string, string>

/**
 * PRO-373: the draft's bases as `recipe_bases` rows, each resolved by name
 * against the same batch first and then the catalogue (`findCatalogRecipe`);
 * the servings scaled with the recipe to the house's 4. The names it can't
 * find come back in `missing`.
 */
export async function resolveDraftBases(
  draft: Pick<CatalogDraftInput, 'bases' | 'servings'>,
  batchIds: BatchRecipeIds,
  deps: Pick<CatalogImportDeps, 'findCatalogRecipe'>,
): Promise<{ links: Array<{ baseRecipeId: string; servingsUsed: number; startsWith?: BaseChoice }>; missing: string[] }> {
  const links: Array<{ baseRecipeId: string; servingsUsed: number; startsWith?: BaseChoice }> = []
  const missing: string[] = []
  const from = Number.isFinite(draft.servings) && draft.servings > 0 ? draft.servings : HOUSE_SERVINGS
  for (const b of draft.bases ?? []) {
    const id = batchIds.get(baseNameKey(b.name)) ?? (await deps.findCatalogRecipe?.(b.name))?.id ?? null
    if (!id) {
      missing.push(b.name)
      continue
    }
    if (links.some((l) => l.baseRecipeId === id)) continue
    links.push({
      baseRecipeId: id,
      servingsUsed: Math.round(((b.servings * HOUSE_SERVINGS) / from) * 100) / 100,
      ...(b.startsWith ? { startsWith: b.startsWith } : {}),
    })
  }
  return { links, missing }
}

/**
 * Pure: the batch in the order to import it — the recipes another one uses as
 * a base go first (in file order), so the dish finds its base already saved.
 */
export function basesFirst<T extends Pick<CatalogDraftInput, 'name' | 'bases'>>(drafts: readonly T[]): T[] {
  const used = new Set(drafts.flatMap((d) => (d.bases ?? []).map((b) => baseNameKey(b.name))))
  if (used.size === 0) return [...drafts]
  return [...drafts.filter((d) => used.has(baseNameKey(d.name))), ...drafts.filter((d) => !used.has(baseNameKey(d.name)))]
}

// ─── Orchestration ──────────────────────────────────────────────

/**
 * The house rewrite with its two retries: a step that copies the source, and
 * words that read as an unlisted ingredient. `rejected` when it still copies.
 */
async function houseRewrite(draft: CatalogDraftInput, forFour: CatalogDraftInput, deps: CatalogImportDeps): Promise<CatalogRewrite | { rejected: string }> {
  let rewrite = await deps.rewrite(forFour, {})
  let copied = copiedPhrases(draft.sourceSteps, [...rewrite.steps.map((s) => s.text), rewrite.tips ?? ''])
  if (copied.length > 0) {
    deps.log?.(`  ↻ ${draft.name}: reescribiendo otra vez (${copied.length} frase(s) iguales al libro)`)
    rewrite = await deps.rewrite(forFour, { avoidPhrases: copied })
    copied = copiedPhrases(draft.sourceSteps, [...rewrite.steps.map((s) => s.text), rewrite.tips ?? ''])
    if (copied.length > 0) return { rejected: `${copied.length} frase(s) iguales al libro` }
  }
  const stray = strayDietWords(draft.sourceSteps, rewrite, forFour.ingredients.map((i) => i.name), forFour.name)
  if (stray.length > 0) {
    deps.log?.(`  ↻ ${draft.name}: reescribiendo otra vez (${stray.join(', ')}: no está en los ingredientes)`)
    const again = await deps.rewrite(forFour, { avoidWords: stray })
    // A second try that copies the source isn't better: the first goes on to the reviewer.
    if (copiedPhrases(draft.sourceSteps, [...again.steps.map((s) => s.text), again.tips ?? '']).length === 0) rewrite = again
  }
  return rewrite
}

/**
 * PRO-1312 (D-164): the import no longer rewrites with the model — the
 * command and the admin page only take batches Cocina already rewrote
 * (`reescrita: true`, checked before). Their `rewrite` is this, so a draft
 * that still asked for it fails in words instead of paying.
 */
export async function noHouseRewrite(): Promise<CatalogRewrite> {
  throw new Error(NOT_REWRITTEN)
}

export async function importCatalogRecipe(
  draft: CatalogDraftInput,
  batch: string,
  deps: CatalogImportDeps,
  known: string[],
  batchIds: BatchRecipeIds = new Map(),
): Promise<ImportOutcome> {
  const base = { name: draft.name, source: draft.source }
  if (!draft.name?.trim() || draft.ingredients.length === 0) return { ...base, status: 'rejected', reason: 'no_es_receta' }

  const dup = findDuplicate(draft.name, known)
  if (dup) return { ...base, status: 'duplicate', duplicateOf: dup }

  // PRO-373: every base it names must exist, before paying for any AI.
  const bases = await resolveDraftBases(draft, batchIds, deps)
  if (bases.missing.length > 0) {
    return { ...base, status: 'rejected', reason: 'bases', detail: `sin la base en el catálogo ni en la tanda: ${bases.missing.join(', ')}` }
  }

  // PRO-1341: «Si no la haces» names a catalogue product; a base never bought
  // («solo casera») has none.
  let baseBought: PersistDraftInput['baseBought'] = null
  if (draft.bought && !draft.homeMadeOnly) {
    const [productId] = await deps.findIngredientIds([draft.bought.product])
    if (!productId) {
      return { ...base, status: 'rejected', reason: 'ingredientes', detail: `sin ingrediente en el catálogo: ${draft.bought.product} («Si no la haces»)` }
    }
    baseBought = { ingredientId: productId, label: draft.bought.label, unit: draft.bought.unit }
  }

  // Frying/confit oil marked (and mixed lines split) before scaling, while
  // the amounts in a note still match the line's (PRO-195).
  const scaled = scaleToHouseServings(markCookingMediumLines(draft.ingredients), draft.servings)
  const forFour: CatalogDraftInput = { ...draft, servings: HOUSE_SERVINGS, ingredients: scaled }

  // PRO-1097: a batch Cocina already rewrote goes straight on (the reviewer
  // still reads its steps); the rest gets the house rewrite.
  const rewrite = draft.rewritten ?? (await houseRewrite(draft, forFour, deps))
  if ('rejected' in rewrite) return { ...base, status: 'rejected', reason: 'copia_del_libro', detail: rewrite.rejected }
  if (rewrite.steps.length === 0) return { ...base, status: 'rejected', reason: 'no_es_receta', detail: 'sin pasos' }

  // PRO-1312: a rewritten batch never asks the AI to match; a line that
  // doesn't match is left out and the audit holds the recipe.
  const noAi = !!draft.rewritten && !!deps.matchFromCatalog
  const allMatched = noAi ? await deps.matchFromCatalog!(scaled) : await deps.matchIngredients(draft.name, scaled)
  const unmatched = allMatched.flatMap((m, k) => (m.ingredientId ? [] : [scaled[k].name]))
  if (!noAi && unmatched.length > 0) return { ...base, status: 'rejected', reason: 'ingredientes', detail: `sin ingrediente en el catálogo: ${unmatched.join(', ')}` }
  if (unmatched.length > 0) deps.log?.(`  ingrediente sin emparejar: ${unmatched.join(', ')} (${draft.name})`)
  const kept = allMatched.flatMap((m, k) => (m.ingredientId ? [k] : []))
  const ingredients = kept.map((k) => scaled[k])
  const matched = kept.map((k) => allMatched[k])
  /** Old line index → its index once the unmatched lines are left out. */
  const newIndex = new Map(kept.map((k, i) => [k, i]))

  const course = rewrite.course && (COURSES as readonly string[]).includes(rewrite.course) ? rewrite.course : null
  const audited = auditCatalogRecipe({
    name: draft.name,
    course,
    meals: rewrite.meals?.length ? rewrite.meals : draft.meals ?? [],
    servings: HOUSE_SERVINGS,
    stepCount: rewrite.steps.length,
    ingredients: matched.map((m) => ({ name: m.name, quantity: m.quantity, unit: m.unit, unitWeight: m.unitWeight ?? null, density: m.density ?? null, edibleFraction: m.edibleFraction ?? null })),
  })
  const audit = { issues: unmatched.length > 0 ? [...audited.issues, 'ingrediente_sin_emparejar' as const] : audited.issues }
  const substituteIds = await substituteIdsFor(draft.name, ingredients, deps)
  const { tags, internalTags } = catalogTags(rewrite, draft.tags ?? [])
  const { prepTime, cookTime, activeTime } = timesFrom(rewrite, draft)
  const difficulty = ((DIFFICULTIES as readonly string[]).includes(rewrite.difficulty ?? '') ? rewrite.difficulty : (DIFFICULTIES as readonly string[]).includes(draft.difficulty ?? '') ? draft.difficulty : 'medium') as Difficulty

  const saved = await deps.persistDraft({
    name: draft.name.trim(),
    servings: HOUSE_SERVINGS,
    prepTime,
    cookTime,
    activeTime,
    difficulty,
    meals: pick(MEALS, rewrite.meals?.length ? rewrite.meals : draft.meals, ['lunch', 'dinner']),
    seasons: pick(SEASONS, rewrite.seasons?.length ? rewrite.seasons : draft.seasons, [...SEASONS]),
    course,
    equipment: draft.equipment ?? [],
    tags,
    internalTags,
    tips: rewrite.tips?.trim() || null,
    ...storageFrom(rewrite, draft),
    featuredOn: isIsoDay(draft.featuredOn) ? draft.featuredOn : null,
    moreTime: draft.moreTime?.trim() || null,
    ingredients: matched.map((m, i) => ({
      ingredientId: m.ingredientId as string,
      quantity: m.quantity,
      unit: (UNITS as readonly string[]).includes(m.unit) ? m.unit : 'g',
      note: ingredients[i].note ?? null,
      optional: ingredients[i].optional ?? false,
      section: ingredients[i].section ?? null,
      displayOrder: i,
      role: ingredients[i].role ?? null,
      substituteIngredientIds: substituteIds[i],
    })),
    steps: rewrite.steps.map((s, index) => ({
      index,
      text: s.text.trim(),
      durationMin: s.durationMin ?? null,
      temperature: s.temperature ?? null,
      technique: s.technique ?? null,
      ingredientRefs: [...new Set((s.ingredientRefs ?? []).map((k) => newIndex.get(k)).filter((k): k is number => k != null))].map((k) => `ing_${k}`),
    })),
    catalogSource: {
      ...draft.source,
      batch,
      auditIssues: audit.issues,
      allergenDoubt: !!rewrite.allergenDoubt,
      catador: draft.catador ?? null,
      ...(unmatched.length > 0 ? { unmatchedIngredients: unmatched } : {}),
      ...(draft.photoDescription ? { photoDescription: draft.photoDescription } : {}),
    },
    ...(bases.links.length > 0 ? { bases: bases.links } : {}),
    ...(baseBought ? { baseBought } : {}),
    ...(draft.homeMadeOnly ? { baseHomeMadeOnly: true } : {}),
  })
  if (!saved.ok) return { ...base, status: 'rejected', reason: 'revisor', detail: saved.errors.join(' · ') }
  return { ...base, status: 'draft', recipeId: saved.recipeId, auditIssues: audit.issues, allergenDoubt: !!rewrite.allergenDoubt }
}

/**
 * «Cocinar ahora»: each line's `sustitutos` as catalogue ids. Asks the
 * catalogue only when the recipe has any; a name that doesn't match is
 * dropped and logged.
 */
async function substituteIdsFor(recipeName: string, ings: readonly DraftIngredient[], deps: CatalogImportDeps): Promise<string[][]> {
  const names = [...new Set(ings.flatMap((i) => i.substitutes ?? []))]
  if (names.length === 0) return ings.map(() => [])
  const ids = await deps.findIngredientIds(names)
  const byName = new Map(names.map((n, k) => [n, ids[k] ?? null]))
  for (const [name, id] of byName) if (!id) deps.log?.(`  sustituto sin casar: ${name} (${recipeName})`)
  return ings.map((i) => [...new Set((i.substitutes ?? []).map((n) => byName.get(n)).filter((id): id is string => !!id))])
}

/**
 * A whole batch, in order — except that the recipes another one uses as a
 * base go first (PRO-373). One failure never stops the rest.
 */
export async function importCatalogBatch(drafts: readonly CatalogDraftInput[], batch: string, deps: CatalogImportDeps): Promise<ImportOutcome[]> {
  const known = await deps.catalogNames()
  const out: ImportOutcome[] = []
  const batchIds: BatchRecipeIds = new Map()
  const ordered = basesFirst(drafts)
  for (const d of ordered) {
    let r: ImportOutcome
    try {
      r = await importCatalogRecipe(d, batch, deps, known, batchIds)
    } catch (err) {
      r = { name: d.name, source: d.source, status: 'rejected', reason: 'error', detail: (err as Error)?.message ?? String(err) }
    }
    if (r.status === 'draft') {
      known.push(r.name)
      batchIds.set(baseNameKey(r.name), r.recipeId)
    } else if (r.status === 'duplicate' && deps.findCatalogRecipe) {
      // A base the catalogue already has: the batch's dishes use that one.
      const same = await deps.findCatalogRecipe(r.duplicateOf).catch(() => null)
      if (same) batchIds.set(baseNameKey(r.name), same.id)
    }
    deps.log?.(`${r.status === 'draft' ? '✓' : r.status === 'duplicate' ? '=' : '✗'} ${r.name}${r.status === 'duplicate' ? ` (ya está: ${r.duplicateOf})` : r.status === 'rejected' ? ` (${r.reason}${r.detail ? `: ${r.detail}` : ''})` : r.auditIssues.length ? ` (auditoría: ${r.auditIssues.join(', ')})` : ''}`)
    out.push(r)
    if (deps.onOutcome) {
      try {
        await deps.onOutcome(r, out.length, drafts.length)
      } catch (err) {
        deps.log?.(`  (no he podido apuntar el progreso: ${(err as Error)?.message ?? String(err)})`)
      }
    }
  }
  return out
}

/**
 * Pure: what an import of these names would skip as repeated — against the
 * catalogue (published and drafts) and the earlier recipes of the same file,
 * the same check `importCatalogBatch` makes, before paying for any AI.
 */
export function previewDuplicates(names: readonly string[], catalog: readonly string[]): Array<{ name: string; duplicateOf: string | null }> {
  const known = [...catalog]
  return names.map((name) => {
    const duplicateOf = findDuplicate(name, known)
    if (!duplicateOf) known.push(name)
    return { name, duplicateOf }
  })
}

// ─── Cocina JSON ────────────────────────────────────────────────

/**
 * Cocina's batch file: an array of recipes in the hand-authored shape
 * (`scripts/handAuthoredRecipes.ts`: ingredients by name with `qty`/`unit`,
 * steps as `{ text }` or strings) plus `source` per recipe or for the file
 * (the recipe's wins, key by key — `credit` included).
 */
export function draftsFromCocinaJson(json: unknown, fallback: CatalogSourceRef): CatalogDraftInput[] {
  const root = json as { source?: Partial<CatalogSourceRef>; reescrita?: unknown; recipes?: unknown[] } | unknown[]
  const list = Array.isArray(root) ? root : Array.isArray(root?.recipes) ? root.recipes : []
  const fileSource = Array.isArray(root) ? {} : root?.source ?? {}
  const rewritten = !Array.isArray(root) && root?.reescrita === true
  return list.map((raw) => {
    const r = raw as Record<string, any>
    const src = { ...fallback, ...fileSource, ...(r.source ?? {}) } as CatalogSourceRef
    const steps = (r.steps ?? []).map((s: any) => (typeof s === 'string' ? s : String(s?.text ?? ''))).filter(Boolean)
    return {
      name: String(r.name ?? '').trim(),
      servings: Number(r.servings) || HOUSE_SERVINGS,
      prepTime: r.prepTime ?? null,
      cookTime: r.cookTime ?? null,
      difficulty: r.difficulty ?? null,
      meals: r.meals ?? [],
      seasons: r.seasons ?? [],
      tags: r.tags ?? [],
      equipment: r.equipment ?? [],
      freezable: typeof r.freezable === 'boolean' ? r.freezable : null,
      fridgeDays: cleanFridgeDays(r.fridgeDays),
      featuredOn: isIsoDay(r.featuredOn) ? r.featuredOn : null,
      moreTime: typeof r.moreTime === 'string' && r.moreTime.trim() ? r.moreTime.trim() : null,
      ingredients: (r.ingredients ?? []).map((i: any) => ({
        name: String(i.name ?? ''),
        quantity: Number(i.qty ?? i.quantity ?? 0),
        unit: String(i.unit ?? 'g'),
        note: i.note ?? null,
        optional: !!i.optional,
        section: i.section ?? null,
        role: i.imprescindible === true ? 'essential' : i.imprescindible === false ? 'secondary' : undefined,
        substitutes: Array.isArray(i.sustitutos) ? i.sustitutos.map(String).map((s: string) => s.trim()).filter(Boolean) : undefined,
        ...(cleanText(i.catalogo) ? { catalogRef: cleanText(i.catalogo)! } : {}),
      })),
      ...(cleanText(r.photoDescription) ? { photoDescription: cleanText(r.photoDescription)!.slice(0, 500) } : {}),
      // A rewritten batch's steps are already the house's: nothing of a source to read.
      sourceSteps: rewritten ? [] : steps,
      rewritten: rewritten ? rewriteFromBatch(r) : null,
      catador: r.catador && typeof r.catador.verdict === 'string' && r.catador.verdict.trim() ? { verdict: r.catador.verdict.trim(), why: typeof r.catador.why === 'string' && r.catador.why.trim() ? r.catador.why.trim() : null } : null,
      ...(Array.isArray(r.bases) && r.bases.length > 0
        ? {
            bases: r.bases.map((b: any) => ({
              name: String(b?.name ?? '').trim(),
              servings: Number(b?.servings) || 0,
              ...(b?.empieza === 'la compro' ? { startsWith: 'buy' as const } : b?.empieza === 'la hago' ? { startsWith: 'make' as const } : {}),
            })),
          }
        : {}),
      ...(r.soloCasera === true ? { homeMadeOnly: true } : {}),
      ...(r.siNoLaHaces && typeof r.siNoLaHaces.producto === 'string' && r.siNoLaHaces.producto.trim()
        ? {
            bought: {
              product: r.siNoLaHaces.producto.trim(),
              label: typeof r.siNoLaHaces.etiqueta === 'string' && r.siNoLaHaces.etiqueta.trim() ? r.siNoLaHaces.etiqueta.trim() : null,
              unit: r.siNoLaHaces.unidad === 'ml' ? ('ml' as const) : ('g' as const),
            },
          }
        : {}),
      source: {
        origin: src.origin === 'miguel' ? 'miguel' : 'cocina',
        book: src.book ?? null,
        page: src.page != null ? String(src.page) : null,
        file: src.file ?? null,
        credit: cleanText(src.credit),
        url: cleanSourceUrl(src.url),
      },
    }
  })
}

/**
 * Pure (PRO-1097): what `catalogRewriter` would have returned, from a recipe
 * of a `reescrita` batch (steps as `{ text, durationMin, temperature,
 * technique, ingredientRefs }` or text, labels at the recipe's top level;
 * `catalogRewriteLabelsSchema` in `@ona/shared`). Read as tolerantly as the
 * model's answer (`parseRewrite`); the route has already checked the file.
 */
export function rewriteFromBatch(r: Record<string, any>): CatalogRewrite {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null)
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : [])
  return {
    steps: (Array.isArray(r.steps) ? r.steps : [])
      .map((s: any) => (typeof s === 'string' ? { text: s } : s ?? {}))
      .map((s: any) => ({
        text: String(s.text ?? '').trim(),
        durationMin: num(s.durationMin),
        temperature: num(s.temperature),
        technique: str(s.technique),
        ingredientRefs: Array.isArray(s.ingredientRefs) ? s.ingredientRefs.filter((k: unknown) => Number.isInteger(k)) : [],
      }))
      .filter((s: RewrittenStep) => s.text),
    meals: list(r.meals),
    seasons: list(r.seasons),
    course: str(r.course),
    dishType: str(r.dishType),
    protein: str(r.protein),
    techniques: list(r.techniques),
    cuisine: str(r.cuisine),
    activeTime: num(r.activeTime),
    totalTime: num(r.totalTime),
    difficulty: str(r.difficulty),
    allergenDoubt: r.allergenDoubt === true,
    allergenNote: str(r.allergenNote),
    tips: str(r.tips),
    freezable: typeof r.freezable === 'boolean' ? r.freezable : null,
    fridgeDays: cleanFridgeDays(r.fridgeDays),
  }
}

/** Pure: an http(s) address for `recipes.source_url`, or null (a blank, a book title, a broken link). */
export function cleanSourceUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!value || /\s/.test(value)) return null
  try {
    const u = new URL(value)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

// ─── Publishing ─────────────────────────────────────────────────

export interface BatchRecipe {
  id: string
  name: string
  status: string
  origin: CatalogOrigin
  auditIssues: string[]
  allergenDoubt: boolean
  sampled?: boolean
  /** Miguel's verdict on a sampled recipe: true OK, false not OK, undefined not seen yet. */
  reviewOk?: boolean
  /** False while the house photo isn't made yet (catalogPhotos.ts makes it in the API). */
  hasPhoto?: boolean
}

/**
 * Pure: what Miguel has to look at in a Cocina batch — every draft (D-099:
 * he sees all of Cocina's recipes, not a sample), the ones with an allergen
 * doubt first, then in batch order. Already-reviewed drafts stay on the
 * list (with their verdict), so `sample` can be run again at any time.
 */
export function listForReview(rows: readonly BatchRecipe[]): string[] {
  const drafts = rows.filter((r) => r.status === 'draft')
  return [...drafts.filter((r) => r.allergenDoubt), ...drafts.filter((r) => !r.allergenDoubt)].map((r) => r.id)
}

export type HoldReason = 'auditoria' | 'sin_revisar' | 'rechazada' | 'sin_foto'

/**
 * Pure: what `publish` may do with a batch (rule of Miguel, 2026-10-16;
 * D-099, PRO-290).
 *   - Miguel's sources (his books, his mother's recipe book): out if the audit passes.
 *   - Cocina's: one by one, only the ones Miguel said OK to (`reviewOk: true`);
 *     the rest wait as «sin_revisar» (not seen yet) or «rechazada» (his «no»).
 *     A «no» holds only that recipe.
 *   - Audit issues always wait, whatever the source.
 *   - Nothing goes out without its photo (Miguel, 2026-10-21): a recipe the
 *     rule allows but whose photo isn't made yet waits as «sin_foto» and is
 *     published by catalogPhotos.ts as soon as it has one.
 */
export function planBatchPublish(rows: readonly BatchRecipe[]): { publish: string[]; hold: Array<{ id: string; name: string; reason: HoldReason }> } {
  const publish: string[] = []
  const hold: Array<{ id: string; name: string; reason: HoldReason }> = []
  for (const r of rows.filter((x) => x.status === 'draft')) {
    const decision = reviewDecision(r)
    if (decision === 'publicable') publish.push(r.id)
    else hold.push({ id: r.id, name: r.name, reason: decision })
  }
  return { publish, hold }
}

/**
 * Pure: the same rule for one draft — «publicable», or why it waits. A «no»
 * from Miguel first, then the audit (whatever the source), then a Cocina
 * recipe without his OK, and last the photo (it comes by itself).
 */
export function reviewDecision(r: Pick<BatchRecipe, 'origin' | 'auditIssues' | 'reviewOk' | 'hasPhoto'>): 'publicable' | HoldReason {
  if (r.reviewOk === false) return 'rechazada'
  if (r.auditIssues.length > 0) return 'auditoria'
  if (r.origin === 'cocina' && r.reviewOk !== true) return 'sin_revisar'
  if (r.hasPhoto === false) return 'sin_foto'
  return 'publicable'
}
