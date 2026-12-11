/**
 * Reenfoque (2026-12): Mimoia is for homes that cook because they have to,
 * not as a hobby. What Mimo says of itself and of Mimoia changed with it, and
 * these phrases of the old positioning must not come back in product text
 * (messages, emails, prompts, Mimo's public facts, UI copy, the manifest).
 * Case-insensitive, so a sentence that starts with one is caught too.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

const REPO = resolve(__dirname, '../../../..')

const RETIRED: RegExp[] = [
  /parte divertida de cocinar/i,
  /cocinar vuelva a ser divertido/i,
  /cocinar deber[ií]a ser divertido/i,
  /placer de cocinar/i,
  /va a ser un refugio/i,
  /ser[aá] nuestro refugio/i,
  /men[uú]s semanales saludables/i,
  // Reenfoque, 2026-12-11: the WhatsApp welcome and the avisos offer.
  /entrar en calor/i,
  /tres platos que hac[eé]is a menudo/i,
  /lista de la compra los s[aá]bados/i,
  /los s[aá]bados por la ma[nñ]ana/i,
  /congelados, tiempos/i,
  /solo necesito saber cuatro cosas/i,
  // «Cocinar» left the bar (2026-12-11): it is reached from the menu's «¿Otra cosa? Cocinar ahora».
  /pesta[ñn]a «?cocinar»?/i,
]

const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'build', '.turbo', 'coverage', 'test-results', 'playwright-report'])
const TEXT_EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.md', '.json', '.webmanifest', '.html', '.txt'])

function filesUnder(rel: string, skip: string[] = []): string[] {
  if (skip.includes(rel)) return []
  const abs = join(REPO, rel)
  if (statSync(abs).isFile()) return TEXT_EXT.has(extname(rel)) ? [rel] : []
  return readdirSync(abs).flatMap((name) => (SKIP_DIRS.has(name) ? [] : filesUnder(join(rel, name), skip)))
}

/**
 * Reenfoque (2026-12-11): words of who cooks as a hobby, out of the web's
 * copy. «Batch cooking» is still a word Mimo understands (its prompts and
 * the code's comments), so this one is only the web.
 */
const RETIRED_WEB: RegExp[] = [/batch cooking/i, /cocina sin pesta[ñn]as/i, /creencias nutricionales/i]

function offenders(files: string[], retired: RegExp[] = RETIRED): string[] {
  const found: string[] = []
  for (const rel of files) {
    readFileSync(join(REPO, rel), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (retired.some((re) => re.test(line))) found.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`)
      })
  }
  return found
}

describe('the phrases of the old positioning stay retired', () => {
  it('API (without its tests), shared package and kb/', () => {
    const files = [
      ...filesUnder('apps/api/src', ['apps/api/src/tests']),
      ...filesUnder('packages/shared/src'),
      ...filesUnder('kb'),
    ]
    expect(files).toContain('apps/api/src/services/whatsapp/inbound.ts')
    expect(files).toContain('apps/api/src/services/assistant/systemPrompt.ts')
    expect(files).toContain('kb/sobre-mimoia.md')
    expect(files).toContain('kb/principios-mimo.md')
    expect(files.some((f) => f.startsWith('apps/api/src/tests/'))).toBe(false)
    expect(offenders(files)).toEqual([])
  })

  it('web app and its manifest', () => {
    const files = [...filesUnder('apps/web/src'), 'apps/web/public/manifest.webmanifest']
    expect(files).toContain('apps/web/src/app/(public)/page.tsx')
    expect(offenders(files)).toEqual([])
  })

  it('web copy: no «Batch cooking», «Cocina sin pestañas» nor «Creencias nutricionales»', () => {
    // The voice sign-up (/onboarding/voz) is the sign-up's, reworded apart.
    const files = filesUnder('apps/web/src', ['apps/web/src/app/onboarding/voz'])
    expect(files).toContain('apps/web/src/components/pwa/InstallSheet.tsx')
    expect(files).toContain('apps/web/src/app/profile/memoria/page.tsx')
    expect(offenders(files, RETIRED_WEB)).toEqual([])
    // The cooking style's answer, as Perfil and the sign-up show it.
    expect(offenders(['packages/shared/src/types/cookingStyle.ts'], [/'Batch cooking/i])).toEqual([])
  })
})
