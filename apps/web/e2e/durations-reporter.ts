import fs from 'node:fs'
import path from 'node:path'
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter'

/**
 * E-161: how long each spec file took in this run (every attempt and every
 * project added up), for the duration-balanced shards (`shards.mjs`).
 * Writes `playwright-report/durations.json` (`{ shard, seconds, files }`); the
 * CI's `e2e` job merges the shards' files and prints them. Like flaky-reporter,
 * it must go after the `html` reporter, which empties the folder on onEnd.
 */
export default class DurationsReporter implements Reporter {
  private readonly ms = new Map<string, number>()
  private readonly started = Date.now()

  onTestEnd(test: TestCase, result: TestResult): void {
    // The same key as shards.mjs: the path under e2e/, with `/`.
    const abs = test.location.file.split(path.sep).join('/')
    const at = abs.lastIndexOf('/e2e/')
    const file = at >= 0 ? abs.slice(at + 5) : path.basename(abs)
    this.ms.set(file, (this.ms.get(file) ?? 0) + result.duration)
  }

  onEnd(_result: FullResult): void {
    const files: Record<string, number> = {}
    for (const [f, ms] of [...this.ms.entries()].sort()) files[f] = Math.round(ms / 100) / 10
    const out = {
      shard: process.env.E2E_SHARD ?? null,
      seconds: Math.round((Date.now() - this.started) / 1000),
      files,
    }
    const dir = path.join(process.cwd(), 'playwright-report')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'durations.json'), `${JSON.stringify(out, null, 1)}\n`)
  }
}
