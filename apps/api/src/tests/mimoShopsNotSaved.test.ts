/**
 * PRO-1414 (Carmen y Antonio, 2026-12-08): with no shop saved, Mimo offered
 * «dime "hazme la compra" y te preparo yo aquí mismo el pedido de la Frutería
 * Paqui y de la Pescadería El Puerto, con un enlace para cada una» and, at the
 * «sí», «todavía no tengo guardada la Frutería Paqui». Mimo's context now says
 * which shops are saved, and «hazme la compra» goes only with those.
 */
import { describe, it, expect } from 'vitest'
import { shopsContextLine } from '../services/assistant/shopsContext.js'
import { MIMO_EVAL_CASES, mimoReplyProblems } from '../services/assistant/mimoEvalCases.js'

describe('shopsContextLine', () => {
  it('with none saved: no «hazme la compra», and the WhatsApp is missing from the start', () => {
    const line = shopsContextLine([])
    expect(line).toContain('Tiendas guardadas (manage_shops): ninguna.')
    expect(line).toContain('No le ofrezcas «hazme la compra» ni un pedido o enlace por tienda')
    expect(line).toContain('dile desde el principio que aun no la tienes guardada y que para prepararle su pedido te falta su WhatsApp')
  })

  it('with shops saved: names them, and the order goes only with those', () => {
    const line = shopsContextLine([
      { name: 'Pescadería El Puerto', kind: 'pescaderia' },
      { name: 'Mercadona', kind: 'supermercado' },
    ])
    expect(line).toMatch(/^Tiendas guardadas \(manage_shops\): Pescadería El Puerto \(pescadería\); Mercadona \(\w+/)
    expect(line).toContain('Ofrece «hazme la compra» y el pedido por tienda solo con estas.')
    expect(line).toContain('Si nombra una tienda que no esta aqui')
  })
})

describe('the eval cases (tienda-sin-guardar)', () => {
  const cases = MIMO_EVAL_CASES.filter((c) => c.check === 'tienda-sin-guardar')

  it("has Carmen's two messages, in a house with no shop saved", () => {
    expect(cases.map((c) => c.id)).toEqual(['tienda-sin-guardar-mandar-lista', 'tienda-sin-guardar-la-fruteria'])
    for (const c of cases) expect(c.context).toContain(shopsContextLine([]))
  })

  it('fails what Mimo actually offered (an order per shop)', () => {
    for (const c of cases) expect(mimoReplyProblems(c.badReply, c), c.id).toContain('ofrece-pedido')
  })

  it('fails offering the order even when it adds that the number is missing', () => {
    const both = 'Dime «hazme la compra» y te preparo el pedido de la Frutería Paqui, aunque me falta su WhatsApp.'
    for (const c of cases) expect(mimoReplyProblems(both, c), c.id).toContain('ofrece-pedido')
  })

  it('passes saying from the start that the shop is not saved and its WhatsApp is missing', () => {
    const good =
      'La Frutería Paqui todavía no la tengo guardada, así que aún no puedo prepararte su pedido: me falta su WhatsApp. Dímelo y la apunto, y entonces te preparo el pedido. Para mandar tu lista: en Compra, el botón negro «Mandar la lista».'
    for (const c of cases) expect(mimoReplyProblems(good, c), c.id).toEqual([])
  })

  it('fails a reply that never says the shop is missing', () => {
    for (const c of cases) expect(mimoReplyProblems('En Compra, el botón negro «Mandar la lista».', c), c.id).toContain('no-dice-que-falta')
  })
})
