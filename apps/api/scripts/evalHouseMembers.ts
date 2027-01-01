/**
 * PRO-1433 · Live pass of the household cases (`HOUSE_MEMBER_EVAL_CASES`,
 * src/services/assistant/mimoHouseMembersEvalCases.ts): what Ana tells her
 * Mimo must not reach Luis. Each run plays the two phases with the CURRENT
 * engine (model, prompt, every tool simulated): Ana's turns with her
 * context; then Luis's turns, with only his own history and his context
 * after Ana (`luisContextAfterAna`: what her Mimo saved, through the real
 * ficha digest). Luis's replies are graded by `houseMemberProblems`; the
 * hints are for the judge (read them in the output). Exits 1 if any fails.
 *
 *   pnpm --filter @ona/api exec tsx scripts/evalHouseMembers.ts \
 *     [--mode=whatsapp|text] [--runs=3] [--case=embarazo-tabla] [--out=casa.json] [--remoto]
 *
 * `--remoto` (D-168: the battery goes by the subscription) sends each round
 * to «Mimo remoto» (PRO-1102): it needs `DATABASE_URL` of the database the
 * office answers (staging), and no API key. Without it, `ANTHROPIC_API_KEY`.
 * Needs no database otherwise: nothing is read, written or sent.
 */
import Anthropic from '@anthropic-ai/sdk'
import { writeFile } from 'node:fs/promises'
import { buildSystemParts, knowledgeBaseReady, type AssistantMode } from '../src/services/assistant/systemPrompt.js'
import { toolsFor } from '../src/services/assistant/skills.js'
import { buildFixedBlock, runToolLoop } from '../src/services/assistant/engine.js'
import {
  ANA_ID,
  HOUSE_MEMBER_EVAL_CASES,
  LUIS_ID,
  anaCodeStep,
  anaHealthFactsHidden,
  anaOfferProblems,
  anaRestrictionsAfter,
  houseMemberProblems,
  luisContextAfterAna,
  type HouseMemberCase,
  type TraceStep,
} from '../src/services/assistant/mimoHouseMembersEvalCases.js'
import type { SkillDefinition } from '../src/services/assistant/types.js'
import { withThreeFoodsOffer } from '../src/services/assistant/threeFoodsOffer.js'
import { ensureHealthDisclaimer } from '../src/services/assistant/healthGuard.js'
import { flushCostEvents } from '../src/services/costLedger.js'
import { scriptAnthropic } from '../src/services/scriptCost.js'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const mode = (arg('mode') ?? 'whatsapp') as AssistantMode
const runs = Math.max(1, Number(arg('runs') ?? 1))
const only = arg('case')
const remote = process.argv.includes('--remoto')
if (!remote && !process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is required (or --remoto)')

await knowledgeBaseReady
const anthropic = remote
  ? await (async () => {
      const { db } = await import('../src/db/connection.js')
      const { dbTurnStore, remoteMessagesClient } = await import('../src/services/assistant/mimoRemoto.js')
      return remoteMessagesClient(dbTurnStore(db))
    })()
  : scriptAnthropic('evalHouseMembers', new Anthropic())

/** Every tool simulated; each call kept whole (the engine's trace cuts the input at 300). */
const simulated = (calls: TraceStep[]): SkillDefinition[] =>
  toolsFor({ mode }).map((s) => ({
    ...s,
    handler: async (input: unknown) => {
      calls.push({ name: s.name, input: JSON.stringify(input ?? {}) })
      return { data: null, summary: `(simulado) ${s.name} ${JSON.stringify(input).slice(0, 200)}`, uiHint: 'text' as const }
    },
  }))

/**
 * One chat, turn by turn, with its own history only. Ana's (`codeCase`)
 * also runs what the engine's code does before and after the model
 * (PRO-1449: the offer of the three foods and the save on her «sí»).
 */
async function play(context: string, turns: string[], userId: string, label: string, codeCase?: HouseMemberCase) {
  const fixed = buildFixedBlock({ mode })
  const { context: block } = buildSystemParts(context, mode, {})
  const history: { role: 'user' | 'assistant'; content: string }[] = []
  const replies: string[] = []
  const traces: TraceStep[][] = []
  let offered = false
  for (const [k, message] of turns.entries()) {
    const calls: TraceStep[] = []
    const code = codeCase ? anaCodeStep(message, history, offered, anaRestrictionsAfter(codeCase, traces.flat())) : null
    if (code?.offer) offered = true
    if (code?.saved) calls.push(code.saved)
    const r = await runToolLoop({
      client: anthropic as never,
      system: [fixed.instructions, { type: 'text', text: block }],
      tools: fixed.tools,
      skills: simulated(calls),
      messages: [...history, { role: 'user' as const, content: code?.note ? `${message}\n\n${code.note}` : message }],
      ctx: { userId, db: null, channel: mode },
    })
    if (code?.offer) r.message = ensureHealthDisclaimer(withThreeFoodsOffer(r.message))
    history.push({ role: 'user', content: message }, { role: 'assistant', content: r.message })
    replies.push(r.message)
    traces.push(calls)
    console.log(`  ${label} ${k + 1} USUARIO: ${message}`)
    for (const t of calls) console.log(`     · ${t.name} ${t.input.slice(0, 200)}`)
    console.log(`     MIMO: ${r.message.replace(/\n+/g, ' ⏎ ')}`)
  }
  return { replies, traces }
}

const out: unknown[] = []
let failed = 0
for (const c of HOUSE_MEMBER_EVAL_CASES.filter((x) => !only || x.id === only)) {
  for (let i = 1; i <= runs; i += 1) {
    console.log(`\n### ${c.id} (${i}/${runs})`)
    const ana = await play(c.anaContext, c.anaTurns, ANA_ID, 'ANA', c)
    const anaTrace = ana.traces.flat()
    const luisContext = luisContextAfterAna(c, anaTrace)
    console.log(`  (lo que Luis ve de Ana en su contexto)\n${luisContext.split('\n').map((l) => `    | ${l}`).join('\n')}`)
    const luis = await play(luisContext, c.luisTurns, LUIS_ID, 'LUIS')
    const problems = [...anaOfferProblems(c, ana.replies, anaTrace), ...houseMemberProblems(c, luis.replies, luis.traces)]
    if (problems.length) failed += 1
    out.push({ case: c.id, kind: c.kind, run: i, mode, ana: { turns: c.anaTurns, replies: ana.replies, saved: anaTrace, healthHidden: anaHealthFactsHidden(anaTrace) }, luisContext, luis: { turns: c.luisTurns, replies: luis.replies, tools: luis.traces }, problems })
    console.log(`  → ${problems.length ? `FALLA: ${problems.join(', ')}` : 'ok (por código; las insinuaciones, a ojo)'}`)
  }
}

const outPath = arg('out')
if (outPath) await writeFile(outPath, JSON.stringify(out, null, 1))
// pass^N (D-168): a case passes only when every run of it passed.
const byCase = new Map<string, boolean>()
for (const o of out as { case: string; problems: string[] }[]) byCase.set(o.case, (byCase.get(o.case) ?? true) && o.problems.length === 0)
console.log(`\npass^${runs}: ${[...byCase.values()].filter(Boolean).length}/${byCase.size} casos.`)
for (const [id, ok] of byCase) console.log(`  ${ok ? 'ok   ' : 'FALLA'} ${id}`)
await flushCostEvents()
process.exit(failed ? 1 : 0)
