// node --test apps/web/scripts/e2e-durations.test.mjs (Lint + tests job of ci.yml)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromChunks, toChunks } from './e2e-durations.mjs'

test('the durations survive the annotations (chunks and back)', () => {
  const files = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`spec-number-${i}.spec.ts`, i + 0.5]))
  const chunks = toChunks(files)
  assert.ok(chunks.length > 1 && chunks.every((c) => c.length <= 3000))
  assert.deepEqual(fromChunks(chunks), files)
})
