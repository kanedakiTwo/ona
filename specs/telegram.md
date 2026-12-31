# Telegram

Talk to **Mimo** from Telegram: the same assistant as in the app and on WhatsApp, with the same skills, memory, monthly € budget and health rule, through a Telegram bot (PRO-313).

**Status (2026-12-01): pieces 1–3 built; the channel switches on with three variables.** Piece 1 (talking to Mimo by text), piece 2 (the «Mimo en Telegram» row in Perfil, to connect and disconnect) and piece 3 (the avisos by Telegram). Everything is off — no row in Perfil, every Telegram route but the status answers 404 — until `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` and `TELEGRAM_BOT_USERNAME` are all set on `ona-api` and the webhook is registered (see *Configuration*). Legal's OK (LEG-35, 2026-10-23) came with three conditions, all met in the same change: `/privacidad` names Telegram (below, *Privacy*), nothing about health is stored from Telegram, and the first message says Mimo is an AI.

## User Capabilities

- **Perfil → «Mimo en Telegram»** (next to «Mimo en WhatsApp», only while the channel is on; `TelegramSection`, e2e `profile-telegram.spec.ts` at 390×844). One row «Telegram»:
  - **Sin conectar** — «Sin conectar · habla con Mimo también desde Telegram» and the button **«Conectar Telegram»**: it asks for a link (`POST /telegram/link-code`) and opens `https://t.me/<bot>?start=<code>` in a new tab. The row then says «Pulsa «Iniciar» en Telegram para terminar», with an **«Abrir Telegram»** button (in case the browser blocked the tab) and «Esperando… el enlace caduca en 10 min.»; it asks `GET /telegram/status` every 3 s and turns «Conectado» by itself. An expired link: «El enlace ha caducado. Pide otro.»
  - **Conectado** — «Conectado», **«Abrir chat con Mimo»** (`https://t.me/<bot>`) and **«Desconectar»**, which asks first («¿Desconectar Telegram?» → «Sí, desconectar» / «Cancelar»; `DELETE /telegram/link`). Below, the switch **«Avisos por Telegram»**: on, «Te llegan por Telegram, y no por WhatsApp. Cuáles, en Ajustes → Avisos.»; off, «Apagados: si tienes WhatsApp conectado, te llegan por allí.» (`PATCH /telegram/link { notify }`).
- **Connect.** Telegram opens the chat with the bot; pressing «Iniciar» sends `/start <code>` from that chat, which proves both the app session (it minted the code) and the chat. A bot can't write first, so this is the only way in (and it is what lets the bot send avisos later).
- **First message on connecting** (Miguel's text, word for word):
  «Hola, soy Mimo, de Mimoia. Soy una inteligencia artificial y te ayudo con el menú de la semana, la lista de la compra y lo que tengas en la despensa.
  Ya estamos conectados con tu cuenta. Pídeme lo que quieras, por ejemplo: «hazme el menú de la semana» o «¿qué ceno hoy con lo que tengo?».
  Los avisos (menú de hoy, compra, descongelar) te llegan por aquí si los tienes activados en tu perfil.»
  A plain `/start` (or an old code) from a chat that is already connected gets the same message. When the person already gets the avisos by WhatsApp, a second message follows: «Tus avisos siguen llegando por WhatsApp. Si los prefieres aquí, escribe ALTA o cámbialo en tu perfil.»
- **Anyone else** (a chat that isn't connected, or a bad, used or expired code) gets, every time: «Hola, soy Mimo, de Mimoia, una inteligencia artificial. Para hablar conmigo aquí, conecta Telegram desde tu perfil en mimoia.com.» Mimo is never called and nothing is spent.
- **Talking to Mimo.** A connected chat writes text and Mimo answers like on WhatsApp: changes to the menu, the list, the pantry, recipes, questions about cooking. After generating the week (or reading the shopping list) the reply carries the same text digest WhatsApp falls back to (no week picture yet). `[[opciones: Sí | No]]` turns into a one-time reply keyboard: a tap sends the option back as a normal message. `*negrita*` shows as bold. While Mimo works, the chat shows «escribiendo…».
- **Only text for now.** Voice notes, photos, stickers and files get «Por aquí, de momento, solo leo mensajes de texto. ¿Me lo escribes?».
- **HUMANO** (and the same words as on WhatsApp: «hablar con una persona», «soporte»…) gets how to reach the team.
- **BAJA / ALTA** (and the same words as on WhatsApp: «STOP», «no quiero más avisos», «activar avisos»…; the whole message only) switch «Avisos por Telegram», before any other gate (also on the Gratis plan or over the cap) and without Mimo: «Hecho: no te enviaré más avisos por aquí. Si cambias de idea, escribe ALTA o actívalos en tu perfil.» / «Hecho: te enviaré los avisos por aquí, los que tengas activados en tu perfil. Para dejar de recibirlos, escribe BAJA.» Both lines stay in the chat's history.
- **Disconnect** («Desconectar» in Perfil, `DELETE /telegram/link`) removes the link and its stored conversation; the avisos go back to WhatsApp (if on) or stop.

## Avisos by Telegram (piece 3)

**One alert, one channel.** Whoever has «Avisos por Telegram» on gets **every** aviso by Telegram and none by WhatsApp: the morning menu (only if asked for), start cooking, «¿qué tal la cena?», shopping, Sunday planning, the monthly freezer review and the prep alerts (descongelar, remojo…). The rest is exactly WhatsApp's: the planner, its windows and cooldowns, Perfil → Avisos (`users.alert_prefs`), the household recipient (shopping and Sunday to one person per household, counting Telegram and WhatsApp members together), the 4-a-week budget, 08:00–22:30, the Gratis plan (none), the monthly cap, the households not cooking from the menu, and the guided writer ([WhatsApp → Proactive messages](./whatsapp.md)).
- **The rule** (`telegram_links.notify`): set when the chat links — **on** unless the person already gets the avisos by WhatsApp (`whatsapp_links.notify`); then WhatsApp stays the default. The Perfil switch, BAJA and ALTA change it. With it on, Telegram wins even if WhatsApp's avisos are on too; off, the avisos go as before (WhatsApp, else the phone notification for the prep alerts).
- **Sending** (`telegram/avisos.ts`): no templates and no 24 h window — the bot can write once the person pressed «Iniciar». Each message ends with «— Mimo, asistente con IA» (`AI_SIGNATURE`, LEG-34), added by the code; buttons ([👍] [👎] [No la hice], [Lo hago] [Cambia a algo rápido], [Sí, prepáralo] [Ahora no]…) become a one-time reply keyboard whose tap reaches Mimo as a normal message, with the aviso in the chat's history (kind = the aviso's, without the AI line) to read it against. If Telegram fails (the person blocked the bot, an API error), the same moment goes once as a phone notification, like WhatsApp's fallback.
- **Cooldowns and the log:** `notice_candidates` (channel `telegram`), since Telegram keeps no outbound rows; each aviso sent leaves the usage event `telegram_aviso_sent` (`kind`).
- **The writer** gets the household memory, the last 12 h of this chat, the earlier messages of that kind and the last avisos (`telegramGuidedContext`); the language of the avisos is read from the person's messages here.
- Perfil → Avisos says «Por Telegram · si no sale, notificación del móvil», and its «Canales» card «Telegram: conectado: los avisos te llegan por Telegram, no por WhatsApp.» / «conectado, sin avisos.» / «sin conectar.»; Mimo's `get_alerts` says the same.

## Health data

- **Nothing about health is ever stored from Telegram**, exactly like WhatsApp (LEG-03 / PRO-24), until Legal says otherwise. A Telegram turn runs the engine in WhatsApp mode on purpose: the skills see `channel: 'whatsapp'`, so `update_profile`, `update_memory`, the ficha tools, the fridge reader and the app API header drop allergies, intolerances, restrictions and physical data and answer with the web profile link. Restrictions saved from the web are still respected.
- Only the wording changes: the prompt says «Canal Telegram» and «Por Telegram nunca guardas datos de salud», and tells Mimo that a tool line saying «por WhatsApp» applies here too and must be told as «por aquí» / «por Telegram» (`forTelegram`, `TELEGRAM_CHANNEL_NOTE` in `systemPrompt.ts`). The shop-order links still open the user's WhatsApp, as they do everywhere.

## Message handling

1. `POST /telegram/webhook`: **404** while the channel is off; **401** unless `X-Telegram-Bot-Api-Secret-Token` equals `TELEGRAM_WEBHOOK_SECRET` (compared in constant time); otherwise a fast **200** and the turn runs after it, one at a time per chat in arrival order.
2. Only messages from a person in a **private chat** count: groups, channels, other bots, edited messages and button callbacks are dropped. Messages older than 2 hours (a webhook backlog) are dropped, like on WhatsApp.
3. A connected chat's `update_id` is claimed before anything else: a retried or older update is dropped.
4. Gates in this order, before any paid work: the Gratis plan (trial over, PRO-385: only «En el plan Gratis, Mimo descansa…» with the link to choose a plan), the monthly € budget of the assistant and the monthly spend cap (same `checkBudget` as WhatsApp: «Has alcanzado tu límite mensual…»).
5. Mimo sees the last 12 h of this chat (at most 40 entries kept, with the ⟦hecho: …⟧ line of each turn's tools), built by WhatsApp's `buildChatHistory`.
6. Errors: «Vaya, algo ha fallado. Inténtalo de nuevo en un momento.»

Not on Telegram: the WhatsApp-first sign-up (a Telegram turn never runs the first steps), the end-of-reply offers (invite the family, another household, the leftovers question), recipe import from photos, voice notes, the week picture, the daily conversation reviewer and its flags, the pause after 3 unanswered avisos (PRO-1303), the buttons answered without Mimo (on Telegram a tap goes to Mimo, so over the monthly cap it gets «Has alcanzado tu límite»), the founder offer and «hoy cocina X» (WhatsApp only), and the 30-day return disclosure.

## Data model

- `telegram_links`: `user_id` (unique) ↔ `chat_id` (unique, text), `linked_at`, `last_inbound_at`, `last_update_id`, `notify` («Avisos por Telegram», migration `0120_telegram_avisos.sql`), `history` (jsonb, last 12 h / 40 entries of the conversation: direction, kind, text, status, time and the turn's trimmed tool trace). One chat per account and one account per chat: a code from another account moves the chat there; a new chat replaces the account's previous one; the history starts empty. Deleting the account or unlinking deletes it.
- `telegram_link_codes`: one-time codes (`code` 32 url-safe characters, 24 random bytes; `expires_at` = 10 minutes; `used_at`). A new code invalidates the user's previous unused one. Migration `0093_telegram_channel.sql` (only `CREATE TABLE` and an index).
- Costs: each turn is one `cost_events` row with feature `telegram_chat` (cost channel `telegram`), and counts against the same monthly € budget as the web chat and WhatsApp.

## API

- `POST /telegram/webhook` (public, secret header): see above.
- `GET /telegram/status` (auth): `{ available, linked, notify, chatLink }`; off → `{ available: false, linked: false, notify: false, chatLink: null }` (Perfil shows no row).
- `POST /telegram/link-code` (auth): **201** `{ expiresAt, url }` with `url = https://t.me/<TELEGRAM_BOT_USERNAME>?start=<code>`. **404** `TELEGRAM_DISABLED` while off (before auth: the route doesn't exist for anyone).
- `PATCH /telegram/link { notify: boolean }` (auth): **200** `{ notify }`; 400 without a boolean; 404 `TELEGRAM_DISABLED` while off, `TELEGRAM_NOT_LINKED` without a chat.
- `DELETE /telegram/link` (auth): **204**, also with the channel off.
- `GET /notifications/prefs` adds `telegram { available, linked, notify }`.
- Usage events ([Metrics](./metrics.md)): `telegram_linked` (`avisos`), `telegram_unlinked`, `telegram_avisos_changed` (`on`, `via` perfil · chat), `telegram_aviso_sent` (`kind`).

## Configuration (`ona-api`)

All optional; **the channel is on only with the three set**, and off (no row in Perfil, no avisos, 404) without any of them. To switch it on: create the bot with @BotFather, set the three on `ona-api`, deploy, and register the webhook once.

- `TELEGRAM_BOT_TOKEN`: the bot's token from @BotFather.
- `TELEGRAM_WEBHOOK_SECRET`: 1–256 characters `[A-Za-z0-9_-]`, given to Telegram as `secret_token`.
- `TELEGRAM_BOT_USERNAME`: the bot's username, without `@`.
- Register the webhook once: `curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" -d url=https://<api>/telegram/webhook -d secret_token=$TELEGRAM_WEBHOOK_SECRET -d 'allowed_updates=["message"]'`.

## Privacy (LEG-35)

`/privacidad` names Telegram as a **separate controller, not one of our processors** (`data-testid="privacy-telegram"` in «5. Con quién los compartimos», Legal's text: messages pass through Telegram, its own policy, data of EU sign-ups in the Netherlands and shared within its group with SCCs, no end-to-end encryption, no health data by Telegram); «2» adds «Si conectas Telegram, también tu identificador de Telegram, tu nombre visible y tu usuario.» (`privacy-telegram-data`); «3» says the ficha learns from Mimo «en la web, por WhatsApp y por Telegram»; «4» how the avisos by Telegram start and stop; «6» «tu historial de WhatsApp y de Telegram» and «Si desconectas Telegram, borramos el vínculo…» (`privacy-telegram-unlink`). Pinned by e2e `legal-notice.spec.ts`. See [Privacy](./privacy.md).

## Constraints

- On only with the three variables; while off, nothing user-facing offers it (Mimo's public facts say it's in Perfil «si lo ves»).
- Health data: never stored from here (see above). Ficha and menu-edit records made from a Telegram turn are labelled as WhatsApp (they share the channel on purpose); the cost ledger is the only place that tells them apart.
- Text only; the avisos lose what WhatsApp does without the model (see *Not on Telegram*).
- If both channels are linked with avisos on, Telegram's switch decides; ALTA on WhatsApp doesn't move them back (switch off «Avisos por Telegram» or write BAJA in Telegram).

## Related specs

- [WhatsApp](./whatsapp.md): the channel this one reuses (engine mode, history, rendering, budget, health rule).
- [Advisor](./advisor.md): the engine and skills.
- [Metrics](./metrics.md): `telegram_chat` in the cost ledger; the `telegram_*` usage events.
- [Notifications](./notifications.md): one alert, one channel.
- [Privacy](./privacy.md).

## Source

- [apps/api/src/routes/telegram.ts](../apps/api/src/routes/telegram.ts): webhook, link code, unlink.
- [apps/api/src/services/telegram/](../apps/api/src/services/telegram/):
  - `config.ts` (on/off), `secret.ts` (webhook secret), `updateParser.ts` (Update → message), `linking.ts` (code, `t.me` links), `copy.ts` (texts), `avisos.ts` (piece 3: who gets them, the send, prep alerts);
  - `inbound.ts` (the turn: linking, gates, engine, reply), `format.ts` (WhatsApp-shaped reply → Telegram HTML + reply keyboard), `history.ts` (stored conversation), `store.ts` (DB), `client.ts` (Bot API), `wiring.ts` (real deps, WhatsApp's budget and digest).
- `forTelegram` / `TELEGRAM_CHANNEL_NOTE` / `ChatSurface` in [apps/api/src/services/assistant/systemPrompt.ts](../apps/api/src/services/assistant/systemPrompt.ts); `surface` in `ChatOptions` ([engine.ts](../apps/api/src/services/assistant/engine.ts)).
- `telegramLinks`, `telegramLinkCodes` in [apps/api/src/db/schema.ts](../apps/api/src/db/schema.ts); [0093_telegram_channel.sql](../apps/api/src/db/migrations/0093_telegram_channel.sql).
- Piece 3 wiring: `runProactiveTick` / `plannedAvisosFor` / `splitAvisoChannels` / `telegramGuidedContext` in [whatsapp/outbound.ts](../apps/api/src/services/whatsapp/outbound.ts); `channelsFor` in [notifications/channels.ts](../apps/api/src/services/notifications/channels.ts); prep alerts in [notificationScheduler.ts](../apps/api/src/services/notificationScheduler.ts); `buildAlertRows` in [packages/shared/src/types/alerts.ts](../packages/shared/src/types/alerts.ts).
- Web: [TelegramSection.tsx](../apps/web/src/components/profile/TelegramSection.tsx), [useTelegram.ts](../apps/web/src/hooks/useTelegram.ts), `/privacidad`.
- Tests: [telegram.test.ts](../apps/api/src/tests/telegram.test.ts), [telegramAvisos.test.ts](../apps/api/src/tests/telegramAvisos.test.ts), e2e [profile-telegram.spec.ts](../apps/web/e2e/profile-telegram.spec.ts) and `legal-notice.spec.ts`.
