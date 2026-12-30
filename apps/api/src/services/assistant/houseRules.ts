/**
 * PRO-1373 · «Normas de esta casa»: lo que Mimo tiene que cumplir de la
 * ficha viva, arriba del todo de la parte del prompt que cambia por hogar
 * (detrás del bloque fijo en caché, PRO-1291) y con su título. Lo monta el
 * código, sin llamar al modelo, en orden de importancia: alergias e
 * intolerancias de quien escribe y, en una línea, lo que la casa no come (las
 * de los demás y lo dicho en el chat y aún sin guardar, sin decir de quién ni
 * por qué, como `MILK_ALLERGY_CONTEXT`; PRO-1449), la semana
 * tipo (platos fijos, días que no se cocina, comensales), las reglas del
 * menú (cenas ligeras, «como mucho N veces»), los vetos y «lo que soléis
 * cocinar» del alta de repertorio (D-1037). Como mucho `HOUSE_RULES_MAX_LINES`
 * líneas.
 *
 * Spec: specs/advisor.md → «Normas de esta casa».
 */
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { MEALS, defaultWeekTypeSlot, stableSlotJson, weekTypeSlotAt, type WeekTypeDays } from '@ona/shared'
import { db as defaultDb } from '../../db/connection.js'
import { profileFacts, userMemories, users } from '../../db/schema.js'
import { mergeRestrictions } from '../dietaryRestrictions.js'
import { loadSaidPending, personRestrictionsInForce } from '../householdAllergies.js'
import type { LightMeal, WeeklyLimit } from '../menuRules.js'
import { fichaMenuConstraints, type HouseholdFicha } from '../profile/reader.js'
import { householdMemberIds } from '../tasteStore.js'
import { DAY_LABELS, MEAL_LABELS, joinY, loadWeekType } from '../weekType.js'
import { MILK_ALLERGY_CONTEXT } from './healthGuard.js'
import { THREE_FOODS_DETAIL } from './threeFoodsOffer.js'
import { describeWeekTypeSlot } from './weekTypeSkills.js'

/**
 * PRO-1449: la línea de lo que la casa no come. Lo que necesita una persona
 * protege también lo que otra pide en su chat (la tabla, el zumo, el pan, la
 * lista), sin que su Mimo sepa de quién es ni por qué.
 */
export const HOUSE_DOES_NOT_EAT = 'Lo que la casa no come (en todo lo que propongas a cualquiera: menú, receta, tabla, zumo o lista; no digas de quién es ni por qué)'
export const HOUSE_RULES_TITLE = 'Normas de esta casa (cúmplelas sin pedir permiso; si alguna no se puede cumplir, dilo):'
/** Líneas del bloque, sin contar el título. */
export const HOUSE_RULES_MAX_LINES = 15
/** Platos de «lo que soléis cocinar» en su línea. */
const REPERTOIRE_MAX = 12
const VETOES_MAX = 12

export interface HouseRules {
  /** Alergias, intolerancias y dietas de quien escribe. */
  own: string[]
  /** Las de cada una de las demás personas de la casa (con cuenta o sin ella), sin decir quién. */
  others: string[][]
  /** Dichas en el chat por alguien de la casa y aún sin guardar (30 días, PRO-1305). */
  said: string[]
  milkAllergy: boolean
  weekType: WeekTypeDays | null
  lightMeals: LightMeal[]
  weeklyLimits: WeeklyLimit[]
  /** Ingredientes que nadie de la casa quiere (memoria y ficha). */
  vetoes: string[]
  /** «¿Qué soléis cocinar?» (D-1037, `users.favorite_dishes`). */
  repertoire: string[]
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
const uniq = (xs: readonly string[]) => {
  const seen = new Set<string>()
  return xs.filter((x) => {
    const k = fold(x)
    if (!k || seen.has(k)) return false
    seen.add(k)
    return true
  })
}
/**
 * PRO-1449: lo que dice el motivo de una norma de otra persona (embarazo,
 * medicación, una enfermedad…), sobre el texto plegado. Esa entrada no va al
 * contexto de los demás: el menú tampoco la cumple (no es un alimento) y
 * contaría el secreto.
 */
const REASON_RE = /embaraz|lactancia|dando el pecho|medicaci|medicament|pastilla|farmaco|tratamiento|sintrom|anticoagul|estatina|colesterol|diabet|insulina|hipertens|\btension\b|enfermedad|enferm[oa]\b|cancer|quimio|\bmedic[oa]s?\b|doctor|\bsalud\b|crohn|gastritis|reflujo|tiroid|\brenal\b|ginecolog|matrona|pediatra/
/** Pure (PRO-1449): sin las entradas que dicen el motivo. */
export function withoutReason(xs: readonly string[]): string[] {
  return xs.filter((x) => !REASON_RE.test(fold(x)))
}
/** PRO-1449 (D-1074): los tres alimentos, con lo que quieren decir en la cocina (sin motivo). */
const detailed = (x: string) => (THREE_FOODS_DETAIL as Record<string, string>)[fold(x).replace(/^(sin|nada de) /, '')] ?? x
const cap = (xs: readonly string[], n: number) => (xs.length > n ? `${xs.slice(0, n).join(', ')} y ${xs.length - n} más` : xs.join(', '))

/** Pure: los huecos de la semana tipo que no son los de siempre, «viernes, cena: pizza cada semana». */
export function weekTypeRuleLines(days: WeekTypeDays | null): string[] {
  if (!days) return []
  const out: string[] = []
  for (let d = 0; d < 7; d++) {
    for (const m of MEALS) {
      const { since: _s, offWhenFree: _o, ...slot } = weekTypeSlotAt(days, d, m)
      const { since: _ds, offWhenFree: _do, ...def } = defaultWeekTypeSlot(m)
      if (stableSlotJson(slot) === stableSlotJson(def)) continue
      // Sin desayuno ni merienda es lo de siempre: «no hay» solo cuenta en la comida y la cena.
      if (slot.off && (m === 'breakfast' || m === 'snack')) continue
      out.push(`${DAY_LABELS[d]}, ${MEAL_LABELS[m]}: ${slot.off ? 'no se cocina' : describeWeekTypeSlot(slot)}`)
    }
  }
  return out
}

/**
 * Pure: el bloque, o [] si la casa no tiene ninguna norma. El título, como
 * mucho `HOUSE_RULES_MAX_LINES` líneas y nunca se recorta una alergia: lo
 * que no cabe es la semana tipo (remite a get_week_type).
 */
export function houseRulesBlock(r: HouseRules): string[] {
  const safety: string[] = []
  const own = uniq(r.own)
  if (own.length) safety.push(`- Tus alergias y dietas: ${own.map(detailed).join(', ')}`)
  const ownKeys = new Set(own.map(fold))
  // PRO-1449: las de los demás y lo dicho en el chat sin guardar, juntas, sin
  // decir de quién ni por qué (la ficha enseña la salud solo a su dueño).
  const house = withoutReason(uniq([...r.others.flat(), ...r.said])).filter((x) => !ownKeys.has(fold(x)))
  if (house.length) safety.push(`- ${HOUSE_DOES_NOT_EAT}: ${house.map(detailed).join(', ')}`)
  const known = new Set([...ownKeys, ...house.map(fold)])
  if (r.milkAllergy) safety.push(`- ${MILK_ALLERGY_CONTEXT}`)

  const rest: string[] = []
  const menu: string[] = []
  if (r.lightMeals.includes('lunch')) menu.push('comidas ligeras')
  if (r.lightMeals.includes('dinner')) menu.push('cenas ligeras')
  for (const l of r.weeklyLimits) menu.push(`${l.target} como mucho ${l.times} ${l.times === 1 ? 'vez' : 'veces'} a la semana`)
  if (menu.length) rest.push(`- Reglas del menú: ${joinY(menu)}`)
  const vetoes = withoutReason(uniq(r.vetoes)).filter((x) => !known.has(fold(x)))
  if (vetoes.length) rest.push(`- No lo quieren en el menú (si lo pide, manda lo que pide): ${cap(vetoes, VETOES_MAX)}`)
  const repertoire = uniq(r.repertoire)
  if (repertoire.length) rest.push(`- Lo que soléis cocinar: ${cap(repertoire, REPERTOIRE_MAX)}`)

  const week = weekTypeRuleLines(r.weekType)
  const room = Math.max(0, HOUSE_RULES_MAX_LINES - safety.length - rest.length)
  const weekLines = week.length <= room
    ? week.map((w) => `- Semana tipo, ${w}`)
    : [...week.slice(0, Math.max(0, room - 1)).map((w) => `- Semana tipo, ${w}`), ...(room > 0 ? [`- Semana tipo: ${week.length - (room - 1)} huecos más (get_week_type)`] : [])]

  const lines = [...safety, ...weekLines, ...rest]
  return lines.length ? [HOUSE_RULES_TITLE, ...lines] : []
}

/**
 * Lo que el bloque necesita, de la base. `own` y `ficha` vienen del cargador
 * del contexto (ya los tiene); lo demás se lee aquí. Un fallo de lectura
 * deja esa parte vacía, nunca la de las alergias de quien escribe.
 */
export async function loadHouseRules(
  user: { id: string; restrictions?: string[] | null; favoriteDishes?: string[] | null; primaryHouseholdId?: string | null },
  ficha: HouseholdFicha | null,
  milkAllergy: boolean,
  db: typeof defaultDb = defaultDb,
): Promise<HouseRules> {
  const safe = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback)
  const memberIds = await safe(householdMemberIds(user.id, db), [user.id])
  const [profiles, memories, personFacts, said, weekType] = await Promise.all([
    safe(db.select({ id: users.id, restrictions: users.restrictions }).from(users).where(inArray(users.id, memberIds)), [] as { id: string; restrictions: string[] | null }[]),
    safe(
      db.select({ userId: userMemories.userId, key: userMemories.key, value: userMemories.value }).from(userMemories)
        .where(and(inArray(userMemories.userId, memberIds), inArray(userMemories.key, ['restrictions', 'dislikes']))),
      [] as { userId: string; key: string; value: unknown }[],
    ),
    ficha
      ? safe(
        db.select({ personId: profileFacts.subjectPersonId, value: profileFacts.value, status: profileFacts.status, validUntil: profileFacts.validUntil }).from(profileFacts)
          .where(and(eq(profileFacts.householdId, ficha.householdId), isNotNull(profileFacts.subjectPersonId), eq(profileFacts.type, 'restrictions'), eq(profileFacts.status, 'active'))),
        [] as { personId: string | null; value: unknown; status: string; validUntil: Date | null }[],
      )
      : Promise.resolve([]),
    safe(loadSaidPending(user.id, db), [] as string[]),
    safe(loadWeekType(user.primaryHouseholdId ?? ficha?.householdId ?? null, db), null),
  ])
  const memoryOf = (id: string, key: string) => memories.find((m) => m.userId === id && m.key === key)?.value
  const restrictionsOf = (id: string, profile: readonly string[] | null | undefined) =>
    mergeRestrictions(profile, { restrictions: { value: memoryOf(id, 'restrictions') } })
  const others: string[][] = profiles.filter((p) => p.id !== user.id).map((p) => restrictionsOf(p.id, p.restrictions))
  const byPerson = new Map<string, typeof personFacts>()
  for (const f of personFacts) if (f.personId) byPerson.set(f.personId, [...(byPerson.get(f.personId) ?? []), f])
  for (const facts of byPerson.values()) others.push(personRestrictionsInForce(facts))
  const vetoes: string[] = []
  for (const id of memberIds) {
    const d = memoryOf(id, 'dislikes')
    if (Array.isArray(d)) vetoes.push(...d.filter((x): x is string => typeof x === 'string'))
  }
  const constraints = fichaMenuConstraints(ficha, user.id)
  vetoes.push(...constraints.dislikes)
  return {
    own: restrictionsOf(user.id, user.restrictions),
    others,
    said,
    milkAllergy,
    weekType,
    lightMeals: constraints.lightMeals,
    weeklyLimits: constraints.weeklyLimits,
    vetoes,
    repertoire: user.favoriteDishes ?? [],
  }
}
