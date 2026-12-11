// @ts-check
import fs from 'node:fs'
import path from 'node:path'

/**
 * E2E shards by duration, not by number of tests (E-161, 2026-12-11).
 *
 * Playwright's `--shard=N/M` cuts the suite into M runs of the same number of
 * tests, in file order. Our files are very unequal (a menu spec takes minutes,
 * a landing check seconds), so one shard took 27 min while another took 14,
 * and the slowest one set the time of the whole CI. Here each shard gets a list
 * of whole spec files chosen by their measured time (`durations.json`): the
 * longest first, each to the shard with the least time so far (LPT). A spec
 * without a measure counts as the median, so a new file is never dropped.
 *
 * The CI sets `E2E_SHARD=N/M`; playwright.config.ts then ignores every spec
 * that isn't in shard N. The `e2e` job merges the times every shard writes
 * (durations-reporter.ts) and prints them; `scripts/e2e-durations.mjs`
 * refreshes durations.json from a run.
 */

/**
 * Every spec file under `dir`, as a path relative to it with `/` (e.g. `menu.spec.ts`).
 * @param {string} dir
 * @returns {string[]}
 */
export function listSpecs(dir) {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((f) => f.split(path.sep).join('/'))
    .filter((f) => f.endsWith('.spec.ts'))
    .sort()
}

/** @param {number[]} values */
function median(values) {
  if (!values.length) return 30
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Splits `files` into `total` shards balanced by `durations` (seconds per file).
 * Deterministic: same input, same plan, on every runner.
 * @param {string[]} files
 * @param {Record<string, number>} durations
 * @param {number} total
 * @returns {{ files: string[], seconds: number }[]}
 */
export function planShards(files, durations, total) {
  if (!Number.isInteger(total) || total < 1) throw new Error(`shards: total must be a positive integer, got ${total}`)
  const known = files.map((f) => durations[f]).filter((s) => typeof s === 'number' && s > 0)
  const fallback = median(known)
  const weighted = files
    .map((f) => ({ f, s: typeof durations[f] === 'number' && durations[f] > 0 ? durations[f] : fallback }))
    .sort((a, b) => b.s - a.s || (a.f < b.f ? -1 : 1))
  const shards = Array.from({ length: total }, () => ({ files: /** @type {string[]} */ ([]), seconds: 0 }))
  for (const { f, s } of weighted) {
    let best = 0
    for (let i = 1; i < total; i++) if (shards[i].seconds < shards[best].seconds) best = i
    shards[best].files.push(f)
    shards[best].seconds += s
  }
  for (const sh of shards) sh.files.sort()
  return shards
}

/**
 * `"3/8"` → `{ index: 3, total: 8 }`, or null if unset or malformed.
 * @param {string | undefined} value
 * @returns {{ index: number, total: number } | null}
 */
export function parseShard(value) {
  const m = /^(\d+)\/(\d+)$/.exec(value ?? '')
  if (!m) return null
  const index = Number(m[1])
  const total = Number(m[2])
  return index >= 1 && index <= total ? { index, total } : null
}

/** @param {string} s */
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The `testIgnore` for shard `value` (`"N/M"`): a RegExp matching every spec
 * of `dir` that belongs to another shard, or undefined (no sharding) when
 * `value` is unset. Throws on a malformed value so a typo never runs the
 * whole suite on every shard.
 * @param {string | undefined} value
 * @param {string} dir absolute path of the e2e folder
 * @returns {RegExp | undefined}
 */
export function shardIgnore(value, dir) {
  if (!value) return undefined
  const shard = parseShard(value)
  if (!shard) throw new Error(`E2E_SHARD must look like 3/8, got «${value}»`)
  const durations = readDurations(dir)
  const plan = planShards(listSpecs(dir), durations, shard.total)
  const others = plan.flatMap((s, i) => (i === shard.index - 1 ? [] : s.files))
  // Nothing to ignore: a RegExp that never matches.
  if (!others.length) return /$^/
  return new RegExp(`/e2e/(?:${others.map(escapeRegExp).join('|')})$`)
}

/**
 * `durations.json` next to the specs (`{ files: { "<file>": seconds } }`), or {} if missing.
 * @param {string} dir
 * @returns {Record<string, number>}
 */
export function readDurations(dir) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'durations.json'), 'utf8'))
    return raw && typeof raw.files === 'object' ? raw.files : {}
  } catch {
    return {}
  }
}

/** Title of the annotations with the spec times (durations-reporter.ts, scripts/e2e-durations.mjs). */
export const DURATIONS_TITLE = 'E2E durations'
const CHUNK = 3000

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
