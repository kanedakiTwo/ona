# La mesa de la Yaya

The iPad page from which «la Yaya», the cook of the house (D-1044), gives the last human yes to the catalogue's recipes (D-1045). Phase 0: the «revisora» role and «Probar». Phases 1–4 («Arreglar hablando», «Tu cocina» with Cocina's questions and the question of the week, adding her own recipes by photo, voice or link, the two-card home) come later; design and mockups in [docs/superpowers/specs/2026-12-10-mesa-yaya-design.md](../docs/superpowers/specs/2026-12-10-mesa-yaya-design.md).

## User Capabilities

- The revisora (or an admin) opens `/mesa`: full screen, no tab bar, no sidebar, no Mimo. Anyone else is sent to `/menu`; signed out, to `/login?next=/mesa`
- The mesa is the revisora's home: she lands on it after signing up (her email in `REVIEWER_EMAILS` makes her a revisora from that moment, with no household sign-up), after logging in, from `/`, and from the home-screen icon (it opens `/menu`, which sends her on while she has no household sign-up)
- She sees the catalogue drafts that wait for her yes, the oldest first, ten at a time: «Receta n de N · de 10 en 10». For her, «Por hoy, basta» closes on «Por hoy has terminado · Quedan N esperando» with «Seguir», and there is no «Inicio»; an admin's «Inicio» and «Por hoy, basta» go back to `/menu`
- On the left, «Así la verá la gente»: the recipe's real page (`/recipes/:id`) in a phone-sized frame — exactly what households will see, scrollable
- On the right, «Lo que usa la cocina · no lo ve la gente», changed by touch and saved at once:
  - ¿Cuándo? Desayuno / Comida / Cena / Merienda — each tap goes no → sí → «si acaso» → no; at least one stays
  - ¿Cada cuánto? Mucho / Normal / A veces / Solo el finde
  - Temporada: Primavera / Verano / Otoño / Invierno; at least one stays
  - Dificultad: Fácil / Media / Difícil
  - ¿Se congela? «Sí, se congela» / «No se congela»
- Read only, below: plate, time («16 min de trabajo · 3 h 8 min en total»), days in the fridge, tags (the free ones, as the recipe page shows them: never «lunch» or «winter»), allergens («Ninguno de los 14» or the list, «· los revisa Miguel»), kcal per serving, batch and credit; and «El catador dice: …» when the batch brought the catador's opinion
- «Sí, vale» publishes it (same as «Publicar» in «Recetas pendientes»): ««X» ya está a la vista de todos», or ««X» saldrá en cuanto tenga su foto» when its photo isn't made yet
- «No» opens «¿Por qué no?»: six reasons (Es muy complicada, No es casera, No me fío de cómo está escrita, Le falta algo, En casa no gustaría, Ya hay otra igual) and an optional note; «No la publiques» needs a reason. Then «No se publica» with «Deshacer» (back in her queue) or «Siguiente receta»
- After ten: «Por hoy has terminado» with «Otras 10»; with none left, «No queda ninguna»
- In `/admin` → Usuarios, her account shows «Revisora»; every action of hers lands in the audit log

## Constraints

- Role `reviewer` («revisora»), from `REVIEWER_EMAILS` (comma-separated, exact, lowercased), reconciled on every login like `ADMIN_EMAILS`; an email in both is admin. No admin powers: `/admin` and every `/admin/*` route stay 403
- Her queue: catalogue drafts (`authorId` null, `status = 'draft'`) with no verdict (`catalogSource.reviewOk` unset), no allergen doubt and no audit issue. Those three stay with Miguel in «Recetas pendientes»; allergens and the catador's rules are never hers (diet safety first)
- A revisora opens a catalogue draft by id (`GET /recipes/:id`), like an admin; she can't choose a side, a base, or copy one
- `GET /mesa/recetas` → `{ total, recetas }` (10). `POST /mesa/recetas/:id/si` → `publishCatalogDraft`. `POST /mesa/recetas/:id/no` `{ motivo, nota? }` → `reviewOk: false` + `catalogSource.rejection { reason, note, by: 'revisora', at }`. `POST /mesa/recetas/:id/deshacer` takes back only a no she gave. `PATCH /mesa/recetas/:id/etiquetas` `{ mealFit?, seasonFit?, frequency?, difficulty?, freezable? }` (strict; a fit map rewrites `meals` / `seasons`; «normal» is stored as null). A draft outside her queue is a 404 everywhere
- Every change is one transaction with its `admin_audit_log` row (`catalog_draft.publish` / `discard` / `restore` / `tags`, payload `by: 'mesa'`)
- `catalogSource.catador { verdict, why? }` is optional; nothing fills it yet (Cocina's batch import will)

## Known limitations

- No swipe: the card holds a scrolling page, so the answer is the two buttons
- A «Sí» can't be undone from the mesa (the recipe is already out); Miguel withdraws it from `/admin`
- No «Arreglar», no free tags, no «tiempo tuyo: menos / más» yet (phase 1)

## Related specs

- [Catalogue import](./catalog-import.md) — drafts, the review rule, «Recetas pendientes»
- [Roles & Authorization](./roles.md) — `user` / `admin` / `reviewer`
- [Admin Audit Log](./admin-audit-log.md)

## Source

- [apps/api/src/routes/mesa.ts](../apps/api/src/routes/mesa.ts), [apps/api/src/services/mesa.ts](../apps/api/src/services/mesa.ts)
- [apps/api/src/services/adminEmails.ts](../apps/api/src/services/adminEmails.ts) — `roleForEmail`; [apps/api/src/middleware/auth.ts](../apps/api/src/middleware/auth.ts) — `requireReviewer`; [apps/api/src/services/recipeVisibility.ts](../apps/api/src/services/recipeVisibility.ts) — `canOpenDrafts`
- [packages/shared/src/types/mesa.ts](../packages/shared/src/types/mesa.ts)
- [apps/web/src/app/mesa/page.tsx](../apps/web/src/app/mesa/page.tsx), [apps/web/src/components/mesa/MesaProbar.tsx](../apps/web/src/components/mesa/MesaProbar.tsx), [apps/web/src/lib/mesa.ts](../apps/web/src/lib/mesa.ts), [apps/web/src/hooks/useMesa.ts](../apps/web/src/hooks/useMesa.ts)
