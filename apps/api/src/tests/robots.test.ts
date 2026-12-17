/**
 * /robots.txt (apps/web/src/lib/robots.ts, PRO-1077): everything open but
 * the private or account zones, and the sitemap on the same base as
 * sitemap.xml. Also the site's default meta description (lib/site.ts): from
 * the landing, short and without health claims.
 */
import { describe, expect, it } from 'vitest'
import { NOINDEX_OTHER_HOSTS, PRIVATE_PATHS, robotsRules } from '../../../web/src/lib/robots'
import { rootHead } from '../../../web/src/lib/pageHead'
import { metadata as cookMetadata } from '../../../web/src/app/recipes/[id]/cook/layout'
import { SITE_DESCRIPTION, SITE_URL } from '../../../web/src/lib/site'

/** Google's matching: prefix, `*` = anything. */
function blocked(path: string): boolean {
  return PRIVATE_PATHS.some((rule) => new RegExp('^' + rule.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')).test(path))
}

describe('robots.txt', () => {
  it('points to the sitemap on the site base', () => {
    const r = robotsRules()
    expect(r.sitemap).toBe(`${SITE_URL}/sitemap.xml`)
    expect(r.sitemap).toBe('https://mimoia.com/sitemap.xml')
  })

  it('allows everything to every crawler but the private paths', () => {
    const rules = robotsRules().rules
    const rule = Array.isArray(rules) ? rules[0] : rules
    expect(rule.userAgent).toBe('*')
    expect(rule.allow).toBe('/')
    expect(rule.disallow).toEqual(PRIVATE_PATHS)
  })

  it('leaves the public pages and the recipes open', () => {
    for (const p of ['/', '/como-funciona', '/precios', '/recipes', '/recipes/3f1c0b8e-0000-4000-8000-000000000001', '/recipes/3f1c0b8e-0000-4000-8000-000000000001/cook', '/recipes/coleccion/otono', '/receta-del-dia', '/blog/menu-semanal', '/privacidad', '/sitemap.xml', '/login', '/register', '/register?ref=precios', '/recuperar', '/reset']) {
      expect(blocked(p), p).toBe(false)
    }
  })

  it('blocks the account, admin and personal-link zones', () => {
    for (const p of ['/admin', '/admin/usage', '/api/x', '/profile', '/profile/casa', '/menu', '/menu/history', '/shopping', '/compra', '/onboarding', '/invites/abc', '/c/tok', '/i/code', '/n/1/2', '/entrar/tok', '/lista/abc', '/newsletter/baja', '/recipes/new', '/recipes/3f1c0b8e-0000-4000-8000-000000000001/edit']) {
      expect(blocked(p), p).toBe(true)
    }
  })
})

// Search Console, 2026-12-16: what Google indexed by mistake, and why.
describe('only mimoia.com in search engines', () => {
  /** Next's `missing` host check: an anchored regex on the hostname. */
  const matches = (host: string) => new RegExp(`^${NOINDEX_OTHER_HOSTS.missing[0].value}$`).test(host)

  it('noindexes every page of any other host (staging, Railway)', () => {
    expect(NOINDEX_OTHER_HOSTS.source).toBe('/:path*')
    expect(NOINDEX_OTHER_HOSTS.headers).toEqual([{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }])
    expect(matches('mimoia.com')).toBe(true)
    for (const host of ['ona-web-staging.up.railway.app', 'ona-web-production.up.railway.app', 'www.mimoia.com', 'mimoiaxcom', 'hq.mimoia.com', 'localhost']) {
      expect(matches(host), host).toBe(false)
    }
  })
})

describe('default head of the pages without their own metadata', () => {
  it('gives the home a canonical without the query, so /?ref=… is the same page', () => {
    expect(rootHead('/')).toMatchObject({ title: 'Mimoia — Tu semana de comidas, ya pensada', canonical: 'https://mimoia.com/', noindex: false })
    // Who we are, only on the home: the site's name and logo in Google's results.
    const ld = rootHead('/')!.jsonLd as { '@graph': Array<Record<string, unknown>> }
    expect(ld['@graph']).toEqual([
      expect.objectContaining({ '@type': 'WebSite', name: 'Mimoia', url: 'https://mimoia.com/' }),
      expect.objectContaining({ '@type': 'Organization', name: 'Mimoia', logo: 'https://mimoia.com/icons/icon-512.png' }),
    ])
    expect(rootHead('/terminos')!.jsonLd).toBeNull()
  })

  it('gives each public page its own title and canonical', () => {
    const titles = new Set<string>()
    for (const p of ['/', '/como-funciona', '/terminos', '/privacidad', '/aviso-legal']) {
      const head = rootHead(p)
      expect(head?.canonical, p).toBe(`https://mimoia.com${p}`)
      expect(head?.noindex, p).toBe(false)
      titles.add(head!.title)
    }
    expect(titles.size).toBe(5)
  })

  it('noindexes the sign-in forms (now crawlable, so Google reads it)', () => {
    for (const p of ['/login', '/register', '/recuperar', '/reset', '/confirmar-correo']) {
      expect(rootHead(p), p).toMatchObject({ canonical: null, noindex: true })
    }
  })

  it('leaves the head to the pages that set their own metadata', () => {
    for (const p of ['/precios', '/receta-del-dia', '/receta-del-dia/2026-12-16', '/blog', '/blog/menu-semanal', '/recipes/3f1c0b8e-0000-4000-8000-000000000001', '/recipes/3f1c0b8e-0000-4000-8000-000000000001/cook']) {
      expect(rootHead(p), p).toBeNull()
    }
  })

  it('keeps cook mode out of search results (its recipe is the canonical)', () => {
    expect(cookMetadata.robots).toEqual({ index: false, follow: true })
  })
})

describe('default meta description', () => {
  it('is short and makes no health claim', () => {
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(155)
    expect(SITE_DESCRIPTION).not.toMatch(/san[oa]s?\b|saludable|liger[oa]|nutricion|salud|cuerpo/i)
    expect(SITE_DESCRIPTION).toContain('Mimoia')
  })
})
