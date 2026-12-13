// node --test apps/web/e2e/shards.test.mjs (Lint + tests job of ci.yml)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { listSpecs, planShards, parseShard, readDurations, shardIgnore } from './shards.mjs'

test('every file lands in exactly one shard', () => {
  const files = Array.from({ length: 30 }, (_, i) => `f${i}.spec.ts`)
  const plan = planShards(files, {}, 8)
  assert.deepEqual(plan.flatMap((s) => s.files).sort(), [...files].sort())
})

test('balances by time, not by count: the long file sits alone', () => {
  const durations = { 'long.spec.ts': 600, 'a.spec.ts': 100, 'b.spec.ts': 100, 'c.spec.ts': 100, 'd.spec.ts': 100, 'e.spec.ts': 100, 'f.spec.ts': 100 }
  const plan = planShards(Object.keys(durations), durations, 2)
  const long = plan.find((s) => s.files.includes('long.spec.ts'))
  assert.deepEqual(long?.files, ['long.spec.ts'])
  assert.deepEqual(plan.map((s) => s.seconds).sort(), [600, 600])
})

test('a spec without a measure counts as the median and still runs', () => {
  const plan = planShards(['new.spec.ts', 'a.spec.ts', 'b.spec.ts', 'c.spec.ts'], { 'a.spec.ts': 10, 'b.spec.ts': 20, 'c.spec.ts': 30 }, 2)
  assert.ok(plan.some((s) => s.files.includes('new.spec.ts')))
  assert.equal(plan.reduce((t, s) => t + s.seconds, 0), 80)
})

test('same input, same plan (every runner computes it on its own)', () => {
  const files = ['x.spec.ts', 'y.spec.ts', 'z.spec.ts', 'w.spec.ts']
  const d = { 'x.spec.ts': 5, 'y.spec.ts': 5, 'z.spec.ts': 5, 'w.spec.ts': 5 }
  assert.deepEqual(planShards(files, d, 3), planShards([...files].reverse(), d, 3))
})

test('parseShard', () => {
  assert.deepEqual(parseShard('3/8'), { index: 3, total: 8 })
  assert.equal(parseShard('0/8'), null)
  assert.equal(parseShard('9/8'), null)
  assert.equal(parseShard(undefined), null)
})

test('shardIgnore: unset runs everything; a typo fails instead of running the whole suite', () => {
  assert.equal(shardIgnore(undefined, '/nowhere'), undefined)
  assert.throws(() => shardIgnore('3-8', '/nowhere'))
})

test('shardIgnore ignores exactly the other shards’ files, by full name', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shards-'))
  fs.mkdirSync(path.join(dir, 'sub'))
  for (const f of ['compra.spec.ts', 'xcompra.spec.ts', 'sub/menu.spec.ts', '_helpers.ts']) fs.writeFileSync(path.join(dir, f), '')
  fs.writeFileSync(path.join(dir, 'durations.json'), JSON.stringify({ files: { 'compra.spec.ts': 50, 'xcompra.spec.ts': 40, 'sub/menu.spec.ts': 30 } }))
  assert.deepEqual(listSpecs(dir), ['compra.spec.ts', 'sub/menu.spec.ts', 'xcompra.spec.ts'])
  assert.deepEqual(readDurations(dir), { 'compra.spec.ts': 50, 'xcompra.spec.ts': 40, 'sub/menu.spec.ts': 30 })
  const seen = new Map()
  for (const i of [1, 2, 3]) {
    const ignore = shardIgnore(`${i}/3`, dir)
    for (const f of listSpecs(dir)) if (!ignore.test(`/repo/apps/web/e2e/${f}`)) seen.set(f, [...(seen.get(f) ?? []), i])
  }
  // each file runs in one shard only (xcompra is not taken for compra)
  assert.deepEqual([...seen.values()].map((v) => v.length), [1, 1, 1])
})
