/**
 * Smoke (PRO-1144): one row per week. Opening a week with no menu makes an
 * empty one (`empty: true`, what /menu does); «Generar» then fills that very
 * row instead of inserting another. A week with dishes regenerates as before
 * (a new row; the old one stays as history).
 * Requires SMOKE_USER_ID + SMOKE_USER_TOKEN (smoke orchestrator provides them).
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { API_URL, TOKEN, USER_ID, authHeaders as auth, reachable } from './smokeEnv.js'

const ready = reachable && !!TOKEN && !!USER_ID

describe('one menu row per week (smoke)', () => {
  let weekStart = ''

  beforeAll(() => {
    // 24 weeks back: a week no other smoke uses.
    const monday = new Date()
    monday.setDate(monday.getDate() - 168 - ((monday.getDay() + 6) % 7))
    weekStart = monday.toISOString().slice(0, 10)
  })

  const generate = (body: Record<string, unknown>) =>
    fetch(`${API_URL}/menu/generate`, {
      method: 'POST',
      headers: auth(),
      body: JSON.stringify({ userId: USER_ID, weekStart, ...body }),
    })

  /** The week's rows, from the history (every row of the household). */
  const rowsOfWeek = async () => {
    const res = await fetch(`${API_URL}/menu/${USER_ID}/history`, { headers: auth() })
    expect(res.status).toBe(200)
    return ((await res.json()) as Array<{ id: string; weekStart: string }>).filter((r) => String(r.weekStart).slice(0, 10) === weekStart)
  }

  const hasDishes = (days: Array<Record<string, { dishes?: unknown[] }>>) =>
    days.some((day) => Object.values(day ?? {}).some((slot) => (slot?.dishes?.length ?? 0) > 0))

  it.skipIf(!ready)('opening a week without a menu and generating leaves one row; a week with dishes regenerates as before', async () => {
    const opened = await generate({ empty: true })
    expect(opened.status).toBe(201)
    const empty = await opened.json()
    expect(hasDishes(empty.days)).toBe(false)

    // Opening it again doesn't double the empty row either.
    const reopened = await generate({ empty: true })
    expect(reopened.status).toBe(201)
    expect((await reopened.json()).id).toBe(empty.id)

    const first = await generate({})
    expect(first.status).toBe(201)
    const filled = await first.json()
    expect(filled.id).toBe(empty.id)
    expect(hasDishes(filled.days)).toBe(true)

    const week = await fetch(`${API_URL}/menu/${USER_ID}/${weekStart}`, { headers: auth() })
    expect(week.status).toBe(200)
    expect((await week.json()).id).toBe(empty.id)
    expect((await rowsOfWeek()).map((r) => r.id)).toEqual([empty.id])

    // With dishes: «Generar» again makes a new row, as today.
    const again = await generate({})
    expect(again.status).toBe(201)
    const regenerated = await again.json()
    expect(regenerated.id).not.toBe(empty.id)
    expect(hasDishes(regenerated.days)).toBe(true)
    expect((await rowsOfWeek()).map((r) => r.id).sort()).toEqual([empty.id, regenerated.id].sort())
  }, 120_000)
})
