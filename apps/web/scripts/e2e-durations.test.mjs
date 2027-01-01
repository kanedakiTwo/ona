// node --test apps/web/scripts/e2e-durations.test.mjs (Lint + tests job of ci.yml)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromChunks, toChunks } from '../e2e/shards.mjs'

test('the durations survive the annotations (chunks and back)', () => {
  const files = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`spec-number-${i}.spec.ts`, i + 0.5]))
  const chunks = toChunks(files)
  assert.ok(chunks.length > 1 && chunks.every((c) => c.length <= 3000))
  assert.deepEqual(fromChunks(chunks), files)
})

test('several runs: each spec gets its median, so one run with a retry does not skew it', async () => {
  const { medianDurations } = await import('./e2e-durations.mjs')
  const runs = [
    { 'a.spec.ts': 10, 'b.spec.ts': 100 },
    { 'a.spec.ts': 12, 'b.spec.ts': 240 }, // b failed and was retried here
    { 'a.spec.ts': 11, 'b.spec.ts': 104, 'new.spec.ts': 7 },
  ]
  assert.deepEqual(medianDurations(runs), { 'a.spec.ts': 11, 'b.spec.ts': 104, 'new.spec.ts': 7 })
})
