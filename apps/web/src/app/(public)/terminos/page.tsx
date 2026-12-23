import Link from "next/link"
import { LEGAL_OWNER } from "@ona/shared"
import { CONTACT_EMAIL } from "@/lib/contact"
import { SupportPhone } from "@/components/legal/SupportPhone"

/**
 * Intended purpose (D-038, Mimoia HQ constitution §6), word for word. Do not
 * reword it: it is what keeps Mimoia outside the medical-device rules.
 * Pinned by apps/api/src/tests/termsIntendedPurpose.test.ts and the e2e
 * legal-notice.spec.ts (PRO-70).
 */
const INTENDED_PURPOSE =
  "Mimoia es un planificador de menús, recetas y lista de la compra para hogares, según sus gustos, preferencias y restricciones declaradas. Ofrece información general de alimentación. No está destinado a diagnosticar, prevenir, predecir, tratar ni controlar ninguna enfermedad, ni sustituye a un profesional sanitario."

function Contact() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">
      {CONTACT_EMAIL}
    </a>
  )
}

/**
 * Texts of Legal's launch review (E-153, 2026-12-10, annex §A): who provides
 * the service, withdrawal, renewal and cancellation, liability, changes and
 * complaints. Pinned by apps/api/src/tests/termsLaunchReview.test.ts and the
 * e2e legal-notice.spec.ts.
 */
export default function TerminosPage() {
  return (
    <div className="public-container pb-16 pt-28 md:pb-24 md:pt-32">
      <div className="max-w-[720px]" data-testid="reading-column">
        <h1 className="mb-8 font-display text-4xl text-[#1A1612] md:text-5xl">Términos y condiciones</h1>

        <div className="prose-ona space-y-6 text-[#444444] leading-relaxed">
          <p className="text-sm text-[#777777]">Última actualización: 15 de diciembre de 2026</p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">1. Quién presta el servicio</h2>
          <p data-testid="terms-provider">
            Mimoia es un servicio de {LEGAL_OWNER.name}, trabajador autónomo, con NIF {LEGAL_OWNER.nif} y
            domicilio en {LEGAL_OWNER.address}. Puedes escribirnos a <Contact />. En estos términos,
            «nosotros» es su titular, y «tú», la persona titular de la cuenta del hogar.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">2. Aceptación de los términos</h2>
          <p data-testid="terms-acceptance">
            Al acceder y usar Mimoia, aceptas estos términos y condiciones en su totalidad. Si no
            estás de acuerdo con alguna parte, no deberías usar el servicio. Si contratas un plan de
            pago, los aceptas expresamente al suscribirte.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">3. Descripción del servicio</h2>
          <p>
            Mimoia es una plataforma de planificación de menús semanales que genera recomendaciones
            personalizadas basadas en tus preferencias alimentarias. El servicio incluye generación
            de menús, lista de la compra y acceso a recetas.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">4. Para qué sirve Mimoia</h2>
          <p data-testid="terms-intended-purpose">{INTENDED_PURPOSE}</p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">5. Registro y cuenta</h2>
          <p>
            Para usar Mimoia necesitas crear una cuenta con información veraz. Eres responsable de
            mantener la seguridad de tu contraseña y de toda la actividad que ocurra bajo tu cuenta.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">6. Uso aceptable</h2>
          <p>Te comprometes a:</p>
          <ul className="ml-6 list-disc space-y-2">
            <li>Usar el servicio solo para fines personales y no comerciales</li>
            <li>No intentar acceder a cuentas de otros usuarios</li>
            <li>No usar el servicio para actividades ilegales</li>
            <li>No intentar descompilar o realizar ingeniería inversa del software</li>
          </ul>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">7. Aviso sobre salud</h2>
          <p>
            Mimoia no es un servicio médico ni nutricional profesional. Las recomendaciones de menús
            son orientativas y no sustituyen el consejo de un médico, nutricionista o profesional
            de la salud. Si tienes condiciones médicas, alergias graves u otras necesidades
            dietéticas específicas, consulta a un profesional antes de seguir cualquier plan
            alimentario.
          </p>
          <p data-testid="terms-chat-allergies">
            Si le cuentas a Mimo una alergia, una intolerancia o algo que no podéis comer, y ya nos has
            dado permiso para guardar tus datos de salud, Mimo lo anota en la ficha de tu casa y te lo dice.
            Revisa siempre las etiquetas: Mimoia no puede garantizar que una receta o un producto estén libres
            de alérgenos o trazas.
          </p>
          <p data-testid="terms-nutritionist-diet">
            Si le mandas a Mimo la dieta que te ha dado tu nutricionista, Mimo apunta en tu ficha lo que puede
            tener en cuenta en tus menús y te dice lo que no. Mimo no revisa, cambia ni valora esa dieta, y no
            sustituye a tu nutricionista: cualquier duda sobre ella, coméntala con él o con ella. Comprueba lo que
            Mimo ha apuntado.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">8. Propiedad intelectual</h2>
          <p>
            Todo el contenido de Mimoia (textos, diseño, logotipos, software) es propiedad de Mimoia
            o de sus licenciantes y está protegido por las leyes de propiedad intelectual.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">9. Precio y pagos</h2>
          <p>
            Mimoia se ofrece por suscripción, por hogar, con dos planes de pago, Esencial y Plus, que
            pueden pagarse al mes o al año, y un plan Gratis, sin pago, que es el que tienes al acabar
            la prueba sin elegir plan o al terminar un plan cancelado. Los precios vigentes, con el IVA
            incluido, y lo que incluye cada plan están en la página de{" "}
            <Link href="/precios" className="underline">Precios</Link>.
            La suscripción se renueva sola al final de cada periodo hasta que la canceles.
          </p>
          <p>
            El cobro lo gestiona Stripe a través de Link, que actúa como vendedor registrado: cobra el
            importe, emite los recibos y en el extracto aparece «LINK.COM* MIMOIA». Nosotros no vemos
            ni guardamos los datos de tu tarjeta.
          </p>
          <p>
            Desde que te registras tienes 14 días de prueba con todo, sin tarjeta; si estás en la beta, esos 14 días
            empiezan el día de la salida, el 15 de diciembre de 2026. Si dejas tu plan pagado antes, guardas la tarjeta y
            el primer cobro se hace al acabar tu prueba (en la beta, el 29 de diciembre de 2026), y nunca antes de 15 días
            desde que dejaste la tarjeta. Si cancelas antes, no se cobra nada.
            Si cambiamos el precio, te avisaremos con al menos 30 días de antelación; el precio de
            fundador se mantiene mientras sigas suscrito, con las condiciones de tu plan.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">10. Derecho de desistimiento</h2>
          <p data-testid="terms-withdrawal">
            Si contratas un plan de pago, tienes 14 días naturales desde que lo contratas (el día que dejas
            la tarjeta) para desistir sin dar ninguna razón y sin coste. Como el primer cobro es siempre más
            tarde, desistir dentro de ese plazo es tan sencillo como cancelar en Perfil → Suscripción →
            «Gestionar mi suscripción», y no se te cobra nada. También puedes decírnoslo por email a{" "}
            <Contact />, con tu nombre y el plan; te contestamos confirmando que lo hemos recibido. Si por
            algo se te hubiera cobrado dentro de esos 14 días, te devolvemos todo en 14 días como mucho, por
            el mismo medio de pago, a través de Link.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">11. Cancelación</h2>
          <p data-testid="terms-renewal">
            La suscripción no tiene permanencia: dura hasta que la canceles y se renueva sola cada mes o cada
            año, según el periodo que elegiste. Si no la cancelas, se cobra la renovación con el precio de tu
            plan. Puedes cancelarla cuando quieras, en dos clics, desde Perfil → Suscripción → «Gestionar mi
            suscripción» (o desde tu cuenta de Link), sin llamar y sin dar motivos. Sigues con tu plan hasta el
            final del periodo ya pagado, no se vuelve a cobrar y después pasas al plan Gratis. Antes del primer
            cobro y antes de cada renovación anual te avisamos por email al menos 15 días antes, con la fecha,
            el importe y cómo cancelar.
          </p>
          <p>
            También puedes borrar tu cuenta en cualquier momento desde tu perfil. Al hacerlo pierdes
            el acceso a tu menú, tus listas de la compra y tu historial de recetas.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">12. Responsabilidad</h2>
          <p data-testid="terms-liability">
            Respondemos de que Mimoia funcione como dicen estos términos y de los daños que cause un fallo
            nuestro, como manda la ley. Mimo es una inteligencia artificial y puede equivocarse: revisa siempre
            los ingredientes y las etiquetas, sobre todo si en tu casa hay alergias. No respondemos de lo que no
            controlamos: lo que dice la etiqueta de un producto que compras, lo que vende una tienda o los cortes
            de servicios de otros (WhatsApp, Telegram, pagos). Nada de esto limita los derechos que te da la ley
            como consumidor.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">13. Cambios en los términos</h2>
          <p data-testid="terms-changes">
            Solo cambiamos estos términos por un motivo concreto: una ley, una función nueva o que quitamos, o el
            precio. Te avisamos por email al menos 30 días antes, con lo que cambia. Si no estás de acuerdo,
            puedes cancelar sin coste antes de que se aplique.
          </p>

          <h2 className="text-h3 mt-10 text-[#1A1A1A]">14. Contacto y reclamaciones</h2>
          <p data-testid="terms-complaints">
            Para cualquier consulta o queja sobre Mimoia, escríbenos a <Contact />: te contestamos en 15 días
            como mucho. Por ahora no estamos adheridos a ningún sistema de arbitraje de consumo. También puedes
            acudir a la oficina de consumo de tu comunidad o a los juzgados de tu domicilio. Se aplica la ley
            española.
          </p>
          <SupportPhone />
        </div>
      </div>
    </div>
  )
}
