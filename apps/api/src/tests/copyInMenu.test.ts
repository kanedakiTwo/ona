/**
 * «Hacer mi versión» en el menú (PRO-1571, hogares de prueba 2026-12-29):
 * Carmen guardó su tortilla sin sal y el menú seguía con la original.
 *
 * - La pregunta al guardar: «¿La pongo en tu menú del miércoles?», con los
 *   días de esta semana, de la que viene y más allá (`copyInMenu.ts`).
 * - La página de edición pregunta solo con una copia tuya cuya original está
 *   en el menú, y la ruta y el servicio existen.
 *
 * El recorrido en el navegador: apps/web/e2e/recipe-copy-in-menu.spec.ts; las
 * rutas contra la API: copyInMenu.smoke.ts.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { copyMenuDone, copyMenuQuestion, menuDaysPhrase } from '../../../web/src/lib/copyInMenu'

const WEB = join(__dirname, '../../../web/src')
const read = (f: string) => readFileSync(join(WEB, f), 'utf8')

const THIS = '2026-12-28'
const NEXT = '2027-01-04'

describe('la pregunta al guardar tu versión', () => {
  it('un día de esta semana: «del miércoles»', () => {
    expect(copyMenuQuestion([{ weekStart: THIS, day: 2, meal: 'dinner' }], THIS)).toBe('¿La pongo en tu menú del miércoles?')
  })

  it('varios días, sin repetir el de la comida y la cena', () => {
    const slots = [
      { weekStart: THIS, day: 4, meal: 'lunch' },
      { weekStart: THIS, day: 0, meal: 'dinner' },
      { weekStart: THIS, day: 0, meal: 'lunch' },
    ]
    expect(menuDaysPhrase(slots, THIS)).toBe('del lunes y el viernes')
  })

  it('la semana que viene y más allá', () => {
    const slots = [
      { weekStart: THIS, day: 2, meal: 'dinner' },
      { weekStart: NEXT, day: 2, meal: 'dinner' },
      { weekStart: '2027-01-11', day: 2, meal: 'dinner' },
    ]
    expect(menuDaysPhrase(slots, THIS)).toBe('del miércoles, el miércoles de la semana que viene y el miércoles 13')
  })

  it('lo que dice al ponerla', () => {
    expect(copyMenuDone([{ weekStart: THIS, day: 2, meal: 'dinner' }], THIS)).toBe(
      'Tu versión ya está en tu menú del miércoles, en lugar de la original.',
    )
  })
})

describe('el cableado', () => {
  it('la edición pregunta antes de salir solo con una copia tuya cuya original está en el menú', () => {
    const edit = read('app/recipes/[id]/edit/page.tsx')
    expect(edit).toMatch(/updated\.authorId === user\?\.id \? await fetchOriginalOnMenu\(updated\.id\)/)
    expect(edit).toMatch(/onMenu\.slots\.length > 0/)
    expect(edit).toMatch(/<CopyInMenuQuestion/)
    const hooks = read('hooks/useRecipes.ts')
    expect(hooks).toContain('/original-on-menu')
    expect(hooks).toContain('/use-in-menu')
  })
})
