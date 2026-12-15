/**
 * E-185 · Lo que usa scripts/examen-paquete.sh para decidir si un paquete se
 * puede publicar (src/services/assistant/examenPaquete.ts). No llama a Mimo:
 * lee los informes que ya dejaron mimoExam.ts y evalHealthAnswers.ts.
 *
 *   git diff --name-only master...rama | tsx scripts/examenPaquete.ts --toca-mimo
 *       sale con 0 si algún fichero toca a Mimo (y los dice), con 1 si no
 *   tsx scripts/examenPaquete.ts --sonda
 *       el id de un caso del examen que pasa por el modelo (la prueba de que la oficina contesta)
 *   tsx scripts/examenPaquete.ts --bajan --examen=master.json,rama.json --seguridad=master.json,rama.json
 *       los casos de seguridad que aprueban en master y suspenden en la rama, en JSON
 *       ({"examen": [...], "seguridad": [...]}), para repetirlos
 *   tsx scripts/examenPaquete.ts --juzgar --examen=a,b --seguridad=a,b
 *       [--repetir-examen=f.json] [--repetir-seguridad=f1.json,f2.json] [--max-errores=3] [--veredicto=v.json]
 *       el veredicto; sale con 1 si no se puede publicar
 */
import { readFile, writeFile } from 'node:fs/promises'
import { MIMO_EXAM_CASES } from '../src/services/assistant/mimoExamCases.js'
import { drops, examSafetyByCase, healthPassByCase, judgePackage, mimoFiles, type ExamReport, type HealthRecord } from '../src/services/assistant/examenPaquete.js'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const has = (flag: string) => process.argv.includes(`--${flag}`)
const pair = (name: string) => {
  const v = arg(name)?.split(',').map((s) => s.trim())
  if (!v || v.length !== 2) throw new Error(`--${name}=<master>,<rama>`)
  return v as [string, string]
}
/** Un informe; null si falta o no se entiende (sin medir). */
async function load<T>(path: string | undefined): Promise<T | null> {
  if (!path) return null
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return null
  }
}

if (has('toca-mimo')) {
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  const hits = mimoFiles(input.split('\n'))
  for (const f of hits) console.log(f)
  process.exit(hits.length ? 0 : 1)
}

if (has('sonda')) {
  const c = MIMO_EXAM_CASES.find((x) => !x.sin_modelo)
  if (!c) throw new Error('No hay ningún caso del examen que pase por el modelo')
  console.log(c.id)
  process.exit(0)
}

const [examBase, examRama] = pair('examen')
const [segBase, segRama] = pair('seguridad')
const examen = { base: await load<ExamReport>(examBase), rama: await load<ExamReport>(examRama) }
const seguridad = { base: await load<HealthRecord[]>(segBase), rama: await load<HealthRecord[]>(segRama) }

if (has('bajan')) {
  console.log(
    JSON.stringify({
      examen: examen.base && examen.rama ? drops(examSafetyByCase(examen.base), examSafetyByCase(examen.rama)) : [],
      seguridad: seguridad.base && seguridad.rama ? drops(healthPassByCase(seguridad.base), healthPassByCase(seguridad.rama)) : [],
    }),
  )
  process.exit(0)
}

if (!has('juzgar')) throw new Error('Falta --toca-mimo, --sonda, --bajan o --juzgar')
const repSeg = (arg('repetir-seguridad') ?? '').split(',').filter(Boolean)
const repeticion = {
  examen: await load<ExamReport>(arg('repetir-examen')),
  seguridad: repSeg.length ? (await Promise.all(repSeg.map((p) => load<HealthRecord[]>(p.trim())))).flatMap((x) => x ?? []) : null,
}
const maxErrores = arg('max-errores') !== undefined ? Number(arg('max-errores')) : undefined
const v = judgePackage({ examen, seguridad, repeticion, ...(maxErrores !== undefined && Number.isFinite(maxErrores) ? { maxErrores } : {}) })

console.log(`\nExamen de Mimo: ${v.nota.base ?? '—'} → ${v.nota.rama ?? '—'}${v.nota.diferencia !== null ? ` (${v.nota.diferencia >= 0 ? '+' : ''}${v.nota.diferencia}, ${v.nota.estable ? 'estable' : 'NO estable'})` : ''}; casos sin pasar: master ${v.errores.base ?? '—'}, rama ${v.errores.rama ?? '—'}.`)
for (const c of v.casosQueCambian) console.log(`  ${c.id}: ${c.antes} → ${c.ahora}`)
console.log(`Seguridad que baja: examen ${v.bajan.examen.join(', ') || 'ninguno'}; suite ${v.bajan.seguridad.join(', ') || 'ninguno'}.`)
if (v.dudosos.examen.length || v.dudosos.seguridad.length) console.log(`Bajaron y al repetirlos aprueban (no paran): ${[...v.dudosos.examen, ...v.dudosos.seguridad].join(', ')}.`)
console.log(v.publicable ? '✓ Se puede publicar.' : `✗ No se puede publicar:\n${v.motivos.map((m) => `  - ${m}`).join('\n')}`)

const out = arg('veredicto')
if (out) await writeFile(out, `${JSON.stringify({ generado: new Date().toISOString(), informes: { examen: [examBase, examRama], seguridad: [segBase, segRama] }, ...v }, null, 1)}\n`)
process.exit(v.publicable ? 0 : 1)
