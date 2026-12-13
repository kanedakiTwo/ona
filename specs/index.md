# Specs Index

Quick reference to all system specs for Mimoia. Search-optimized with keywords.

---

<<<<<<< 6752f6399bf759f8b19965c2e67ab82ea5e03ce6
## Partes

Las fichas con palabras clave de cada spec están en tres partes (tope de 5.000 palabras por spec, PRO-405); busca ahí por palabra clave, o abre la spec directamente en la lista de abajo:

- [Cuenta, hogar, comunicación y administración](./index-cuenta.md) — auth, versión, privacidad, email, newsletter, lista de espera, blog, planes, opiniones, hogar, roles, admin, métricas, uso, errores, sonda diaria del menú, auditoría, usuarios, diseño y ficha del hogar.
- [Recetas, cocina y catálogo](./index-recetas.md) — recetarios, cocinar con la despensa, despensa, notas, registro de cocina, memoria, fotos, importar, imágenes, recetas, cocinar ahora, receta del día, modo cocina, ingredientes, nutrición, calidad e importación del catálogo.
- [Menú, compra, Mimo y canales](./index-menu.md) — menú inteligente, menús, compra, compra en tiendas, Red de tiendas, Mimo, voz, PWA, Android, notificaciones, WhatsApp, Telegram y «afina tu menú».

Lo que ya no existe (comportamiento quitado, decisiones viejas) va a [`historico/`](./historico/), un fichero por spec, enlazado desde su portada. Ninguna spec pasa de 5.000 palabras: la prueba `apps/api/src/tests/specsSize.test.ts` avisa en el CI cuando una lo pasa, y falla si una ruta o un enlace de una spec no existe.

## Todas las specs

- [Admin Audit Log](./admin-audit-log.md)
- [Admin Dashboard](./admin-dashboard.md)
- [Advisor](./advisor.md)
  - [Mimo en la app: el botón, el panel y el chat web](./advisor-panel.md)
  - [Las herramientas de Mimo (menú, recetas y ficha)](./advisor-herramientas.md)
  - [Las herramientas que hacen lo mismo que la app](./advisor-herramientas-app.md)
  - [Cómo responde Mimo](./advisor-conducta.md)
  - [Lo que sabe Mimo: cocina, bebés, salud y el modelo](./advisor-prompt.md)
  - [Coste, respuestas sin modelo y Mimo remoto](./advisor-coste.md)
  - [Histórico](./historico/advisor.md)
- [Android app (TWA)](./android-app.md)
- [Authentication](./auth.md)
  - [Onboarding](./auth-onboarding.md)
- [Billing (plans, pricing page, subscriptions)](./billing.md)
- [Blog (mimoia.com/blog)](./blog.md)
- [Catalogue import by batches and «deseos del catálogo»](./catalog-import.md)
  - [La importación por lotes](./catalog-import-importacion.md)
- [Cook from Pantry](./cook-from-pantry.md)
- [Cook Log](./cook-log.md)
- [Cook now («Cocinar ahora»)](./cook-now.md)
- [Cookbooks (Collections)](./cookbooks.md)
- [Cooking Mode](./cooking-mode.md)
- [Design System](./design-system.md)
  - [Páginas en modo editorial y las que quedan en modo app](./design-system-paginas.md)
- [Email](./email.md)
- [Error tracking (in-house)](./errors.md)
- [Uso de cada función por hogar](./feature-usage.md)
- [Feedback (beta opinions box)](./feedback.md)
- [Ficha del hogar](./household-profile.md)
  - [Cómo aprende la ficha y quién la lee](./household-profile-aprende.md)
  - [«Tu ficha»: la API, la pantalla y Mimo](./household-profile-tu-ficha.md)
- [Household](./household.md)
- [Ingredient Auto-Create](./ingredient-auto-create.md)
- [Menus](./menus.md)
  - [La pantalla del menú](./menus-pantalla.md)
  - [Ajustar la semana a mano](./menus-ajustar.md)
  - [Varios platos por comida y registro de cambios](./menus-platos.md)
  - [Cómo se genera el menú](./menus-generacion.md)
  - [Alergias, dietas y restricciones](./menus-restricciones.md)
  - [Semana tipo, comidas fijas, comedor escolar y festivos](./menus-semana-tipo.md)
  - [Menú del mes, acierto, recetas que cambian y piloto automático](./menus-automatico.md)
  - [Histórico](./historico/menus.md)
- [Menu probe (sonda diaria del menú)](./menu-probe.md)
- [Business Metrics & Cost Ledger](./metrics.md)
  - [Eventos de uso y la línea de crecimiento](./metrics-uso.md)
  - [Costes y precios](./metrics-costes.md)
- [My Recipes](./my-recipes.md)
- [Newsletter «El menú de los viernes»](./newsletter.md)
  - [Carta personal, números, editor, clics y receta por persona](./newsletter-contenido.md)
- [Notifications](./notifications.md)
- [Nutrition](./nutrition.md)
- [Pantry](./pantry.md)
- [Privacy & account deletion](./privacy.md)
- [PWA — Native-feeling Mobile](./pwa.md)
- [Recipe Images](./recipe-images.md)
- [Recipe Import](./recipe-import.md)
- [Recipe Notes](./recipe-notes.md)
- [La receta del día](./recipe-of-the-day.md)
- [Recipe Photos](./recipe-photos.md)
- [Recipe Quality](./recipe-quality.md)
- [Recipes](./recipes.md)
  - [El catálogo y la página de receta](./recipes-catalogo.md)
  - [Crear y editar recetas, la API y el escritorio](./recipes-editar.md)
- [Roles & Authorization](./roles.md)
- [Compra en mis tiendas (shop orders)](./shop-orders.md)
  - [Preparar los pedidos y enviarlos a la extensión](./shop-orders-pedidos.md)
- [Shopping](./shopping.md)
  - [Cómo se suma la lista, la API y lo que se añade a mano](./shopping-suma.md)
- [Menú inteligente](./smart-menu.md)
- [Afina tu menú (taste cards)](./taste.md)
- [Telegram](./telegram.md)
- [User Management](./user-management.md)
- [User Memory](./user-memory.md)
- [Version (deployed commit)](./version.md)
- [Voice (Mimo)](./voice-mode.md)
- [Waitlist (pre-launch, Mimoia)](./waitlist.md)
- [WhatsApp](./whatsapp.md)
  - [Empezar por WhatsApp](./whatsapp-alta.md)
  - [La semana en el chat](./whatsapp-semana.md)
  - [Avisos, quién cocina hoy y la pregunta única](./whatsapp-avisos.md)
  - [Cómo se tratan los mensajes y el revisor de conversaciones](./whatsapp-mensajes.md)
=======
## [Authentication](./auth.md)

Registration, login, logout, JWT tokens, session management, onboarding flow, password hashing, public vs protected routes (one rule: open-page list in `lib/routeAccess.ts`, every other page signed out → `/login?next=<path+query>`, protected by default, sin cuenta, redirect to login, RootShell), AuthProvider, demo user, username/email login, bcrypt, `?next=` return path on login/register (safeNext, no open redirect), «Primeros pasos» guide on /menu for new accounts (first_steps_pending, POST /user/:id/first-steps, FirstStepsGuide, PRO-07).

**Source**: `apps/api/src/routes/auth.ts`, `apps/api/src/middleware/auth.ts`, `apps/web/src/lib/auth.tsx`, `apps/web/src/lib/routeAccess.ts`, `apps/web/src/components/shared/RootShell.tsx`, `apps/web/src/app/(auth)/`, `apps/web/src/app/onboarding/`

---

## [La mesa de la Yaya](./mesa-yaya.md)

iPad page `/mesa` where «la Yaya» (revisora, role `reviewer`, `REVIEWER_EMAILS`) gives the last human yes to catalogue drafts (D-1045): queue of unjudged drafts without allergen doubt or audit issue, oldest first, 10 at a time; the real recipe page in a phone frame («Así la verá la gente»); classification labels by touch (mealFit, frequency, seasonFit, difficulty, freezable); «Sí, vale» publishes, «No» with one of six reasons (`catalogSource.rejection`), «Deshacer»; audit log; catador opinion (`catalogSource.catador`). Phases 1–4 pending (Arreglar hablando, Tu cocina, añadir por foto/voz/enlace).

**Source**: `apps/api/src/routes/mesa.ts`, `apps/api/src/services/mesa.ts`, `packages/shared/src/types/mesa.ts`, `apps/web/src/app/mesa/page.tsx`, `apps/web/src/components/mesa/MesaProbar.tsx`

---

## [Version (deployed commit)](./version.md)

Which commit is deployed: a `VERSION_SHA` file the deploy leaves at the top of the tree (gitignored); the API answers it on `/version` (public, no-store), the web on `/version.json` (baked during `next build`); `null` without the file. PRO-365.

**Source**: the `version` route of the API, the web's `version.json` route handler and its `versionSha` helper

---

## [Privacy & account deletion](./privacy.md)

"Borrar mi cuenta" (GDPR art. 17, right to erasure), `DELETE /user/:id` with password, own recipes deleted (never fall into the catalogue), household ownership hand-over, menus/shopping reassigned, WhatsApp messages purged, volume images removed, admin accounts refused (409 ADMIN_ACCOUNT), `/privacidad` privacy policy (processors Anthropic/Groq/OpenAI/Meta/Railway/AiKit/Cloudflare/Resend/Oracle Cloud, nightly encrypted backups kept 14 days, erasure log `erasure_log` (15 days) replayed after a restore with `db:apply-erasures`, Cloudflare Web Analytics cookieless beacon only when NEXT_PUBLIC_CF_BEACON_TOKEN is set, own usage events kept 180 days, health data consent art. 9, international transfers, AEPD, no cookies), NEXT_PUBLIC_SUPPORT_EMAIL, support phone NEXT_PUBLIC_SUPPORT_PHONE / SUPPORT_PHONE (aviso legal, términos, Mimo). Alergias dichas en el chat (PRO-1305): permiso único (casilla web o «Sí, doy mi permiso» una vez), «Apuntado…» del código, borrar / retirar el permiso desde el chat, 30 días sin permiso (`said_allergies_pending`), prueba en `health_chat_consents` / `health_chat_saves`.

**Source**: `apps/api/src/services/accountDeletion.ts`, `apps/api/src/routes/users.ts`, `apps/web/src/components/profile/DeleteAccountCard.tsx`, `apps/web/src/app/(public)/privacidad/page.tsx`, `apps/web/src/lib/cfBeacon.ts`, `apps/web/src/app/layout.tsx`

---

## [Email](./email.md)

Transactional email via Resend (REST API with fetch, no SDK, EU region, mimoia.com verified, D-050), `sendEmail` / `sendEmailBatch` (≤100 per call), `RESEND_API_KEY` unset → skipped (no email in CI/staging), `EMAIL_FROM` Mimoia <hola@mimoia.com>, `RESEND_BASE_URL`, never throws (sent/skipped/failed), masked recipients in logs (`maskEmail`), brand HTML template + text version (`renderBrandEmail`, tables, inline styles, 600 px), `List-Unsubscribe` header, waitlist invitation email «¡Te toca! Ya puedes entrar en Mimoia» sent by `POST /admin/waitlist/invite` (`sendEmail: false` to skip, `emailStatus` per person), PRO-93; personal link `/entrar/<token>` + one reminder at 3 days (`waitlistInviteReminderEmail`), fake Resend in e2e (`E2E_MAIL_URL`), PRO-97; shared brand shell (`emailBrand.ts`: logo, accent headline, forest button, signature, footer band), emails signed by Miguel; welcome email on sign-up (bienvenida: beta / household / general, `welcomeKind`); password reset email («¿Has olvidado la contraseña?», `/recuperar`, `POST /auth/forgot`, 1-hour link, 3 per hour); staging mail sink (buzón de pruebas, `EMAIL_SINK_DOMAINS`, `GET /email-sink`, never on production).

**Source**: `apps/api/src/services/email.ts`, `apps/api/src/services/emailBrand.ts`, `apps/api/src/services/waitlistEmails.ts`, `apps/api/src/services/accountEmails.ts`, `apps/api/src/services/accountMailer.ts`, `apps/api/src/routes/waitlist.ts`, `apps/api/src/routes/auth.ts`

---

## [Newsletter «El menú de los viernes»](./newsletter.md)

Weekly visual email for waitlist entries that ticked the newsletter box (LSSI consent), `POST /admin/newsletter/send` (admin JWT; `dryRun` counts, `testTo` one proof to an admin, real send via Resend batch ≤100, audited `newsletter.send`), content as data (star recipe full-width photo + alt, novedad, truco con Mimo, one CTA) rendered by `renderNewsletterEmail` (tables, inline styles, 600 px), idempotent per issue (`newsletter_sends` unique issue + sha256(email), migration 0046, failed/skipped claims released), newsletter-only opt-out `/newsletter/baja?t=w.<token>` + `POST /newsletter/unsubscribe` (place on the list stays), RFC 8058 `List-Unsubscribe-Post` one-click, hint «Te lo recomendamos: te va a sorprender», PRO-94; beta households opt in at /register or with the profile switch (`users.newsletter_opt_in`, migration 0047, `GET/PUT /newsletter/me`, user token `u.<id>.<hmac>`, one switch per email), PRO-95. Own click counter per link and opt-outs per issue (PRO-191: `newsletter_clicks`, `newsletter_unsubscribes`, mimoia.com/n/<issue>/<n> redirect, `GET /newsletter/click`, `GET /admin/newsletter/stats`, Resend tracking off; an opt-out counts under its issue only if that issue was sent to that address, `wasSentTo`, else under `unsubscribesWithoutIssue`). Receta y truco por persona (PRO-1020, D-122 point 4): each account gets a recipe from the issue's `recipes` (never one that breaks the household's allergies or diet, rated «Mejor no» or already sent) and a tip from `NEWSLETTER_TIPS` with `pickTip` (the rules of §6.3 of Marketing's tips: in production and not paused, its condition, not used per `household_feature_usage` or the account's state, a «no» for good, 4-week rest, §5 order then priority, one sharing tip a month, else a forgotten A or the general tip), logged in `newsletter_tip_log` (migration 0098), clicks counted in the slots `receta` (43) and `truco` (44). Marketing leaves its recommendation without an admin session: `PUT /admin/newsletter/drafts/:issueId/recommendation` (only that route) also takes `x-newsletter-token` / `NEWSLETTER_RECOMMENDATION_TOKEN`, audited `newsletter.recommendation` with actor «marketing» (PRO-1198).

**Source**: `apps/api/src/services/newsletter.ts`, `apps/api/src/services/newsletterTips.ts`, `apps/api/src/routes/newsletter.ts`, `apps/api/src/middleware/newsletterAuth.ts`, `apps/web/src/app/(public)/newsletter/baja/page.tsx`

---

## [Waitlist (pre-launch, Mimoia)](./waitlist.md)

Public pre-launch waitlist on the landing (`#lista-de-espera`), public brand Mimoia (`BRAND_NAME`, D-012), closed beta, invite by batches (tandas) every 2–4 weeks, no queue position / no fake scarcity, segmentation questions (household size, who plans/shops, current method, iOS/Android, supermarket), WhatsApp interest, separate newsletter opt-in (menú de los viernes, LSSI), consent version, honeypot, per-IP rate limit, idempotent on email, referral codes (`?invita=`, Crockford base32), "Invita a tu hogar y entráis antes", owner page `/lista/[code]`, copy + wa.me share, opt-out `/lista/baja` (anonymises), `?ref` / `utm_*` attribution, `waitlist_entries` (migration 0037), `GET /admin/waitlist` (metrics token: segments, sources with utm as counts by channel, referral counts without codes, suggested next batch without ids), `POST /admin/waitlist/invite` (admin JWT, audited, emails each invitee via Resend, see Email), register marks joined, public CTAs → waitlist; PRO-97: one-time invitation link `/entrar/<token>` (HMAC token, hashed, migration 0048, `GET /waitlist/invite/:token`, `WAITLIST_INVITE_USED` / `WAITLIST_INVITE_LINK_REQUIRED`), `/register?entrada=` email fixed, admin `/admin/lista-espera` (tanda sugerida with names/emails `GET /admin/waitlist/next-batch`, quitar, «Invitar a estas N personas», por tanda), single reminder after 3 days via notificationScheduler.

**Source**: `packages/shared/src/types/waitlist.ts`, `packages/shared/src/constants/brand.ts`, `apps/api/src/services/waitlist.ts`, `apps/api/src/routes/waitlist.ts`, `apps/api/src/db/migrations/0037_waitlist.sql`, `apps/web/src/components/waitlist/`, `apps/web/src/app/(public)/lista/`, `apps/web/src/app/(public)/page.tsx`

---

## [Blog](./blog.md)

Public blog on mimoia.com (PRO-92): `/blog` listing and `/blog/[slug]` articles, editorial skin, articles as Markdown files in `apps/web/content/blog/<slug>.md` with a front matter header (titulo, fecha, autor, resumen, imagen, `publicado: true|false`), only published ones listed / readable (unpublished or unknown slug → 404), publishing = L3 approval + flip `publicado`, own dependency-free Markdown subset parser (no raw HTML), SEO (title, meta description, canonical, Open Graph article), `/sitemap.xml` (`app/sitemap.ts`), waitlist CTA `/?ref=blog#lista-de-espera` at the end of every article, "Blog" link in the public footer, `BLOG_CONTENT_DIR` e2e fixtures hook (ignored in production), static pre-render (`generateStaticParams`, `dynamicParams = false`), no CMS / comments.

**Source**: `apps/web/src/app/(public)/blog/`, `apps/web/src/app/sitemap.ts`, `apps/web/src/lib/blog/`, `apps/web/src/components/blog/`, `apps/web/content/blog/`, `apps/web/src/components/shared/Footer.tsx`

---

## [Billing (plans, pricing, subscriptions)](./billing.md)

Plans per household: Esencial (featured, «Recomendado»; 4,99 €/mes, 49,99 €/año) and Plus (9,99 €/mes, 99,99 €/año: voice + proactive WhatsApp + higher caps), monthly/yearly switch, `/precios` public pricing page with comparison table (everything each plan includes) + FAQ, `/profile/suscripcion`, Stripe Checkout with Managed Payments (Link merchant of record, VAT included, `LINK.COM* MIMOIA`), pay during the beta → `trial_end` launch day 2027-01-12 (first charge then), customer portal (card, receipts, change plan, cancel at period end), `GET /billing`, `POST /billing/checkout|portal`, `POST /billing/webhook` (signed, re-reads the subscription), `subscriptions` table (migration 0049), lookup keys `esencial_mensual`…, `scripts/stripeSetup.ts`, `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET`, household owner only, account deletion cancels the subscription, beta = Plus for everyone, plan caps not enforced yet.

**Source**: `packages/shared/src/types/plans.ts`, `apps/api/src/services/billing.ts`, `apps/api/src/routes/billing.ts`, `apps/api/scripts/stripeSetup.ts`, `apps/web/src/components/billing/`, `apps/web/src/app/(public)/precios/page.tsx`, `apps/web/src/app/profile/suscripcion/page.tsx`, `apps/web/src/hooks/useBilling.ts`

---

## [Feedback (beta opinions box)](./feedback.md)

Beta feedback box: floating «Opinión» pill bottom-left on every signed-in page (not in cook mode / onboarding) → «Danos tu opinión» sheet; Mimo's `leave_feedback` tool in the web chat and on WhatsApp («quiero dejar una sugerencia»); `POST /feedback`, `GET /admin/feedback` (admin JWT with who; `x-metrics-token` counts only for the agents' brief), `user_feedback` table (migration 0051), Admin → Opiniones (`/admin/opiniones`), morning brief summary.

**Source**: `apps/api/src/routes/feedback.ts`, `apps/web/src/components/feedback/FeedbackButton.tsx`, `apps/web/src/app/admin/sections/FeedbackSection.tsx`

---

## [Household](./household.md)

Multi-user "shared household" foundation: every authed user has a `primary_household_id` pointing at a `households` row, with `household_members` (one row per user, role `owner`/`member`/`child`) and `household_invites` (32-hex token, 7-day TTL, public preview at `GET /invites/:token`, authed accept at `POST /invites/:token/accept`). At registration we auto-create a solo household named "Mi casa" with the registrant as owner. Owners can rename, generate/revoke invites, remove members, and leave (auto-promotes the oldest remaining member to owner; auto-creates a new solo household for the leaver). Public preview is mounted on a dedicated router BEFORE `userRoutes` so `router.use(authMiddleware)` doesn't intercept it. `GET /households/me` returns name + members + pendingInvites; `/profile/casa` is the management surface. **PR 1B (shipped):** `menus`, `shopping_lists` and `user_favorites` carry a `household_id` column (backfilled in 0012); inserts dual-write; reads switch to household scope when `SHARED_HOUSEHOLD_SCOPE=true` (ON by default, production included, since Railway sets no `NODE_ENV`). The single helper `scopeResolver.resolveScope(userId)` + `scopeWhere(userCol, householdCol, scope)` keeps every route in sync.

**Source**: `apps/api/src/db/schema.ts` (`households`, `household_members`, `household_invites`, `users.primary_household_id`, `household_id` columns on menus/shopping/favorites), `apps/api/src/db/migrations/0011_*.sql` + `0012_pr1b_household_scope.sql`, `apps/api/src/services/householdStore.ts`, `apps/api/src/services/scopeResolver.ts`, `apps/api/src/routes/households.ts`, `apps/api/src/routes/auth.ts` (auto-create on register), `apps/api/src/routes/menus.ts` + `shopping.ts` + `recipes.ts` (scope-aware reads), `apps/api/src/services/menuGenerator.ts` + `assistant/skills.ts` (scope-aware favorites + pantry), `apps/api/src/index.ts` (mount order), `apps/web/src/app/profile/casa/page.tsx`, `apps/web/src/app/invites/[token]/page.tsx`

---

## [Cookbooks](./cookbooks.md)

Household-shared named recipe collections — "Favoritos de Sara", "Para diabéticos", "Recetas de mi madre". `cookbooks(id, household_id, name, description?, emoji?, created_at, updated_at)` + `cookbook_recipes(id, cookbook_id, recipe_id, added_at)` join with `UNIQUE(cookbook_id, recipe_id)` for idempotent add. REST: list / detail / CRUD on cookbooks + idempotent join mutations (`POST /cookbooks/:id/recipes/:recipeId`, `DELETE …`) + reverse lookup `GET /recipes/:id/cookbooks`. Pure name/emoji/description validators are unit-tested (9 cases). Frontend: `/profile/cookbooks` list + `/cookbooks/[id]` detail with inline editor + `<AddToCookbookButton />` bottom-sheet on `/recipes/[id]`.

**Source**: `apps/api/src/db/schema.ts` (`cookbooks`, `cookbookRecipes`), `apps/api/src/db/migrations/0017_pr8a_cookbooks.sql`, `apps/api/src/services/cookbooksStore.ts`, `apps/api/src/routes/cookbooks.ts`, `apps/api/src/tests/cookbooksValidate.test.ts`, `apps/web/src/hooks/useCookbooks.ts`, `apps/web/src/app/recipes/recetarios/page.tsx`, `apps/web/src/app/cookbooks/[id]/page.tsx`, `apps/web/src/components/recipes/AddToCookbookButton.tsx`

---

## [Cook from Pantry](./cook-from-pantry.md)

"Lo que puedes cocinar con lo que tienes" — PR 12. Ranks every catalogue recipe by what fraction of its required ingredients the household has at home (PR 11 pantry). Pure scorer `scoreRecipeAgainstPantry(ings, pantry)` exported + unit-tested (6 cases): coverage = matched / required, optional ingredients excluded from both sides, ties broken by matchedCount then totalRequired. REST: `GET /recipes/match-pantry?limit=N` (auth-only, default 3, max 20). Frontend: `<PantryMatchCard />` ink-on-cream card on `/menu` below the day's meals with up to 3 recipes + thumbnail + `<matched>/<total>` + coverage percentage. Hides itself when the pantry is empty or no recipe matches. **Retired (PRO-1108, 2026-11-11):** card, route and scorer gone; «Con lo que tienes» lives in the «Cocinar» tab (PRO-1107), on the «Cocinar ahora» search ([Cook now](./cook-now.md)).

**Source**: none left (successor: `apps/api/src/services/cookNow/`, `apps/web/src/app/cocinar/page.tsx`, `apps/web/src/components/cocinar/PantryMatchCard.tsx`)

---

## [Pantry](./pantry.md)

Household-shared register of "what's at home" — real quantities + units + optional expiry per item. Distinct from the legacy `shopping_lists.items.inStock` boolean (which only said yes/no). `pantry_items(id, household_id, ingredient_id?, name, quantity, unit, expires_at?, location, stored_at?, last_updated_at, created_at)` (nevera / congelador / despensa, grouped by place in «Tu despensa», `GET /pantry?location=`, monthly freezer review «¿Lo meto en el menú?» + `plan_freezer_items`, PRO-228) with a **partial unique index** on `(household_id, ingredient_id) WHERE ingredient_id IS NOT NULL` so catalog rows can't duplicate. REST: `GET /pantry`, `POST /pantry` (idempotent merge when `ingredientId` is set), `PATCH /pantry/:id`, `DELETE /pantry/:id`. **Auto-decrement**: `POST /cook-logs` resolves `scaleFactor = cookedServings / recipe.servings`, then deducts `recipeIngredient.quantity × scaleFactor` from every matching pantry row (same `ingredient_id`, same `unit`). Cross-unit conversion deferred. The decrement is best-effort — never blocks the cook-log insert; the response includes `pantry: { updatedRowIds, skipped }`. Pure `applyPantryDeduct` reducer is unit-tested (6 cases). Frontend: «Tu despensa» in the «Cocinar» tab (`/cocinar#despensa`, `components/pantry/PantryManager.tsx`; `/profile/pantry` redirects there since PRO-1107) with inline-edit qty + expiry pills (red < 0d, terracotta ≤ 3d).

**Source**: `apps/api/src/db/schema.ts` (`pantryItems`), `apps/api/src/db/migrations/0016_pr11_pantry_items.sql`, `apps/api/src/services/pantryStore.ts`, `apps/api/src/routes/pantry.ts`, `apps/api/src/routes/cookLogs.ts` (calls `decrementPantryForRecipe`), `apps/api/src/tests/pantryDeduct.test.ts`, `apps/web/src/hooks/usePantry.ts`, `apps/web/src/components/pantry/PantryManager.tsx`

---

## [Recipe Notes](./recipe-notes.md)

Per-household consumer annotation on a recipe: 1-5 star rating + free-form notes + free-form substitutions + **custom tags** (PR 8B). Distinct from the author's `recipes.notes` — this is what you and your household think about the dish ("le va un toque de comino"; "sin cebolla, con puerro"; tags: vegano, sin gluten, rápido). One row per `(household_id, recipe_id)`; any member can read or write; last-write-wins on concurrent edits. REST: `GET /recipes/:recipeId/notes`, `PUT /recipes/:recipeId/notes` with partial `{ notes?, rating?, substitutions?, customTags? }` body (undefined preserves, null clears, strings trim+cap at 1000 chars; `customTags` is lowercased + deduped + capped at 10 entries × 30 chars). New `GET /custom-tags` returns `[{ tag, count }]` for the household. DB enforces rating ∈ {1..5} via CHECK constraint. Pure `applyNotesPatch` + `validateRating` + `sanitizeCustomTags` helpers are unit-tested. Frontend: `RecipeNotesSection` card on `/recipes/[id]` with stars + inline-edit text fields + chip-input for tags.

**Source**: `apps/api/src/db/schema.ts` (`recipeNotes`), `apps/api/src/db/migrations/0015_pr7_recipe_notes.sql` + `0018_pr8b_recipe_notes_custom_tags.sql`, `apps/api/src/services/recipeNotesStore.ts`, `apps/api/src/routes/recipeNotes.ts`, `apps/api/src/tests/recipeNotesPatch.test.ts` + `customTagsSanitize.test.ts`, `apps/web/src/hooks/useRecipeNotes.ts`, `apps/web/src/components/recipes/RecipeNotesSection.tsx`, `apps/web/src/app/recipes/[id]/page.tsx`

---

## [Cook Log](./cook-log.md)

Household-scoped record of "we actually cooked this." Feeds the times-cooked counter, the last-cooked date, and the adherence analytics (planeaste 21 / cocinaste 15) for upcoming PRs. `cook_logs(id, user_id, household_id, recipe_id, menu_id?, day_index?, meal?, cooked_at, duration_min?, notes?, created_at)` — append-only; corrections via DELETE + INSERT. REST: `POST /cook-logs`, `GET /cook-logs`, `GET /cook-logs/recipe/:recipeId` (returns `{ count, lastCookedAt }`), `DELETE /cook-logs/:id`. Frontend: `CookedBadge` component (pill on recipe detail meta row, button on cook-mode section; "Marcar como cocinada" in each /menu meal sheet); `useCookLogs` TanStack hooks. Pure `summarizeCookLog` reducer kept as a top-level export so the unit suite hits the same code path.

**Source**: `apps/api/src/db/schema.ts` (`cookLogs`), `apps/api/src/db/migrations/0013_pr6_cook_logs.sql`, `apps/api/src/services/cookLogStore.ts`, `apps/api/src/routes/cookLogs.ts`, `apps/api/src/tests/cookLogStats.test.ts`, `apps/web/src/hooks/useCookLogs.ts`, `apps/web/src/components/recipes/CookedBadge.tsx`, `apps/web/src/app/recipes/[id]/page.tsx`, `apps/web/src/components/menu/MealOptions.tsx`, `apps/web/e2e/cook-log.spec.ts`

---

## [User Memory](./user-memory.md)

Typed long-term storage of user preferences (dislikes, equipment, time-available per weekday, weekly budget, cuisine bias, cooking skill, meal times, free-form notes). Stable key registry + per-key Zod schema in `@ona/shared`. `user_memories` table, one row per (user_id, key). Advisor injects a Spanish-language digest into every system prompt; `update_memory` skill lets the assistant write inferred facts mid-conversation ("recuerda que no me gusta el cilantro"). REST: `GET /memory`, `PATCH /memory { key, value | facts: [...] }`, `DELETE /memory/:key`. Profile sub-page `/profile/memoria` lists every fact with source badge (Tú / Asistente / Onboarding) — since PRO-318 it is «Editar mis datos uno a uno», linked from «Tu ficha» (no «Memoria» card in Perfil). 19 contract tests.

**Source**: `packages/shared/src/types/userMemory.ts`, `apps/api/src/services/userMemoryStore.ts`, `apps/api/src/routes/memory.ts`, `apps/api/src/services/assistant/contextLoader.ts`, `apps/web/src/hooks/useUserMemory.ts`, `apps/web/src/app/profile/memoria/page.tsx`

---

## [Recipe Photos](./recipe-photos.md)

Household-shared photo gallery per recipe (PR 8C). Distinct from `recipes.image_url` (the author's hero) — this is the consumer's "look how it came out" wall. `recipe_photos(id, recipe_id, household_id, uploaded_by_user_id?, image_url, caption?, created_at)` — one JPEG per row, file keyed by row id, stored on the Railway volume via the existing `IMAGE_STORAGE_DIR` + `IMAGE_PUBLIC_URL_BASE` env vars. Sharp pipeline: `rotate()` (EXIF) → resize to 1600px wide → JPEG q85. REST: `GET /recipes/:recipeId/photos`, `POST /recipes/:recipeId/photos` (multipart, ≤ 8 MB, accepts jpeg/png/webp/heic/heif), `DELETE /recipes/:recipeId/photos/:photoId`. Frontend: `<RecipePhotoGallery />` on `/recipes/[id]` — 3-col thumbnail grid + lightbox + inline upload with optional caption + per-thumbnail delete. Any household member can read or write.

**Source**: `apps/api/src/db/schema.ts` (`recipePhotos`), `apps/api/src/db/migrations/0019_pr8c_recipe_photos.sql`, `apps/api/src/services/recipePhotosStore.ts`, `apps/api/src/routes/recipePhotos.ts`, `apps/web/src/hooks/useRecipePhotos.ts`, `apps/web/src/components/recipes/RecipePhotoGallery.tsx`, `apps/web/src/app/recipes/[id]/page.tsx`

---

## [Recipe Import](./recipe-import.md)

Where recipes come from: system/shared vs user recipes, copies ("Hacer mi versión", `copied-from-catalog`), seed pipeline (`seed/recipes.ts` shells + `handAuthoredRecipes.ts` → `regen-passed.jsonl` → `apply:recipes`, `--soft-lint`, `--auto-create-missing`), prod maintenance one-offs (`dedupSystemRecipes`, `linkSeedRecipeImages`, `fillSeedCatalogGap`, `bulkInsertIngredients`, `recomputeRecipeNutrition`, `insertMappedIngredients`), AI extraction from photo (ExtractedRecipe draft, no auto-persist), from URL (YouTube or article: JSON-LD, Readability, Claude, Innertube + watch-page fallback, og:image cover; Instagram / TikTok post caption via og:description, else «mándame una captura» `NEEDS_SCREENSHOT`), SSRF guard `publicFetch`, catalogue «Ver fuente» links from the Notion `Link` column (`applyCatalogSourceLinks`, runs after `db:migrate` and `db:seed`), shared import persist `recipeImport.ts` (URL route, `import_recipe_from_url` skill, WhatsApp photos), ingredient resolution cascade (token-set match, LLM disambiguation, USDA auto-create), ingredient prep requirements (`prep_requirements`, thaw/soak/marinate).

**Source**: `apps/api/src/services/recipeExtractor.ts`, `apps/api/src/services/recipeUrlExtractor.ts`, `apps/api/src/services/recipeImport.ts`, `apps/api/src/services/net/publicFetch.ts`, `apps/api/src/services/sources/`, `apps/api/src/services/ingredientTokenMatch.ts`, `apps/api/src/services/ingredientMatcherLLM.ts`, `apps/api/src/services/ingredientAutoCreate.ts`, `apps/api/scripts/handAuthoredRecipes.ts`, `apps/api/scripts/applyRegeneratedRecipes.ts`, `apps/api/src/seed/recipes.ts`, `apps/web/src/components/recipes/UrlRecipeImport.tsx`

---

## [Recipe Images](./recipe-images.md)

Recipe hero photo: AI house photo (dish description → AiKit inference API gpt-image-2 high quality `AIKIT_IMAGE_MODEL` `AIKIT_IMAGE_QUALITY`, nano-banana-pro on a failed check `AIKIT_IMAGE_RETRY_MODEL` (D-117) or OpenAI gpt-image fallback on 403/429/5xx `RECIPE_IMAGE_PROVIDER` → Claude vision check → one retry; automatic on create/import, replaces og:image/YouTube thumbnails, never user uploads), `POST /recipes/:id/regenerate-image`, monthly per-user quota `IMAGE_GEN_MONTHLY_LIMIT`, Railway volume storage (`IMAGE_STORAGE_DIR`, `IMAGE_PUBLIC_URL_BASE`), seed JPGs in `apps/web/public/images/recipes/`, catalogue photo audit `recipeImageAudit` / `auditRecipeImages.ts` (wrong dish / off-style / low-res), `generateRecipeImages.ts`.

**Source**: `apps/api/src/services/recipeImageGenerator.ts`, `apps/api/src/services/recipeHouseImage.ts`, `apps/api/src/services/recipeImageCheck.ts`, `apps/api/src/services/recipeImageAudit.ts`, `apps/api/scripts/auditRecipeImages.ts`, `apps/api/scripts/generateRecipeImages.ts`, `apps/web/src/hooks/useRecipes.ts`, `apps/web/src/hooks/useUser.ts`

---

## [Recipes](./recipes.md)

Recipe catalog, recipe detail, ingredients, sectioned ingredient groups ("Para la masa"), recipe form with ingredients one per line («200 g de lentejas», parseIngredientLine, ✓ / ¿cuál? / nuevo, created on save) and pasted steps (splitSteps), rich steps (text + duration + temperature + technique + ingredient refs), photos (Unsplash + Notion), system vs user recipes, public vs internal tags, favorites, search, meal/season/maxTime filters, «Con lo que tengo» (cook with what I have: 1–3 ingredients → ranked recipes + what is missing, basics excluded, GET /recipes/with-what-i-have), servings, diner scaler with culinary rounding, prepTime/cookTime/activeTime/totalTime, difficulty, equipment, allergens, notes/tips/substitutions/storage, yield, nutritionPerServing, imports and hero photos (see Recipe Import / Recipe Images), "Añadir al menú" sheet from the detail, edit pencil on the photo, sourceUrl/sourceType, hero image, RecipeCard, ServingsScaler. **Recipe detail "D · Luz y foto"**: tabs (Ingredientes · Pasos · Nutrición · Notas, `#hash`), sticky "Empezar a cocinar" action bar, tab bar hidden on the detail, desktop 50/50 split with sticky photo (`RecipeTabs`, `RecipeActionBar`, `useIsDesktop`). **Public catalogue** (catálogo público, recetas sin cuenta): `/recipes` signed out is the anonymous-readable list (no login) of system recipes — public chrome on the public grid, editorial header, only generic filters (no «Nueva receta», «Mis recetas», «Selección Mimoia», «Con lo que tengo»), waitlist CTA `CatalogueWaitlistCta` (`?ref=recetas`), in the sitemap — backed by the same `GET /recipes` endpoint via `optionalAuthMiddleware` — with a token it returns the full catalogue, without one it filters to `authorId IS NULL`. `/recipes-ona` 308-redirects to `/recipes`. **One recipe page** (página de receta pública, public recipe page): `/recipes/[id]` (+ cook mode) opens signed out for catalogue recipes with the public chrome (PublicNavbar + Footer, `RootShell`, `lib/recipeShell.ts`) and a waitlist CTA (`RecipeWaitlistCta`); private recipe signed out → «Esta receta es privada»; `/recipes-ona/[id]` 308-redirects to `/recipes/[id]`. Share «Pásalo» = title + `/recipes/<id>?ref=receta` (no text). Link previews / Open Graph / canonical / twitter card from `app/recipes/[id]/layout.tsx` `generateMetadata` (`lib/recipeMetadata.ts`). **SEO de recetas** (PRO-1077): `schema.org/Recipe` JSON-LD / structured data in the server HTML (recipe layout + `ServerHtmlOnly`, `lib/recipeJsonLd.ts`), recipes in `sitemap.xml` (`GET /recipes/sitemap`), book recipes (D-104) out of the sitemap and `noindex` (`isBookRecipe`, `fromBook`).

D-1028 (manifiesto de cocina): «Y si tienes más tiempo…» (`moreTime`, `more_time`, migración 0118) al final de «Preparación»; tiempo de preparación y de cocción en tarjeta, ficha y tarjetas del alta («Preparación 25 min · Cocción 40 min», 2026-12-03; `workTimeLabel`, `prepCookShort`).

**Source**: `apps/api/src/routes/recipes.ts`, `apps/api/src/middleware/auth.ts` (`optionalAuthMiddleware`), `apps/api/src/services/withWhatIHave.ts`, `apps/api/src/services/recipeScaler.ts`, `apps/api/src/services/recipeImageGenerator.ts`, `apps/api/src/services/recipeHouseImage.ts`, `apps/api/src/services/recipeImageCheck.ts`, `apps/api/src/services/recipeImageAudit.ts`, `apps/api/scripts/auditRecipeImages.ts`, `apps/api/scripts/generateRecipeImages.ts`, `apps/api/scripts/handAuthoredRecipes.ts`, `apps/api/scripts/applyRegeneratedRecipes.ts`, `apps/api/scripts/dedupSystemRecipes.ts`, `apps/api/scripts/linkSeedRecipeImages.ts`, `apps/api/scripts/fillSeedCatalogGap.ts`, `apps/api/src/seed/recipes.ts`, `apps/web/src/app/recipes/`, `apps/web/src/lib/routeAccess.ts`, `apps/web/src/components/recipes/`, `apps/web/src/hooks/useRecipes.ts`, `apps/web/next.config.ts` (`/recipes-ona` redirects), `apps/web/src/hooks/useUser.ts`, `apps/web/public/images/recipes/`

---

## [Cook now («Cocinar ahora»)](./cook-now.md)

«Cocinar ahora» tab, qué cocino (five phases, PRO-1105 to PRO-1109, all in): pestaña Cocinar `/cocinar` with the meal of now, the four questions, despensa confirmada, the proposal 1 + 2, «Cocinar esta», the sheet «¿Y las…?», «Con lo que tienes» and the pantry (`/profile/pantry` redirects); cook mode with menu context (`cookHref`, `?menu=&day=&meal=`): «Terminar» marks «✓ Comido» and goes back to /menu; e2e `cook-now.spec.ts`; essential and secondary ingredients (imprescindibles y secundarios, `recipe_ingredients.role`), substitutes (sustitutos, `substitute_ingredient_ids`), the automatic rule (regla automática: protein/cereal/legume, 15 % of the weight, optional/al gusto/pizca secondary, `autoIngredientRole`, `roleOf`), marks kept on edit and on «Hacer mi versión» (`carryIngredientMarks`, `ingredientMarksOf`), Cocina marks the catalogue (`GET /admin/recipes/ingredient-roles/pending`, `PUT /admin/recipes/:id/ingredient-roles`, `x-cocina-token` / `COCINA_WRITE_TOKEN`, only catalogue recipes, households' own recipes never reach the office), batch file `imprescindible` / `sustitutos`. Phase 2: the search (búsqueda: meal of now / comida de ahora, time fit with +20 % margin, pantry, staples, substitutes, missing essentials, «Solo lo que tengo» / «Sí, algo», order), `GET /cook-now/today`, `POST /cook-now/proposal`, `POST /cook-now/phrase` (Mimo's line, la frase de Mimo, `cook_now_phrase` cost billed to the household, outside the monthly cap), `POST /cook-now/choose` (puts it in the meal, moves the planned dishes / pasarlas a otro día), usage events `cook_now_proposed`, `cook_now_chosen`, `meal_cooked.fromMenu`. Keywords: cocinar ahora, qué cocino, pestaña Cocinar, despensa confirmada, imprescindible, secundario, sustituto, ingredient roles, x-cocina-token, cook-now.

**Source**: `packages/shared/src/types/ingredientRole.ts`, `packages/shared/src/cookNow.ts`, `apps/api/src/services/cookNow/`, `apps/api/src/routes/cookNow.ts`, `apps/api/src/services/ingredientRoles.ts`, `apps/api/src/routes/ingredientRoles.ts`, `apps/api/src/middleware/cocinaAuth.ts`, `apps/api/src/services/recipePersistence.ts`, `apps/api/src/services/catalogImport.ts`, `apps/web/src/app/cocinar/page.tsx`, `apps/web/src/components/cocinar/`, `apps/web/src/hooks/useCookNow.ts`

---

## [La receta del día](./recipe-of-the-day.md)

Recipe of the day / receta del día (PRO-1099, E-26): one published catalogue recipe per day (`recipes.featured_on`, unique, migration 0106; `featuredOn` in Cocina's batch file, Miguel sees it before it goes out, D-164.1), public `GET /recipe-of-the-day` and `GET /recipe-of-the-day/AAAA-MM-DD` (Madrid's today; «hoy no hay» → the last one, with its date; 404 `NONE`, 400 `INVALID_DATE`), social post pack / paquete para redes (title, short text built from the recipe, key ingredients, minutes, cuisine, credit, source link, recipe link), photo cut to 1080×1350 and 1200×630 (`/recipe-of-the-day/:date/photo/vertical|horizontal`, sharp; web relay `/receta-del-dia/<fecha>/foto/<formato>`), public page `/receta-del-dia` and `/receta-del-dia/<fecha>` with Open Graph / X card, in the sitemap, Mimo tool `get_recipe_of_the_day` (web chat and WhatsApp, D-051; warns it isn't picked for the household's allergies).

**Source**: `apps/api/src/services/recipeOfTheDay.ts`, `apps/api/src/routes/recipeOfTheDay.ts`, `apps/api/src/services/assistant/recipeOfTheDaySkills.ts`, `packages/shared/src/types/recipeOfTheDay.ts`, `apps/web/src/app/(public)/receta-del-dia/`, `apps/web/src/components/recipeOfTheDay/`, `apps/web/src/lib/recipeOfTheDay.ts`

---

## [Cooking Mode](./cooking-mode.md)

Hands-free fullscreen cook-along, step-by-step UX, per-step countdown timers, multiple concurrent timers, vibration + chime on timer fire, swipe between steps, ingredient checklist, inline scaled ingredient chips, temperature/technique badges, Wake Lock screen-on, live diner re-scaling inside cooking mode, «Mimo, manos libres» hands-free button (keeps listening through silences until turned off or leaving cook mode), exits cleanly without mutating the recipe, "Empezar a cocinar" entry point.

**Source**: `apps/web/src/app/recipes/[id]/cook/page.tsx`, `apps/web/src/components/cooking/` (`CookingShell`, `StepCard`, `StepTimer`, `ChecklistPanel`), `apps/web/src/hooks/useWakeLock.ts`, `apps/web/src/hooks/useStepTimers.ts`, `apps/web/src/lib/mimoHandsFree.ts`

---

## [Ingredient Auto-Create](./ingredient-auto-create.md)

USDA-backed flow that lets users add a missing ingredient without leaving the recipe form. `GET /ingredients/suggest` returns Foundation/SR Legacy candidates + per-100 g nutrition, `POST /ingredients/auto-create` persists with full nutrition + inferred allergens. Fuzzy dedupe (Levenshtein ≤ 2 on normalized names), Branded entries filtered out, Spanish-to-English query translation, "Crear sin nutrición" escape hatch. Same pipeline reused by the photo extractor and `apply:recipes --auto-create-missing`.

**Source**: `apps/api/src/services/ingredientAutoCreate.ts`, `apps/api/src/routes/ingredients.ts` (`/suggest`, `/auto-create`), `apps/api/src/services/ingredientLineMatch.ts` (`/match-lines`, `/ensure`), `apps/web/src/hooks/useIngredients.ts`

---

## [Roles & Authorization](./roles.md)

Two-role system: `user` (default) + `admin`, plus `reviewer` (revisora of La mesa de la Yaya, `REVIEWER_EMAILS`, `requireReviewer`). Admin role is bootstrapped via `ADMIN_EMAILS` env var — on every login the server reconciles role to env. `requireAdmin` middleware extends `requireAuth` and checks both `role === 'admin'` and `suspended_at IS NULL` per request. Suspended users get 403 with `code: 'SUSPENDED'`. JWT payload only carries `userId`; role is fetched from DB to avoid stale tokens. Frontend auth context exposes role for navbar gating; server still enforces. Read-only `x-metrics-token` exception on fifteen aggregate GETs (pinned by `tokenRoutes.test.ts`). Per-email feature switches (interruptor por email): `BASKET_EXTENSION_EMAILS` for «Enviar a <cadena>» (undo never checks it), `RED_TIENDAS_EMAILS` for the Red de tiendas v2 (same rule, `services/emailAllowList.ts`).

**Source**: `apps/api/src/db/schema.ts` (`users.role`, `users.suspended_at`), `apps/api/src/middleware/auth.ts` (`requireAuth`, `requireAdmin`), `apps/api/src/middleware/metricsAuth.ts`, `apps/api/src/config/env.ts` (`ADMIN_EMAILS`, `BASKET_EXTENSION_EMAILS`, `RED_TIENDAS_EMAILS`), `apps/api/src/services/basketExtension.ts`, `apps/api/src/services/emailAllowList.ts`, `apps/web/src/lib/auth.tsx`

---

## [Admin Dashboard](./admin-dashboard.md)

Admin-only page at `/admin` (renamed from `/curator`, gated by `requireAdmin`). Tabs: catalog gaps (sin USDA, sin pasillo, sin densidad, sin peso por unidad, alérgenos sugeridos), system recipes con kcal=0, regen output, **Recetas pendientes** (`/admin/recetas`: catalogue drafts by batch, publicar / descartar, import a Cocina batch JSON in the background — see Catalogue import), **Usuarios** sub-tab, **Auditoría** sub-tab. Reuses the ingredient auto-create modal's USDA flow (manual search + Spanish translations + BEDCA fallback + LLM estimation). Old `/curator` URL kept as a 301-redirect for back-compat.

**Source**: `apps/api/src/routes/admin.ts`, `apps/web/src/app/admin/`, `apps/web/src/hooks/useAdmin.ts`

---

## [My Recipes](./my-recipes.md)

User-scoped recipe curator at `/recipes/mias` («Mis recetas», in the Recetas tab since PRO-1202). Lists recipes where `authorId === user.id`, filters for quality gaps (sin nutrición, sin equipo, ingredientes pendientes de revisar — entries with note 'añadido automáticamente'), edit / delete from each row's "···" sheet, counts strip, future "veces cocinada" + calificación propia. No catalog editing or user management — those are admin-only.

**Source**: `apps/web/src/app/recipes/mias/page.tsx`, `apps/web/src/components/recipes/MyRecipesSection.tsx`, `apps/web/src/hooks/useMyRecipes.ts`, `apps/api/src/routes/users.ts` (recipes-curator/gaps endpoint)

---

## [Business Metrics & Cost Ledger](./metrics.md)

`GET /admin/metrics?weeks=8` for the Dirección / Finance agents: weekly active households, resolved weeks (menu for the week + shopping-list use that week or the weekend before), new households, signup cohorts with W1–W4 retention, cost per active household (EUR) by provider and feature, ISO weeks on the Europe/Madrid clock, KPIs, activation, retention, unit economics. Auth: admin JWT or read-only `x-metrics-token` = `METRICS_READ_TOKEN` (GET only, 405 METRICS_TOKEN_READ_ONLY otherwise; also opens /admin/usage, /admin/errors, /admin/waitlist, /admin/price-survey, /admin/feedback, /admin/assistant-reviews/flags, /admin/catalog-wishes, /admin/extension-gaps and /admin/extension-sends (huecos y envíos de la extensión del navegador, nombre recortado: regla, catálogo o tecleado; `duracionMs`; `days` 1–90), /admin/newsletter/stats, /admin/menu-planner/comparison, /admin/menu-planner/gemelos, /notices/afina/stats; with the token, user text comes out as counts and closed lists (routes in the shape of real templates), `services/agentView.ts`; the two extension routes crop for everyone in `services/basketExtension.ts`; disabled when unset); admins/suspended excluded unless `includeInternal=1`. Cost ledger `cost_events` (one row per paid provider call: Anthropic Claude, OpenAI transcription (WhatsApp voice notes, Mimo's voice), ElevenLabs read-aloud, Meta WhatsApp templates, AIKIT images; historical Realtime voice rows; user, household, feature, model, units, micro-euros; fire-and-forget; AsyncLocalStorage attribution), `activity_events` (shopping check / in-stock / add), price table `config/pricing.ts` with `COST_PRICE_OVERRIDES` and `ADVISOR_EUR_PER_USD` FX, `getUserMonthlySpendEur` for budget limits, UNVERIFIED prices, migration 0033, `errors` block (7-day summary of the in-house error tracker; the same token also opens `GET /admin/errors`). Product analytics / eventos de uso: `usage_events` (migration 0045, own table, no third party), `trackEvent` fire-and-forget, `props` sanitised (no free text), events signup_completed, onboarding_completed, first_steps_completed/skipped, menu_generated, meal_swapped, shopping_list_viewed, shopping_item_checked, recipe_imported (source url/photo/whatsapp_photo/whatsapp_url/social), recipe_created, cook_mode_started (also `POST /usage/cook-mode-started` when web cook mode opens, PRO-188), meal_cooked (also `mark_meal_eaten` eaten: true, `via: eaten`), mimo_message (channel web/whatsapp/voice), whatsapp_linked, shop_order_prepared, carrefour_click (botón «Hacer este pedido en Carrefour.es» on the súper card of /compra, PRO-84), basket_extension_sent / basket_extension_undo (cesta enviada a la extensión del navegador y deshecha; not passive, they make a household active; props lineas, tabla, busqueda, fallidas, ok, error, bajoMinimo, manual), app_opened_installed (passive; `POST /usage/app-opened`, device android/ios/desktop, once per household and day); installed PWA / app instalada and push notifications on (avisos activados, `push_subscriptions`) per device in `/admin/metrics` weekly (`installedAppHouseholds`, `pushEnabledHouseholds`, PRO-83); web middleware `trackUsageRoutes` + Mimo skill runner `recordSkillUsage`, `x-mimoia-internal` header avoids double counting; `GET /admin/usage?days=28` daily/weekly counts, active households (DAU/WAU), activation funnel (signup → first menu → shopping list → cooked → active week 2), 180-day retention purge in the scheduler tick.

**Source**: `apps/api/src/routes/metrics.ts`, `apps/api/src/middleware/metricsAuth.ts`, `apps/api/src/services/businessMetrics.ts`, `apps/api/src/services/usageEvents.ts`, `apps/api/src/services/basketExtension.ts` (`loadBasketGaps`, `loadBasketSends`), `apps/api/src/services/usageReport.ts`, `apps/api/src/db/migrations/0045_usage_events.sql`, `apps/api/src/services/costLedger.ts`, `apps/api/src/services/activityEvents.ts`, `apps/api/src/config/pricing.ts`, `apps/api/src/db/migrations/0033_cost_ledger.sql`

---

## [Uso de cada función por hogar](./feature-usage.md)

PRO-1023 (D-122, punto 4): catálogo de funciones en código, una entrada por truco (`FEATURE_CATALOG`: id, nombre, `accion` | `ajuste`, por hogar o persona, qué `usage_events` cuentan), y tabla `household_feature_usage` (primera vez, última vez, `uses_30d`, `uses_total` y `counted_until` por hogar o persona y función) que rellena cada noche, desde la 01:00 de Madrid, una pasada del planificador sobre los eventos de ayer. Una acción suma un uso por evento; un ajuste, una vez por semana en que actuó. `uses_total` sigue después de la purga de 180 días de los eventos. Solo cifras y fechas; CASCADE con el hogar y con la cuenta.

**Source**: `packages/shared/src/constants/featureCatalog.ts`, `apps/api/src/services/featureUsage.ts`, `apps/api/src/services/notificationScheduler.ts`, `apps/api/src/db/schema.ts` (`householdFeatureUsage`), `apps/api/src/db/migrations/0097_household_feature_usage.sql`, `apps/api/src/tests/featureUsage.test.ts`, `apps/api/src/tests/featureUsage.smoke.ts`

---

## [Error Tracking (in-house)](./errors.md)

Own error tracker, Sentry alternative with no third party: `app_errors` grouped table (fingerprint = kind + normalised message + top stack frame; count, first/last seen, sample stack/path, release, browser family, last user, resolved), client errors from the web (`window.onerror`, `unhandledrejection`, `error.tsx` / `global-error.tsx` boundaries "Algo se ha torcido", `navigator.sendBeacon` / keepalive fetch to public `POST /client-errors`, 8 KB cap, per-IP 30/min, dedupe per page load, ≤ 10 reports per page, off in dev unless `NEXT_PUBLIC_ERROR_REPORTING`), API 5xx capture (route pattern, console.error capture via AsyncLocalStorage, error middleware, `unhandledRejection`), scrubbing (emails, phones, IPs, JWT, Bearer, query strings, SQL params, tokens), write throttle / coalescing, `GET /admin/errors` for Mimoia HQ agents (admin JWT or `x-metrics-token`), `POST /admin/errors/:id/resolve` (audited), `errors` block in `/admin/metrics`, migration 0036.

**Source**: `apps/api/src/services/appErrors.ts`, `apps/api/src/routes/appErrors.ts`, `apps/api/src/middleware/errorCapture.ts`, `apps/api/src/db/migrations/0036_app_errors.sql`, `packages/shared/src/types/clientErrors.ts`, `apps/web/src/lib/errorReporter.ts`, `apps/web/src/app/error.tsx`, `apps/web/src/app/global-error.tsx`

---

## [Menu probe (sonda diaria del menú)](./menu-probe.md)

Daily GitHub Actions probe (PRO-396): signs in to staging and production with its own test account, generates next week's menu, times it; ROJO if it fails, comes back empty or takes > 30 s. JSON result without personal data (entorno, segundos, ok, fecha, semana, tope, motivo) as artifacts `menu-probe-staging` / `menu-probe-production`; staging signs up a throwaway account with the smoke invitation; production needs `PROBE_USERNAME` / `PROBE_PASSWORD` in the `menu-probe-production` environment.

**Source**: `apps/api/src/services/menuProbe.ts`, `apps/api/scripts/menuProbe.ts`, `docs/workflows/menu-probe.yml`

---

## [Admin Audit Log](./admin-audit-log.md)

Append-only `admin_audit_log` table — every successful admin mutation lands here. Action codes (`ingredient.create/update/remap`, `recipe.update/delete`, `user.suspend/unsuspend`, `user.reset_password.generate`, `catalog_draft.publish/discard/restore`, `catalog_batch.publish`, `catalog_import.start`, `catalog_collection.import`, …). Payload is a JSONB before/after diff. Browseable from the "Auditoría" sub-tab in `/admin` with filters by admin and action code, paginated 50/page. Reset-token secrets never appear in payloads (only `token_id` + `expires_at`). Action codes are stable forever — never renamed.

**Source**: `apps/api/src/db/schema.ts` (`admin_audit_log`), `apps/api/src/services/auditLog.ts`, `apps/web/src/app/admin/sections/AuditLogSection.tsx`

---

## [User Management](./user-management.md)

Admin sub-tab at `/admin` → "Usuarios": paginated list (search by username/email, filter "solo suspendidos"), per-user detail panel (profile, restrictions, registration date, counts), **suspend** / **unsuspend** with confirm modal, **generar enlace de reset** (24 h one-time token, link copied to clipboard, admin sends manually — no automated email). Suspending an admin is allowed but logged. Out of scope v1: delete user, edit user profile, impersonate. Public `/reset?token=X` consume page.

**Source**: `apps/api/src/db/schema.ts` (`password_reset_tokens`), `apps/api/src/routes/admin.ts` (users endpoints), `apps/api/src/services/passwordReset.ts`, `apps/web/src/app/admin/sections/UsersSection.tsx`, `apps/web/src/app/(auth)/reset/page.tsx`

---

## [Nutrition](./nutrition.md)

Per-serving nutrition (kcal, protein, carbs, fat, fiber, salt), per-ingredient catalog with USDA FoodData Central (FDC) mapping via `fdcId`, per-100 g nutrition columns directly on the `ingredients` table (no separate `ingredient_nutrition` table), density (g/ml), unitWeight (g/u), recipe-level aggregation cached on save, allergen tags (gluten, lactosa, huevo, frutos secos, soja, pescado, marisco, sésamo, sulfitos…), "sin gluten" filtering, advisor + menu generator consume real nutrition, USDA seed cache.

**Source**: `apps/api/src/services/nutrition/`, `apps/api/src/seed/usda.ts`, `apps/api/src/db/schema.ts` (per-100 g columns on `ingredients`)

---

## [Recipe Quality](./recipe-quality.md)

Lint validator for recipe data integrity, blocks save on missing ingredients in steps (whole words, singular/plural, homographs in context — «pulpa», «pero», «dorada» adjective, the verb «pasas», «pasta» as a batter; water and salt never need listing; «pollo» with «muslos de pollo» counts as listed), meat, fish, shellfish or allergens named in a step and not listed (`STEP_DIET_INGREDIENT_NOT_LISTED`, PRO-268, own word list, «chorizo», «huesos»; catalogue pass `auditStepDietMentions.ts` → report for Cocina), orphan ingredients, out-of-range gramajes per serving (dressing minimums for sofrito vegetables, milk, oil), broken `ingredientRefs`, time-sum inconsistency, public/internal tag leakage. Warnings for nutrition gaps, missing density, suspicious kcal. **Shoppability** (`BUY_NO_QUANTITY`, `BUY_GENERIC`, `BUY_NEEDS_CHOICE`, `BUY_NEEDS_WEIGHT`): ingredients the shopping list / shop orders can't use (al gusto, ternera sin corte, hierbas genéricas, panceta en unidades) → `shoppingIssues` on the recipe detail, "Para hacer la compra" card. Same lint runs on user save, on photo extraction, and on the LLM regeneration pipeline. Curator script: `applyRegeneratedRecipes.ts` (human-reviewed apply; the LLM generator `regenerateRecipes.ts` was removed in PRO-1316). Per-ingredient sanity ranges.

Identidad (D-1028): cuatro notas (rica, tiempo de trabajo, sana, nuestra), receta de diario de más de 30 min de trabajo sin versión rápida; aviso `LONG_WORK_NO_MORE_TIME`.

**Source**: `apps/api/src/services/recipeLint.ts`, `apps/api/src/services/stepDietMentions.ts`, `apps/api/scripts/auditStepDietMentions.ts`, `apps/api/src/services/recipeShoppability.ts`, `apps/web/src/components/recipes/ShoppingIssues.tsx`, `apps/api/scripts/applyRegeneratedRecipes.ts`

---

## [Menú inteligente](./smart-menu.md)

Smart menu / planificador de la semana con IA (D-087), built in the shadow: reglas de una semana bien hecha (COC-14) as checks, `scoreWeek` — legumbre de cuchara ≥ 2, pescado 2–3, misma proteína a mediodía y cena, platos repetidos salvo sobras o táper (PRO-238), aprovechar ingredientes, cenas ligeras, temporada (PRO-254); definiciones de Cocina por gramos por ración, mismo plato por ingrediente principal + tipo, queso como familia, y reglas blandas verdura diaria, carne roja ≤ 2, fritos ≤ 2, lo largo los días con tiempo (PRO-280); planificador a la sombra con Claude Opus 5.5 (candidatas, comprobador fijo de alergias/dietas/vetos/equipo/tiempo/repetidos/día flojo, `menu_plans`, coste `menu_planner`, `MENU_PLANNER_SHADOW`, PRO-255); la línea de por qué de cada plato («Por qué te lo propongo», `RecipeDish.why`, Mimo lo cuenta, PRO-259); la semana se piensa el sábado por la noche por lotes (Message Batch a mitad de precio, `menu_planner_runs`, PRO-258); comparación a ciegas A/B para los hogares de prueba (`/menu/:menuId/a-ciegas`, `menu_blind_votes`, `/admin/menu-planner/comparison`, PRO-256); prueba única a ciegas con la suscripción: en staging con `MIMO_REMOTO=1` el planificador lo contesta la oficina por la cola de Mimo remoto, y gemelos de los hogares reales sin IA (`/admin/menu-planner/gemelos`, alergias sorteadas, combinaciones de 3 hogares o más, script `seedPlannerTwins.ts`, PRO-390).

**Source**: `apps/api/src/services/weekRules.ts`, `apps/api/src/services/menuPlanner.ts`, `apps/api/src/services/menuPlannerShadow.ts`, `apps/api/src/services/menuPlannerWeekly.ts`, `apps/api/src/services/blindComparison.ts`, `apps/api/src/routes/blindComparison.ts`

---

## [Menus](./menus.md)

Weekly meal planning, menu generation algorithm using cached `nutritionPerServing`, recipe matcher, slot regeneration, meal locking, calorie targets, BMR, season detection, favorites boost, no-repeats, week navigation, WeekStrip day strip, "D · Luz y foto" layout, featured-meal photo hero, "Empezar a cocinar", meal "···" sheet (Vetar, Tipo, Fijar, Comensales, Quitar), week "···" sheet (Regenerar semana, Compartir, Vaciar semana, Vista semana, Historial), mobile Vista semana (`WeekGridView`: each row's «···» opens the same meal sheet as Vista día, PRO-1178; no «Aleatorio», «Bloquear», «Quitar slot»), desktop "La semana" grid (opción C: one row per meal — comida, cena, desayuno, merienda — with a photo cell per day, lunch and dinner the same size, `weekMealRows`, dashed «no hay» cells, selected day tinted down its column; click a cell = show that day in the hero row; lunch and dinner in the hero row's photo places), absent meals («El viernes no hay comida», `absentMeals`), «Añadir comida al jueves», «Son sobras de otro día» on a dish already in the menu (`variant: 'cooked'`), drag and drop move-slot (any dish, written ones too, hero row included), editorial photo-less cover, menu history, day index 0-6 (Monday-Sunday), household-weighted scaling (`adults + 0.5 × kidsCount`), catalogue quality gate / auditoría del catálogo (recipes without steps, too few ingredients, quantities per serving out of range skipped by the generator, PRO-73), comidas fijas / fixed meals («Fijo: …», `fixedMeals` in the plantilla, items per person to the shopping list, PRO-218), menú del comedor escolar / school lunch menu (photo or PDF, `school_lunches`, dinner doesn't repeat the lunch group, `/profile/casa/cole`, PRO-224), festivos / public holidays as weekend (comunidad autónoma `region`, BOE table 2026–2027, «El jueves es festivo», PRO-226).

D-1028: 30 minutos de trabajo como mucho por defecto (`EVERYDAY_WORK_MINUTES`, `workCapForSlot`, `slotWorkCap`, `withWorkCapFallback`), ocasión especial (festivo, invitados, elegido a mano); «Esta semana: 2 h 40 min de cocina» (`WeekCookingLine`, `weekWorkMinutes`).

D-1037 «Lo que ya cocináis»: menú 90/10 desde el repertorio de la casa (solo «A menudo»/«A veces», 4 recetas o más; `REPERTOIRE_SHARE`, `REPERTOIRE_MIN_CHOSEN`, `NEW_IDEAS_PER_WEEK`, `reserveNewIdea`, `repertoireRestsToday`, `servedShare`), idea nueva de diario o «Nunca, pero me apetece», formas de cocinar ×1,5 (`FORMAT_WEIGHT`, `fitsCookingFormats`); recetas de diario / para descubrir: 1 a la semana (antes 2), las recetas propias nunca son descubrimiento; alérgenos dudosos fuera del generador con dieta en casa. Baraja variada (2026-12-03): una familia por receta (`deckFamily`), parecidos por turnos entre los platos dichos, tope por familia, un tercio de variedad; seis respuestas: «Mejor en fin de semana» (`weekend`, sábado y domingo), «No, pero podría comerlo a menudo» (`want`), «No, pero me apetece de vez en cuando» (`wantSometimes`), legumbres, legumbre.

Semana tipo / semana habitual / lo que soléis comer cada día / huecos / «no hay» / por turnos / cada 2 semanas / juntos / tipos de plato / `DISH_TYPES` / `dish_types` / `dishTypesOf` / receta concreta / algo fijo sin receta / táper de la cena / `household_week_types` / `GET /households/me/week-type` / `PUT /households/me/week-type/:day/:meal` / migración de la plantilla, comidas fijas, días de táper y platos fijos (D-182) → `apps/api/src/services/weekType.ts`, `weekTypePlan.ts`, `packages/shared/src/types/weekType.ts`.

Registro de cambios del menú / menu edits / `menu_edits` (swap, add, remove, ban, skip_day, move, leftover, freezer; quién user/mimo; canal web/whatsapp; `GET /menu/:menuId/edits`; señal de la ficha viva, PRO-149) → `apps/api/src/services/menuEdits.ts`.

Restricciones y dieta / alergias / vegetariano / vegano / sin cerdo / sin alcohol / halal / musulmán / comida halal / arak / gelatina / manteca (`compileRestrictions`, `violatesRestrictions`, `nameIsHaram`, `nameHasAlcohol`; halal chip, musulmán → halal, carne halal en el pedido a la carnicería) → `apps/api/src/services/dietaryRestrictions.ts`.

Cuando cambia una receta / receta editada o borrada en un menú guardado / alérgenos nuevos / «Esta receta ya no está» (re-check of saved menus from today on against the household's allergies and diet, replaced dish with «En lugar de …», `replaced`, PRO-345) → `apps/api/src/services/menuRecipeRecheck.ts`.
Cuando cambian las alergias o la dieta / alergia guardada después del menú / consentimiento de salud dado tarde / «No encaja con las alergias o la dieta de casa» (review of the household's saved menus from today on when someone saves restrictions or gives the consent, re-pick like «Cambiar», `restrictionConflict` warning, `reviewHouseholdMenus`, `menuSlotPick.ts`, PRO-364) → `apps/api/src/services/menuRestrictionsReview.ts`.

**Source**: `apps/api/src/routes/menus.ts`, `apps/api/src/services/menuGenerator.ts`, `apps/api/src/services/recipeMatcher.ts`, `apps/api/src/services/catalogRecipeAudit.ts`, `apps/api/scripts/auditCatalogRecipes.ts`, `apps/web/src/app/menu/`, `apps/web/src/components/menu/`, `apps/web/src/hooks/useMenu.ts`

---

## [Shopping](./shopping.md)

Auto-generated shopping list, unit-aware ingredient aggregation (g/ml/u/cda/cdita), unit conversion via `density`/`unitWeight`, aisle grouping (produce/proteínas/lácteos/panadería/despensa/congelados), household-weighted scaling (`adults + 0.5 × kidsCount`) over `recipe.servings`, optional ingredient handling, regenerate endpoint, check-off items, pantry stock manager, inStock toggle, export to clipboard, list vs stock tabs, progress bar. **PR 10A:** manual free-text items (`kind: 'manual'`, `ingredientId: null`), per-item `pricePerUnit`, weekly-total banner powered by the pure `computeListTotal` reducer. **PR 10B:** household recurring staples — `household_staples` table (per-household, soft-toggleable via `active`); the aggregator pre-pends every active staple to every fresh + regenerated list (dedup'd by name via `mergeStaplesIntoItems`); regenerate now preserves manual items + re-applies staples. REST: `POST /shopping-list/:id/items`, `PATCH /shopping-list/:id/item/:itemId`, `DELETE /shopping-list/:id/item/:itemId`, `GET /shopping-list/:id/totals`, `GET / POST /staples`, `PATCH / DELETE /staples/:id`. **PRO-218:** comidas fijas add their items per person × diners (`sumFixedItems`, own «Otros» lines or joined to a catalogue ingredient).

**Source**: `apps/api/src/routes/shopping.ts`, `apps/api/src/routes/staples.ts`, `apps/api/src/services/shoppingList.ts` (incl. `computeListTotal`, `mergeStaplesIntoItems`), `apps/api/src/services/staplesStore.ts`, `apps/api/src/db/schema.ts` (`householdStaples`), `apps/api/src/db/migrations/0014_pr10b_household_staples.sql`, `apps/web/src/app/shopping/`, `apps/web/src/components/shopping/` (incl. `ShoppingExtensions.tsx`), `apps/web/src/hooks/useShopping.ts`, `apps/web/src/hooks/useStaples.ts`, `apps/web/src/app/profile/staples/page.tsx`

---

## [Compra en mis tiendas](./shop-orders.md)

"Hazme la compra" without any supermarket API: the household's own shops (`household_shops`: frutería, carnicería, pescadería, supermercado, otra; WhatsApp / email / web / teléfono; recoger o a domicilio) and per-shop orders (`shop_orders`, status draft → sent → quoted → approved → closed/cancelled, lines as JSONB snapshot). `POST /shop-orders/prepare` rebuilds the 7-day list and routes each pending line by name/aisle (fish → pescadería, meat → carnicería, produce → frutería, packaged → súper), skipping pantry basics (cda/cdita, sal, aceite, especias) and lines already in an open order. Order written in the customer's voice ("Hola, soy Miguel. Os paso un pedido…"), fish asked in clean weight with FAO whole-weight conversion (merluza ÷0.53), accents restored on catalogue names; handed over as `wa.me` / `mailto` / web checklist with El Corte Inglés per-product search links. Shop reply pasted or forwarded → Claude parse + pure normaliser → per-line OK / Revisar / No hay (±10 % vs the user's own or the shop's last €/kg, wild "lonja" fish always to approval, substitutes and different quantities to the user, "no hay" dropped never substituted) + cap "hasta X €" (only proposed from precise prices). Approve → confirmation message + `price_memory`; close → ticks the list. Public side-effect-free short links `GET /shop-orders/link/:token` + web `/c/[token]` redirect. Mimoia never messages a shop nor handles money. **v1.1 buy rules** (`@ona/shared` buy/rules + convert): ~150 curated "cómo se compra" rules (pieza/peso/envase, cabeza/manojo/bandeja, minimums, medio melón, choices serrano/ibérico remembered in `household_buy_prefs`, súper packs, "probablemente lo tienes", El Corte Inglés search text), compounds split, duplicates merged, blockers (choice / amount / address), pickup vs delivery per order with address + ETA question, delivery minimum per shop, add before sending (`PATCH { add }`, `edit_shop_order`), recipe notes carried into the list; migration 0038. Pages `/compra`, `/compra/tiendas`; skills `manage_shops`, `prepare_shop_orders`, `register_shop_reply`, `approve_shop_order`, `close_shop_order`, `get_shop_orders`; migration 0034. Botón «Hacer este pedido en Carrefour.es» on the súper card (search link per line on carrefour.es, no affiliation, click counter `carrefour_click`, PRO-84). **Enviar a la extensión del navegador** (experimento cerrado, interruptor por email `BASKET_EXTENSION_EMAILS`, `NEXT_PUBLIC_BASKET_EXTENSION_ID` con uno o varios ids, una extensión por cadena, `parseExtensionIds`, `extensionForHost`): botón «Enviar a <cadena>» en la tarjeta del súper, extensión de Chrome / del navegador (repo privado), `chrome.runtime.sendMessage`, `ping` con `hosts` y `etiqueta`, protocolo 1 (`BASKET_EXTENSION_PROTOCOL`), la cesta del súper (`buildExtensionBasket`, claves `l3` / `l3.2`, gramos, piezas, texto de búsqueda) sumada al carro de la cadena con la sesión del usuario, sin credenciales ni pago; líneas fusionadas con grupos (`members`, `orderMembers`: genérico, gramos al mezclar unidades, gana lo pesable, nombre más corto, sin cantidad); resultado por línea (tabla / búsqueda «Revísalo» / sin confirmar / no han entrado), total del carro, pedido mínimo (bajo mínimo), «Abrir el carro», «Lo que añadió Mimoia», deshacer («Quitar lo que añadió Mimoia», «Ya lo he quitado yo», «Envío deshecho»), «Ya está pedido» tacha solo lo que entró; `shop_orders.extension_result` (migración 0073, `envioId`, `repetido`, deshechos, foto `cesta` con el origen de cada línea, `duracionMs`); rutas `GET /shop-extension/status`, `POST /shop-orders/:id/extension-result`, `POST /shop-orders/:id/extension-undo`, huecos de la tabla `GET /admin/extension-gaps` y un registro por envío `GET /admin/extension-sends` (token de métricas, sin texto tecleado); eventos `basket_extension_sent` / `basket_extension_undo`.

**Red de tiendas** (en pruebas): see [Red de tiendas](./red-tiendas.md).

**Source**: `packages/shared/src/types/shopOrders.ts`, `packages/shared/src/utils/shopFormat.ts`, `packages/shared/src/types/basketExtension.ts`, `packages/shared/src/buy/extensionBasket.ts`, `apps/api/src/services/shopOrders/`, `apps/api/src/services/basketExtension.ts`, `apps/api/src/routes/shopOrders.ts`, `apps/api/src/services/assistant/shopOrderSkills.ts`, `apps/api/src/db/migrations/0034_shop_orders.sql`, `apps/api/src/db/migrations/0073_shop_order_extension_result.sql`, `apps/web/src/app/compra/`, `apps/web/src/app/c/[token]/route.ts`, `apps/web/src/components/compra/` (`ExtensionOrder.tsx`), `apps/web/src/hooks/useShopOrders.ts`, `apps/web/src/hooks/useBasketExtension.ts`, `apps/web/src/lib/basketExtension.ts`

---

## [Red de tiendas](./red-tiendas.md)

Red de tiendas v2, en pruebas (tramo 1a, interruptor por email `RED_TIENDAS_EMAILS`, D-165): Mimoia's own shops (`red_shops`: frutería, carnicería, pescadería, never supermarkets), 10 % cedido (5 % de descuento al hogar ya aplicado (discount), 5 % de comisión, `red_settings`, cuentas en céntimos, `services/red/money.ts`). Código postal del hogar (`households.postal_code`), tienda propia primero (`pickShopForKind`), pregunta de una vez «¿a la Red o al súper?» (`red_choices`, también al quitar la copia), asignación sola sin súper (ranking: mismo código postal, reparto, antigüedad), fase 1 halal / alergias, copia en `household_shops` (`origin red`, una por tipo, no editable `RED_SHOP`), tienda propia unida por su WhatsApp (`red_shop_id`, se desune al cambiar WhatsApp o tipo), un código postal nuevo revisa las copias (postal code). Tarjeta `RedOrderCard` («−5 % ya descontado», previsto, «como mucho» con techo por línea y redondeo al euro, `MAX_TOO_LOW`, `NO_DELIVERY`), «Pedir» (`POST /shop-orders/:id/order`: `MAX_CHANGED`, `TERMS_CHANGED`, `BLOCKED`, `EMPTY`, `RED_SHOP_UNAVAILABLE`), nunca por WhatsApp (`RED_ORDER`), estados `ordered`…`incident`, cancelar hasta `accepted` (`RED_HOUSEHOLD_CANCELLABLE`). Interruptor apagado o paso de la Red caído: las copias no salen (`draftableShops`). `/red/status`, `/red/postal-code`, `/red/choice`; enlace `/c/` a `/compra?pedido=`; Mimo da el enlace («míralo y pídelo en la app»), la descripción de la herramienta no nombra la Red; `scripts/redTestShops.ts` (tiendas de prueba, nunca en producción). Aún no: cobro, enlace de la tienda (tramo 1b), alta (2), Stripe (3), WhatsApp a tiendas (4), facturas (5).

**Source**: `packages/shared/src/types/red.ts`, `apps/api/src/services/red/`, `apps/api/src/services/emailAllowList.ts`, `apps/api/src/routes/red.ts`, `apps/api/src/services/shopOrders/store.ts`, `apps/api/scripts/redTestShops.ts`, `apps/api/src/db/migrations/0105_red_tiendas.sql`, `apps/web/src/hooks/useRed.ts`, `apps/web/src/components/compra/RedOrderCard.tsx`, `apps/web/src/components/compra/RedPrepareNotes.tsx`

---

## [Advisor](./advisor.md)

AI chat assistant named Mimo (of Mimoia; `ASSISTANT_NAME`, persona "Hola, soy Mimo, de Mimoia", renamed 2026-10-08), floating companion on every signed-in page (D-023: `MimoButton` with the brand spoon as Mimo's face, `MimoPanel` bottom sheet < lg / 400 px right column at lg+ with `--mimo-panel-width`, per-page suggestions, «Empezar de nuevo», conversation kept across navigation in sessionStorage `mimo.chat.v1`, pages refresh after `actionTaken`, no «Asesor» tab, `/advisor` → `/menu?mimo=1`), page context (`context.path` → hidden «Pantalla actual» note, `pageContext.ts`, recipe named only if `canViewRecipe`), chat modes text / voice / onboarding, AI disclosure (EU AI Act art. 50: permanent caption in the Mimo panel, first WhatsApp messages — `AI_DISCLOSURE*` in `@ona/shared`), function calling, 64 skills total (7 shop-order skills — manage_shops, prepare_shop_orders, edit_shop_order, register_shop_reply, approve_shop_order, close_shop_order, get_shop_orders; 24 UI-parity skills over the app REST API: meal notes "cenamos fuera", skip day, multi-dish, servings, lock, move, ban, leftovers, shopping items, staples, pantry, cook log, recipe notes/rating, cookbooks, profile restrictions, weekly template, household invite), resolutive mode (all requests per turn, "Hecho:" replies, explicit request beats stored dislike, refusal guard), multi-round tool loop (up to 6 rounds/turn), Claude Opus 5.5 (one `CLAUDE_MODEL` for every product call, PRO-232; adaptive thinking, effort medium; Sonnet 5.5 from 2026-10-12, Haiku 4.5 before), cooking knowledge (answers how-to questions without the catalogue), cacheable prompt (instructions vs user context), tool trace per turn (⟦hecho: …⟧ in WhatsApp history, daily review sees inputs/results), truncation retry, refusal fallback, health questions (PRO-62: `HEALTH_RULE` — Mimo no es médico, deriva al pediatra o al médico ante bebés, diabetes, tensión o síntomas, «Mimoia no sustituye a un profesional sanitario», nada de glucosa ni insulina; `health_talk` flag; live eval `scripts/evalHealthAnswers.ts`), tools per channel, memory list merge, unverified-claim flag (no forced rewrites), import_recipe_from_url (share a recipe link → saved recipe), menu/recipe reads (get_todays_menu, get_weekly_menu — the whole week, get_recipe_details, get_weekly_nutrition, get_shopping_list, suggest_recipes, search_recipes, get_my_recipes, get_menu_history, scale_recipe), WhatsApp-first sign-up (complete_onboarding, first steps in the chat, «¿Dónde quieres hablar con Mimo?» on /onboarding), mutations (generate_weekly_menu, swap_meal, toggle_favorite, mark_meal_eaten, create_recipe, edit_recipe, recipe_variation, mark_in_stock, check_shopping_item, update_household, add_recipe_to_mine), pantry (get_pantry_stock), advice grounded in Mimoia's cooking principles (`kb/principios-mimo.md`, «Cómo cocina Mimoia», PRO-67; nutrition_advice, evaluate_food_health, suggest_substitution, get_variety_score, get_eating_window, cook_with_what_i_have — «tengo X y Y, ¿qué hago?», get_week_balance — kitchen balance of the week in cooking words, no health claims), and cooking-mode voice control (start_cooking_mode, set_timer, cooking_step). One brain for typing and talking: voice input (record → `POST /stt` → chat `mode: 'voice'`), read-aloud (`POST /tts`, ElevenLabs, browser fallback), «Manos libres», Spanish, conversation history, `useMimo`, `useRecorder`, `useVoice`, suggested prompts, microphone button.

D-1028: voz de cocina de Mimo (`KITCHEN_VOICE_RULE`: atajo, doble y congela, giro del mundo, versión niños, 30 min de trabajo, sin promesas de salud), batería `cocina-rapida`.

**Source**: `apps/api/src/routes/assistant.ts`, `apps/api/src/routes/stt.ts`, `apps/api/src/services/assistant/` (incl. `pageContext.ts`), `apps/web/src/components/mimo/`, `apps/web/src/app/advisor/` (redirect), `apps/web/src/hooks/useRecorder.ts`, `apps/web/src/hooks/useVoice.ts`, `apps/web/src/lib/cookingCommands.ts`

---

## [Voice (Mimo)](./voice-mode.md)

Talking to Mimo in the app (D-023, 2026-10-09): the same Claude assistant for typed and spoken turns, tap-to-talk mic in the Mimo panel, `useRecorder` (MediaRecorder + analyser, silence detection ~1.3 s, 8 s no-speech, 30 s cap), `POST /stt` (transcription chain Groq Whisper `GROQ_API_KEY` → OpenAI, never AiKit, `mimo_voice_transcription`, 60/min, ≤ 10 MB), chat `mode: 'voice'` (short spoken replies), read-aloud `POST /tts` (ElevenLabs, `chat_tts`, `ELEVENLABS_VOICES`, «Voz de Mimo» picker with preview, browser `speechSynthesis` fallback), «Leer las respuestas en voz alta» (`localStorage mimo.speak`), «Manos libres» hands-free loop, «Mimo, manos libres» in cook mode (silence doesn't end it, leaving `/cook` does; `lib/mimoHandsFree.ts`), Web Speech recogniser fallback, no spoken activation phrase (Mimo opens with a tap, D-032), profile chapter 04 «Mimo por voz», voice onboarding loop, cooking by voice, Spanish. OpenAI Realtime retired (no `/realtime/*`, no orb overlay, no «Modo voz» toggle, no minutes quota; `voice_transcripts` no longer written).

**Source**: `apps/web/src/components/mimo/MimoProvider.tsx`, `apps/web/src/components/mimo/MimoPanel.tsx`, `apps/web/src/hooks/useRecorder.ts`, `apps/web/src/hooks/useVoice.ts`, `apps/web/src/lib/mimoHandsFree.ts`, `apps/api/src/routes/stt.ts`, `apps/api/src/routes/tts.ts`, `apps/api/src/services/stt.ts`, `apps/api/src/services/tts.ts`

---

## [PWA](./pwa.md)

Native-feeling Progressive Web App: installable (Android + iOS), offline-capable (app shell + viewed recipes via next-pwa runtime caching), IndexedDB mutation queue replayed on the `online` event, install prompt bottom sheet (3-visit / second-`/menu`-visit gate, 30/365-day dismissal windows), haptic feedback (Vibration API), Web Share (recipe + shopping export), Wake Lock cooking mode, local meal-time Notifications scheduled via `setTimeout`, View Transitions API + motion/react page transitions, global loading state = delayed 2 px terracotta top bar (`app/loading.tsx`, no animated splash, no full-screen loader), SwipeNavigator pan-gesture between bottom tabs, manifest, service worker (next-pwa / Workbox), apple-touch-icon, 8 splash screens, status bar tinting, safe-area-inset CSS variables, dynamic theme-color per section (cream app / ink public), maskable icons, monochrome adaptive icon, iOS Safari quirks, "sin conexión" banner.

Installed app on a desktop / app instalada en Windows (2026-10-21): service worker update — reload once on `controllerchange`, `registration.update()` on `visibilitychange`; swipe between tabs only with touch/pen (not the mouse); app links not draggable (`-webkit-user-drag`, `draggable={false}`) so a slipping click navigates; every full-screen page has its own way back (`lib/navHistory.ts`, «‹ Perfil» in «Afina tu menú»). Botón atrás / flecha «‹» / volver / back button (2026-12-11): goes back to the exact screen it came from (menu week and day, filters, tab) via history, or to the logical parent when entered directly; `useBack` / `useLeave` (`hooks/useBack.ts`); cook mode «Salir» and «Guardar» go back instead of stacking (no recipe ⇄ cook mode loop).

**Source**: `apps/web/public/manifest.webmanifest`, `apps/web/public/icons/`, `apps/web/src/lib/pwa/`, `apps/web/src/components/pwa/`, `apps/web/next.config.ts`, `apps/web/src/lib/navHistory.ts`, `apps/web/src/hooks/useBack.ts`

---

## [Android app (TWA)](./android-app.md)

Android app (TWA): Trusted Web Activity, android-browser-helper, sabores pruebas/tienda (flavours), com.mimoia.app, com.mimoia.app.pruebas «Mimoia (pruebas)» on staging, `/menu?app=android`, assetlinks.json, Digital Asset Links, autoVerify, Google Play, prueba cerrada, build interna, sdk.sh (Android SDK + Gradle in `~/.cache/mimoia`), construir.sh, firma de subida (upload key), Play App Signing, permissions INTERNET + POST_NOTIFICATIONS only, Web Push under the app's name (DelegationService), notification small icon PNG per density (icono-aviso.mjs), ManageDataLauncherActivity («Site settings» shortcut, crash on launch without it), installed before assetlinks.json → domain unverified (1024, reinstall or `pm verify-app-links --re-verify`), Custom Tab fallback with address bar, no iPhone app.

**Source**: `apps/android/`, `apps/web/public/.well-known/assetlinks.json`, `apps/api/src/tests/androidApp.test.ts`, `apps/web/e2e/assetlinks.spec.ts`

---

## [Notifications](./notifications.md)

Server-side Web Push (VAPID keys, `push_subscriptions` table, `web-push` lib) so the assistant can reach the user even with the tab closed — foundation for prep alerts ("saca el pescado del congelador 24h antes"), menu reminders, future heartbeat events. Subscribe / unsubscribe / test endpoints under `/push/*`; service worker handles `push` + `notificationclick`. Dead endpoints (404/410 Gone) auto-reap on next dispatch. Prep alerts are checked against the current menu right before sending (regenerated week, skipped day, dish gone → `cancelled`). Profile card opt-in. One alert, one channel (PRO-234, D-080): WhatsApp when linked, Web Push without it or as fallback, `channelsFor`/`deliverInOrder`; «Es hora de comer» removed. «Avisos» screen `/profile/avisos` (PRO-237): every kind, where it arrives, switch; `users.alert_prefs`; `GET/PATCH /notifications/prefs`; Mimo's `get_alerts` / `set_alerts`. Degrades to "Push no configurado" when VAPID env vars are missing.

**Source**: `apps/api/src/db/schema.ts` (`pushSubscriptions`), `apps/api/src/db/migrations/0020_push_subscriptions.sql`, `apps/api/src/services/pushNotifier.ts`, `apps/api/src/routes/push.ts`, `apps/api/src/config/env.ts` (`VAPID_*`), `apps/web/worker/index.ts`, `apps/web/src/lib/webPush.ts`, `apps/web/src/hooks/useWebPush.ts`, `apps/web/src/app/profile/page.tsx`

---

## [WhatsApp](./whatsapp.md)

WhatsApp channel for the assistant via Meta WhatsApp Cloud API: webhook (`GET` verify handshake + `POST` with `X-Hub-Signature-256` HMAC over the raw body, mounted before `express.json()`), wamid dedupe, async per-phone serial queue, WhatsApp-first linking (unlinked number gets a `/whatsapp/conectar` link → login/register → send a one-time code from WhatsApp; the sending phone is the one linked, so forwarded links can't hijack), profile linking with a one-time 6-char code sent from WhatsApp (`wa.me` deep link "Vincular Mimoia: XXXXXX", 10-min TTL), `whatsapp_links` / `whatsapp_link_codes` / `whatsapp_messages` (server-side chat history: last 20 msgs within 12 h), `chat(..., { mode: 'whatsapp' })` system-prompt mode, `[[opciones: Sí | No]]` → native reply buttons, voice notes transcribed by the Groq → AiKit → OpenAI chain, recipe photos + shared links imported as recipes, proactive messages (daily brief, cooking reminder for long dinners, "¿hiciste la cena?" check-in → log_cooked, Saturday shopping reminder, Sunday "¿te preparo el menú?" nudge, prep alerts; per-kind switches `whatsapp_links.prefs` editable by chat via set_whatsapp_notifications), daily conversation reviewer agent (Opus 5.5 reviews yesterday's chats → `assistant_reviews`, `GET/POST /admin/assistant-reviews`, WhatsApp summary to WHATSAPP_REVIEW_EMAILS; deterministic detectors health_talk / health_claim (§6 guard list) / unverified_done ("Hecho" without a change in the tool trace) / error_refusal; conversation flags `GET /admin/assistant-reviews/flags`: admin JWT gets replies and notes through `anonymise()` (masks names, phones, emails, addresses), the metrics token only categories and severity) respecting Meta's 24 h window with optional template fallback `WHATSAPP_TEMPLATE_NAME`, Europe/Madrid clock, deep links into the app by `uiHint`, generated week as one picture / imagen del menú de la semana (JPG 1080 px drawn on the server with satori + @resvg/resvg-js + sharp, bundled Fraunces/Cormorant/Inter fonts and Noto Emoji icons in `apps/api/assets/`, format A comida+cena vs format B photo-on-top with «+ segundo plato» / «+N más», today «HOY» card, past days faded, neutral tiles for notes, `weekMenuImage`, `services/weekImage/`; short caption `weekMenuCaption` = opener + menu link + invite; upload `POST /{phone-number-id}/media` + `type: image` message; fallback to the text digest if drawing or the upload fails, outbound kind `image_failed`; history mark ⟦imagen enviada: …⟧; asking to see the week / ver el menú de la semana (`get_weekly_menu`) sends the same picture with a viewing caption «Tu menú de esta semana 🍽️», not the model's list; «efecto bola de nieve» line `SNOWBALL_LINE` on the household's first 3 generated weeks (distinct weeks with a `menu_logs` row); robust «menú de la semana (que viene) listo» cleanup `withoutMenuReadyLines`), text week digest fallback (`weekMenuDigest`: «Listo: tu menú hasta el domingo 🍽️», day blocks «*Jueves 15 · hoy*» from today on, fixed meal markers ☕ ☀️ 🍎 🌙, one «📖 Recetas y lista de la compra» menu link, no per-recipe links, «¿Cambio algo?» invite, no duplicated «Hecho» / «Ver menú»), monthly € budget + suspension + `WHATSAPP_ALLOWED_EMAILS` gates, stale-retry drop (>2 h), `/profile` "WhatsApp" card ("Mimo en WhatsApp") (connect, masked phone, notify toggle, disconnect), real number +34 626 68 55 11 on Mimoia's own Meta app since 2026-10-14 (before: Meta test number, 5 recipients; duplicate-WABA gotcha), env `WHATSAPP_*` + `WEB_PUBLIC_URL`, WhatsApp-first sign-up ends with three suggestions after the opt-in answer (`first_steps`, PRO-07).

**Source**: `apps/api/src/routes/whatsapp.ts`, `apps/api/src/services/whatsapp/`, `apps/api/src/services/assistantFlags.ts`, `apps/api/src/services/anonymise.ts`, `apps/api/src/db/migrations/0030_whatsapp.sql`, `apps/api/src/services/assistant/systemPrompt.ts`, `apps/api/src/services/stt.ts`, `apps/api/src/services/recipeImport.ts`, `apps/web/src/components/profile/WhatsAppCard.tsx`, `apps/web/src/hooks/useWhatsApp.ts`

## [Telegram](./telegram.md)

Mimo on Telegram / canal de Telegram (PRO-313, pieces 1–3): **on only with** `TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET` + `TELEGRAM_BOT_USERNAME` (+ the webhook registered); Perfil → «Mimo en Telegram» row («Conectar Telegram», «Conectado», «Desconectar», switch «Avisos por Telegram», `GET /telegram/status`, `PATCH /telegram/link`); avisos by Telegram (one alert, one channel: `telegram_links.notify`, on at linking unless WhatsApp already has them; BAJA / ALTA; AI line; prep alerts; `telegram_aviso_sent`); `/privacidad` names Telegram as its own controller (LEG-35). Telegram Bot API webhook `POST /telegram/webhook` guarded by `X-Telegram-Bot-Api-Secret-Token` (constant-time compare), private chats only, update_id dedupe, linking with a one-time 10-minute code through `t.me/<bot>?start=<code>` (`/start <code>`, `POST /telegram/link-code` → 404 `TELEGRAM_DISABLED` while off, `DELETE /telegram/link`), `telegram_links` (chat ↔ user, 12 h jsonb history) / `telegram_link_codes` (migration 0093), same engine as WhatsApp (`mode: 'whatsapp'`, `surface: 'telegram'`: same tools and the same no-health-data rule, prompt reworded «Canal Telegram»), reply keyboard for `[[opciones]]`, HTML bold, text only, approved first message and «sin cuenta» text, cost feature `telegram_chat`.

**Source**: `apps/api/src/routes/telegram.ts`, `apps/api/src/services/telegram/`, `apps/api/src/db/migrations/0093_telegram_channel.sql`, `apps/api/src/services/assistant/systemPrompt.ts`

---

## [Design System](./design-system.md)

Editorial design system, brand Mimoia everywhere users see it (`BRAND_NAME`, rename guard `brandName.test.ts`: the old project name survives only in technical identifiers such as `@ona/shared`), imagotipo / logo (spoon with a heart cut-out, `MimoiaLogo`, `MimoiaSymbol`, `MimoAvatar`, lowercase "mimoia" lockup), one shared public footer (`Footer.tsx`, contact `lib/contact.ts` → hola@mimoia.com), one public grid / rejilla pública (`public-container` utility, `--public-max` 1200 px, `--public-gutter` 24/40 px; navbar logo, footer logo and page h1 aligned; reading pages / páginas de lectura left-aligned 720 px column; `e2e/public-grid.spec.ts`), design tokens (`@theme` in globals.css), color palette (cream, ink, terracotta, forest, mint), typography (Fraunces variable, Cormorant Garamond italic, Inter, JetBrains Mono), motion/react animations, magnetic buttons, grain texture, link-reveal underlines, marquee, layoutId pill nav, editorial mode pages (landing, como-funciona, recipes, recipe detail "D" with tabs + sticky action bar), app mode legacy pages (menu, shopping, profile), Tailwind v4, mobile-first 430px max-width, 4-tab bottom tab bar (Menú, Compra, Recetas, Perfil), components (RecipeCard, meal photo cards, WeekStrip, Navbar, FavoriteButton, MimoProvider, MimoPanel, MimoButton floating companion)., labelled bottom tab bar, menu), app mode legacy pages (shopping, font-serif-text, terracotta-deep, ink-muted, MenuSheet, RecipeCover

**Source**: `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`, `apps/web/src/components/shared/`, `apps/web/src/components/mimo/`

---

## [Ficha del hogar](./household-profile.md)

Household profile / ficha viva (D-064, PRO-150): data model of everything Mimoia knows about a household, per person. `profile_facts` (subject household / member / person without account, type, value, origin user|onboarding|ai_realtime|ai_nightly|ai_weekly, confidence 0–1, evidence, valid_until, status active|retired), new fact types (fixed_dish, skipped_meal, dish_frequency, affinity −2..+2, effort, temporary_situation, shopping, batch_cooking, novelty) plus every user_memories key, `household_persons` (alias + age band, never a minor's name, `MINOR_ALIASES`), `household_profiles` (portrait / retrato ≤ 250 words, version, model), `profile_questions` (pending questions), `profile_changes` (history). Health rules (consent, nothing from WhatsApp, never deduced at night), visibility per fact (health only for its owner; adults see the rest; `visibleProfileFacts`). Idempotent boot copy from `user_memories` (`applyProfileFromMemories`). Migration 0057. Cómo cocináis en casa / cooking style (PRO-217, D-069): `cooking_style` fact (cada día, aprovecho, batch cooking, improviso), sign-up step 3 of 6, `/profile` card «Cómo cocináis», `GET`/`PUT /household/cooking-style`, Mimo tool `set_cooking_style`. **One source** (PRO-316): every memory write lands in the ficha in the same transaction (`writer.ts`, `upsertProfileFact`, memory as mirror). **«Tu ficha» API** (PRO-317, D-110): `GET /household/profile` (retrato, personas, hechos en frases para quien lee, temas, origen «Lo dijiste tú / Del alta / Lo he deducido», pregunta pendiente, lo último aprendido), «¿Por qué lo sé?» (pruebas, confianza en palabras, «Cómo lo uso»), confirmar / corregir con IA / olvidar, deshacer lo de Mimo, contestar la pregunta, pausar «Aprender de lo que hago» por persona, personas sin cuenta, descargar mi ficha; protein_minimum («proteína en cada plato»). Migrations 0088, 0089 and 0091. **«Tu ficha» screen** (PRO-318): `/profile/ficha` (retrato, «Una pregunta» Sí/No/Ahora no, «Lo último que he aprendido», chips La casa / Tú / miembros / personas sin cuenta, hechos por temas con su origen, hoja «¿Por qué lo sé?», Corregir, Olvidar, «+ Persona», Editar, Quitar de la casa, Salud «Solo lo ves tú», interruptor «Aprender de lo que hago», «Añadir algo que deba saber» → Mimo con borrador, hogar nuevo «Todavía os conozco poco», descargar), `/profile/ficha/historial` («Lo que ha cambiado», Deshacer), tarjeta «Tu ficha» primera en Perfil (sustituye a «Memoria»).

Daily signals / señales del día (PRO-151): `collectHouseholdDaySignals` (`services/profile/signals.ts`) — one household, one Madrid day, compact text for the nightly refiner (PRO-152): web chat and WhatsApp with Mimo's tool trace, `menu_edits`, «Afina tu menú» `recipe_verdicts` (empty until PRO-146), cook log, «¿Qué tal?» ratings, shopping events with product names (`activity_events.item`, `shopping_remove`), pantry, recipes created/imported/saved, feedback, sign-up answers with the free text (`users.onboarding_note`, `onboarding_completed_at`); people as P1/P2; no health from WhatsApp (`stripHealthFromWhatsAppText`, `HEALTH_TEXT_PATTERNS`, LEG-03); size cap `SIGNALS_MAX_CHARS`, oldest dropped first. Migration 0063.

Nightly refiner / refinador nocturno (PRO-152, in the shadow): `services/profile/refiner.ts`, `runProfileRefinerIfDue` from `notificationScheduler` after 03:00 Madrid; households with activity and a plan, trial or beta (never paused, under the monthly spend cap); Claude Opus 5.5 with adaptive thinking through the Anthropic Message Batches API (`messages.batches`), closed JSON output (`REFINER_OUTPUT_SCHEMA`, Zod), rules in code (`planRefinement`: no deduced health — discarded and recorded without content —, user facts become pending questions, max 10 changes a night, references F1/P1/X1 only); `profile_refiner_runs`, `profile_refinements` (migration 0064); cost `cost_events` feature `ficha` at half price (`BATCH_PRICE_FACTOR`). Source: `apps/api/src/services/profile/refiner.ts`, `apps/api/src/db/migrations/0064_profile_refiner.sql`.

**Source**: `packages/shared/src/types/householdProfile.ts`, `apps/api/src/services/profileFromMemories.ts`, `apps/api/src/db/schema.ts`, `apps/api/src/db/migrations/0057_household_profile.sql`, `apps/web/src/app/profile/ficha/`, `apps/web/src/components/ficha/`, `apps/web/src/hooks/useFicha.ts`, `apps/web/src/lib/ficha.ts`

---

## [Catalogue import & «deseos del catálogo»](./catalog-import.md)

Catalogue to 1.000 recipes (PRO-154, D-065): batch import `scripts/catalogImport.ts` (`import | status | sample | review | publish`, `catalog:import`) from page photos, PDF pages (pdftoppm) or Cocina JSON; extraction, duplicates (`findDuplicate`), quantities for 4, steps rewritten in the house's words (never the book's text, 7-word phrase check `copiedPhrases`), labels (meal, season, dish type, protein, technique, cuisine, active/total time, difficulty, allergen doubt), new ingredients auto-created, audit + recipeLint, nutrition, allergens; recipes saved as `draft` (`recipes.status`, `catalog_source` book + page, `import_batch`, migration 0058) hidden from `GET /recipes`, the menu and Mimo (admins open them by link); publishing rule: Miguel's sources publish when the audit passes, Cocina's one by one, only those Miguel reviewed and OK'd — he sees all of them, D-099, PRO-290 (`listForReview`, `planBatchPublish`, hold reason `sin_revisar`); photo made while a draft and nothing published without it (`catalogPhotos`, hold reason `sin_foto`, `publishWhenPhoto`, `publishIfWaitingForPhoto`, «Haciendo su foto», «Sale en cuanto tenga su foto»), photo on first menu / first view as a safety net (`catalogImageOnDemand`, `claimCatalogPhoto` every 6 h); «deseos del catálogo» (`catalog_wishes`, `catalog_wish_votes`, households count, sign-up favourites with no similar recipe, `recordCatalogWish`, `GET /admin/catalog-wishes` with metrics token, Admin → Catálogo tab); Admin → **«Recetas pendientes»** (`/admin/recetas`): drafts by batch like a cookbook index (allergen doubts first, credit, audit in words, photo), «Publicar» (OK + publish one, `publishCatalogDraft`, 409 `AUDIT_HOLD`), «Descartar» / «Recuperar» (Miguel's «no», kept as a tombstone so a re-import skips it), «Publicar las aprobadas» per batch (`publishBatch`), upload or paste a Cocina batch JSON checked with the shared zod schema (`cocinaBatchFileSchema`, Spanish problems with recipe/ingredient positions, `checkCocinaBatchText`, `buildCatalogImportPayload`), preview of what it would skip (`previewDuplicates`), import as drafts in the background (`catalog_import_jobs`, migration 0090, one at a time, progress per recipe, `interrupted` on reboot, `NO_AI_KEY` 503, 2 MB body), `GET/POST /admin/catalog-drafts…`, `/admin/catalog-batches/:batch/publish`, `/admin/catalog-import/check|jobs` (admin JWT, audited `catalog_draft.*`, `catalog_batch.publish`, `catalog_import.start`).

**Source**: `apps/api/scripts/catalogImport.ts`, `apps/api/src/services/catalogImport.ts`, `apps/api/src/services/catalogRewriter.ts`, `apps/api/src/services/catalogImportDb.ts`, `apps/api/src/services/catalogReview.ts`, `apps/api/src/services/catalogImportJobs.ts`, `apps/api/src/routes/catalogReview.ts`, `packages/shared/src/types/catalogImport.ts`, `apps/api/src/services/catalogWishes.ts`, `apps/api/src/services/catalogImageOnDemand.ts`, `apps/api/src/routes/catalogWishes.ts`, `apps/web/src/app/admin/sections/CatalogWishesSection.tsx`, `apps/web/src/app/admin/sections/PendingRecipesSection.tsx`, `apps/web/src/app/admin/sections/CatalogImportPanel.tsx`, `apps/web/src/hooks/useCatalogReview.ts`

---

## [Afina tu menú and «Lo que ya cocináis» (taste cards)](./taste.md)

«Afina tu menú» (PRO-146): recipes one at a time Tinder-style at `/afinar` (swipe right «Me apetece», left «No para mí», up «Me encanta», buttons + «No la conozco · saltar», stamps, «N de 78»), «¿Qué es lo que no?» sheet (main ingredients → dislikes, «El plato en sí», «Es muy largo», free text read like update_memory → equipment/prep_habits/notes, «Prefiero no decirlo»), summary «Tu menú ya te conoce un poco más», starter deck (`TASTE_STARTER_DECK`), next batches chosen by Claude at card 5 with variety fallback, 3 «no» to meat/fish → stop showing it + flag, (until 2026-11-30 the sign-up step), «Novedad» full screen + card on /menu for older accounts, Perfil → Afina tu menú, `recipe_verdicts` (migration 0060), `users.taste_state`, `GET /taste/next`, `POST /taste`, generator: «No para mí» of anyone in the household never comes out, «Me encanta» = favourite, «Me apetece» small extra.

«Lo que ya cocináis» (D-1037, 2026-11-30): repertorio de la casa, lo que ya cocináis, paso del alta tras las alergias (antes de elegir WhatsApp o web) y tarjeta única en /menu «Que tu menú se parezca a tu casa» → `/repertorio`; «¿Qué soléis cocinar en casa?» (texto o micrófono vía `POST /stt`, aviso de no contar salud, el texto no se guarda), «¿Cómo cocináis entre semana?» (formas de cocinar, `COOKING_FORMATS`, ×1,5), tarjetas «¿Cocináis algo parecido a esto?» (A menudo / A veces / Nunca, pero me apetece / No es para nosotros, «Lo has dicho tú», «Deshacer», «Ya está»); mazo de 24 (`buildRepertoireDeck`): emparejado sin IA primero, Claude solo si entiende < 2 platos, 8 s y plan B, parecidas de diario, de temporada y no exóticas, filtro de alergias/dietas/vetos y alérgenos dudosos (`alergenos:duda`); menú 90/10 (`REPERTOIRE_SHARE` 0,9 + 1 idea nueva de diario, `reserveNewIdea`), repertorio fuera del tope de 30/60 min, no el mismo día que la semana anterior, «A veces» cada 2 semanas, «Cambiar» prueba antes el repertorio; etiqueta `diario` a las 122 recetas de Cocina al arrancar (`applyEverydayTags`); eventos `repertoire_intake`, `repertoire_answer`, `repertoire_formats`, `repertoire_said`, `repertoire_menu`, bloque `repertoire` en /admin/usage; `/taste/repertoire/deck|answer|formats|status|dismiss`.

**Source**: `packages/shared/src/types/taste.ts`, `packages/shared/src/types/repertoire.ts`, `apps/api/src/services/repertoire.ts`, `apps/api/src/services/everydayRecipes.ts`, `apps/web/src/app/repertorio/page.tsx`, `apps/api/src/routes/taste.ts`, `apps/api/src/services/tasteDeck.ts`, `apps/api/src/services/tasteAI.ts`, `apps/api/src/services/tasteStore.ts`, `apps/web/src/app/afinar/page.tsx`, `apps/web/src/components/taste/`
>>>>>>> 7d115fae73ae26efd8438b51cb329c5b3c4e8aa3
