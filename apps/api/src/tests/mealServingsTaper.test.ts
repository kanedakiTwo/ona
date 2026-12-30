/**
 * PRO-1525 (Laura, alone, 2026-12-23): «ponla para 2 raciones porfa, q la otra
 * es el taper de mañana». Mimo put the dinner at «Solo hoy: 2» and the táper
 * added its own ration: the recipe opened at 3 (800 g of acelgas). With
 * `rations` the tool finds the diners that give 2 in total, and every reply
 * says the rations the app shows.
 */
import { describe, it, expect } from 'vitest'
import { batchServingsOf, type DayMenu } from '@ona/shared'
import { appSkills } from '../services/assistant/appSkills.js'
import { servingsForRations } from '../services/assistant/mealServings.js'
import type { AppApi } from '../services/assistant/appApi.js'

const skill = appSkills.find((s) => s.name === 'set_meal_servings')!

/** Wednesday dinner (acelgas) and Thursday lunch its táper (PRO-223: `servings` = `taper` = 1). */
function lauraWeek(dinnerServings: number | null = null): DayMenu[] {
  const days: DayMenu[] = Array.from({ length: 7 }, () => ({}))
  days[2] = { dinner: { servings: dinnerServings, dishes: [{ kind: 'recipe', recipeId: 'r-acelgas', recipeName: 'Acelgas rehogadas' } as any] } }
  days[3] = {
    lunch: {
      servings: 1,
      taper: 1,
      dishes: [{ kind: 'recipe', recipeId: 'r-acelgas', recipeName: 'Acelgas rehogadas', variant: 'leftover', leftoverOf: { day: 2, meal: 'dinner' } } as any],
    },
  }
  return days
}

/** A fake app API that keeps the menu, so the test reads back what the app would open. */
function fakeMenu(days: DayMenu[]) {
  const menu = { id: 'm1', days }
  const api: AppApi = async (method, path, body: any) => {
    if (method === 'GET') return menu as any
    const m = path.match(/\/day\/(\d)\/meal\/(\w+)$/)
    if (method === 'PATCH' && m) menu.days[Number(m[1])]![m[2]!]!.servings = body.servings
    return {} as any
  }
  return { menu, api }
}

/** `ctx.db` answering the household read: Laura lives alone. */
const aloneDb = { select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ adults: 1, kidsCount: 0 }] }) }) }) }
const ctx = (api: AppApi) => ({ userId: 'u1', db: aloneDb as any, api })

describe('set_meal_servings with a táper of tomorrow (PRO-1525)', () => {
  it('«para 2 raciones, una para el táper de mañana» leaves the recipe at 2 in total, and says so', async () => {
    const f = fakeMenu(lauraWeek(1))
    const r = await skill.handler({ day: '2026-12-23', meal: 'dinner', rations: 2 }, ctx(f.api))
    // The táper already counts its ration: tonight's diners stay the household's 1.
    expect(f.menu.days[2]!.dinner!.servings ?? 1).toBe(1)
    expect(batchServingsOf(f.menu.days, 2, 'dinner', 1)).toBe(2)
    expect(r.summary).toBe('Hecho: la cena del miércoles 23 de diciembre queda en 2 raciones en total: 1 para ese dia y 1 para taperes y sobras.')
    expect(r.data).toMatchObject({ meal: 'dinner', rations: 2 })
  })

  it('diners for that meal still work, and the reply says the rations the recipe opens at', async () => {
    const f = fakeMenu(lauraWeek())
    const r = await skill.handler({ day: '2026-12-23', meal: 'dinner', servings: 2 }, ctx(f.api))
    expect(f.menu.days[2]!.dinner!.servings).toBe(2)
    expect(r.summary).toBe(
      'Hecho: la cena del miércoles 23 de diciembre queda para 2 personas; con sus taperes y sobras, se cocinan 3 raciones en total (2 para ese dia y 1 para guardar).',
    )
  })

  it('fewer rations than its tápers need changes nothing and says the minimum', async () => {
    const f = fakeMenu(lauraWeek())
    const r = await skill.handler({ day: '2026-12-23', meal: 'dinner', rations: 1 }, ctx(f.api))
    expect(f.menu.days[2]!.dinner!.servings).toBeNull()
    expect(r.summary).toMatch(/^No he cambiado nada: .* como minimo son 2 raciones en total/)
  })

  it('servingsForRations: the fewest diners that give the total, null when that is the household', () => {
    expect(servingsForRations(lauraWeek(), 2, 'dinner', 2, 1)).toEqual({ servings: null })
    expect(servingsForRations(lauraWeek(), 2, 'dinner', 4, 1)).toEqual({ servings: 3 })
    expect(servingsForRations(lauraWeek(), 2, 'dinner', 1, 1)).toEqual({ min: 2 })
    // Household of 2, no leftovers: «para 4» is 4 diners.
    const plain: DayMenu[] = Array.from({ length: 7 }, () => ({}))
    plain[4] = { dinner: { dishes: [{ kind: 'recipe', recipeId: 'r1', recipeName: 'Pisto' } as any] } }
    expect(servingsForRations(plain, 4, 'dinner', 4, 2)).toEqual({ servings: 4 })
  })
})
