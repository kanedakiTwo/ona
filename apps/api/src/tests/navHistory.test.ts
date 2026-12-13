/**
 * «‹» goes back to where you came from (apps/web/src/lib/navHistory.ts,
 * specs/pwa.md, «its own way back»): the exact screen, by going back in
 * history (which keeps its `?week=`, filters or tab), and the logical parent
 * when the page was entered directly (a link, a reload, a new tab).
 *
 * The stack follows the browser: a push adds, back/forward (popstate) and
 * `router.back()` take off, an announced `router.replace` swaps the top.
 * Pages that end by going somewhere (cook mode, «Guardar», «Listo») go back
 * when that is where they came from, so they don't stay behind it.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  backFor,
  labelFor,
  leaveDecision,
  noteReplace,
  notePop,
  pathOf,
  previousPathBefore,
  rememberPath,
  resetNavHistory,
} from '../../../web/src/lib/navHistory'

const PROFILE = { href: '/profile', label: 'Perfil' }
const MENU = { href: '/menu', label: 'Menú' }

function visit(...paths: string[]) {
  for (const p of paths) rememberPath(p)
}

beforeEach(() => resetNavHistory())

describe('the page it was opened from', () => {
  it('is the app page before it', () => {
    visit('/menu', '/profile', '/afinar')
    expect(previousPathBefore('/afinar')).toBe('/profile')
  })
  it('is known before the shell has remembered the new page (children render and run effects first)', () => {
    visit('/profile')
    expect(previousPathBefore('/afinar')).toBe('/profile')
  })
  it('the same page twice counts once (PageTransition mounts a page twice)', () => {
    visit('/menu', '/afinar', '/afinar')
    expect(previousPathBefore('/afinar')).toBe('/menu')
  })
  it('is none on a fresh load (a link, a reload, a new tab)', () => {
    expect(previousPathBefore('/afinar')).toBeNull()
    visit('/recipes/r1')
    expect(previousPathBefore('/recipes/r1')).toBeNull()
  })
})

describe('«‹» from a page', () => {
  it('goes back in history to the page it came from, named by its section', () => {
    visit('/menu', '/profile/semana-tipo')
    // Semana tipo opened from the menu used to say «Perfil» and open Perfil.
    expect(backFor('/profile/semana-tipo', PROFILE)).toEqual({ href: '/menu', label: 'Menú', viaHistory: true })
  })
  it('names the parent with its own words when it came from the parent', () => {
    visit('/profile/ajustes', '/profile/avisos')
    expect(backFor('/profile/avisos', { href: '/profile/ajustes', label: 'Ajustes' })).toEqual({
      href: '/profile/ajustes',
      label: 'Ajustes',
      viaHistory: true,
    })
  })
  it('«Tus tiendas» opened from Perfil goes back to Perfil, not to the orders', () => {
    visit('/profile', '/compra/tiendas')
    expect(backFor('/compra/tiendas', { href: '/compra', label: 'Volver a la compra' })).toEqual({
      href: '/profile',
      label: 'Perfil',
      viaHistory: true,
    })
  })
  it('«Nueva receta» opened from the menu goes back to the menu', () => {
    visit('/menu', '/recipes/new')
    expect(backFor('/recipes/new', { href: '/recipes', label: 'Volver al catálogo' })).toMatchObject({ href: '/menu', viaHistory: true })
  })
  it('entered directly, opens the parent (with its query)', () => {
    expect(backFor('/profile/semana-tipo', PROFILE)).toEqual({ ...PROFILE, viaHistory: false })
    visit('/menu/imprimir')
    expect(backFor('/menu/imprimir', { href: '/menu?week=2026-12-14', label: 'Volver' })).toEqual({
      href: '/menu?week=2026-12-14',
      label: 'Volver',
      viaHistory: false,
    })
  })
  it('a sign-in on the way is not a page to go back to', () => {
    visit('/login', '/profile/semana-tipo')
    expect(backFor('/profile/semana-tipo', PROFILE)).toEqual({ ...PROFILE, viaHistory: false })
  })
})

describe('the stack follows the browser', () => {
  it('back takes the page off: menu → recipe → cook mode → back → recipe goes back to the menu', () => {
    visit('/menu', '/recipes/r1', '/recipes/r1/cook')
    notePop('/recipes/r1')
    // Before the shell remembers it (the recipe's first render)…
    expect(previousPathBefore('/recipes/r1')).toBe('/menu')
    rememberPath('/recipes/r1')
    // …and after.
    expect(previousPathBefore('/recipes/r1')).toBe('/menu')
    expect(backFor('/recipes/r1', { href: '/recipes', label: 'Recetas' })).toMatchObject({ href: '/menu', viaHistory: true })
  })
  it('a back several steps at once, and forward again', () => {
    visit('/menu', '/profile', '/profile/casa', '/profile/casa/alergias')
    notePop('/profile')
    rememberPath('/profile')
    expect(previousPathBefore('/profile')).toBe('/menu')
    notePop('/profile/casa') // forward
    rememberPath('/profile/casa')
    expect(previousPathBefore('/profile/casa')).toBe('/profile')
  })
  it('a #link on the same page (popstate without a page change) doesn’t turn the next push into a back', () => {
    visit('/menu', '/cocinar')
    notePop('/cocinar')
    rememberPath('/menu') // a real push to the menu (the tab bar)
    expect(previousPathBefore('/menu')).toBe('/cocinar')
  })
  it('an announced replace takes the page’s place: a new recipe’s editor goes back past the empty form', () => {
    visit('/menu', '/recipes/new')
    noteReplace('/recipes/r9/edit?foto=fallo')
    expect(previousPathBefore('/recipes/r9/edit')).toBe('/menu')
    rememberPath('/recipes/r9/edit')
    expect(previousPathBefore('/recipes/r9/edit')).toBe('/menu')
  })
  it('a replace announced for another page doesn’t swap the next one', () => {
    visit('/menu', '/recipes')
    noteReplace('/somewhere')
    rememberPath('/recipes/r1')
    expect(previousPathBefore('/recipes/r1')).toBe('/recipes')
  })
})

describe('a page that ends by going somewhere', () => {
  it('cook mode opened from the recipe: «Salir» goes back to it (no loop recipe ⇄ cook mode)', () => {
    visit('/menu', '/recipes/r1', '/recipes/r1/cook')
    expect(leaveDecision('/recipes/r1/cook', '/recipes/r1')).toBe('back')
  })
  it('cook mode opened by Mimo from the menu: «Salir» opens the recipe in its place, whose «‹» is the menu', () => {
    visit('/menu', '/recipes/r1/cook')
    expect(leaveDecision('/recipes/r1/cook', '/recipes/r1')).toBe('replace')
    noteReplace('/recipes/r1')
    rememberPath('/recipes/r1')
    expect(backFor('/recipes/r1', { href: '/recipes', label: 'Recetas' })).toMatchObject({ href: '/menu', viaHistory: true })
  })
  it('«Guardar» in the editor goes back to the recipe it was opened from', () => {
    visit('/menu', '/recipes/r1', '/recipes/r1/edit')
    expect(leaveDecision('/recipes/r1/edit', '/recipes/r1')).toBe('back')
  })
  it('«Listo» on /repertorio goes back to the menu it came from, keeping its week', () => {
    visit('/menu', '/repertorio')
    expect(leaveDecision('/repertorio', '/menu')).toBe('back')
    resetNavHistory()
    visit('/repertorio')
    expect(leaveDecision('/repertorio', '/menu')).toBe('replace')
  })
  it('allergies saved from a person’s page go back to it (its query aside)', () => {
    visit('/profile/quien/me', '/profile/casa/alergias')
    expect(leaveDecision('/profile/casa/alergias', '/profile/quien/me')).toBe('back')
    expect(leaveDecision('/profile/casa/alergias', '/menu?x=1')).toBe('replace')
  })
})

describe('names and paths', () => {
  it('names a page by its section', () => {
    expect(labelFor('/menu')).toBe('Menú')
    expect(labelFor('/menu/history')).toBe('Menú')
    expect(labelFor('/profile/ficha')).toBe('Perfil')
    expect(labelFor('/recipes')).toBe('Recetas')
    expect(labelFor('/recipes/recetarios')).toBe('Recetas')
    expect(labelFor('/recipes/r1')).toBe('Receta')
    expect(labelFor('/cookbooks/c1')).toBe('Recetario')
    expect(labelFor('/shopping')).toBe('Compra')
    expect(labelFor('/compra/tiendas')).toBe('Compra')
    expect(labelFor('/cocinar')).toBe('Cocinar')
    expect(labelFor('/admin')).toBe('Volver')
  })
  it('drops the query and the hash', () => {
    expect(pathOf('/menu?week=2026-12-14&day=2')).toBe('/menu')
    expect(pathOf('/profile/memoria#rutina')).toBe('/profile/memoria')
    expect(pathOf('/recipes')).toBe('/recipes')
  })
})
