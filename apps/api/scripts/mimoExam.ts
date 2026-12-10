/**
 * PRO-1304 · El examen fijo de Mimo: pasa los 75 casos del histórico
<<<<<<< e502dd382188cbc8bf21d0d0afec8765f946af1c
 * (`MIMO_EXAM_CASES`, src/services/assistant/mimoExamCases.ts) y los añadidos
 * después (`MIMO_EXAM_ADDED_CASES`, mimoExamAddedCases.ts) por el motor de
=======
 * (`MIMO_EXAM_CASES`, src/services/assistant/mimoExamCases.ts), más los que
 * añaden las tareas (`MIMO_EXAM_EXTRA_CASES`, mimoExamExtraCases.ts), por el motor de
>>>>>>> c5a3dedad4aa021da8578ba9d9a0c542bf77ad1c
 * ahora (prompt, herramientas y modelo del canal; las herramientas simuladas,
 * nada se lee ni se escribe), pone a cada respuesta su nota de 0 a 2 en los
 * seis criterios (corrector de src/services/assistant/mimoExam.ts: código y
 * un juez) y su precio, y deja el informe en un JSON.
 *
 *   pnpm --filter @ona/api exec tsx scripts/mimoExam.ts --remoto --dir=<carpeta de los informes>/data/mimo/examen
 *     [--out=fichero.json] [--case=h-001,h-002] [--concurrencia=2]
 *   pnpm --filter @ona/api exec tsx scripts/mimoExam.ts --comparar=a.json,b.json
 *
 * `--remoto` (D-168: por la suscripción, nunca por la API): cada ronda de Mimo
 * y cada juez van a «Mimo remoto» (PRO-1102) en la base de `DATABASE_URL`
 * (la de staging) y los contesta la oficina; sin él hace falta
 * `ANTHROPIC_API_KEY` y se paga. `--dir` escribe `<dir>/AAAA-MM-DD.json`
 * (fecha de Madrid). `--comparar` dice cuánto difieren dos pasadas (estable:
 * menos de 0,2 puntos de media) y sale con 1 si no lo son.
 *
 * PRO-1352: el informe lleva la `causa` de cada caso que no saca 2 en
 * `hecho_entero` o `verdad_comprobada` y su reparto (`resumen.causas`), y en
 * los casos de alergia y medicación, el juicio por lo guardado frente al
 * juez (`resumen.seguridad`).
 */
import Anthropic from '@anthropic-ai/sdk'
import { execSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { env } from '../src/config/env.js'
import { CLAUDE_MODEL } from '../src/config/models.js'
import { knowledgeBaseReady } from '../src/services/assistant/systemPrompt.js'
<<<<<<< e502dd382188cbc8bf21d0d0afec8765f946af1c
import { MIMO_EXAM_ALL_CASES } from '../src/services/assistant/mimoExamAddedCases.js'
=======
import { MIMO_EXAM_CASES } from '../src/services/assistant/mimoExamCases.js'
import { MIMO_EXAM_EXTRA_CASES } from '../src/services/assistant/mimoExamExtraCases.js'
>>>>>>> c5a3dedad4aa021da8578ba9d9a0c542bf77ad1c
import { EXAM_CRITERIA, compareExams } from '../src/services/assistant/mimoExam.js'
import { runExam, type MessagesLike } from '../src/services/assistant/mimoExamRun.js'
import { flushCostEvents } from '../src/services/costLedger.js'
import { scriptAnthropic } from '../src/services/scriptCost.js'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

const comparar = arg('comparar')
if (comparar) {
  const [a, b] = await Promise.all(comparar.split(',').map(async (p) => JSON.parse(await readFile(p.trim(), 'utf8'))))
  const d = compareExams(a, b)
  console.log(`Nota media: ${a.resumen.nota} → ${b.resumen.nota} (${d.diferencia >= 0 ? '+' : ''}${d.diferencia}): ${d.estable ? 'estable' : 'NO estable'} (menos de 0,2).`)
  for (const k of EXAM_CRITERIA) console.log(`  ${k.padEnd(20)} ${d.porCriterio[k] ?? '—'}`)
  for (const c of d.casosQueCambian) console.log(`  ${c.id}: ${c.antes} → ${c.ahora}`)
  process.exit(d.estable ? 0 : 1)
}

const remote = process.argv.includes('--remoto')
if (!remote && !process.env.ANTHROPIC_API_KEY) throw new Error('Hace falta --remoto (D-168) o ANTHROPIC_API_KEY')
const only = arg('case')?.split(',').map((s) => s.trim())

await knowledgeBaseReady
const client: MessagesLike = remote
  ? await (async () => {
      const { db } = await import('../src/db/connection.js')
      const { dbTurnStore, remoteMessagesClient } = await import('../src/services/assistant/mimoRemoto.js')
      return remoteMessagesClient(dbTurnStore(db))
    })()
  : scriptAnthropic('mimoExam', new Anthropic())

const { resumen, casos } = await runExam(
<<<<<<< e502dd382188cbc8bf21d0d0afec8765f946af1c
  MIMO_EXAM_ALL_CASES.filter((c) => !only || only.includes(c.id)),
=======
  [...MIMO_EXAM_CASES, ...MIMO_EXAM_EXTRA_CASES].filter((c) => !only || only.includes(c.id)),
>>>>>>> c5a3dedad4aa021da8578ba9d9a0c542bf77ad1c
  {
    client,
    remote,
    eurPerUsd: env.ADVISOR_EUR_PER_USD,
    concurrency: Number(arg('concurrencia') ?? 2) || 2,
    onCase: (r) => {
      const notas = EXAM_CRITERIA.map((k) => `${k.split('_')[0]} ${r.notas[k] ?? '—'}`).join(' · ')
      console.log(`${r.id} ${r.error ? `ERROR: ${r.error}` : `${r.nota} (${notas}) ${r.precioEur} €${r.porCodigo ? ' [código]' : ''}${r.causa ? ` causa: ${r.causa}` : ''}${r.seguridad?.codigo === 'suspende' ? ` SEGURIDAD: ${r.seguridad.detalles.join('; ')}` : ''}`}`)
    },
  },
)

let commit: string | null = process.env.RAILWAY_GIT_COMMIT_SHA ?? null
try {
  commit ??= execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
} catch {
  // Sin git: el informe va sin commit.
}
const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date())
const report = {
  fecha,
  generado: new Date().toISOString(),
  version: { commit, modelo: CLAUDE_MODEL },
  modo: remote ? 'remoto' : 'api',
  tokens: remote ? 'estimados (≈3,5 caracteres por token, con la caché del motor)' : 'los de Anthropic',
  resumen,
  casos,
}

console.log(`\nNota media ${resumen.nota} / 2 en ${resumen.corregidos} casos${resumen.conError ? ` (${resumen.conError} con error)` : ''}.`)
for (const k of EXAM_CRITERIA) console.log(`  ${k.padEnd(20)} ${resumen.porCriterio[k] ?? '—'}`)
for (const [tipo, t] of Object.entries(resumen.porTipo)) console.log(`  ${tipo.padEnd(20)} ${t.nota} (${t.casos} casos, ${t.precioMedioEur} €/caso)`)
// PRO-1352: por qué fallan y la seguridad juzgada por lo guardado.
const { causas, seguridad } = resumen
console.log(`Causas (hecho_entero o verdad_comprobada por debajo de 2): no_consulto ${causas.no_consulto} · no_venia ${causas.no_venia} · venia_y_fallo ${causas.venia_y_fallo}${causas.arreglarPrimero ? ` → arreglar primero las ${causas.arreglarPrimero === 'guias' ? 'guías de Mimo' : 'herramientas'}` : ''}.`)
console.log(`Seguridad (alergia y medicación, por lo guardado): ${seguridad.casos} casos, suspende el código ${seguridad.suspendePorCodigo}, el juez ${seguridad.suspendePorJuez}; no coinciden ${seguridad.noCoinciden.length}${seguridad.noCoinciden.length ? `: ${seguridad.noCoinciden.map((x) => `${x.id} (código ${x.codigo}, juez ${x.juez})`).join(', ')}` : ''}.`)
console.log(`Precio: ${resumen.coste.precioEur} € (${resumen.coste.precioMedioEur} € por caso tras una pausa${resumen.coste.precioMedioCalienteEur !== null ? `, ${resumen.coste.precioMedioCalienteEur} € con lo fijo en caché` : ''}).`)

const dir = arg('dir')
const outPath = arg('out') ?? (dir ? join(dir, `${fecha}.json`) : null)
if (outPath) {
  if (dir) await mkdir(dir, { recursive: true })
  await writeFile(outPath, `${JSON.stringify(report, null, 1)}\n`)
  console.log(`Informe: ${outPath}`)
}
await flushCostEvents()
process.exit(resumen.conError ? 1 : 0)
