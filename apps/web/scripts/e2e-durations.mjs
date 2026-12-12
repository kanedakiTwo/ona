#!/usr/bin/env node
// @ts-check
/**
 * E-161: the measured time of every e2e spec, for the duration-balanced shards
 * (e2e/shards.mjs).
 *
 *   e2e-durations.mjs merge <dir>     CI (`e2e` job): reads every shard's
 *       durations.json under <dir> and writes the job summary (minutes per
 *       shard) and one `E2E shards` notice.
 *   e2e-durations.mjs update <run-id> Refreshes e2e/durations.json from the
 *       `E2E durations` notices every shard prints (durations-reporter.ts) in
 *       a CI run of kanedakiTwo/ona: the GitHub API gives annotations without
 *       a token (artifacts and logs need one).
 *       Behind an HTTP proxy (the HQ office), with NODE_USE_ENV_PROXY=1:
 *       Node's fetch ignores HTTPS_PROXY otherwise.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DURATIONS_TITLE as TITLE, fromChunks } from '../e2e/shards.mjs'

const REPO = 'kanedakiTwo/ona'
const E2E_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'e2e')

/** @param {string} dir @returns {string[]} */
function findReports(dir) {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => path.basename(f) === 'durations.json')
    .map((f) => path.join(dir, f))
}

/** @param {string} dir */
function merge(dir) {
  const rows = []
  for (const f of findReports(dir)) {
    const r = JSON.parse(fs.readFileSync(f, 'utf8'))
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
  /** @type {string[]} */
  const chunks = []
  for (const c of checks.check_runs) {
    if (!/^E2E \(Playwright\) \d+\/\d+$/.test(c.name)) continue
    const notes = await get(`https://api.github.com/repos/${REPO}/check-runs/${c.id}/annotations?per_page=100`)
    for (const a of notes) if ((a.title ?? '').startsWith(`${TITLE} `)) chunks.push(a.message)
  }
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
