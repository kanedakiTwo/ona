/**
 * Mimo's fixed texts on Telegram (PRO-313). The first two are Miguel's,
 * approved word for word; the rest are short system notices.
 */
export const TELEGRAM_COPY = {
  /** Right after `/start <code>` links the chat. */
  linked:
    'Hola, soy Mimo, de Mimoia. Soy una inteligencia artificial y te ayudo con el menú de la semana, la lista de la compra y lo que tengas en la despensa.\n' +
    'Ya estamos conectados con tu cuenta. Pídeme lo que quieras, por ejemplo: «hazme el menú de la semana» o «¿qué ceno hoy con lo que tengo?».\n' +
    'Los avisos (menú de hoy, compra, descongelar) te llegan por aquí si los tienes activados en tu perfil.',
  /** Anyone writing from a chat that isn't linked to an account (or with a bad or expired code). */
  notLinked:
    'Hola, soy Mimo, de Mimoia, una inteligencia artificial. Para hablar conmigo aquí, conecta Telegram desde tu perfil en mimoia.com.',
  /** Voice notes, photos, stickers…: piece 1 reads text only. */
  unsupported: 'Por aquí, de momento, solo leo mensajes de texto. ¿Me lo escribes?',
  /** After `linked`, only when the avisos keep going by WhatsApp (WhatsApp is the default when both are there). */
  avisosStayOnWhatsApp: 'Tus avisos siguen llegando por WhatsApp. Si los prefieres aquí, escribe ALTA o cámbialo en tu perfil.',
  /** BAJA (and the same words as on WhatsApp). */
  avisosOff: 'Hecho: no te enviaré más avisos por aquí. Si cambias de idea, escribe ALTA o actívalos en tu perfil.',
  /** ALTA (and the same words as on WhatsApp). */
  avisosOn: 'Hecho: te enviaré los avisos por aquí, los que tengas activados en tu perfil. Para dejar de recibirlos, escribe BAJA.',
}
