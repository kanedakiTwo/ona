/**
 * `/recipes` keeps its search and filters in the address (PRO-1504,
 * apps/web/src/lib/catalogQuery.ts): read back from `location.search`,
 * written without touching other parameters.
 */
import { describe, expect, it } from 'vitest'
import {
  catalogSearchWith,
  catalogStateFromSearch,
  EMPTY_CATALOG_STATE,
} from '../../../web/src/lib/catalogQuery'

describe('catalogSearchWith', () => {
  it('writes the search and the filters that are on', () => {
    expect(catalogSearchWith('', { ...EMPTY_CATALOG_STATE, search: 'pollo', meal: 'lunch', maxTime: 30 })).toBe(
      '?q=pollo&comida=lunch&tiempo=30',
    )
  })
  it('repeats intents and tags', () => {
    const out = catalogSearchWith('', { ...EMPTY_CATALOG_STATE, intents: ['quickDinner', 'glutenFree'], tags: ['finde', 'niños'] })
    expect(catalogStateFromSearch(out)).toMatchObject({ intents: ['quickDinner', 'glutenFree'], tags: ['finde', 'niños'] })
  })
  it('is empty when nothing is filtered', () => {
    expect(catalogSearchWith('?q=pollo&comida=lunch', EMPTY_CATALOG_STATE)).toBe('')
  })
  it('keeps parameters that are not the catalogue’s', () => {
    expect(catalogSearchWith('?utm_source=x&q=old', { ...EMPTY_CATALOG_STATE, search: 'pollo' })).toBe(
      '?utm_source=x&q=pollo',
    )
  })
})

describe('catalogStateFromSearch', () => {
  it('round-trips a full state', () => {
    const state = {
      search: 'pollo al horno',
      meal: 'dinner' as const,
      season: 'winter' as const,
      maxTime: 45,
      intents: ['nibbles' as const],
      tags: ['rápida'],
      produce: 'calabaza',
    }
    expect(catalogStateFromSearch(catalogSearchWith('', state))).toEqual(state)
  })
  it('leaves out what is malformed', () => {
    expect(catalogStateFromSearch('?comida=brunch&temporada=x&tiempo=-5&para=foo&etiqueta=%20')).toEqual(
      EMPTY_CATALOG_STATE,
    )
    expect(catalogStateFromSearch('?tiempo=abc').maxTime).toBe('')
  })
  it('is empty with no query', () => {
    expect(catalogStateFromSearch('')).toEqual(EMPTY_CATALOG_STATE)
  })
})
