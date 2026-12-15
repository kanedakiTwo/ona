/**
 * Email addresses at sign-up (specs/auth.md → «Correo comprobado»).
 *
 * - `canonicalEmail`: the mailbox behind an address. «ana+menu@x.es» is
 *   «ana@x.es» (everything after a «+» is a label the provider ignores), and
 *   in Gmail the dots of the name don't count either («a.n.a@gmail.com» is
 *   «ana@gmail.com», and googlemail.com is gmail.com). Two addresses with the
 *   same canonical form are one person: the second sign-up doesn't open
 *   another account nor another free trial.
 * - `suggestEmailFix`: «¿Querías decir ana@gmail.com?» for a typo in a common
 *   domain. Only a suggestion: the sign-up never blocks on it.
 */

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com'])

/** Lowercased, trimmed, without the «+label» and, in Gmail, without dots. */
export function canonicalEmail(email: string): string {
  const e = email.trim().toLowerCase()
  const at = e.lastIndexOf('@')
  if (at <= 0) return e
  let local = e.slice(0, at)
  let domain = e.slice(at + 1)
  const plus = local.indexOf('+')
  if (plus > 0) local = local.slice(0, plus)
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replace(/\./g, '')
    domain = 'gmail.com'
  }
  return `${local}@${domain}`
}

/** The domains whose addresses can be the same mailbox as `email`'s (gmail.com and googlemail.com are one). */
export function mailboxDomains(email: string): string[] {
  const domain = email.trim().toLowerCase().split('@').pop() ?? ''
  return GMAIL_DOMAINS.has(domain) ? [...GMAIL_DOMAINS] : [domain]
}

/** The domains people in Spain use most; a typo close to one gets a suggestion. Real domains next to them are listed so they never get one. */
const KNOWN_DOMAINS = [
  'gmail.com',
  'hotmail.com',
  'hotmail.es',
  'outlook.com',
  'outlook.es',
  'yahoo.com',
  'yahoo.es',
  'icloud.com',
  'live.com',
  'msn.com',
  'me.com',
  'telefonica.net',
  'movistar.es',
  'protonmail.com',
  'proton.me',
  // Real, and one letter from a common one: never «corrected».
  'mail.com',
  'gmx.com',
  'gmx.es',
  'gmx.de',
  'ymail.com',
  'aol.com',
  'live.es',
  'hotmail.fr',
  'outlook.fr',
  'yahoo.fr',
  'hotmail.it',
  'outlook.it',
  'yahoo.it',
  'hotmail.de',
  'outlook.de',
  'yahoo.de',
]

/** Frequent mistakes the distance alone doesn't catch. */
const COMMON_FIXES: Record<string, string> = {
  'gmail.es': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail': 'gmail.com',
  'hotmail': 'hotmail.com',
  'hotmail.co': 'hotmail.com',
  'outlook': 'outlook.com',
  'yahoo': 'yahoo.es',
  'icloud': 'icloud.com',
  'icloud.es': 'icloud.com',
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = cur
    }
  }
  return row[b.length]
}

/**
 * «ana@gmial.com» → «ana@gmail.com»; null when the domain is a known one, the
 * address isn't complete, or nothing known is close enough (1 or 2 letters).
 */
export function suggestEmailFix(email: string): string | null {
  const e = email.trim().toLowerCase()
  const at = e.lastIndexOf('@')
  if (at <= 0 || at === e.length - 1) return null
  const local = e.slice(0, at)
  const domain = e.slice(at + 1)
  if (KNOWN_DOMAINS.includes(domain)) return null
  const fixed = COMMON_FIXES[domain]
  if (fixed) return `${local}@${fixed}`
  if (domain.length < 6) return null
  let best: { d: number; domain: string } | null = null
  for (const known of KNOWN_DOMAINS) {
    const d = distance(domain, known)
    if (d <= 2 && (!best || d < best.d)) best = { d, domain: known }
  }
  return best ? `${local}@${best.domain}` : null
}
