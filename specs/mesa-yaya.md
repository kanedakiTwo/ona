# La mesa de la Yaya

The iPad page from which «la Yaya», the cook of the house (D-1044), gives the last human yes to the catalogue's recipes (D-1045), and goes over the ones already published (D-1065). Phase 0: the «revisora» role and «Probar». Phases 1–4 («Arreglar hablando», «Tu cocina» with Cocina's questions and the question of the week, adding her own recipes by photo, voice or link, the two-card home) come later; design and mockups in [docs/superpowers/specs/2026-12-10-mesa-yaya-design.md](../docs/superpowers/specs/2026-12-10-mesa-yaya-design.md).

## User Capabilities

- The revisora (or an admin) opens `/mesa`: full screen, no tab bar, no sidebar, no Mimo. Anyone else is sent to `/menu`; signed out, to `/login?next=/mesa`
- The mesa is the revisora's home: she lands on it after signing up (her email in `REVIEWER_EMAILS` makes her a revisora from that moment, with no household sign-up), after logging in, from `/`, and from the home-screen icon (it opens `/menu`, which sends her on while she has no household sign-up)
- She sees the catalogue drafts that wait for her yes, the oldest first; then (D-1065) the published catalogue recipes she hasn't gone over, the most used in households' menus first (in a menu plus cooked, last 90 days), then the oldest. Ten at a time: «Receta n de N», plus «· llevas X de Y del catálogo» while published ones are left. Each card says what it is: «Nueva · todavía no la ve nadie» or «Ya publicada · la ven las casas». A recipe she has answered never comes back, unless Cocina fixed it after her «Hay que mirarla». For her, «Por hoy, basta» closes on «Por hoy has terminado · Quedan N esperando» with «Seguir», and there is no «Inicio»; an admin's «Inicio» and «Por hoy, basta» go back to `/menu`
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
- On a published recipe the buttons are «Está bien» (it stays as it is: ««X» se queda como está. Gracias.») and «Hay que mirarla», which opens «¿Qué le pasa?» (same reasons and note) with two answers: «Que la arregle la cocina» (it stays published and goes to Cocina with her reason: «A la cocina») or «Quitarla del todo» («Quitarla: deja de salir en las recetas y en los menús nuevos. Quien ya la tenga en su menú, la conserva.» → «Quitada»: retired, as in [Recipes](./recipes.md) «Retired recipes»). Both can be undone with «Deshacer»
- After ten: «Por hoy has terminado» with «Otras 10»; with none left, «No queda ninguna»
- In `/admin` → Usuarios, her account shows «Revisora»; every action of hers lands in the audit log
- What she sends to the kitchen shows in Admin → «Recetas pendientes» as «La Yaya pide mirarlas (N)»: name (linking to the recipe), her reason and note. Cocina's fix (`PATCH /admin/catalog-recipes/:id`) drops the mark, and the recipe comes back to her mesa

## Constraints

- Role `reviewer` («revisora»), from `REVIEWER_EMAILS` (comma-separated, exact, lowercased), reconciled on every login like `ADMIN_EMAILS`; an email in both is admin. No admin powers: `/admin` and every `/admin/*` route stay 403
- Her queue: catalogue drafts (`authorId` null, `status = 'draft'`) with no verdict (`catalogSource.reviewOk` unset), no allergen doubt and no audit issue. Those three stay with Miguel in «Recetas pendientes»; allergens and the catador's rules are never hers (diet safety first)
- A revisora opens a catalogue draft by id (`GET /recipes/:id`), like an admin; she can't choose a side, a base, or copy one
- Published recipes in her review: catalogue (`authorId` null, `status = 'published'`) with none of `mesa_bien`, `mesa_mirar` or `retirada` in `internal_tags`. Her verdicts are internal tags, no migration: «Está bien» adds `mesa_bien` (`MESA_OK_TAG`); «Hay que mirarla» adds `mesa_mirar` (`MESA_FIX_TAG`), dropped by any saved fix through `PATCH /admin/catalog-recipes/:id`; «Quitarla» adds `retirada` plus `mesa_retirada` (`MESA_RETIRED_TAG`), so «Deshacer» only undoes her own retirements, never one by Cocina or Miguel. Audited `catalog_recipe.review` (payload `verdict` bien / mirar / retirar, `reason`, `note`, `by: 'mesa'`) and `catalog_recipe.review_undo`
- `GET /mesa/recetas` → `{ total, repaso: { hechas, total }, recetas }` (10; each with `kind` «nueva» / «publicada»; `repaso` counts the published, not retired, ones she has gone over; if the usage report fails, the published ones come oldest first). `POST /mesa/recetas/:id/si` → `publishCatalogDraft`. `POST /mesa/recetas/:id/no` `{ motivo, nota?, retirar? }` → on a draft, `reviewOk: false` + `catalogSource.rejection { reason, note, by: 'revisora', at }`; on a published one, «mirar», or «retirar» with `retirar: true` (`POST …/si` on a published one is «Está bien»). `POST /mesa/recetas/:id/deshacer` takes back only a no she gave. `PATCH /mesa/recetas/:id/etiquetas` `{ mealFit?, seasonFit?, frequency?, difficulty?, freezable? }` (strict; a fit map rewrites `meals` / `seasons`; «normal» is stored as null). A draft outside her queue is a 404 everywhere
- Every change is one transaction with its `admin_audit_log` row (`catalog_draft.publish` / `discard` / `restore` / `tags`, payload `by: 'mesa'`)
- `catalogSource.catador { verdict, why? }` is optional; nothing fills it yet (Cocina's batch import will)

## Known limitations

- No swipe: the card holds a scrolling page, so the answer is the two buttons
- A «Sí» can't be undone from the mesa (the recipe is already out); Miguel withdraws it from `/admin`
- No «Arreglar», no free tags, no «tiempo tuyo: menos / más» yet (phase 1)
- «La Yaya pide mirarlas» is a list, not an editor: Cocina fixes those recipes from the office (`PATCH /admin/catalog-recipes/:id`)

## Related specs

- [Catalogue import](./catalog-import.md) — drafts, the review rule, «Recetas pendientes»
- [Roles & Authorization](./roles.md) — `user` / `admin` / `reviewer`
- [Admin Audit Log](./admin-audit-log.md)
- [Recipes](./recipes.md) — retired recipes

## Source

- [apps/api/src/routes/mesa.ts](../apps/api/src/routes/mesa.ts), [apps/api/src/services/mesa.ts](../apps/api/src/services/mesa.ts)
- [apps/api/src/services/adminEmails.ts](../apps/api/src/services/adminEmails.ts) — `roleForEmail`; [apps/api/src/middleware/auth.ts](../apps/api/src/middleware/auth.ts) — `requireReviewer`; [apps/api/src/services/recipeVisibility.ts](../apps/api/src/services/recipeVisibility.ts) — `canOpenDrafts`
- [packages/shared/src/types/mesa.ts](../packages/shared/src/types/mesa.ts); [apps/api/src/services/catalogReview.ts](../apps/api/src/services/catalogReview.ts) — `loadMesaFixes`; [apps/api/src/services/catalogRecipeEdit.ts](../apps/api/src/services/catalogRecipeEdit.ts) — a fix drops `mesa_mirar`
- [apps/web/src/app/mesa/page.tsx](../apps/web/src/app/mesa/page.tsx), [apps/web/src/components/mesa/MesaProbar.tsx](../apps/web/src/components/mesa/MesaProbar.tsx), [apps/web/src/lib/mesa.ts](../apps/web/src/lib/mesa.ts), [apps/web/src/hooks/useMesa.ts](../apps/web/src/hooks/useMesa.ts)
