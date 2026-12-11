/**
 * Mimo's face (specs/design-system.md, 2026-12-11): round and cream on a
 * terracotta orange, with an orange-tree leaf and orange blossom; it blinks
 * and the leaf sways, and stands still for whoever asks for less motion.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(__dirname, '../../../web/public/brand')

describe.each(['mimo-avatar.svg', 'mimo-avatar-64.svg'])('%s', (file) => {
  const svg = readFileSync(join(dir, file), 'utf8')
  it('is the orange Mimo on terracotta, not the old spoon on green', () => {
    expect(svg).toMatch(/<circle cx="50" cy="50" r="50" fill="#C65D38"\/>/)
    expect(svg).not.toMatch(/fill="#2D6A4F"\/>\s*<g clip-path/)
  })
  it('moves a little, and not at all with reduced motion', () => {
    expect(svg).toMatch(/class="blink"/)
    expect(svg).toMatch(/@media \(prefers-reduced-motion: reduce\)\{[^}]*animation:none/)
  })
})
