/**
 * PRO-22: Aviso legal (LSSI art. 10) linked from the public footer, and the
 * privacy policy names the controller (RGPD art. 13): holder, NIF, address.
 */

import { test, expect } from '@playwright/test'

const OWNER = 'Miguel Martín Lacoma'
const NIF = '53390054Q'
const ADDRESS = 'Avenida de la Armada Española 13, 28660 Boadilla del Monte (Madrid)'

test('footer → /aviso-legal shows the holder; /privacidad names the controller', async ({ page }) => {
  await page.goto('/')
  const footer = page.getByTestId('site-footer')
  await footer.getByRole('link', { name: 'Aviso legal' }).click()
  await expect(page).toHaveURL(/\/aviso-legal$/, { timeout: 15_000 })
  await expect(page.getByRole('heading', { level: 1, name: 'Aviso legal' })).toBeVisible()
  const owner = page.getByTestId('legal-owner')
  await expect(owner).toContainText(OWNER)
  await expect(owner).toContainText(NIF)
  await expect(owner).toContainText(ADDRESS)
  await expect(owner).toContainText('hola@mimoia.com')
  await expect(page.getByText(/no es un producto sanitario/i)).toBeVisible()
  await expect(page.getByRole('link', { name: 'términos y condiciones' })).toHaveAttribute('href', '/terminos')
  await expect(page.getByRole('link', { name: 'política de privacidad' })).toHaveAttribute('href', '/privacidad')

  await page.goto('/privacidad')
  const controller = page.getByTestId('privacy-controller')
  await expect(controller).toContainText(OWNER)
  await expect(controller).toContainText(NIF)
  await expect(controller).toContainText(ADDRESS)
  await expect(controller).not.toContainText('el equipo de Mimoia')

  // Cookieless visit statistics are disclosed; without NEXT_PUBLIC_CF_BEACON_TOKEN
  // (as in CI) no beacon is loaded at all.
  await expect(page.getByTestId('privacy-web-analytics')).toContainText('Cloudflare Web Analytics')
  await expect(page.getByTestId('privacy-web-analytics')).toContainText('sin cookies')
  // PRO-148: the web chat with Mimo is kept 90 days.
  await expect(page.getByTestId('privacy-web-chat')).toContainText('90 días')
  // PRO-151: Legal's text for the free sign-up note and the products ticked in the list.
  await expect(page.getByTestId('privacy-signup-shopping')).toContainText('Lo que nos cuentas al darte de alta y lo que compras')
  await expect(page.getByTestId('privacy-signup-shopping')).toContainText('Anthropic')
  // D-154: sends to the supermarket cart, naming no chain (the repo is public).
  await expect(page.getByTestId('privacy-basket-extension')).toContainText('no ve ni guarda tu contraseña')
  await expect(page.getByTestId('privacy-basket-extension')).toContainText('qué versión del aviso aceptaste')
  await expect(page.locator('script[src*="cloudflareinsights"]')).toHaveCount(0)
})

// PRO-179: without NEXT_PUBLIC_SUPPORT_EMAIL (as in CI) the contact is hola@mimoia.com, never «quien te invitó».
test('/privacidad: the contact falls back to hola@mimoia.com', async ({ page }) => {
  await page.goto('/privacidad')
  const main = page.getByTestId('reading-column')
  await expect(main.locator('a[href="mailto:hola@mimoia.com"]').first()).toBeVisible()
  await expect(main).not.toContainText('te invitó a la beta')
})

// PRO-132: Legal's exact precisions on email (Resend, third-party advertising, the newsletter box).
test('/privacidad: Resend is a US company, no third-party advertising, the new newsletter box', async ({ page }) => {
  await page.goto('/privacidad')
  const main = page.getByTestId('reading-column')
  await expect(main).toContainText('Resend (empresa de EE. UU.)')
  await expect(main).toContainText('pero Resend puede tratar los datos en Estados Unidos.')
  await expect(main).toContainText('No vendemos tus datos ni los usamos para publicidad de terceros.')
  await expect(main).toContainText('No se comparten con nadie más ni se usan para publicidad de terceros.')
  await expect(main).toContainText('(art. 6.1.a RGPD y art. 21 de la LSSI)')
  await expect(main).toContainText('«Quiero recibir cada viernes por email una receta de la semana y novedades de Mimoia»')
  await expect(main).not.toContainText('envía desde la Unión Europea')
})

// PRO-278 (Legal, 2026-10-20): AiKit forwards the recipe text to OpenAI (US), in Legal's exact words.
// PRO-1122: AiKit no longer transcribes (no processor contract), so it never gets the audio.
test('/privacidad: AiKit only makes the recipe images, with OpenAI models', async ({ page }) => {
  await page.goto('/privacidad')
  await expect(page.getByTestId('privacy-processor-aikit')).toHaveText(
    'AiKit: generación de imágenes de recetas (solo recibe el nombre y los ingredientes de la receta). Para hacerlas usa modelos de OpenAI (EE. UU.), que reciben ese mismo texto.',
  )
  const main = page.getByTestId('reading-column')
  await expect(main).not.toContainText('cuando lo pides')
  await expect(main).not.toContainText('Gemini')
<<<<<<< 4127437493ca7ffbe0f0aa5a6dc70537ee94ab2e
  await expect(main).toContainText('Última actualización: 24 de noviembre de 2026')
=======
  await expect(main).toContainText('Última actualización: 15 de diciembre de 2026')
>>>>>>> bba27dd3c4dcccd5f97cc3970d02c13afc256a6b
  // D-189: the daily reviewer also reads Mimo's chat in the app.
  await expect(main).toContainText('conversaciones con Mimo, en la web y por WhatsApp, para detectar errores del asistente')
})

// PRO-1122 (Miguel, 2026-11-05, word for word): Groq, then OpenAI, transcribe (E-136: also «Lo que ya cocináis»); Oracle keeps the encrypted
// nightly copy (D-138) for 14 days. Groq's last sentence is from 2026-10-25 (console.groq.com/docs/your-data).
test('/privacidad: Groq and OpenAI transcribe the voice, Oracle keeps the copies 14 days', async ({ page }) => {
  await page.goto('/privacidad')
  await expect(page.getByTestId('privacy-processor-groq')).toHaveText(
    'Groq (empresa de EE. UU.): pasa a texto lo que le dices a Mimo con la voz, las notas de voz de WhatsApp y lo que nos cuentas en voz alta sobre lo que cocináis en casa. Solo recibe el audio. No entrena con esos datos ni los guarda, salvo registros de hasta 30 días para la fiabilidad del servicio y la prevención de abusos.',
  )
  await expect(page.getByTestId('privacy-processor-openai')).toHaveText(
    'OpenAI: si Groq no está disponible, pasa a texto lo que le dices a Mimo con la voz, las notas de voz de WhatsApp y lo que nos cuentas en voz alta sobre lo que cocináis en casa; y, si AiKit no está disponible, genera las imágenes de recetas (solo recibe el nombre y los ingredientes de la receta).',
  )
  await expect(page.getByTestId('privacy-processor-oracle')).toHaveText(
    'Oracle Cloud: guarda cada noche una copia de seguridad de la base de datos, cifrada con una clave que solo tiene Mimoia, en su centro de datos de Madrid (Unión Europea). Oracle no puede leerla.',
  )
  await expect(page.getByTestId('privacy-backups-retention')).toHaveText(
    'Las copias de seguridad, cifradas, se guardan 14 días y después se borran solas. Si borras la cuenta o retiras el permiso de los datos de salud, desaparecen de la base al momento y de las copias en 14 días como mucho. Las copias solo se usan para recuperar el servicio si algo falla, y si un día hay que usar una, antes se vuelve a borrar lo que habías borrado.',
  )
  await expect(page.getByTestId('reading-column')).not.toContainText('se borran todas las copias')
})

// Halal (2026-10-25): a religion-based diet is special-category data, under the same consent.
test('/privacidad: a diet for religious reasons goes with the health data', async ({ page }) => {
  await page.goto('/privacidad')
  await expect(page.getByTestId('reading-column')).toContainText(
    'Las alergias y los datos físicos son datos de salud, y una dieta por motivos religiosos (como halal) revela tus creencias: solo los tratamos porque tú nos los das, con tu consentimiento explícito',
  )
  // «4. Base legal», in Legal's words (E-19).
  await expect(page.getByTestId('privacy-religious-diet-basis')).toHaveText(
    /que nos das aparte \(al marcar una alergia en el alta, en tu perfil o con el botón del chat; el de los datos físicos, en tu perfil\), y que puedes retirar cuando quieras en tu perfil o pidiéndoselo a Mimo\. Si lo retiras, los borramos\.$/,
  )
  // Legal (2026-12-11): the household's diet needs no permission.
  await expect(page.getByTestId('privacy-household-diet')).toHaveText('La dieta de tu casa (vegetariana, vegana o sin alcohol): la usamos para hacer tus menús, como el resto de tus preferencias.')
})

// PRO-1305 (Legal E-103 §2.6, D-1025): the allergies told to Mimo in the chat, as Legal asked (same meaning, own words).
test('/privacidad: one permission and Mimo notes down the allergies said in the chat; 30 days without it', async ({ page }) => {
  await page.goto('/privacidad')
  const chat = page.getByTestId('privacy-chat-allergies')
  await expect(chat).toContainText('Lo das una vez: al marcar la primera alergia en el alta o en tu perfil, o cuando Mimo te lo pide en el chat (en la web o por WhatsApp).')
  await expect(chat).toContainText('Para tu edad, sexo, peso, altura y nivel de actividad te pedimos un permiso aparte, en tu perfil, solo si quieres que calculemos tus calorías.')
  await expect(chat).toContainText('Mimo anota en la ficha de tu casa las alergias, intolerancias y cosas que no podéis comer que le cuentes, y te avisa cada vez.')
  await expect(chat).toContainText('la tenemos en cuenta en tus menús durante un máximo de 30 días')
  await expect(chat).toContainText('nos confirmas que eres su madre, padre o tutor (si tiene menos de 14 años) o que esa persona está de acuerdo.')
})

// PRO-1305 (Legal E-103 §2.5): the sentence at the end of «6. Aviso sobre salud».
test('/terminos: Mimo notes down the allergies with the permission; check the labels', async ({ page }) => {
  await page.goto('/terminos')
  const terms = page.getByTestId('terms-chat-allergies')
  await expect(terms).toContainText('Mimo lo anota en la ficha de tu casa y te lo dice.')
  await expect(terms).toContainText('Revisa siempre las etiquetas')
})

// D-1035 / LEG-509 (Legal, 2026-11-26): the nutritionist's diet sent to Mimo, in Legal's words.
test('/privacidad and /terminos: the nutritionist diet sent to Mimo is read once and not stored', async ({ page }) => {
  await page.goto('/privacidad')
  const diet = page.getByTestId('privacy-nutritionist-diet')
  await expect(diet).toContainText('la lee una sola vez')
  await expect(diet).toContainText('No guardamos el documento, ni el motivo de la dieta')
  await expect(page.getByText('la lectura de la dieta de tu nutricionista si se la mandas a Mimo')).toBeVisible()
  await page.goto('/terminos')
  const terms = page.getByTestId('terms-nutritionist-diet')
  await expect(terms).toContainText('Mimo no revisa, cambia ni valora esa dieta')
  await expect(terms).toContainText('Comprueba lo que Mimo ha apuntado.')
})

// PRO-120 (Legal, 2026-10-20): the app's own usage events, screens included, in Legal's exact words.
test('/privacidad: the app counts functions and screens, never what you write', async ({ page }) => {
  await page.goto('/privacidad')
  await expect(page.getByTestId('privacy-app-usage')).toHaveText(
    'Dentro de la app apuntamos qué funciones y pantallas usas (por ejemplo, que has generado un menú o abierto la lista de la compra), nunca lo que escribes. Lo usamos solo en recuentos, para saber qué mejorar, y se borra a los 180 días.',
  )
  await expect(page.getByTestId('reading-column')).not.toContainText('qué funciones se usan')
})

// PRO-171 (LEG-17): the waitlist's retention date, in Legal's exact words.
// PRO-1254: without «el 16 de noviembre» as the opening day (it opens on the 23, D-184).
test('/privacidad: the waitlist is kept until 16 May 2027', async ({ page }) => {
  await page.goto('/privacidad')
  await expect(page.getByTestId('privacy-waitlist-retention')).toContainText(
    'Cuánto tiempo: hasta el 16 de mayo de 2027 o hasta que te des de baja, lo que ocurra antes. Si pediste el menú de los viernes, guardamos tu email para ese correo mientras no te des de baja. Si te invitamos y creas una cuenta, desde ese momento se aplica el resto de esta política.',
  )
  await expect(page.getByTestId('reading-column')).not.toContainText('después de que abramos al público')
  await expect(page.getByTestId('reading-column')).not.toContainText('16 de noviembre')
})

// PRO-70: the intended purpose (D-038, constitution §6), word for word, in its own section.
const INTENDED_PURPOSE =
  'Mimoia es un planificador de menús, recetas y lista de la compra para hogares, según sus gustos, preferencias y restricciones declaradas. Ofrece información general de alimentación. No está destinado a diagnosticar, prevenir, predecir, tratar ni controlar ninguna enfermedad, ni sustituye a un profesional sanitario.'

test('/terminos says what Mimoia is for, in the exact §6 words', async ({ page }) => {
  await page.goto('/terminos')
  await expect(page.getByRole('heading', { level: 2, name: /Para qué sirve Mimoia/ })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('terms-intended-purpose')).toHaveText(INTENDED_PURPOSE)
})

// PRO-249 (D-071): without NEXT_PUBLIC_SUPPORT_PHONE (as in CI) no page shows a phone line.
test('/aviso-legal and /terminos show no phone without NEXT_PUBLIC_SUPPORT_PHONE', async ({ page }) => {
  for (const path of ['/aviso-legal', '/terminos']) {
    await page.goto(path)
    await expect(page.getByTestId('reading-column')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('support-phone')).toHaveCount(0)
    await expect(page.getByTestId('reading-column')).not.toContainText('Teléfono:')
  }
})

<<<<<<< 4127437493ca7ffbe0f0aa5a6dc70537ee94ab2e
// PRO-1124 (D-179): the postal code, a new datum for every household, in Legal's words (LEG-506, 2026-11-06).
test('/privacidad: the postal code, optional, in Legal’s words', async ({ page }) => {
  await page.goto('/privacidad')
  await expect(page.getByTestId('privacy-postal-code')).toHaveText(
    'Código postal (opcional): lo usamos para proponerte tiendas de la Red de tu zona y para saber, en recuento y sin identificar a nadie, en qué zonas faltan tiendas. Lo puedes cambiar o borrar en Perfil y se borra con tu cuenta. No lo recibe ninguna tienda hasta que le haces un pedido.',
=======
test('/privacidad: Telegram is its own controller, not one of our processors (LEG-35)', async ({ page }) => {
  await page.goto('/privacidad')
  await expect(page.getByTestId('privacy-telegram-data')).toHaveText(
    'Si conectas Telegram, también tu identificador de Telegram, tu nombre visible y tu usuario.',
  )
  const tg = page.getByTestId('privacy-telegram')
  await expect(tg).toContainText('no trata los datos por cuenta nuestra, sino como responsable de su propio servicio')
  await expect(tg).toContainText('no van cifrados de extremo a extremo')
  await expect(tg).toContainText('Por Telegram no guardamos datos de salud')
  await expect(page.getByTestId('privacy-telegram-unlink')).toContainText('Si desconectas Telegram, borramos el vínculo')
  const main = page.getByTestId('reading-column')
  await expect(main).toContainText('con Mimo en la web, por WhatsApp y por Telegram')
  await expect(main).toContainText('tu historial de WhatsApp y de Telegram')
})

// Legal's launch review (E-153, 2026-12-10, annex §A): the terms say who provides the service, the right of
// withdrawal, renewal and cancellation, liability and complaints; no «tal cual» and no «Podemos modificar… en cualquier momento».
test('/terminos: provider, withdrawal, renewal, liability, changes and complaints (Legal E-153)', async ({ page }) => {
  await page.goto('/terminos')
  const main = page.getByTestId('reading-column')
  await expect(main).toContainText('Última actualización: 15 de diciembre de 2026')
  const provider = page.getByTestId('terms-provider')
  await expect(provider).toContainText(`Mimoia es un servicio de ${OWNER}, trabajador autónomo, con NIF ${NIF} y domicilio en ${ADDRESS}.`)
  await expect(provider).toContainText('hola@mimoia.com')
  await expect(page.getByTestId('terms-acceptance')).toContainText('Si contratas un plan de pago, los aceptas expresamente al suscribirte.')
  const withdrawal = page.getByTestId('terms-withdrawal')
  await expect(withdrawal).toContainText('tienes 14 días naturales desde que lo contratas (el día que dejas la tarjeta) para desistir sin dar ninguna razón y sin coste')
  await expect(withdrawal).toContainText('te devolvemos todo en 14 días como mucho, por el mismo medio de pago, a través de Link.')
  const renewal = page.getByTestId('terms-renewal')
  await expect(renewal).toContainText('La suscripción no tiene permanencia: dura hasta que la canceles y se renueva sola cada mes o cada año')
  await expect(renewal).toContainText('Antes del primer cobro y antes de cada renovación anual te avisamos por email al menos 15 días antes')
  await expect(page.getByTestId('terms-liability')).toContainText('Nada de esto limita los derechos que te da la ley como consumidor.')
  await expect(page.getByTestId('terms-changes')).toContainText('Te avisamos por email al menos 30 días antes, con lo que cambia.')
  const complaints = page.getByTestId('terms-complaints')
  await expect(complaints).toContainText('te contestamos en 15 días como mucho')
  await expect(complaints).toContainText('Por ahora no estamos adheridos a ningún sistema de arbitraje de consumo.')
  await expect(main).not.toContainText('tal cual')
  await expect(main).not.toContainText('Podemos modificar estos términos en cualquier momento')
  await expect(main).not.toContainText('implica su aceptación')
})

// Legal's launch review (E-153 §A7): with Managed Payments, Link is its own controller, not one of our processors.
// E-136 (Legal, 2026-12-01): «Lo que ya cocináis» — the audio and the text are not kept, only the dishes.
test('/privacidad: Link is its own controller; what you tell us you cook at home (Legal E-153, E-136)', async ({ page }) => {
  await page.goto('/privacidad')
  const link = page.getByTestId('privacy-link')
  await expect(link).toContainText('Link, de Stripe, es quien te vende la suscripción y cobra el pago')
  await expect(link).toContainText('como responsable de su propio servicio, con su política de privacidad (link.com/privacy)')
  await expect(link).toContainText('nunca tu tarjeta')
  await expect(page.getByTestId('reading-column').locator('li', { hasText: 'Stripe (a través de Link)' })).toHaveCount(0)
  const repertoire = page.getByTestId('privacy-repertoire')
  await expect(repertoire).toContainText('Lo que nos cuentas que cocináis en casa.')
  await expect(repertoire).toContainText('El audio lo pasa a texto Groq (u OpenAI, si Groq no está disponible) y no lo guardamos.')
  await expect(repertoire).toContainText('si aparece alguno, no lo guardamos.')
  await expect(page.getByTestId('privacy-processor-anthropic')).toContainText('la lectura de los platos que nos cuentas que cocináis en casa')
  await expect(page.getByTestId('privacy-repertoire-retention')).toHaveText(
    'El audio y el texto de lo que nos cuentas que cocináis en casa no se guardan: solo los platos que sacamos de ahí y tus respuestas.',
>>>>>>> bba27dd3c4dcccd5f97cc3970d02c13afc256a6b
  )
})
