/**
 * Spanish "I did it" claims. The engine checks them when no tool that changes
 * something ran this turn (PRO-239): a legit "He cambiado la cena" after
 * swap_meal never trips it. Also "ya está apuntado / ya está corregido" and
 * "ya salía como…" (2026-10-18: «Ya está apuntado como cocinado…» after only
 * `get_shopping_list`; «Los pañales ya salían como…» without touching the list).
 * PRO-1320: also «te la he dejado puesta», «la he pasado al lunes», «ya está hecho».
 */
const ACTION_CLAIM_RE =
  /\b(?:he|hemos|ya)\s+(?:cambiado|generado|guardado|marcado|a[ñn]adido|actualizado|apuntado|creado|quitado|eliminado|borrado|puesto|sustituido|registrado|corregido|arreglado|dejado|pasado(?!\s+por\s+alto)|movido|metido(?!\s+la\s+pata)|incluido|sacado|descontado|ajustado)\b|\bya\s+(?:est[áa]n?|estaba|estaban)\s+(?:bien\b|apuntad|marcad|a[ñn]adid|cambiad|corregid|arreglad|guardad|quitad|puest|actualizad|registrad|dejad|incluid|metid|movid|pasad|hecho\b)|\bya\s+sal[íi]an?\s+(?:como|bien)\b|(?:^|[.!?,;]\s*)(?:hecho|listo|cambiado|guardado|apuntado)\s*[.!,:]/im

/**
 * PRO-1532 (revisor de Mimo, `checkin.confirma_quitar_sin_accion`): «Vale, lo
 * quito del menú» when the person says no to placing a dish on another day,
 * with no tool run. The present tense of taking a dish out, as a statement:
 * not «¿lo quito?», «si quieres, lo quito» or «no lo quito».
 */
const REMOVE_NOW_RE =
  /(?<!\bno\s(?:(?:te|os)\s)?)\b(?:(?:te|os)\s+)?(?:lo|la|los|las)\s+(?:quito|saco|borro|elimino|retiro|dejo\s+fuera)\b|(?<!\bno\s(?:(?:te|os)\s)?)\b(?:quito|saco|borro|elimino|retiro)\s+(?:el|la|los|las)\s+[^.!?\n]{1,60}?\s+del\s+men[úu](?![a-z])/i

/** An offer or a condition, not a statement: «si quieres, lo quito», «¿lo quito?». */
const OFFER_RE = /\?|\bsi\s+(?:quieres|prefieres|te\s+parece|os\s+parece|me\s+dices|lo\s+prefieres)\b|\b(?:puedo|podr[íi]a|quieres\s+que|dime\s+si|cuando\s+quieras)\b/i

function claimsRemovalNow(text: string): boolean {
  return text.split(/(?<=[.!?…])\s+|\n/).some((s) => REMOVE_NOW_RE.test(s) && !OFFER_RE.test(s))
}

export function claimsAction(text: string): boolean {
  return ACTION_CLAIM_RE.test(text) || claimsRemovalNow(text)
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

/**
 * PRO-1532: what a line of the reply says it changed, by its words (on the
 * text without accents), and the tools that change that, by a word of their
 * name. A tool that is in none of them backs any line (it can't be told).
 */
const LINE_THINGS: readonly { said: RegExp; tool: RegExp }[] = [
  { said: /\b(?:menu|menus|cenas?|comidas?|desayunos?|meriendas?|almuerzos?|platos?)\b/, tool: /menu|meal|dish|swap|day|week|batch|leftover|taper|fixed|cook|template|onboarding/ },
  { said: /\b(?:lista|listas|compra|pedidos?|super)\b/, tool: /shop|staple|stock|menu/ },
  { said: /\b(?:despensa|congelador|nevera)\b/, tool: /pantry|freezer|stock|cooked|eaten|shop/ },
  { said: /\b(?:recetas?|recetario|ingredientes?)\b/, tool: /recipe|cookbook|favorite|menu|meal|dish|swap/ },
  { said: /\b(?:ficha|alergias?|intolerancias?|perfil|memoria)\b/, tool: /memory|ficha|member|allerg|household|person|profile|taste|health/ },
]

/** Taking a dish out of the menu: only a tool that takes dishes out (or swaps or plans them) backs it. */
const SAYS_REMOVED_RE = /\b(?:quit|elimin|borr|sac|retir|fuera\b)/
const REMOVES_DISH_TOOL_RE = /^(?:clear_meal|remove_dish|swap_meal|move_meal|set_day_skipped|ban_recipe_this_week|generate_weekly_menu|set_leftovers|set_fixed_meal|set_week_type_slot|update_weekly_template)$/

/**
 * Pure (PRO-1532): the lines of the reply that say something changed: each
 * sentence that claims a change, and each «- …» line under a «Hecho:».
 * Honest «no lo he cambiado» sentences don't count.
 */
export function claimLines(text: string): string[] {
  const out: string[] = []
  let underDone = false
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const bullet = /^[-•*]\s+/.test(line)
    if (bullet && underDone) {
      if (!admitsNotDone(line)) out.push(line.replace(/^[-•*]\s+/, ''))
      continue
    }
    underDone = /^(?:hecho|cambiado|listo)\s*:\s*$/i.test(line) || (underDone && bullet)
    if (!line) continue
    for (const s of line.replace(/^[-•*]\s+/, '').split(/(?<=[.!?…])\s+/)) {
      if (claimsAction(s) && !admitsNotDone(s) && !/^(?:hecho|cambiado|listo)\s*:?\s*$/i.test(s.trim())) out.push(s.trim())
    }
  }
  return out
}

/** Pure (PRO-1532): does this call (one that changed something) back this claim line? */
function backs(line: string, toolName: string): boolean {
  const said = foldText(line)
  const things = LINE_THINGS.filter((t) => t.said.test(said))
  if (!LINE_THINGS.some((t) => t.tool.test(toolName))) return true
  if (things.length === 0) return true
  if (things.length === 1 && things[0] === LINE_THINGS[0] && SAYS_REMOVED_RE.test(said)) return REMOVES_DISH_TOOL_RE.test(toolName)
  return things.some((t) => t.tool.test(toolName))
}

/**
 * Pure (PRO-1532): the claim lines of the reply (`claimLines`) that no call
 * of the turn backs: none changed something of what the line talks about
 * (the menu, the list, the pantry, a recipe, the ficha). «Vale, lo quito del
 * menú» after only `mark_meal_eaten`, or a «- Pollo: quitado» under «Hecho:»
 * next to a line that `update_pantry` did back.
 */
export function unbackedClaimLines(text: string, calls: readonly ToolOutcome[]): string[] {
  const changed = calls.filter((c) => toolMadeChange(c.name, c.summary, c.error))
  return claimLines(text).filter((line) => !changed.some((c) => backs(line, c.name)))
}

/**
 * Pure (PRO-1532): the reply without the claim lines no tool backed
 * (`unbackedClaimLines`), and a «Hecho:» left with nothing under it, plus
 * `NOT_YET_DONE_REPLY`. The lines a tool did back stay as they were.
 */
export function withoutClaimLines(text: string, unbacked: readonly string[]): string {
  const drop = new Set(unbacked)
  const lines = text.split('\n').map((raw) => {
    const body = raw.trim().replace(/^[-•*]\s+/, '')
    if (drop.has(body)) return null
    const sentences = body.split(/(?<=[.!?…])\s+/)
    const kept = sentences.filter((s) => !drop.has(s.trim()))
    if (kept.length === sentences.length) return raw
    const rest = kept.join(' ').trim()
    return rest ? raw.replace(body, rest) : null
  }).filter((l): l is string => l !== null)
  const kept = lines.filter((l, i) => !/^\s*(?:hecho|cambiado|listo)\s*:\s*$/i.test(l) || /^\s*[-•*]\s+/.test(lines[i + 1] ?? ''))
  const rest = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return rest ? `${rest}\n\n${NOT_YET_DONE_REPLY}` : NOT_YET_DONE_REPLY
}
