/**
 * Reenfoque (2026-12-10): the profile no longer offers a goal («Equilibrado»,
 * «Ganar músculo», «Perder peso», «Más energía»). Legal: Mimoia can't
 * suggest it slims or gives energy. A goal saved before stays stored and is
 * neither shown nor written by «Tus datos de salud». The screen itself is
 * apps/web/e2e/profile-save.spec.ts.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const card = readFileSync(join(root, 'apps/web/src/components/profile/HealthAndGoalCard.tsx'), 'utf8')
const GOAL_WORDS = /Perder peso|Más energía|Ganar músculo/

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return name === 'node_modules' ? [] : sources(p)
    return /\.(ts|tsx)$/.test(name) ? [p] : []
  })
}

describe('no goal to choose in the profile', () => {
  it('«Tus datos de salud» has no goal selector and never writes a priority', () => {
    expect(card).not.toMatch(/Tu objetivo/)
    expect(card).not.toMatch(GOAL_WORDS)
    expect(card).not.toMatch(/setPriority|PRIORITY_LABELS|PRIORITY_MAP/)
    // The save keeps the blob's preferences as they are and sends no `priority`.
    expect(card).not.toMatch(/preferences:\s*\{/)
    expect(card).not.toMatch(/priority:/)
    expect(card).toContain('Tus datos de salud')
  })

  it('no screen of the web app nor the shared texts offers those goals', () => {
    const offenders = [...sources(join(root, 'apps/web/src')), ...sources(join(root, 'packages/shared/src'))]
      .filter((f) => GOAL_WORDS.test(readFileSync(f, 'utf8')))
      .map((f) => f.slice(root.length))
    expect(offenders).toEqual([])
  })
})
