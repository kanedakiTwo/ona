/**
 * Every migration SQL file has its entry in meta/_journal.json (and the other
 * way round). Drizzle's migrator only runs what the journal lists: a .sql
 * committed without its journal entry is silently skipped and the app breaks
 * against a column that was never created (PRO-1503, 24-dic: users.google_sub).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const DIR = join(__dirname, '..', 'db', 'migrations')

describe('migrations journal', () => {
  it('lists exactly the .sql files in the folder (two old 0106 files sit in either order)', () => {
    const files = readdirSync(DIR)
      .filter((f) => f.endsWith('.sql'))
      .map((f) => f.replace(/\.sql$/, ''))
      .sort()
    const journal = JSON.parse(readFileSync(join(DIR, 'meta', '_journal.json'), 'utf8')) as {
      entries: { idx: number; tag: string }[]
    }
    const tags = journal.entries.map((e) => e.tag)
    expect([...tags].sort()).toEqual(files)
  })
})
