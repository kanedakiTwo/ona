/**
 * Spanish "I did it" claims. The engine checks them when no tool that changes
 * something ran this turn (PRO-239): a legit "He cambiado la cena" after
 * swap_meal never trips it. Also "ya está apuntado / ya está corregido" and
 * "ya salía como…" (2026-10-18: «Ya está apuntado como cocinado…» after only
 * `get_shopping_list`; «Los pañales ya salían como…» without touching the list).
 * PRO-1320: also «te la he dejado puesta», «la he pasado al lunes», «ya está hecho».
 * PRO-1462: also «he tachado», «Arreglado.», «Quitado:».
 */
const ACTION_CLAIM_RE =
  /\b(?:he|hemos|ya)\s+(?:cambiado|generado|guardado|marcado|a[ñn]adido|actualizado|apuntado|creado|quitado|eliminado|borrado|puesto|sustituido|registrado|corregido|arreglado|dejado|pasado(?!\s+por\s+alto)|movido|metido(?!\s+la\s+pata)|incluido|sacado|descontado|ajustado|tachado|separado)\b|\bya\s+(?:est[áa]n?|estaba|estaban)\s+(?:bien\b|apuntad|marcad|a[ñn]adid|cambiad|corregid|arreglad|guardad|quitad|puest|actualizad|registrad|dejad|incluid|metid|movid|pasad|tachad|hecho\b)|\bya\s+sal[íi]an?\s+(?:como|bien)\b|(?:^|[.!?,;]\s*)(?:hecho|listo|cambiado|guardado|apuntado|arreglado|quitado|corregido|tachado|marcado)\s*[.!,:]/im

export function claimsAction(text: string): boolean {
  return ACTION_CLAIM_RE.test(text)
}

/**
 * The reply also says what did NOT get done («…y el butter chicken no lo he
 * cambiado», «eso no he podido»): a «He apuntado X» next to it is an honest
 * partial answer, not an unbacked «Hecho» (PRO-349).
 */
const ADMITS_NOT_DONE_RE =
  /\bno (?:lo |la |los |las |te )?(?:he|hemos) (?:podido|cambiado|quitado|hecho|tocado|guardado|apuntado|a[ñn]adido|puesto|borrado|encontrado)\b|\bno (?:est[áa]|queda) (?:hecho|cambiad|guardad|apuntad)|\bno se ha (?:podido|cambiado|hecho|guardado)\b/i

export function admitsNotDone(text: string): boolean {
  return ADMITS_NOT_DONE_RE.test(text)
}

/**
 * Tools that only read (or only answer): running one of them doesn't make a
 * "Hecho:" true. Anything else that ran without error counts as a change.
 * Shared by the engine (PRO-239) and the conversation flags.
 */
export const READ_ONLY_TOOLS: ReadonlySet<string> = new Set([
  'get_todays_menu', 'get_weekly_menu', 'get_recipe_details', 'get_weekly_nutrition', 'suggest_recipes', 'cook_with_what_i_have',
  'search_recipes', 'nutrition_advice', 'recipe_variation', 'get_pantry_stock', 'get_my_recipes', 'get_menu_history',
  'scale_recipe', 'evaluate_food_health', 'suggest_substitution', 'get_variety_score', 'get_eating_window',
  'get_week_balance', 'start_cooking_mode', 'set_timer', 'cooking_step', 'get_shopping_list', 'get_shop_orders', 'get_fixed_meals', 'get_school_menu', 'get_alerts',
  'get_ficha', 'explain_ficha_fact', 'get_ficha_question',
  'list_taste_verdicts',
  'check_menu_for_baby',
  // PRO-392: only loads tools for the next round.
  'more_tools',
])

/** A tool that ran but reported that nothing changed. */
export const NO_CHANGE_RE = /\bno (?:he|se ha|hay|tienes|existe|encuentro|encontr[eé]|estaba en)\b|\bno he (?:cambiado|guardado|encontrado|podido)\b|^error\b/i

/**
 * A summary that opens with «Hecho» / «Cambiado» reports a change, even when
 * it adds «No hay una receta que se llame igual, así que va como nota».
 */
const DONE_OPENING_RE = /^(?:hecho|cambiado)\b/i

/** Pure: did this tool call change something? (not read-only, no error, didn't say "no he encontrado…") */
export function toolMadeChange(name: string, summary: unknown, error: boolean): boolean {
  if (error || READ_ONLY_TOOLS.has(name)) return false
  const s = String(summary ?? '').trim()
  return DONE_OPENING_RE.test(s) || !NO_CHANGE_RE.test(s)
}

export interface ToolOutcome {
  name: string
  summary: unknown
  error: boolean
}

/**
 * PRO-349: the calls of a turn to tools that change things which failed or
 * changed nothing, and that no later call of the same tool fixed. Any of them
 * means a «Hecho» isn't backed in full: Laura's «quita el cilantro del butter
 * chicken» got «Hecho» while the recipe stayed as it was, because another
 * tool of the turn had changed something.
 */
export function unconfirmedCalls<T extends ToolOutcome>(calls: readonly T[]): T[] {
  const changed = (c: ToolOutcome) => toolMadeChange(c.name, c.summary, c.error)
  return calls.filter((c, i) => !READ_ONLY_TOOLS.has(c.name) && !changed(c) && !calls.slice(i + 1).some((l) => l.name === c.name && changed(l)))
}

/**
 * PRO-1320: what Mimo says instead of a «Hecho» no tool backed, when the extra
 * round of PRO-239 didn't fix it (or there was no round left). Until then the
 * claim went out with only a flag: «He quitado el muslo de pollo…» after
 * `get_shopping_list` alone, «Ya está guardado» after `get_recipe_details`.
 * PRO-1427: only when a tool that changes things failed or changed nothing,
 * and saying what when it can (`couldNotReply`); with no such tool tried,
 * `NOT_YET_DONE_REPLY`.
 */
export const NOT_DONE_REPLY = 'Eso no lo he podido hacer ahora. ¿Lo intento otra vez?'

/** PRO-1427: the claim with no tool that changes things even tried: it isn't done, but nothing failed. */
export const NOT_YET_DONE_REPLY = 'Eso aún no lo he hecho. ¿Lo hago ahora?'

/** PRO-1320: added to a half-true «Hecho» that still doesn't say what failed. */
export const PARTLY_DONE_NOTE = 'Ojo: una parte no la he podido hacer. ¿Lo intento otra vez?'

/** PRO-1427: what a tool changes, by a word of its name, for «el cambio en … no ha salido». */
const TOOL_THINGS: readonly [RegExp, string][] = [
  [/pantry|freezer/, 'la despensa'],
  [/shopping|shop_order/, 'la lista de la compra'],
  [/recipe/, 'la receta'],
  [/menu|meal|dish|swap|day/, 'el menú'],
  [/memory|ficha|member|allerg/, 'tu ficha'],
]

/**
 * Pure (PRO-1427): what didn't happen, in a few words the user can read: the
 * first sentence of the tool's own «No he encontrado…» when it is short and
 * plain, or what the tool changes («el cambio en la despensa no ha salido»).
 * Null when neither says anything.
 */
export function whatFailed(c: ToolOutcome): string | null {
  const first = (String(c.summary ?? '').trim().split(/(?<=[.!?])\s+/)[0] ?? '').replace(/[.!?:;,\s]+$/, '')
  const plain = !c.error && first.length > 0 && first.length <= 140 && !/\w_\w|[()[\]{}]/.test(first) && !/^no (?:he|se ha) (?:cambiado|hecho) nada$/i.test(first)
  if (plain) return first.charAt(0).toLowerCase() + first.slice(1)
  const thing = TOOL_THINGS.find(([re]) => re.test(c.name))?.[1]
  return thing ? `el cambio en ${thing} no ha salido` : null
}

function failedPart(failed: readonly ToolOutcome[]): string | null {
  const parts = [...new Set(failed.map(whatFailed).filter((s): s is string => !!s))].slice(0, 2)
  return parts.length ? parts.join('; ') : null
}

/** Pure (PRO-1427): «no lo he podido hacer», saying what when a failed tool tells it. */
export function couldNotReply(failed: readonly ToolOutcome[]): string {
  const what = failedPart(failed)
  return what ? `Eso no lo he podido hacer: ${what}. ¿Lo intento otra vez?` : NOT_DONE_REPLY
}

/** Pure (PRO-1427): the note for a half-true «Hecho», saying which part when it can. */
export function partlyDoneNote(failed: readonly ToolOutcome[]): string {
  const what = failedPart(failed)
  return what ? `Ojo: una parte no la he podido hacer (${what}). ¿Lo intento otra vez?` : PARTLY_DONE_NOTE
}

/**
 * Pure (PRO-1320): the reply without the sentences that claim a change, plus
 * what Mimo says instead: `couldNotReply` when a tool that changes things
 * failed (PRO-1427), `NOT_YET_DONE_REPLY` when none was tried. For a turn
 * where no tool that changes things worked: the rest of the reply (an
 * answer, a question) stays as it was.
 */
export function withoutUnbackedClaims(text: string, failed: readonly ToolOutcome[] = []): string {
  const ending = failed.length ? couldNotReply(failed) : NOT_YET_DONE_REPLY
  const lines = text.split('\n').map((line) => {
    const sentences = line.split(/(?<=[.!?…])\s+/)
    const kept = sentences.filter((s) => !claimsAction(s) || admitsNotDone(s))
    if (kept.length === sentences.length) return line
    return kept.join(' ').trim() || null
  })
  const rest = lines.filter((l): l is string => l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return rest ? `${rest}\n\n${ending}` : ending
}

/**
 * PRO-1462: what a claim says it changed, by its words. A write tool that ran
 * isn't enough: Carmen got «Hecho: en su receta ya no está la patata» after
 * `update_recipe_notes` (a note, the ingredients stayed); Marta y Jorge,
 * «he apuntado en la nota…» after `add_shopping_items`. Only these four,
 * the ones a wrong tool has backed; a claim that names none of them (the
 * menu, the ficha) is checked as before.
 */
export type ClaimTarget = 'ingredients' | 'note' | 'pantry' | 'shopping'

const NOTE_WORDS_RE = /\bnotas?\b/i
const PANTRY_WORDS_RE = /\bdespensa\b|\ben casa ya\b|\b(?:ten[eé]is|tienes|tenemos|hay)\s+(?:ya\s+)?en casa\b|\bdescontad[oa]s?\b/i
const SHOPPING_WORDS_RE = /\blista\b|\bcomprad[oa]s\b|\btachad[oa]s?\b|\b(?:a|en|de) la compra\b/i
const RECIPE_WORDS_RE = /\breceta\b/i
const INGREDIENT_CHANGE_RE = /\bingredientes?\b|\bya no (?:est[áa]n?|lleva|tiene)(?![\wáéíóúñ])|\ben su lugar\b|\ben (?:lugar|vez) de\b/i

/** Pure (PRO-1462): the things a sentence says were changed (empty: it names none of them). */
export function claimTargets(sentence: string): ClaimTarget[] {
  const out: ClaimTarget[] = []
  if (NOTE_WORDS_RE.test(sentence)) out.push('note')
  if (PANTRY_WORDS_RE.test(sentence)) out.push('pantry')
  if (SHOPPING_WORDS_RE.test(sentence)) out.push('shopping')
  // «los ingredientes» of a list or a pantry are theirs, not the recipe's.
  if (out.length === 0 && INGREDIENT_CHANGE_RE.test(sentence) && (RECIPE_WORDS_RE.test(sentence) || /\bingredientes?\b/i.test(sentence))) out.push('ingredients')
  return out
}

/**
 * PRO-1462: the tools that can make each kind of claim true (what each one
 * does, as its description says). A note isn't an ingredient change, reading
 * the list ticks nothing, the shopping list isn't the pantry.
 */
const TOOLS_FOR: Record<ClaimTarget, ReadonlySet<string>> = {
  ingredients: new Set(['change_recipe_ingredients', 'edit_recipe', 'create_recipe', 'import_recipe_from_url']),
  note: new Set([
    'update_recipe_notes', 'set_meal_note', 'mark_meal_eaten', 'swap_meal', 'add_dish', 'edit_recipe', 'create_recipe', 'log_cooked',
    'set_leftovers', 'update_memory', 'note_ficha_fact', 'leave_feedback', 'save_household_person', 'add_freezer_dish', 'set_fixed_meal',
  ]),
  pantry: new Set([
    'update_pantry', 'mark_in_stock', 'log_cooked', 'mark_meal_eaten', 'manage_staples', 'plan_freezer_items', 'add_freezer_dish',
    'generate_weekly_menu', 'set_shopping_habitual', 'close_shop_order',
  ]),
  shopping: new Set([
    'add_shopping_items', 'remove_shopping_items', 'change_shopping_item_amount', 'change_shopping_item_unit', 'check_shopping_item',
    'regenerate_shopping_list', 'set_shopping_habitual', 'manage_staples', 'mark_in_stock', 'update_pantry', 'prepare_shop_orders',
    'edit_shop_order', 'approve_shop_order', 'close_shop_order', 'register_shop_reply', 'generate_weekly_menu', 'swap_meal', 'add_dish',
    'remove_dish', 'clear_meal', 'move_meal', 'set_meal_servings', 'set_day_skipped', 'set_leftovers', 'change_recipe_ingredients',
    'set_fixed_meal', 'set_taper', 'plan_freezer_items', 'add_freezer_dish', 'log_cooked', 'update_weekly_template', 'set_week_type_slot',
  ]),
}

/** Pure (PRO-1462): the targets of a sentence that no tool that changed something this turn covers. */
export function uncoveredTargets(sentence: string, changedTools: readonly string[]): ClaimTarget[] {
  return claimTargets(sentence).filter((t) => !changedTools.some((name) => TOOLS_FOR[t].has(name)))
}

const DONE_HEADER_RE = /^\s*(?:hecho|listo)\s*:\s*$/i
const BULLET_RE = /^\s*(?:[-•*]|\d+[.)])\s+/

interface ClaimPiece { line: number; sentence: number; text: string; claim: boolean }

/** The reply cut in sentences, line by line; the lines of a bare «Hecho:» list count as claims. */
function claimPieces(text: string): ClaimPiece[][] {
  let inDoneList = false
  return text.split('\n').map((line, li) => {
    if (DONE_HEADER_RE.test(line)) inDoneList = true
    else if (!BULLET_RE.test(line) && line.trim()) inDoneList = false
    const bulletOfDone = inDoneList && BULLET_RE.test(line)
    return line.split(/(?<=[.!?…])\s+/).map((s, si) => ({ line: li, sentence: si, text: s, claim: bulletOfDone || claimsAction(s) }))
  })
}

/** Pure (PRO-1462): the sentences that claim a change no tool of the turn made (`uncoveredTargets`). */
export function offTargetClaims(text: string, changedTools: readonly string[]): string[] {
  return claimPieces(text).flat().filter((p) => p.claim && !admitsNotDone(p.text) && uncoveredTargets(p.text, changedTools).length > 0).map((p) => p.text.trim())
}

const TARGET_WORDS: Record<ClaimTarget, string> = {
  ingredients: 'los ingredientes de la receta',
  note: 'la nota',
  pantry: 'la despensa',
  shopping: 'la lista de la compra',
}

/**
 * Pure (PRO-1462): the reply without the claims no tool of the turn backs
 * (and what follows them on their line, which explains them: «Lleva coliflor
 * en su lugar»), plus what isn't done yet. The rest, what the tools did
 * do, stays as it was.
 */
export function withoutOffTargetClaims(text: string, changedTools: readonly string[]): string {
  const missing = new Set<ClaimTarget>()
  const pieces = claimPieces(text)
  const kept = pieces.map((line) => {
    let dropping = false
    return line.filter((p) => {
      const off = p.claim && !admitsNotDone(p.text) ? uncoveredTargets(p.text, changedTools) : []
      if (off.length) {
        off.forEach((t) => missing.add(t))
        dropping = true
        return false
      }
      if (dropping && !p.text.includes('?') && !(p.claim && claimTargets(p.text).length)) return false
      dropping = false
      return true
    })
  })
  const lines = kept.map((ps, i) => (ps.length === pieces[i]!.length ? text.split('\n')[i]! : ps.map((p) => p.text).join(' ').trim() || null))
  // A «Hecho:» left with nothing under it goes too.
  const out = lines.filter((l, i) => {
    if (l === null) return false
    if (!DONE_HEADER_RE.test(l)) return true
    const next = lines.slice(i + 1).find((n) => n !== null && n.trim())
    return !!next && BULLET_RE.test(next)
  }) as string[]
  const rest = out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  const things = [...missing].map((t) => TARGET_WORDS[t])
  const what = things.length > 1 ? `${things.slice(0, -1).join(', ')} ni ${things.at(-1)}` : things[0]
  const ending = `Ojo: aún no he cambiado ${what}. ¿Lo hago ahora?`
  return rest ? `${rest}\n\n${ending}` : ending
}

const foldText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * PRO-1427: the user's message asks Mimo to change something (or might): a
 * verb of the kind «quita, cambia, pon, apunta, guarda, mueve, hazme el
 * menú…», on the text without accents. Wide on purpose: when in doubt, the
 * claim check of PRO-239/PRO-1320 runs as before.
 */
const ASKS_CHANGE_RE =
  /\b(?:quit|cambi|pon(?:me|lo|la|los|las|le|les|er|ga|gas|gan|emos)?\b|apunt|anot|anad|met[eai]|guard|borr|elimin|muev|mover|pasa(?:l[aeo]s?)?\b|pasar|marc|desmarc|tach|sustitu|reemplaz|actualiz|correg|corrig|arregl|sub[eai]|baj[aeo]|dej[aeo]|sac[ao]|descont|descuent|ajust|inclu(?:y|ir)|registr|crea(?:me|la|lo|r)?\b|genera(?:me|la|lo|r)?\b|repit|repet|reserv|cancel|planific|organiz|avis|recuerd|hac(?:es|er|ed|edme|erme|emelo)\b|haz(?:lo|la|los|las|melo)\b|haz\s+que)/

/** A question: «?», or it opens with «qué, cuál, cuánto, cómo, dónde, cuándo…». */
const QUESTION_RE = /\?|^\s*(?:que|cual|cuales|cuanto|cuanta|cuantos|cuantas|como|donde|cuando|por que)\b/

/** Asks for something to read: «dime…», «hazme / dame / pásame la lista, la compra, la receta…». */
const ASKS_TO_READ_RE =
  /\b(?:dime|cuentame|recomiendame|sugiereme|proponme)\b|\b(?:hazme|haz|dame|pasame|mandame|escribeme|ensename)\b[^.?!\n]{0,30}?\b(?:lista|listas|compra|recetas?|pasos|cantidades|ingredientes|resumen|ideas?|sugerencias?|opciones)\b/

/**
 * Pure (PRO-1427): the user's message only asks to know something («¿Qué
 * cenamos hoy?», «hazme la compra de la frutería… cada una por separado»):
 * a question or a request for a list or a recipe, with no verb that asks
 * for a change. A «ya está puesto para los cinco» in the answer isn't a
 * change Mimo promised: before, the extra round and the rewrite cut the
 * dish and the lists out and answered «Eso no lo he podido hacer ahora».
 */
export function asksOnlyToKnow(message: string): boolean {
  const m = foldText(message.replace(/\[[^\]]*\]/g, ' ')).trim()
  if (!m || ASKS_CHANGE_RE.test(m)) return false
  return QUESTION_RE.test(m) || ASKS_TO_READ_RE.test(m)
}

/**
 * Pure (PRO-1427): the text the user wrote in the turn's last message
 * (`buildTurnMessages`: the clock note first, photos, then the text; tool
 * results never count).
 */
export function lastUserText(messages: readonly { role: string; content: unknown }[]): string {
  const last = [...messages].reverse().find((m) => m.role === 'user')
  if (!last) return ''
  if (typeof last.content === 'string') return last.content
  if (!Array.isArray(last.content)) return ''
  const texts = last.content.filter((b): b is { type: 'text'; text: string } => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text)
  return texts.filter((t) => !/^\(Hora de este mensaje:/.test(t)).join('\n')
}
