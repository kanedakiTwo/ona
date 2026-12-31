# La mesa de la Yaya — diseño

Fecha: 2026-12-10 · Decisión: D-1045 (ona-hq) · Mockups: https://claude.ai/artifact/Fm3QYRgXA7he7R6YrYSDJZ

## Qué es

Una página para el iPad, en horizontal, desde la que «la Yaya» (la cocinera de la casa, D-1044)
da el último visto bueno humano a las recetas del catálogo: las prueba una a una («Sí, vale»
publica, «No» la descarta con su motivo), las arregla hablando y añade las suyas (foto, dictado o
enlace). Si le funciona a ella, será la base de la creación de recetas para los usuarios.

Lo que nunca le llega: los alérgenos dudosos y las reglas del catador. Siguen siendo de Miguel
(la dieta segura va primero). Las recetas retenidas por la auditoría tampoco: siguen en
«Recetas pendientes» de /admin.

## Fases

| Fase | Qué | Pantallas del mockup |
|------|-----|----------------------|
| **0** | El papel de revisora y «Probar» | Probar, ¿Por qué no? |
| 1 | «Arreglar hablando» (voz → cambios uno a uno) | Arreglar |
| 2 | «Tu cocina»: dudas de Cocina y la pregunta de la semana | Tu cocina, Dictar |
| 3 | Añadir recetas suyas: foto, dictado y enlace | Tu cocina, Enlace |
| 4 | El inicio de dos tarjetas y el cambio de D-099 | Inicio |

Cada fase sale sola a producción. Este documento detalla la 0; las demás se diseñan al llegar.

## Fase 0

### El papel de revisora

- Nuevo papel `reviewer` («revisora») junto a `user` y `admin` (`ROLES` en `@ona/shared`; la
  restricción `users_role_check` de la base lo admite).
- Sale de una variable nueva, `REVIEWER_EMAILS`, igual que `admin` sale de `ADMIN_EMAILS`: se
  recalcula en cada inicio de sesión. Si un correo está en las dos, gana `admin`.
- Una revisora no tiene ningún poder de admin. Puede: ver la cola de la mesa, abrir un borrador
  del catálogo por su id (como hoy un admin), publicarlo, descartarlo y cambiar sus etiquetas de
  clasificación. Un admin puede todo eso también (Miguel prueba la mesa con su cuenta).
- Su cuenta es una cuenta normal de Mimoia: la crea ella, o Miguel con ella, y Miguel pone su
  correo en `REVIEWER_EMAILS` desde la oficina.

### La cola

`GET /mesa/recetas` devuelve los borradores del catálogo que esperan su sí, los más antiguos
primero, de 10 en 10, y cuántos quedan en total. Entra un borrador si:

- es del catálogo (`authorId` nulo) y está en `draft`;
- nadie le ha dado veredicto (`reviewOk` sin poner);
- no tiene duda de alérgenos (`allergenDoubt`) ni avisos de la auditoría (`auditIssues`).

Cada receta trae, además de su id y nombre, lo que usa la cocina para clasificarla: cuándo
(`mealFit`/`meals`), cada cuánto (`frequency`), temporada (`seasonFit`/`seasons`), dificultad,
plato (`course`), tiempo de trabajo y total, si se congela y días en la nevera, etiquetas,
alérgenos, kcal por ración, su crédito y su tanda.

La opinión del catador hoy no está en la base (vive en los ficheros de Cocina). En la fase 0 la
tarjeta la enseña si el borrador la trae (`catalogSource.catador`, campo opcional nuevo); que la
importación la rellene es una tarea de Cocina aparte.

### Acciones

| Ruta | Qué hace |
|------|----------|
| `POST /mesa/recetas/:id/si` | Lo mismo que «Publicar» en /admin (`publishCatalogDraft`): su OK y la receta sale; sin foto, sale cuando la tenga. |
| `POST /mesa/recetas/:id/no` `{ motivo, nota? }` | Lo mismo que «Descartar», y guarda su motivo en `catalogSource.rejection` para que Cocina y el catador aprendan. Motivos: muy complicada, no es casera, mal escrita, le falta algo, no gustaría, repetida. |
| `POST /mesa/recetas/:id/deshacer` | Deshace un «No» (como «Recuperar»). Un «Sí» no se deshace aquí: la receta ya está a la vista; si hace falta, Miguel la retira desde /admin. |
| `PATCH /mesa/recetas/:id/etiquetas` | Cambia solo la clasificación de un borrador: `mealFit`, `frequency`, `seasonFit`, `difficulty`, `freezable`. |

Todas quedan en el registro de administración (`admin_audit_log`) con su usuario, en la misma
transacción, como las de /admin.

### La página `/mesa`

- Solo para revisora y admin; cualquier otro va a `/menu`.
- iPad en horizontal (1180×820). A la izquierda, **la ficha real de la receta** (`/recipes/:id`)
  en un marco del ancho de un móvil: lo que verá la gente, sin copiar la página. A la derecha,
  «Lo que usa la cocina · no lo ve la gente»: las etiquetas en botones que se tocan para cambiar,
  y abajo, sin tocar, los alérgenos («los revisa Miguel»), las kcal, la tanda y el catador.
- Abajo, dos botones grandes: **No** (abre «¿Por qué no?» con los seis motivos y una nota
  opcional; después, «Deshacer» o «Siguiente») y **Sí, vale**.
- Arriba: «Receta n de N», «Por hoy, basta» (vuelve al menú) y, al acabar las 10, «Por hoy has
  terminado» con otras 10 si quiere.
- Sin barra de navegación inferior (como el modo cocina).

### Fuera de la fase 0

Deslizar la tarjeta (con la ficha dentro de un marco, el gesto choca con su scroll; van los
botones), «Arreglar», las etiquetas libres y «tiempo tuyo: menos / más» (llegan con «Arreglar»),
el aviso a Cocina de cada «No» (lo leen del registro).

## Pruebas

- Unidad: la regla de la cola (qué borradores entran), el papel según los correos, la validación
  de las rutas y que una revisora no entra en /admin.
- e2e (Playwright, 1180×820): con borradores sembrados, la mesa enseña la ficha y las etiquetas;
  «No» con motivo la saca de la cola y deja el motivo; «Sí, vale» la publica.

## Crecimiento

Protege el paso «primer menú»: recetas que una cocinera de verdad ha dado por buenas. Se ve en el
registro de administración (`catalog_draft.publish` / `discard` por la revisora). No añade ningún
paso a los hogares.
