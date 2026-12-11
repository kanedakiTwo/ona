import { SHOP_KIND_LABELS, type ShopKind } from '@ona/shared'

/**
 * Pure (PRO-1414): the household's saved shops, the only ones «hazme la
 * compra» prepares an order for. Without it Mimo offered Carmen «el pedido de
 * la Frutería Paqui y de la Pescadería El Puerto» from what it knew of the
 * house, and when she said yes, «todavía no tengo guardada la Frutería Paqui».
 */
export function shopsContextLine(shops: readonly { name: string; kind: ShopKind }[]): string {
  const missing = 'Si nombra una tienda que no esta aqui (aunque la conozcas por lo que sabes del hogar), dile desde el principio que aun no la tienes guardada y que para prepararle su pedido te falta su WhatsApp (o que la guarde en Perfil → La compra → «Tus tiendas»).'
  if (shops.length === 0) {
    return `Tiendas guardadas (manage_shops): ninguna. No le ofrezcas «hazme la compra» ni un pedido o enlace por tienda. ${missing}`
  }
  const list = shops.map((s) => `${s.name} (${SHOP_KIND_LABELS[s.kind]?.toLowerCase() ?? s.kind})`).join('; ')
  return `Tiendas guardadas (manage_shops): ${list}. Ofrece «hazme la compra» y el pedido por tienda solo con estas. ${missing}`
}
