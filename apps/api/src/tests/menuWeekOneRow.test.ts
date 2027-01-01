/**
 * PRO-1144 · One row per week: generating or emptying a week fills the empty
 * row a visit left instead of inserting another; a week with dishes (or an
 * empty row something points at) gets a new row, as before.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../db/connection.js', () => ({ db: {} }))

import { menus } from '../db/schema.js'
import { saveWeekRow } from '../services/menuWeek.js'

const dish = { kind: 'recipe', recipeId: 'r1', recipeName: 'Lentejas' }
const emptyWeek = () => Array.from({ length: 7 }, () => ({ lunch: { dishes: [] }, dinner: { dishes: [] } })) as any[]
const values = { userId: 'u1', householdId: 'h1', weekStart: '2026-12-14', days: [{ lunch: { dishes: [dish] } }] }

/** A fake db: `referenced` → some table points at the row. */
function fakeDb(referenced = false) {
  const calls = { updated: [] as any[], inserted: [] as any[], where: [] as any[] }
  const db = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (referenced ? [{ id: 'x' }] : []) }) }) }),
    update: (table: unknown) => {
      expect(table).toBe(menus)
      return {
        set: (v: any) => ({
          where: (w: unknown) => {
            calls.where.push(w)
            return { returning: async () => { calls.updated.push(v); return [{ id: 'empty-row', ...v }] } }
          },
        }),
      }
    },
    insert: (table: unknown) => {
      expect(table).toBe(menus)
      return { values: (v: any) => ({ returning: async () => { calls.inserted.push(v); return [{ id: 'new-row', ...v }] } }) }
    },
  }
  return { db, calls }
}

describe('saveWeekRow (PRO-1144)', () => {
  it('a week opened without a menu: generating fills its empty row, no second row', async () => {
    const { db, calls } = fakeDb()
    const menu = await saveWeekRow({ menuId: 'empty-row', days: emptyWeek() }, values, db)
    expect(menu.id).toBe('empty-row')
    expect(calls.inserted).toEqual([])
    expect(calls.updated).toHaveLength(1)
    expect(calls.updated[0]).toMatchObject({ ...values, fit: null })
    expect(calls.updated[0].createdAt).toBeInstanceOf(Date)
  })

  it('a week with dishes stays as it is: the new week goes in a new row', async () => {
    const { db, calls } = fakeDb()
    const days = emptyWeek()
    days[2].lunch.dishes.push(dish)
    const menu = await saveWeekRow({ menuId: 'full-row', days }, values, db)
    expect(menu.id).toBe('new-row')
    expect(calls.updated).toEqual([])
    expect(calls.inserted).toEqual([values])
  })

  it('no row yet: inserts', async () => {
    const { db, calls } = fakeDb()
    expect((await saveWeekRow({ days: undefined }, values, db)).id).toBe('new-row')
    expect(calls.updated).toEqual([])
  })

  it('an empty row with a shopping list, a log or an edit is left alone', async () => {
    const { db, calls } = fakeDb(true)
    expect((await saveWeekRow({ menuId: 'empty-row', days: emptyWeek() }, values, db)).id).toBe('new-row')
    expect(calls.updated).toEqual([])
  })
})
