#!/usr/bin/env node
// @ts-check
/**
 * E-161: the measured time of every e2e spec, for the duration-balanced shards
 * (e2e/shards.mjs).
 *
 *   e2e-durations.mjs merge <dir>     CI (`e2e` job): reads every shard's
 *       durations.json under <dir>, writes the job summary (minutes per shard)
 *       and prints the times as `::notice` annotations, readable from the
 *       GitHub API without a token.
 *   e2e-durations.mjs update <run-id> Refreshes e2e/durations.json from those
 *       annotations of a CI run of kanedakiTwo/ona (public API, no token).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = 'kanedakiTwo/ona'
const TITLE = 'E2E durations'
const CHUNK = 3000
const E2E_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'e2e')

/** @param {string} dir @returns {string[]} */
function findReports(dir) {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => path.basename(f) === 'durations.json')
    .map((f) => path.join(dir, f))
}

/** `a.spec.ts=12.3;b.spec.ts=4` in chunks of at most CHUNK characters. @param {Record<string, number>} files */
export function toChunks(files) {
  const parts = Object.entries(files).sort().map(([f, s]) => `${f.replace(/\.spec\.ts$/, '')}=${s}`)
  /** @type {string[]} */
  const chunks = []
  let cur = ''
  for (const p of parts) {
    if (cur && cur.length + p.length + 1 > CHUNK) { chunks.push(cur); cur = '' }
    cur = cur ? `${cur};${p}` : p
  }
  if (cur) chunks.push(cur)
  return chunks
}

/** The inverse of toChunks. @param {string[]} chunks @returns {Record<string, number>} */
export function fromChunks(chunks) {
  /** @type {Record<string, number>} */
  const files = {}
  for (const c of chunks) {
    for (const p of c.split(';')) {
      const m = /^(.+)=([\d.]+)$/.exec(p.trim())
      if (m) files[`${m[1]}.spec.ts`] = Number(m[2])
    }
  }
  return files
}

/** @param {string} dir */
function merge(dir) {
  /** @type {Record<string, number>} */
  const files = {}
  const rows = []
  for (const f of findReports(dir)) {
    const r = JSON.parse(fs.readFileSync(f, 'utf8'))
    Object.assign(files, r.files)
    const sum = Object.values(/** @type {Record<string, number>} */ (r.files)).reduce((t, s) => t + s, 0)
    rows.push({ shard: String(r.shard ?? '?'), wall: r.seconds, sum, n: Object.keys(r.files).length })
  }
  rows.sort((a, b) => Number(a.shard.split('/')[0]) - Number(b.shard.split('/')[0]))
  const min = (/** @type {number} */ s) => (s / 60).toFixed(1)
  const md = [
    '### E2E: minutes per shard (Playwright only)',
    '',
    '| Shard | Minutes | Specs |',
    '|---|---|---|',
    ...rows.map((r) => `| ${r.shard} | ${min(r.wall)} | ${r.n} |`),
    '',
  ].join('\n')
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`)
  console.log(md)
  console.log(`::notice title=E2E shards::${rows.map((r) => `${r.shard} ${min(r.wall)} min`).join(' · ')}`)
  const chunks = toChunks(files)
  chunks.forEach((c, i) => console.log(`::notice title=${TITLE} ${i + 1}/${chunks.length}::${c}`))
}

/** @param {string} url */
async function get(url) {
  const res = await fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'e2e-durations' } })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.json()
}

/** @param {string} runId */
async function update(runId) {
  const run = await get(`https://api.github.com/repos/${REPO}/actions/runs/${runId}`)
  const checks = await get(`https://api.github.com/repos/${REPO}/check-suites/${run.check_suite_id}/check-runs?per_page=100`)
  const agg = checks.check_runs.find((/** @type {{ name: string }} */ c) => c.name === 'E2E (Playwright)')
  if (!agg) throw new Error('no «E2E (Playwright)» check in that run')
  const notes = await get(`https://api.github.com/repos/${REPO}/check-runs/${agg.id}/annotations?per_page=100`)
  const chunks = notes
    .filter((/** @type {{ title: string | null }} */ a) => (a.title ?? '').startsWith(`${TITLE} `))
    .sort((/** @type {{ title: string }} */ a, /** @type {{ title: string }} */ b) => Number(a.title.split(' ').pop()?.split('/')[0]) - Number(b.title.split(' ').pop()?.split('/')[0]))
    .map((/** @type {{ message: string }} */ a) => a.message)
  const files = fromChunks(chunks)
  if (!Object.keys(files).length) throw new Error('that run has no e2e durations (an older CI, or the shards failed early)')
  const out = path.join(E2E_DIR, 'durations.json')
  const old = JSON.parse(fs.readFileSync(out, 'utf8'))
  fs.writeFileSync(out, `${JSON.stringify({ _: old._, run: Number(runId), files }, null, 1)}\n`)
  console.log(`e2e/durations.json: ${Object.keys(files).length} specs from run ${runId}`)
}

const [cmd, arg] = process.argv.slice(2)
if (cmd === 'merge' && arg) merge(arg)
else if (cmd === 'update' && /^\d+$/.test(arg ?? '')) await update(arg)
else if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  console.error('usage: e2e-durations.mjs merge <dir> | update <run-id>')
  process.exit(2)
}
