/**
 * PRO-1379 (specs/privacy.md: lo de un niño se guarda «para {alias}»). Jorge
 * told Mimo that Leo doesn't eat embutido and «Tu ficha» said, for the
 * adults, «No te gusta embutido, jamón serrano…» (2026-12-01): update_memory
 * writes the memory of whoever writes, and «el peque» was not them.
 *
 * What another person of the house doesn't eat (dislikes) or can't eat
 * (restrictions) goes to that person, never to the writer:
 *
 * - a person without an account named by their alias («el peque», «al
 *   peque», «la abuela») or by a child's name when the house has only one
 *   child without an account («Leo no come embutido» → «el peque»): saved in
 *   their ficha and said «Apuntado para el peque: …»;
 * - a member with an account: nothing saved (they change their own ficha);
 * - a name that is nobody of the house: nothing saved, Mimo asks.
 *
 * The model can say who with `person` («me», «household» or the alias); the
 * code reads the message when it doesn't, and never on the sign-up.
 */
import { FICHA_FACTS_PATH, FICHA_PATH, type FichaPersonView, type FichaView } from '@ona/shared'
import type { SkillContext } from './types.js'
import { appApiFor, type AppApi } from './appApi.js'
import { noteChatAllergies } from '../chatAllergySave.js'
import { minorNamesIn, looksLikeName } from '../profile/minorAlias.js'
import { divertDietFacts } from './dietFacts.js'

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export type HousePerson = Pick<FichaPersonView, 'key' | 'kind' | 'label' | 'ageBand' | 'isViewer'>

export type MessageSubject =
  | { kind: 'person'; personId: string; label: string }
  | { kind: 'member'; label: string }
  | { kind: 'unknown'; name: string }

/** The writer (or all of them) also speaks of themselves: «ni a mí ni al peque», «no nos gusta». */
const SELF_RE = /\b(ni a mi|ni yo|a mi tampoco|yo tampoco|ni nosotros|a nosotros tampoco|no nos gustan?|no comemos|ninguno de nosotros)\b/
/** What follows a name that is who doesn't eat it: «Leo no come», «Leo odia», «Leo no soporta». */
const NOT_EAT_AFTER = String.raw`\s+(?:no\s+(?:come|toma|quiere|soporta|puede|prueba|le\s+gusta|le\s+gustan|le\s+sienta)|odia|detesta|es\s+al[eé]rgic[oa]|es\s+intolerante|le\s+da\s+asco|le\s+cuesta)\b`

const isMinor = (p: HousePerson) => p.kind === 'person' && p.ageBand !== null && p.ageBand !== 'adulto'
/** «el peque» → «peque»: the alias without its article, so «al peque» and «del peque» match. */
const aliasCore = (label: string) => fold(label).trim().replace(/^(el|la|los|las)\s+/, '')

/**
 * Pure: whom of the house the message's «no come…» is about, when it isn't
 * the writer (null: the writer, the whole house, or nobody said).
 */
export function personOfMessage(message: string, people: readonly HousePerson[]): MessageSubject | null {
  const text = fold(message)
  if (!text.trim() || SELF_RE.test(text)) return null
  const persons = people.filter((p) => p.kind === 'person')
  const named = persons.filter((p) => {
    const core = aliasCore(p.label)
    return core.length > 1 && new RegExp(`(^|[^a-z0-9])${escape(core)}($|[^a-z0-9])`).test(text)
  })
  if (named.length === 1) return { kind: 'person', personId: named[0].key.slice(2), label: named[0].label }
  if (named.length > 1) return null
  // A name: who doesn't eat it («Leo no come…», «a Leo no le gusta…», «mi hijo Leo»).
  const names = new Set(minorNamesIn(message).map((m) => m.name))
  for (const m of message.matchAll(/(?<![\p{L}])([A-ZÁÉÍÓÚÑ][a-záéíóúñü]+)/gu)) {
    const name = m[1]
    if (!looksLikeName(name)) continue
    const after = new RegExp(`(?<![\\p{L}])(?:a\\s+)?${escape(name)}${NOT_EAT_AFTER}`, 'iu')
    const before = new RegExp(`(?<![\\p{L}])a\\s+${escape(name)}\\s+no\\s+le\\b`, 'iu')
    if (after.test(message) || before.test(message)) names.add(name)
  }
  for (const name of names) {
    const member = people.find((p) => p.kind === 'user' && !p.isViewer && fold(p.label).split(/\s+/)[0] === fold(name))
    if (member) return { kind: 'member', label: member.label }
    const minors = persons.filter(isMinor)
    if (minors.length === 1) return { kind: 'person', personId: minors[0].key.slice(2), label: minors[0].label }
    return { kind: 'unknown', name }
  }
  return null
}

/** The facts this routes: what isn't eaten, added (a removal stays with whoever asked). */
const routable = (f: { key: string; remove?: unknown; replace?: unknown }) =>
  (f.key === 'dislikes' || f.key === 'restrictions') && !(Array.isArray(f.remove) && f.remove.length) && !f.replace

const strings = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())

export interface PersonFactInput { key: string; value: unknown; remove?: unknown; replace?: unknown }

export interface RoutedFacts<F> {
  /** What still goes to the writer's memory. */
  facts: F[]
  /** What to tell the model about what went elsewhere (empty: nothing routed). */
  summary: string
}

const api = (ctx: SkillContext): AppApi => ctx.api ?? appApiFor(ctx.userId, { channel: ctx.channel === 'whatsapp' ? 'whatsapp' : 'web' })

/**
 * update_memory's facts → the ones about another person of the house go to
 * them (or nowhere), the rest stay. `person`: what the model said («me»,
 * «household», an alias); without it the message decides.
 */
export async function routePersonFacts<F extends PersonFactInput>(facts: F[], ctx: SkillContext, person?: string | null): Promise<RoutedFacts<F>> {
  const keep = { facts, summary: '' }
  const said = (person ?? '').trim()
  if (ctx.channel === 'onboarding' || !facts.some(routable)) return keep
  if (/^(me|yo|household|casa|la casa|hogar)$/i.test(said)) return keep
  if (!said && !ctx.message?.trim()) return keep
  let view: FichaView
  try {
    view = await api(ctx)<FichaView>('GET', FICHA_PATH)
  } catch {
    return keep
  }
  let subject: MessageSubject | null
  if (said) {
    const p = view.people.find((x) => x.kind === 'person' && aliasCore(x.label) === aliasCore(said))
    subject = p ? { kind: 'person', personId: p.key.slice(2), label: p.label } : personOfMessage(said, view.people) ?? { kind: 'unknown', name: said }
  } else {
    subject = personOfMessage(ctx.message ?? '', view.people)
  }
  if (!subject) return keep
  const rest = facts.filter((f) => !routable(f))
  // PRO-201: a diet said as a taste («sin cerdo», «vegetariano») is a restriction of that person too.
  const moved = divertDietFacts(facts.filter(routable).map((f) => ({ key: f.key, value: f.value }))).facts
  const items = [...new Set(moved.flatMap((f) => strings(f.value)))]
  if (subject.kind === 'member') {
    return { facts: rest, summary: `No he guardado ${items.join(', ')}: es de ${subject.label}, que tiene cuenta y lo cambia desde su ficha; la ficha de quien escribe no cambia. Díselo así, y si es para toda la casa, ofrece apuntarlo para la casa (note_ficha_fact dislikes about=household).` }
  }
  if (subject.kind === 'unknown') {
    const known = view.people.filter((x) => x.kind === 'person').map((x) => `«${x.label}»`)
    return { facts: rest, summary: `No he guardado ${items.join(', ')}: es de alguien que no está en la casa como persona${known.length ? ` (están ${known.join(', ')})` : ''}, y la ficha de quien escribe no cambia. Pregúntale para quién es: si es de una de esas personas, vuelve a llamar con person=su apodo; si vive con vosotros y no está, se añade en Perfil → Tu ficha → «+ Persona» (un menor, con un apodo, nunca su nombre).` }
  }
  const saved: string[] = []
  const notes: string[] = []
  const dislikes = [...new Set(moved.filter((f) => f.key === 'dislikes').flatMap((f) => strings(f.value)))]
  const restrictions = [...new Set(moved.filter((f) => f.key === 'restrictions').flatMap((f) => strings(f.value)))]
  try {
    if (dislikes.length) {
      await api(ctx)('POST', FICHA_FACTS_PATH, { type: 'dislikes', value: dislikes, about: 'person', personId: subject.personId })
      saved.push(...dislikes)
    }
    if (restrictions.length) {
      // PRO-1305: an allergy goes through the chat's permission (the code sends «Apuntado para…»).
      const noted = await noteChatAllergies(ctx, restrictions, subject.label)
      if (noted !== null) notes.push(noted)
      else {
        await api(ctx)('POST', FICHA_FACTS_PATH, { type: 'restrictions', value: restrictions, about: 'person', personId: subject.personId })
        saved.push(...restrictions)
      }
    }
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    return { facts: rest, summary: `No he guardado lo de ${subject.label}: ${why}. La ficha de quien escribe no cambia.` }
  }
  const lines = [
    saved.length ? `Apuntado para ${subject.label}: ${saved.join(', ')}. Es de ${subject.label}, no de quien escribe: su ficha no cambia. Díselo así, «Apuntado para ${subject.label}: …».` : '',
    ...notes,
  ].filter(Boolean)
  return { facts: rest, summary: lines.join(' ') }
}
