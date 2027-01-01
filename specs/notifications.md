# Notifications

Server-side Web Push notifications that survive a closed tab — the foundation for prep-time alerts ("saca el pescado del congelador 24h antes"), menu reminders, and any future event the assistant decides is worth waking the user up for.

## User Capabilities

- Users can opt in to push notifications from Perfil → gear → Ajustes (`/profile/ajustes`, PRO-1202) → «Avisos» → «Notificaciones del móvil» → "Activar notificaciones". The browser asks for permission; on grant, the subscription is registered server-side. Without WhatsApp, the prep alerts arrive here; with WhatsApp, only when a WhatsApp alert can't go out (see *Channels*).
- Users can send a test push from the same card (its "···" sheet → "Enviar prueba"; while not subscribed the sheet offers "Reparar service worker" instead) to confirm the pipe end-to-end without waiting for a real event.
- Users can opt out with "Desactivar"; the row is deleted in the API and the browser subscription unregistered.
- Users can choose **at what time** the morning menu and the dinner question arrive, for the whole household (Perfil → Avisos → «A qué hora», or asking Mimo; PRO-1301, see *Avisos*).
- On iOS, push only works when the user has installed the PWA to the home screen first. The card surfaces a tip when the browser reports no support.

## Architecture

```
Browser                                 Mimoia API                                  Browser push service
                                                                                   (FCM / Mozilla / APNs)
                                                                                            │
useWebPush hook                                                                             │
  └ pushManager.subscribe(VAPID public key)                                                 │
       │                                                                                    │
       │  endpoint + p256dh + auth                                                          │
       ▼                                                                                    │
  POST /push/subscribe ─────────────► push_subscriptions table (one row per browser)        │
                                                                                            │
                              [event fires somewhere — e.g. menu generator]                 │
                                          │                                                 │
                                          ▼                                                 │
                                  sendPushToUser(userId, payload)                           │
                                          │                                                 │
                                          ▼  web-push.sendNotification + VAPID claim        │
                                          ──────────────────────────────────────────────────▶
                                                                                            │
SW push event ◄──────────────────────────────────────────────────────────────────────────────
  └ self.registration.showNotification(title, body, url, ...)
```

- **VAPID keys**: one keypair per environment, generated once with `npx web-push generate-vapid-keys`. Public key is shipped to the browser via `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (web env) AND exposed at `GET /push/public-key` for runtime feature detection. Private key (`VAPID_PRIVATE_KEY` on the API) never leaves the server.

- **Subscriptions table** (`apps/api/src/db/schema.ts` → `pushSubscriptions`):
  one row per `(user, endpoint)`. Endpoint is the natural key (browsers identify themselves by the unique URL returned from `pushManager.subscribe`). Each row holds the ECDH public key + auth secret needed to encrypt the payload. `lastUsedAt` updates on every successful dispatch. Dead rows (404/410 from the push service) are reaped automatically by `sendPushToUser`.

- **Dispatch** (`apps/api/src/services/pushNotifier.ts` → `sendPushToUser`):
  best-effort wrapper around `web-push.sendNotification`. Never throws — partial failures are reported in the return value (`{ sent, failed, removedDeadSubscriptions }`). When VAPID env vars are absent the call throws `PushNotConfiguredError`; route handlers turn that into a 503 with a friendly message.

- **Service worker** (`apps/web/worker/index.ts`, injected by `next-pwa`):
  handles two events:
  - `push` → renders `self.registration.showNotification(title, { body, icon, badge, data: { url }, tag })`. The payload is JSON the API ships; the SW degrades gracefully if it isn't.
  - `notificationclick` → closes the notification and either focuses an open Mimoia tab matching the embedded URL, or opens a new one.

## API Endpoints

- `GET /push/public-key` (no auth) — returns `{ publicKey }`. 503 when VAPID is not configured. Used as a runtime feature-detection fallback (the canonical source for the frontend is the `NEXT_PUBLIC_VAPID_PUBLIC_KEY` build env).
- `POST /push/subscribe` (auth) — body `{ subscription: { endpoint, keys: { p256dh, auth } }, userAgent? }`. Upserts on the endpoint. Returns 200/201 + `subscriptionId`.
- `DELETE /push/subscribe` (auth) — body `{ endpoint }`. 204 on success. Used on logout and explicit user opt-out.
- `GET /notifications/prefs` (auth) — the «Avisos» list: `{ whatsapp: { linked, notify }, push: { subscribed }, kinds: AlertRow[] }`. `PATCH /notifications/prefs` (auth) — body `{ prefs: { <kind>: boolean } }`, returns the same list (PRO-237).
- `POST /push/test` (auth) — sends a "Mimoia · Test" notification to every active subscription of the caller. Returns the `{ sent, failed, removedDeadSubscriptions }` from `sendPushToUser`. 503 when VAPID is missing.

## Notification scheduler (heartbeat)

The push transport above is the *delivery* mechanism; the *timing* lives in `notification_schedule` + a periodic tick. The pipeline:

  1. **Enqueue** at the moment something interesting happens — the recipe planner (`POST /menu/generate`, the assistant's `generate_weekly_menu`) and, since PRO-220, every hand pick of a dish (the swap in `PUT /menu/:menuId/day/:day/meal/:meal`, regenerating a meal, `POST …/dish`, `…/dish/random`, `…/dish/:position/regenerate`), which clear the menu's pending alerts and rebuild them (`refreshPrepAlerts`). The function `enqueuePrepAlertsForMenu(menuId, now?)`:
     - **first, the recipe's own «preparativos con antelación»** (`recipes.advance_prep`, PRO-220, D-069), **with no prep habits needed** (they belong to the recipe, not to the household): one row per preparativo, `fireAt = cookTime − hoursBefore`, key `menu:<id>:day:<n>:meal:<m>:recipe:<recipeId>:prep:<i>`, title «Acuérdate: <texto>», body «Para la cena del jueves: <receta>.». **Never in the past** (`planRecipePrep`): if that time already went by (the dish was picked late, e.g. at 13:00 for a 14:30 meal), a short preparativo (≤ 3 h, `LATE_PREP_MAX_HOURS`) with at least half its time left goes out **now** («Para la comida: saca el filete del frigorífico» / «Hazlo ya, que aún da tiempo (<receta>).»); a long one (a 10 h soak) schedules nothing. A recipe with preparativos only keeps its ingredients' **thaw** alerts below (thawing still needs to know the household freezes, PRO-221),
     - **every prep alert carries `payload.priority = 1`** (`PREP_ALERT_PRIORITY`): first in the weekly cap (PRO-215, D-069),
     - then the ingredient-based ones: loads the user's `prep_habits` from `user_memories` — **if empty, none of these** (opt-in by design: no habit → no ingredient alert),
     - loads the meal-time defaults (`user_memories.meal_times`, falling back to 09:00 / 14:00 / 17:00 / 21:00 Spanish defaults). These are **Europe/Madrid wall-clock** times, DST-aware (`resolveCookAt` → `madridWallTimeUtc`). Before 2026-10-07 they were applied in the server's UTC, so alerts fired 1–2 h late,
     - flattens the menu's `days` into `(dayIndex, meal, recipeId)` tuples (leftover slots skipped — they share their source's alerts),
     - joins each recipe's ingredients against `ingredients.prep_requirements` to find rows with a non-null requirement,
     - matches each method against the user's habits via `HABIT_KEYWORDS_BY_METHOD` (regex per method — `congel|descongel` triggers thaw, `remoj` triggers soak, etc). **A habit in the negative turns nothing on** (PRO-1303, `habitTurnsOn` in `@ona/shared`): a «no», «nunca», «sin», «ni»… before the keyword in the same clause («No congelan nada, compran fresco», «nunca congela la carne») — before, /congel/ matched it and a household that never freezes got «sácalo del congelador»; one after it doesn't («congelo la carne, no el pescado»). Since PRO-221 the sign-up asks «¿Congeláis la carne o el pescado cuando compráis?», so a new household can get «hoy toca descongelar» in its trial without having told Mimo; when every freezing habit says «a veces» (`thawIsConditional`), a thaw alert's text is «Si lo tienes congelado, sácalo hoy.» (`THAW_CONDITIONAL_TEXT`),
     - the words (`ingredientPrepCopy`, PRO-1303): title «Acuérdate: <ingrediente>», body «<what to do>. Para la comida del jueves: <receta>.» — what to do is the ingredient's `notes`, or «Sácalo hoy del congelador y déjalo en la nevera» (thaw), or the conditional text. Before, it said «… para la cena del día 4» for every meal (a Thursday lunch too) and «Sácalo del congelador 24 h antes» on the very day it had to come out,
     - computes `fireAt = cookTime − PREP_METHOD_HOURS_BEFORE[method]`,
     - inserts one `notification_schedule` row per surviving (slot × ingredient × method), for the menu's owner or, on a day someone was named cook (`cook_of_day`, PRO-230), for that person, with a `dedup_key` = `menu:<id>:day:<n>:meal:<m>:ing:<id>:method:<x>` so re-enqueuing after a swap is idempotent. `INSERT … ON CONFLICT DO NOTHING` semantics via the unique constraint.
  2. **Swap path** also calls `clearPendingForMenu(menuId)` before the re-enqueue — pending rows tied to the menu are dropped so old-recipe alerts disappear cleanly. Already-sent rows are kept for audit.
  3. **Checked right before sending (since 2026-10-12).** Other changes don't re-enqueue (regenerating the week creates a new menu row; skipping a day, notes, moves and the assistant's REST paths don't touch alerts), so on 2026-10-10/11 alerts went out for dishes no longer in the menu. Each due prep alert (`dedup_key` `menu:…`, ingredient or recipe preparativo) is checked by `prepAlertStaleReasonFor` → pure `prepAlertStaleReason`: the menu must still be the newest for its week (same household or user, like the shopping list), the day must not be in `skippedDays`, and that slot must still hold a recipe using the alert's ingredient (for a recipe preparativo: that same recipe). Otherwise the row becomes `cancelled` with `error_message = "cancelado al enviar: <motivo>"` and nothing is sent. A failed check sends the alert as before. Tests in `mimoBrain.test.ts`.
  3. **Tick** — `startScheduler()` is called from `apps/api/src/index.ts` at boot. It runs a `setInterval` every 5 min (configurable). On each tick `tickScheduler()` does `SELECT * FROM notification_schedule WHERE status='pending' AND fire_at <= now()`, groups the live rows per user, passes them through the weekly budget (below) and dispatches them merged via `sendPushToUser`, then updates `status` to `'sent'` or `'failed'` with `sent_at` and an optional `error_message`.

Migration `0022_notification_schedule.sql` adds the table + the `(fire_at, status)` index used by the poll. Failure modes: a missing VAPID configuration causes the dispatch to fail and the row to land in `status='failed'` with `error_message='push-not-configured'`; the user can opt in later and a manual re-run is trivial. The tick never throws — DB errors are logged and the loop continues.

**One channel per alert** (PRO-234; see *Channels* below). The rows due for one person in a tick are one moment (PRO-215, below): the weekly budget picks which go, and they go merged, as one message, by WhatsApp when the person linked a phone with "Avisos por WhatsApp" and prep alerts on (`whatsAppAlertState` → `ready`); by Web Push only when WhatsApp fails or isn't there. A person who switched prep alerts off (`kind_off`, in WhatsApp's prefs or in Perfil → Avisos) gets nothing: the row becomes `cancelled` («aviso apagado») and spends nothing. Neither does one whose avisos are paused on WhatsApp (PRO-1303: 3 unanswered in a row; `prepAlertsMayGo` sends the single question if it's due): `cancelled` «avisos en pausa», no push fallback. The row is `sent` with the first channel that delivers, otherwise `failed` with each channel's reason (`whatsapp: outside-24h-window · push: no-push-subscription`). Web Push only counts as delivered when at least one device got it. The same tick also runs `runProactiveTick` (WhatsApp daily brief + Sunday menu nudge) and, from Thursday 18:00 to Sunday, the weekly autopilot (`runWeeklyAutoplanIfDue`, PRO-381: next week done; its claim rows `autoplan:…` are never `pending`, see [Menus](./menus.md)) and, right after it, «vuestra semana ya está hecha» (`sendAutoplanNoticesIfDue`, PRO-382, see *La semana, hecha* below). Menus generated by the assistant (`generate_weekly_menu`, web chat or WhatsApp) now call `enqueuePrepAlertsForMenu` too, like `POST /menu/generate`.

Ticks never overlap. Within a process, `startScheduler` skips a tick while the previous one is still running, because WhatsApp sends can make a tick outlast the interval. **Across processes**, every tick runs under a Postgres session advisory lock (`withSchedulerLock`, key `SCHEDULER_LOCK_KEY`). Railway starts the new container before stopping the old one, so during a deploy two schedulers would otherwise send the same alert or brief; the one that doesn't get the lock skips that tick. If the process dies, Postgres releases the lock.

This spec covers the transport AND the heartbeat. Event sources beyond the prep-alert pipeline (assistant reflection, menu reminders, etc) plug in by calling `db.insert(notificationSchedule)` directly with a `fireAt` + `payload` + a stable `dedupKey`.

## Tope semanal de avisos (PRO-215, D-069)

Mimo writes little: every aviso it sends by itself (prep alerts by WhatsApp or push, and the WhatsApp proactive messages) goes through one budget per household (`services/notifications/budget.ts` rules, `budgetStore.ts` DB).

- **4 messages per household and ISO week** (Europe/Madrid; `WEEKLY_NOTICE_BUDGET`, one constant). **No daily cap:** a day where several coincide isn't penalised. The household is the user's primary household (each user alone without one).
- **Counts messages, not topics.** Everything due for one person in one scheduler tick goes out as **one message** (prep alerts: one message by one channel (see *Channels*), «Acuérdate: Merluza y Garbanzos» with a line each, `mergeAlertPayloads`; WhatsApp proactive messages: each written from its guide, then joined, the first one with buttons keeping them, `mergeMessages`; PRO-1484: a later one with buttons of its own — the dinner check-in after «hora de cocinar» — goes right after, with its buttons; inside the 24 h window the check-in never leaves without its three buttons, `withCheckinButtons` in `sendProactive`, test `tests/dinnerCheckinButtons.test.ts`) and spends one unit. Two people of the same house reached in the same tick spend one unit between them.
- **Never count:** the morning brief (`daily_brief`, only for whoever asked, see [WhatsApp](./whatsapp.md)), replies to what the person writes (they don't go through here), account emails, the founder offer and the 15-day charge notice (D-056) and the admins' daily review.
- **Priority** (`NOTICE_PRIORITY`): 1 = no fix if forgotten (`prep_alerts`, `cooking_reminder`, `payment_failed`) and «vuestra semana ya está hecha» (`weekly_autoplan`, PRO-382, D-158.2: it took the seat PRO-1076 gave the Sunday nudge — in the week of 2026-10-19 the nudge had 11 candidates and 0 sent — 7 `descartado_tope`, 4 `fuera_ventana` — D-146); 2 = «¿qué tal la cena?» (`dinner_checkin`, since the reenfoque of 2026-12-11: it tells us what was cooked; before it was 4) and food that goes off (no kind yet); 3 = helps to plan (`shopping_reminder`, and the Sunday nudge `weekly_nudge`, which now only goes to whoever switched the autopilot off); 4 = the rest (unknown kinds). So on Thursday, with one unit left, «la semana, hecha» takes it and a `dinner_checkin` is the one dropped; with more avisos than the week holds, the shopping reminder and the Sunday nudge drop before a dinner check-in.
- **Reserve:** a moment with priority 1 goes while the week has a unit left. A moment with only priority 2–4 goes only if a unit is left **after** the priority-1 moments already known for the rest of the week: pending prep alerts of the household, and cooking reminders of this week's dinners of 40+ min when someone in the house gets them (`reservedMomentsFor`; avisos less than 5 min apart are one moment). A moment of only priority 3–4 (the shopping reminder) also leaves room for the dinner check-ins still to come this week: one per night left with a dinner recipe, at the start of its check-in window (`dinnerCheckinTimes`), when someone in the house has avisos on and the check-in not switched off. Approximation: it doesn't know yet which nights will be cooked-logged (no check-in then), so it may keep a unit that ends up unused.
- **Every candidate is logged** in `notice_candidates` (migration `0076_notice_candidates.sql`): household key, user, kind, priority, outcome (`enviado`, `fusionado` = went inside another's message, `descartado_tope`, `fuera_ventana` = Meta's 24 h window without a template, `fallido`), whether it spent the unit, channel and ISO week. The budget is counted from these rows. A dropped prep alert becomes `cancelled` with «tope semanal de avisos». A logged kind is in its cooldown like a sent one, so a dropped aviso isn't re-tried every 5 minutes.
- A prep alert with no push subscription reached and no WhatsApp is not delivered (before 2026-10-19 a user with no subscription counted as `sent`).
- **A fallback is the same message** (PRO-234): when WhatsApp can't carry the moment and it goes out as a phone notification instead, it is still one message — one `enviado` row, one unit, `channel = push` (`momentDelivery` in `outbound.ts`, `prepMomentDelivery` in the scheduler). A kind switched off in «Avisos» is not a candidate (no row, no unit).
- Limitation: a prep alert and a WhatsApp proactive message due in the same tick still go as two messages (they spend one unit).

## Horario y avisos del hogar (PRO-236, D-080)

- **Never before 08:00 nor after 22:30** (Europe/Madrid, `services/notifications/hours.ts`). The scheduler tick sends no prep alert and runs no WhatsApp proactive message outside those hours; due alerts wait for 08:00.
- **What can't come late moves earlier:** a prep alert whose time falls in the night (e.g. «en remojo toda la noche» for a 14:00 lunch → 02:00) is enqueued for **22:25 the evening before**; if that has already passed when the menu is made, for the next 08:00 if that's still before the meal; otherwise it isn't enqueued (`awakeFireAt`).
- **What can wait just waits** or moves inside the hours: «¿hiciste la cena?» goes 2–3 h after dinner but never after 22:30 — with dinner at 21:00 it's 22:00–22:30; with dinner after 21:00 there is none that day (it must be at least 1 h after dinner). A household that chose its own time (PRO-1301, below) gets it at that time instead, for an hour.
- **Household avisos to one person** (`recipient.ts`): with the household sharing menu and list (`SHARED_HOUSEHOLD_SCOPE`), the shopping reminder and the Sunday nudge go only to whoever manages the household (owner); if the owner turned that aviso off or gets no avisos, to the next person who gets it (by join date). To have it go to someone else, the owner asks Mimo to turn it off for them. The rest (cooking, check-in, prep alerts, the morning brief) stay per person.

## Channels: one alert, one channel

D-080 (PRO-234, `services/notifications/channels.ts`, tests in `notificationChannels.test.ts`). Before 2026-10-19 the prep alerts went by Web Push **and** WhatsApp at once.

| Alert | With WhatsApp linked and avisos on | Without WhatsApp |
|---|---|---|
| Morning menu (only if asked for), start cooking (dishes of more than 45 min), «¿qué tal la cena?», shopping (households that use the list, on their shopping day or Saturday), Sunday planning (only with the Thursday week off), monthly freezer review | WhatsApp only | Doesn't go out |
| The Thursday week (PRO-381) | In the app (the week and a card on /menu) | In the app |
| «Vuestra semana ya está hecha» (PRO-382) | WhatsApp (inside the 24 h window, or by its own template outside it) · else phone notification · else email | Phone notification if it's on · else email |
| Prep alerts (freezer, soak…) | WhatsApp only | Phone notification (Web Push) |
| Welcome, password, invitations, newsletter, trial day 12, legal notice 15 days before the first charge | Email (the legal notice also in the app) | Email |
| Founder offer (resolved week or day 10) | In the app + Mimo on WhatsApp (inside the 24 h window) | In the app + email |

- **Telegram (PRO-313, piece 3):** whoever has «Avisos por Telegram» on gets every row of the table that says «WhatsApp only» by Telegram instead (none by WhatsApp), with the same phone-notification fallback; see [Telegram → Avisos](./telegram.md#avisos-by-telegram-piece-3).
- **Fallback only if it fails** (`channelsFor` → `deliverInOrder`): outside the 24 h window without an approved template, or a Meta error, the alert goes by the phone notification if the person turned it on; otherwise it stays as not sent. The next channel is never tried when the first delivered, so nothing arrives twice. For Mimo's WhatsApp messages (`runProactiveTick` → `sendMoment`) the fallback is the whole merged moment as one notification, at most once per kind and Madrid day (`fallback:<kind>:<userId>:<YYYY-MM-DD>` row in `notification_schedule`).
- Channels and the weekly budget, the 08:00–22:30 hours and the household recipient work together: the budget decides which avisos of the moment go, the moment goes by one channel, and a fallback doesn't spend a second unit.
- A kind switched off (Perfil → Avisos, `users.alert_prefs`, or `whatsapp_links.prefs`) goes out by no channel.
- The local meal-time notification «Es hora de comer» (browser `setTimeout`, profile times) was **removed**: it repeated the morning menu with other hours and only rang with the app open.

## La semana, hecha (PRO-382, D-158)

Paso 2 del piloto automático: once Mimo made next week (PRO-381), **one message** tells the household (`services/autoplanNotice.ts`, tests `autoplanNotice.test.ts`).

- **When:** in the scheduler tick, right after `runWeeklyAutoplanIfDue` (`sendAutoplanNoticesIfDue`), from Thursday 18:00 to Sunday, only 08:00–22:30, up to 30 households a tick. Once per household and week: `payload.noticeAt` is set on the week's claim row (`autoplan:<scope>:<weekStart>`, conditional update) before sending, and `payload.notice` keeps the outcome (`{ channel }`, `{ dropped: 'tope' }`, `{ skipped }` or `{ error }`). Not sent when the household already opened that week (the /menu card), changed it, or the week it sees is no longer Mimo's.
- **To whom:** the person the week was made for (the owner, `pickAutoplanHouseholds`).
- **Budget:** priority 1 (`weekly_autoplan`), spends one of the week's 4 units (D-158.2). Logged in `notice_candidates` like any aviso, with `channel` = `whatsapp`, `push` or `email`.
- **Channel** (`autoplanChannels`, pure; then `deliverInOrder`, the next one only when the previous didn't get through):
  1. **WhatsApp**, written from its guide (`MESSAGE_GUIDES.weekly_autoplan`, see [WhatsApp](./whatsapp.md)): as text inside the 24 h window; outside it, only by its own template `WHATSAPP_TEMPLATES.weekly_autoplan` (`mimoia_semana_lista` once Meta approves it, MIG-23), never the generic `WHATSAPP_TEMPLATE_NAME`;
  2. the **phone notification**, if it's on (a subscribed device): «Vuestra semana ya está hecha» · «Del 16 al 22 de noviembre: Lentejas, Pollo al horno, Merluza… La lista también está lista.», opens `/menu?week=<lunes>`;
  3. **email** (`autoplanEmail`, see [Email](./email.md)), to whoever has neither, or when neither could carry it.
- **The reply** (WhatsApp): the first message after it (while it's the last thing Mimo sent that person, before the Monday) is `autoplan_accepted` («vale», or anything that changed nothing) or `autoplan_changed` when Mimo changed the week with its tools (`AUTOPLAN_CHANGE_TOOLS`: `swap_meal`, `add_dish`, `remove_dish`…; `noteAutoplanReply` in `weeklyAutoplan.ts`). Changes go through the usual tools; `autoplan_changed` stays once per household and week.

## Lo que dicen los avisos: el plato y una acción (PRO-1337, D-1029)

The four avisos Mimo sends by itself that ask for something name the household's concrete thing — a dish or a day, never «tu menú» — and end in **one single action of one tap**, with «es un momento» where it fits (a study found reminders naming the concrete goal worked and generic ones didn't; expected effect small, 1–2 points on `week2MenuReady`). How many and when doesn't change (weekly cap and hours as before).

| Aviso | Names | The one action |
|---|---|---|
| The Thursday week (card on `/menu`) | «El lunes cenáis Lentejas estofadas.» (`autoplanHighlightOf`) | «Ver la semana, es un momento» (or, on that week, «Ver la lista») |
| ¿Toca compra? | The shopping day by name and the fresh things missing | The list link, no question |
| ¿Hiciste la cena? | Tonight's dish | Its one question, answered by the buttons (👍 / 👎 / No la hice) |
| Domingo de planificar | The week by its Monday («La semana del lunes 30 de noviembre») | «¿Te la preparo? Es un momento.» (Sí, prepáralo / Ahora no); meals out, guests and the fridge as an invitation, not more questions |

The written versions (guided writer) are checked in code: the day or the dish is a required string, the Sunday and the check-in allow one «?» (`oneQuestion`), the shopping reminder none (`noQuestion`); otherwise the fixed text goes. Texts in [WhatsApp](./whatsapp.md) and [Menus](./menus.md). Tests: `avisosConcretos.test.ts`.

## Avisos (Perfil → Avisos)

PRO-237 (D-080). `/profile/avisos`, linked from Perfil → Recordatorios → «Avisos». Users can:
- see every alert Mimo sends first — Menú del día (off until asked for, PRO-215), Hora de empezar a cocinar, Sacar del congelador y poner en remojo, ¿Hiciste la cena?, ¿Toca compra?, **La semana, hecha cada jueves** (PRO-381), Domingo de planificar, Repaso del congelador — with one line on **where it arrives** («Por WhatsApp · si no sale, notificación del móvil», «Notificación del móvil», «En tu menú, en la app», «Apagado», or why it doesn't: «Solo llega por WhatsApp.», «Conecta WhatsApp o activa las notificaciones del móvil.», «Activa los avisos por WhatsApp.», «No hace falta: Mimo os deja hecha la semana cada jueves.»);
- **La semana, hecha cada jueves** (`weekly_autoplan`, D-158): on for everyone (missing key = on). Every Thursday from 18:00 Mimo leaves next week done in the menu (channel `app`: it's the week itself and a card on `/menu`, not a message; see [Menus → Piloto automático](./menus.md)). Switching it off stops it for the whole house. While it's on, **Domingo de planificar** (`weekly_nudge`) doesn't go and its row says «No hace falta: Mimo os deja hecha la semana cada jueves.»; it comes back for whoever switches the autopilot off;
- switch each one on or off (saved on tap; off = off on every channel); since PRO-1303, after 3 avisos of any kind in a row unanswered on WhatsApp, Mimo pauses all of them and asks once «¿Te sigo avisando?» — they wait until the person answers or writes, and «No» switches them all off here (see [WhatsApp](./whatsapp.md) → «Unanswered avisos pause themselves — all at once»). A household that hasn't opened this week's menu nor written in 14 days gets no «Hora de empezar a cocinar» nor «¿Hiciste la cena?»;
- see the state of WhatsApp, Telegram (only while the channel is on, PRO-313) and the phone notification (link back to Perfil), and that email only carries the account plus the Friday menu (its switch, the same as in Perfil).

The rows come from `buildAlertRows` (`@ona/shared`, `types/alerts.ts`), the same rules as *Channels*. Switches live in `users.alert_prefs` (migration `0087_alert_prefs`, missing key = on — except the morning menu `daily_brief`, which is opt-in (PRO-215: on only if some store says on, `ALERT_OPT_IN_KINDS`)) and are mirrored into `whatsapp_links.prefs` when WhatsApp is linked; a kind is off if either says off (`mergeAlertPrefs`, read by `runProactiveTick` and the prep-alert tick). Turning a kind on with WhatsApp linked also turns on «Avisos por WhatsApp». `PATCH /whatsapp/link { prefs }` goes through the same code.

**A qué hora (PRO-1301).** Below the switches, «A qué hora» («Para toda la casa»): a time field for **Menú del día** (08:00–13:00) and **¿Hiciste la cena?** (19:00–22:00), each with «La de siempre.» or «La hora que elegisteis.», «Guardar» when changed and «Volver a la de siempre». Saved per household in `households.daily_brief_time` / `dinner_checkin_time` (migration `0115_alert_times`, "HH:MM" Madrid, null = the default): the morning menu goes from that time for 90 minutes instead of from breakfast time (`user_memories.meal_times`, default 09:00), and the dinner question at that time, for an hour, instead of 2 h after dinner (`isDailyBriefWindow` / `isDinnerCheckinWindow` with `alertTimes`, read by `runProactiveTick` with `loadHouseholdAlertTimes`). The 08:00–22:30 hours, the weekly budget and the switches still apply. `GET /notifications/prefs` adds `times { daily_brief, dinner_checkin: { time, custom } }` (none saved: today's default, `resolveAlertTimes` in `@ona/shared`); `PATCH /notifications/prefs { times: { <kind>: "HH:MM" | null } }` checks the range (`alertTimeError`, 400 with the sentence), null goes back to the default, and logs `alerts_changed { kind, time: propia | por_defecto }`. Before, two households asked Mimo to change an aviso's time: it couldn't, and once said «apuntado» without saving anything. Tests: `alertTimes.test.ts`, `apps/web/e2e/profile-avisos.spec.ts` (third test).

**Mimo (D-051, web chat and WhatsApp):** `get_alerts` reads the same list («¿qué avisos tengo?», «¿por dónde me avisas?») and `set_alerts { kind | all, enabled }` flips the same switches («no me mandes el menú del día»); `all` with WhatsApp linked also flips «Avisos por WhatsApp»; `all` on never turns on the morning menu. `all` is not a separate master switch: it flips each kind, and the answer lists how each kind ended up (PRO-1385), so Mimo repeats that state instead of guessing. `set_alert_time { kind: daily_brief | dinner_checkin, time | reset }` (PRO-1301) changes the household's time through the same route («mándame el menú a las 8», «pregúntame por la cena a las 21:30»); a time out of range or another aviso changes nothing and says why, and `get_alerts` says both times. `set_whatsapp_notifications` (before PRO-237 the only way) stays and goes through the same code. Switching a kind off here also logs `notifications_off` (PRO-216).

Tests: `alertPrefs.test.ts` (rows, merge, both skills on both channels, the Thursday week and the Sunday nudge), `apps/web/e2e/profile-avisos.spec.ts` (390×844, both switches).

## Required env vars

API (`ona-api` on Railway):
- `VAPID_PUBLIC_KEY` — base64url public key from `web-push generate-vapid-keys`.
- `VAPID_PRIVATE_KEY` — matching base64url private key.
- `VAPID_SUBJECT` — defaults to `mailto:hola@mimoia.com`. Must be a `mailto:` or `https://` URL per RFC 8292.

Web (`ona-web` on Railway):
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` — the same public key as the API. Baked into the client bundle at build time.

When any of these is missing the pipe degrades to "not configured" instead of crashing the server; the Profile card hides the button.

## Known Limitations

- iOS Safari ships push only inside an installed PWA (home-screen icon). The Profile card surfaces a hint when `isWebPushSupported()` returns false.
- Payload size limit ~4 KB per RFC 8030. Mimoia's payloads (`{ title, body, url, tag }`) sit well under that.

## Related specs

- [User Memory](./user-memory.md) — `prep_habits` memory key (PR-A) drives which ingredient-based prep alerts fire for which user (the recipe's own preparativos don't need it, PRO-220).
- [Recipes](./recipes.md) — `ingredients.prep_requirements` (PR-C) is the input table for "needs to be defrosted 24h before"; `recipes.advance_prep` (PRO-220) holds the recipe's preparativos.
- [Menus](./menus.md) — `POST /menu/generate` and `swap_meal` are the events that enqueue prep alerts via the scheduler (PR-D).

## Source

- [apps/api/src/db/schema.ts](../apps/api/src/db/schema.ts) — `pushSubscriptions` + `notificationSchedule` tables
- [apps/api/src/db/migrations/0020_push_subscriptions.sql](../apps/api/src/db/migrations/0020_push_subscriptions.sql)
- [apps/api/src/db/migrations/0022_notification_schedule.sql](../apps/api/src/db/migrations/0022_notification_schedule.sql)
- [apps/api/src/services/pushNotifier.ts](../apps/api/src/services/pushNotifier.ts) — VAPID-configured dispatcher with dead-endpoint reaping
- [apps/api/src/services/notificationScheduler.ts](../apps/api/src/services/notificationScheduler.ts) — enqueue / clear / tick / start
- [apps/api/src/services/notifications/budget.ts](../apps/api/src/services/notifications/budget.ts), [budgetStore.ts](../apps/api/src/services/notifications/budgetStore.ts) — weekly budget (PRO-215); tests `noticeBudget.test.ts`
- [apps/api/src/services/notifications/hours.ts](../apps/api/src/services/notifications/hours.ts), [recipient.ts](../apps/api/src/services/notifications/recipient.ts) — 08:00–22:30 and household avisos to one person (PRO-236); tests `noticeHours.test.ts`
- [apps/api/src/db/migrations/0076_notice_candidates.sql](../apps/api/src/db/migrations/0076_notice_candidates.sql)
- [apps/api/src/services/notifications/alertPrefs.ts](../apps/api/src/services/notifications/alertPrefs.ts), [apps/api/src/routes/notifications.ts](../apps/api/src/routes/notifications.ts), [packages/shared/src/types/alerts.ts](../packages/shared/src/types/alerts.ts) — «Avisos» switches and rows (PRO-237)
- [apps/web/src/app/profile/avisos/page.tsx](../apps/web/src/app/profile/avisos/page.tsx), [apps/web/src/hooks/useAlerts.ts](../apps/web/src/hooks/useAlerts.ts) — the «Avisos» screen
- [apps/api/src/db/migrations/0087_alert_prefs.sql](../apps/api/src/db/migrations/0087_alert_prefs.sql)
- [apps/api/src/db/migrations/0115_alert_times.sql](../apps/api/src/db/migrations/0115_alert_times.sql), [apps/api/src/services/assistant/alertTimeSkills.ts](../apps/api/src/services/assistant/alertTimeSkills.ts) — the household's alert times and `set_alert_time` (PRO-1301)
- [apps/api/src/services/notifications/channels.ts](../apps/api/src/services/notifications/channels.ts) — one channel per kind, fallback, push stand-in for WhatsApp messages (PRO-234)
- [apps/api/src/services/autoplanNotice.ts](../apps/api/src/services/autoplanNotice.ts) — «vuestra semana ya está hecha» (PRO-382): channel, guide, push and email; tests `autoplanNotice.test.ts`
- [apps/api/src/routes/push.ts](../apps/api/src/routes/push.ts) — `/push/*` endpoints
- [apps/api/src/routes/menus.ts](../apps/api/src/routes/menus.ts) — calls `enqueuePrepAlertsForMenu` after `POST /menu/generate` and the manual swap path
- [apps/api/src/config/env.ts](../apps/api/src/config/env.ts) — `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- [apps/api/src/index.ts](../apps/api/src/index.ts) — `startScheduler()` boot wiring
- [apps/web/worker/index.ts](../apps/web/worker/index.ts) — `push` + `notificationclick` handlers (compiled into the generated SW by `next-pwa`)
- [apps/web/src/lib/webPush.ts](../apps/web/src/lib/webPush.ts) — `isWebPushSupported`, `urlBase64ToUint8Array`, `getOrCreatePushSubscription`
- [apps/web/src/hooks/useWebPush.ts](../apps/web/src/hooks/useWebPush.ts) — React hook used by the Profile card
- [apps/web/src/app/profile/ajustes/page.tsx](../apps/web/src/app/profile/ajustes/page.tsx) — `PushNotificationsCard` component (in Ajustes since PRO-1202)
