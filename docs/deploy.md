# Deploy

Mimoia runs on Railway in two services + a Postgres:

- `ona-api` — Express API (`apps/api/`)
- `ona-web` — Next.js frontend (`apps/web/`, prod build via `next build`)
- `Postgres` — managed Postgres

Custom domain (since 2026-10-07): `mimoia.com` and `www.mimoia.com` → `ona-web` (port 3000), DNS at Namecheap (ALIAS `@` + CNAME `www` to the `*.up.railway.app` targets Railway gave, plus two `_railway-verify` TXT; MX records are Namecheap email forwarding for `hola@`). `www.mimoia.com` 308-redirects to the apex (`redirects()` in `apps/web/next.config.ts`, pinned by `e2e/canonical-host.spec.ts`). `ona-web-production.up.railway.app` still serves too; `ona-api` keeps its Railway URL. `WEB_PUBLIC_URL` on `ona-api` = `https://mimoia.com`.

There is **no GitHub-Railway repo connection**: nothing deploys on push. Both services are built with **Railpack** (Railway's builder; legacy `NIXPACKS_*` vars are no longer respected), which takes the Node version from the root `package.json` `engines.node` (**22.x**; CI uses the same). `apps/*/Dockerfile` are not used by Railway (kept for local container experiments). The web build needs no network beyond the npm registry: its fonts are files in `apps/web/src/app/fonts/` (`next/font/local`), not `next/font/google`, which downloaded them from Google on every build and could fail it (E-161, 2026-12-11).

## How code reaches production (the only way)

Code reaches `master` and production **only by publishing from the HQ office** (the «Publicar» button in its app, or `hq publicar`). Straight to `master`, only docs-only commits (the `paths-ignore` list in `ci.yml`).

1. **Branch.** Every change lives on a `claude/…` branch started from `master` (the Taller's are `claude/pro-NNN-<short>`).
2. **CI on the branch.** `ci.yml` runs on every push to `claude/**`: type-check + unit tests, the route smoke and the e2e shards (see `.github/README.md`). Only a green branch can be published.
3. **The office's publishing queue** (no AI, one branch at a time): it merges the latest `master` into the branch and runs CI on that merge (unless the rule below lets it skip that second CI); deploys it to **staging** under the staging lock and runs the deep smoke (`scripts/smoke-remote.sh … --deep`); then moves `master` to it and deploys **production** from a clean checkout of that commit, with the production smoke. Sensitive changes (prices, plans, billing, legal texts, migrations that do more than add) wait on their branch for Miguel's tap, without holding up the rest.
4. **If a step fails** (the merge conflicts, the merge's CI or the staging smoke is red) the branch goes back to whoever made it, with `master` already merged in. Two exceptions (E-161, 2026-12-11):
   - **A test that is broken on `master` doesn't stop other branches.** If the merge's CI fails only in tests that also fail on `master`'s latest CI, or in spec files the branch doesn't touch, the publication isn't dropped: the office says which test it is, opens a task with an owner to fix it right away (or to quarantine it with `test.fixme` and that task's ID in a comment), and goes on with staging, which stays mandatory. A failure in anything the branch touches still sends it back.
   - **A Railway deploy that ends in `FAILED` is retried once** (same tree, same sha) before the publication counts as failed or rolls back, and the build log's last lines go to the Registro. `CRASHED` (the app started and died) is not retried.

**Skipping the second CI (D-1053, 2026-12-11).** The office publishes the merge commit without waiting for a new full CI when all of these hold:

- the branch's own sha already has a green CI;
- `master` merges into it cleanly (no conflicts);
- no file changed on `master` since the branch's base (`git merge-base`) is also changed by the branch (the two lists don't intersect);
- neither side touches a migration (`apps/api/src/db/migrations/**` or `apps/api/src/db/schema.ts`), `packages/shared/**`, any `package.json` or `pnpm-lock.yaml`, `.github/**`, or a config file (`*.config.*`, `tsconfig*.json`, `turbo.json`, `pnpm-workspace.yaml`, `.env*`, `Dockerfile`, `railway.*`, `nixpacks.toml`).

Otherwise the merge goes through the full CI as before. Staging and its deep smoke run in every case: they are the net for whatever two separately green changes could break together.

Rolling back is publishing the previous commit again. `scripts/deploy.sh` below is the **reserve**, for when the office can't publish (an emergency hotfix, the office down).

## Reserve: deploying by hand with `scripts/deploy.sh`

### One-time setup per machine

**Account (since 2026-10-08):** the `ona-app` project lives in Miguel's **personal** Railway workspace, «Miguel's Projects» (Hobby). It was transferred from the AiKit company workspace, which no longer has access. On Miguel's laptop the CLI's own login is the AiKit company account (used for other projects), so don't `railway logout`. Run every Mimoia command with Miguel's personal account token in the environment instead; it overrides the login for that command only:

```bash
export RAILWAY_API_TOKEN="$(cat ~/.config/mimoia/railway-token)"   # personal account token, chmod 600, never in a repo
railway whoami                             # → Miguel's personal account (not AiKit)
```

`scripts/deploy.sh` loads that file by itself when neither `RAILWAY_TOKEN` nor `RAILWAY_API_TOKEN` is set. Plain `railway …` commands still need the `export`.

On a machine without another Railway account:

```bash
brew install railwayapp/railway/railway   # or `npm i -g @railway/cli`
railway login                              # opens browser, paste-back code
railway link                               # pick `ona-app` project
```

The office's project tokens (`taller-staging`, `taller-production`) belong to the project and survived the transfer.

### The guarded wrapper

From a clean checkout of `master`:

```bash
scripts/deploy.sh             # api, then web
scripts/deploy.sh api         # or just one service (api | web | all)
scripts/deploy.sh --dry-run   # run the checks + print the plan, deploy nothing
```

`railway up` uploads the local working directory as-is, so without a guard prod can end up running code that exists in no commit. The wrapper refuses to deploy unless:

1. the working tree is clean — no staged, unstaged **or untracked** files (they would be uploaded too);
2. `HEAD` equals `origin/master` after a fresh `git fetch` — i.e. the commit is pushed. If `HEAD` is *behind* `origin/master` it refuses as well, unless you pass `--allow-behind` for an intentional rollback;
3. **production only: CI is green for this code** (2026-10-15). It looks for a successful run of the `CI` workflow on `HEAD` **or on any commit whose diff with `HEAD` only touches docs** (`specs/`, `docs/`, `CLAUDE.md`, `plans/`, `reports/`, `README.md` — the same list as `paths-ignore` in `ci.yml`). So the branch's green run is enough when `master` has the same code. If CI is still running it says so; `--skip-ci-check` overrides it (emergencies only). Needs the `gh` CLI with read access to the repo.

**Why a deploy is faster since 2026-10-15** (it used to take about an hour from PR to production):
- **E2E in 10 shards cut by time** on 10 runners (`e2e-shard` matrix, `E2E_SHARD=N/10`, 30 minutes each), each with its own Postgres, API and web; the `E2E (Playwright)` check is an aggregator that is green only when every shard is, and prints each shard's minutes (job summary) and every spec's time (`E2E durations` notices). Each shard gets whole spec files chosen by their measured time (`apps/web/e2e/shards.mjs` with `durations.json`, longest first to the emptiest shard); `--shard=N/M` counted tests instead, and on 2026-12-17 the 6 shards took 14 to 27 min. Refresh the times now and then with `node apps/web/scripts/e2e-durations.mjs update <run-id> [<run-id>…]` (public API, no token; with several green runs each spec gets its median); a new spec without a time counts as the median. Since 2026-12-23 (D-1070) the shards and the route smoke don't wait for `Lint + tests` (a red there still turns the run red), the web boots and compiles its routes 4 at a time while the database and Chromium get ready, with `next dev`'s webpack cache from an earlier run, and Postgres starts from `scripts/ci-postgres.sh` (the pull retried, with a second registry) instead of a service container whose failed pull turned the run red. The whole CI went from ~28 to ~15 min. Serially the 71 specs took 16 of the CI's ~20 minutes; with 4 shards, shard 2 passed its 20 minutes on 2026-10-22 and master's CI was cancelled.
- **E2E against the compiled web** (PRO-398, once `docs/workflows/ci-e2e-web-compilada.patch` is applied to `ci.yml`): each shard runs `next build` and the standalone server (`apps/web/scripts/boot-built-web.sh`) instead of `next dev`, which compiled every route on its first hit inside the specs. `retries: 1` in CI; a test that only passes on the retry («inestable») comes out as an «E2E inestable» warning annotation and in `playwright-report/flaky.json` / `flaky.md` of the shard's artifact (`apps/web/e2e/flaky-reporter.ts`): one maintenance task of the Taller per test.
- **No second CI wait after merging** when the merge can't change what the branch's CI tested (the rule after point 4 above).
- **Docs-only pushes don't run CI** (`paths-ignore`), and **on `master` runs queue instead of cancelling** each other (`cancel-in-progress` only on branches): a docs commit used to restart the CI of the code commit before it.

It then prints the commit SHA + subject being deployed and runs the manual commands below (api first, then web). Prod therefore always maps to a pushed commit on `master`.

> **Gotcha:** `railway up` uploads the *linked project directory*, not the current directory. The clean checkout must live **outside** `/Users/alio/ona` (e.g. a scratchpad `git worktree add --detach <dir> origin/master`) and be linked there with `railway link --project ona-app --environment production`. Running the wrapper from a worktree *inside* the repo (`.claude/worktrees/…`) shipped the shared main tree instead of the commit (2026-10-08). After deploying, check the change is really live (a new string in the web chunk, the migration row in `drizzle.__drizzle_migrations`).

### Underlying manual commands

The wrapper is a thin guard around these; run them directly only when you know why the guard doesn't fit (e.g. an emergency hotfix from a dirty tree — and then commit + push it right after):

```bash
# 1) deploy api
railway up --service ona-api --detach

# 2) deploy web (do this AFTER api so the new endpoints exist when the new
#    UI tries to call them)
railway up --service ona-web --detach

# 3) sanity checks
curl -sf https://ona-api-production.up.railway.app/health        # → {"ok":true,…}
# /recipes/new renders a loading shell until client-side auth resolves, so
# check the route's JS chunk instead of the HTML:
B=https://ona-web-production.up.railway.app
for s in $(curl -s $B/recipes/new | grep -o '/_next/static/chunks/app/recipes/new/[^"]*\.js' | sort -u); do
  curl -s "$B$s" | grep -c "Importar desde URL"                   # → 1
done
# WhatsApp webhook handshake (needs WHATSAPP_VERIFY_TOKEN on ona-api):
curl -s "https://ona-api-production.up.railway.app/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=$WHATSAPP_VERIFY_TOKEN&hub.challenge=ok"  # → ok
```

The API runs `pnpm --filter @ona/api db:migrate` on boot (set in `RAILPACK_START_CMD`), so committed Drizzle migrations apply automatically on the next deploy. Right after them it runs the idempotent catalogue backfill `applyCatalogSourceLinks` (Notion «Ver fuente» links for system recipes without one; log line `[catalog-source-links] …`; see `specs/recipe-import.md`). Each deploy takes 2–4 minutes.

**Deployed commit (PRO-365, see specs/version.md).** Before uploading, the deploy should write the full hash of `HEAD` plus a newline into a `VERSION_SHA` file at the top of the tree. Git ignores that file, and so may the Railway CLI when uploading: make sure it still travels (for instance with `--no-gitignore`). Both services then report that hash; with no file they report null.

## Staging

Since 2026-10-08 the `ona-app` project has a second Railway environment, **`staging`**, duplicated from production: its own `ona-api`, `ona-web` and Postgres, at https://ona-api-staging.up.railway.app and https://ona-web-staging.up.railway.app. Differences from production:

- its own `JWT_SECRET` and `METRICS_READ_TOKEN`; WhatsApp is off (no access token, app secret, phone id or verify token), so it never messages anyone;
- `WEB_PUBLIC_URL` / `IMAGE_PUBLIC_URL_BASE` / `NEXT_PUBLIC_API_URL` point at the staging URLs;
- low spend caps (`USER_MONTHLY_SPEND_CAP_EUR=2`, `ADVISOR_MONTHLY_BUDGET_EUR=2`);
- the month's pace rule (`API_MONTHLY_BUDGET_EUR`, default 184; D-1040) runs here too, so those low caps only stop someone once staging's own month reaches the line: set `API_MONTHLY_BUDGET_EUR=0` in staging to keep them strict (the staging workspace's spend limit at Anthropic is the backstop);
- **closed beta like production** (`REGISTRATION_MODE=invite`, since 2026-10-15; it was `open`): signing up needs an invitation. The deep smoke uses the staging campaign «smoke (prueba profunda)» (code in `scripts/smoke-remote.sh`, override with `SMOKE_INVITE_CODE`); the test households (ona-hq) get theirs from `hogares.admin@example.com`, a staging-only admin in `ADMIN_EMAILS`;
- **mail sink** `EMAIL_SINK_DOMAINS=example.com`: emails to `@example.com` are kept, not sent, and read with `GET /email-sink?to=…` ([specs/email.md](../specs/email.md));
- data: a copy of production's **catalogue only** (all `ingredients` + system recipes with `author_id IS NULL` and their `recipe_ingredients`/`recipe_steps`; 198 ingredients and 78 recipes on 2026-10-08, after 22 of Miguel's recipes moved to the catalogue), plus the throwaway `smoke…@example.com` users the deep smoke creates. Never copy user data (users, households, menus, personal recipes) here. To refresh the catalogue run **`scripts/sync-staging-catalog.sh`** (`--dry-run` to only compare): it reads production in a read-only transaction, lists the recipes that differ by name, and upserts those tables into staging in one transaction (catalogue recipes gone from production are deleted from staging; user recipes and users are never touched; refuses on different migrations; an ingredient that staging has under another id than production — same name, created first by a test household's recipe — gets its staging references (recipes, pantry, unit cache, shopping lists, shop price memory) moved to production's id and the duplicate deleted, listed in the output and in `--dry-run`, PRO-206; `--no-remap` refuses instead. Local test on two throwaway databases: `ADMIN_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres scripts/sync-staging-catalog.test.sh`). Recipe photos regenerated in production live on production's volume, so staging rows point at `https://ona-api-production.up.railway.app/images/recipes/…` (public). It runs from GitHub Actions (`.github/workflows/sync-staging-catalog.yml`; *Run workflow* by hand, with a dry-run box). There is no schedule: the HQ office launches it before the test households and before staging the Taller's branch, holding the staging lock, by pushing master's tip to a `claude/hq-catalogo/<id>` branch, which `ci.yml` skips, and deletes the branch when the run ends) and `/ona-dia` runs it after every production publish. The job reads production as **`staging_sync`**, a login role created 2026-10-11 that is read-only (`default_transaction_read_only`) and can only `SELECT` `ingredients`, `recipes`, `recipe_ingredients`, `recipe_steps` and `drizzle.__drizzle_migrations`; row level security (policy `staging_sync_catalog`, enabled on those three recipe tables) limits it to the catalogue, so user recipes stay invisible. The app connects as the owner/superuser `postgres`, which bypasses RLS. Secrets: `PROD_CATALOG_DATABASE_URL` (that role) and `STAGING_DATABASE_URL`. Exit 3 = skipped because staging and production are on different migrations (the Taller staged one), not a failure. Ingredients that only exist in staging (the test households' recipes create them, and need them) are kept, and the before/after comparison covers production's ingredient ids only. Run it by hand too after editing the catalogue in production if you need it before the next run; staging is what the nightly Taller and the evening *hogares de prueba* (ona-hq D-037) test against, so drift there means testing a catalogue users don't see. On 2026-10-11 it found 42 catalogue photos still at their pre-2026-10-08 URLs in staging.

Deploy to staging the same way, from a clean checkout of `master` linked to `staging` (or with the staging project token in `RAILWAY_TOKEN`), then run the deep smoke:

```bash
scripts/deploy.sh --wait                                  # linked to staging
scripts/smoke-remote.sh https://ona-api-staging.up.railway.app https://ona-web-staging.up.railway.app --deep
```

`--wait` waits for each new deployment to report `SUCCESS` (exit 1 on `FAILED`/`CRASHED` or after 15 min). **Staging lock (PRO-OF-4):** the HQ office also deploys staging (the Taller's branches) under a lock; before any staging deploy `deploy.sh` asks it with `ssh hq-lectura cerrojo` (`scripts/staging-lock.sh`) and exits **3** while the office holds it. Free or held by Miguel (`ssh -t hq sudo hq cerrojo staging tomar`, 2 h, before deploying by hand) → it goes on; no answer (no WireGuard, e.g. a cloud routine) → it warns and goes on. `smoke-remote.sh` runs the production smoke checks; `--deep` also registers a user, generates the week's menu and reads the shopping list, and refuses to run against production.

**The office publishes to staging** as step 3 of the flow above (the Taller's branches, one at a time, under the staging lock, then the deep smoke). Deploying staging by hand is for the reserve only, with the lock taken.

## Required env vars

Both are configured in the Railway dashboard, not committed.

`ona-api` (only the non-obvious ones; the rest are documented in `.env.example`):

| Var | Notes |
|---|---|
| `RAILPACK_BUILD_CMD` | `pnpm install && pnpm --filter @ona/shared build && pnpm --filter @ona/api build` |
| `RAILPACK_START_CMD` | `pnpm --filter @ona/api db:migrate && pnpm --filter @ona/api menus:migrate-dishes && node apps/api/dist/index.js` |
| `DATABASE_URL` | Auto-injected via Railway service link to `Postgres` (uses internal hostname) |
| `JWT_SECRET` | Production secret, **≥ 32 chars** or the API refuses to boot (`openssl rand -base64 48`). Rotating it logs every user out once. |
| `ANTHROPIC_API_KEY` | For photo + URL recipe extraction |
| `GROQ_API_KEY` | First in the transcription chain (WhatsApp voice notes and Mimo's voice in the app, `POST /stt`; `specs/voice-mode.md`): Groq Whisper, free plan at console.groq.com. `GROQ_TRANSCRIBE_MODEL` defaults to `whisper-large-v3-turbo`. Then OpenAI; never AiKit (PRO-1122: no processor contract, so no users' audio; `AIKIT_TRANSCRIBE_MODEL` is no longer read and can go). With neither `/stt` answers 503 and Mimo is text-only |
| `OPENAI_API_KEY` | Last in the transcription chain (after Groq and AiKit), and the recipe-image reserve |
| `ELEVENLABS_API_KEY` / `ELEVENLABS_VOICES` / `ELEVENLABS_MODEL` | Optional: Mimo's replies read aloud (`POST /tts`). `ELEVENLABS_VOICES` = `Nombre:voiceId,Nombre:voiceId` (first = default); `ELEVENLABS_MODEL` defaults to `eleven_multilingual_v2`. Library voices need a paid ElevenLabs plan. Unset = the browser's voice. Production and staging since 2026-10-09: one voice, Miguel's clone (`Miguel:qvz8MPUNfIEXPflIyvbY`, ElevenLabs Starter on Miguel's personal account). See `specs/voice-mode.md` |
| `RESEND_API_KEY` / `EMAIL_FROM` / `RESEND_BASE_URL` | Optional: email through Resend (`specs/email.md`, PRO-93). Unset key = no email (each send logs `[email] not configured`). `EMAIL_FROM` defaults to `Mimoia <hola@mimoia.com>` (mimoia.com verified in Resend, EU region); `RESEND_BASE_URL` only for a mock. **Production: a session of Miguel sets the key, after Legal reviews `/privacidad` (D-050). Never in staging.** |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | Optional: subscriptions ([specs/billing.md](../specs/billing.md)). Payments are on only when both are set; otherwise every pay button says payments aren't open yet. Staging: test keys (`sk_test_…`). Production: live keys only once there's a business to invoice (MIG-21). The webhook secret comes from `apps/api/scripts/stripeSetup.ts --webhook-url=<api>/billing/webhook --secret-out=<file>`, which also creates the products, prices and portal. |
| `USDA_FDC_API_KEY` | For ingredient auto-create |
| `METRICS_READ_TOKEN` | Read-only token (header `x-metrics-token`, GET only) for `GET /admin/metrics`, `GET /admin/usage`, `GET /admin/errors`, `GET /admin/waitlist`, `GET /admin/price-survey`, `GET /admin/feedback`, `GET /admin/assistant-reviews/flags`, `GET /admin/catalog-wishes`, `GET /admin/extension-gaps`, `GET /admin/extension-sends`, `GET /admin/newsletter/stats`, `GET /admin/menu-planner/comparison` and `GET /notices/afina/stats`, used by the Mimoia HQ agents; unset = token access off. See `specs/metrics.md`, `specs/errors.md`, `specs/waitlist.md`, `specs/whatsapp.md`, `specs/shop-orders.md` |
| `METRICS_EXTRA_REF_SOURCES` | Optional: campaign `?ref=` labels the read token may name in `GET /admin/waitlist` (`sources.bySource`), for links that live outside the code. Comma-separated exact values, each `^[a-z0-9-]{1,32}$`, at most 50 (the rest are dropped and the boot log prints how many, never which; no prefixes or patterns). Unset = only the labels in the code (`services/agentView.ts`); anything else comes out as `otro`. See `specs/waitlist.md` |
| `BASKET_EXTENSION_EMAILS` | Quién ve «Enviar a <cadena>» en la tarjeta del súper (extensión del navegador, experimento cerrado; `specs/shop-orders.md`): emails exactos o `@dominio`, separados por comas. **Vacía = nadie** (es el interruptor; deshacer lo ya enviado funciona igual). **Nunca un `@dominio` que no controléis**, como el `@test.local` de los e2e y del smoke o el `@example.com` de staging: cualquiera que se registre con ese dominio vería el botón. ona-api la lee al arrancar |
| `RED_TIENDAS_EMAILS` | Quién tiene la Red de tiendas v2 (en pruebas, tramo 1a; `specs/shop-orders.md` → «Red de tiendas», D-165): código postal, tiendas de la Red y «Pedir» en /compra. Emails exactos o `@dominio`, separados por comas. **Vacía = nadie** (es el interruptor; sin ella nada cambia para nadie). **Nunca un `@dominio` que no controléis**, como el `@red.test.local` de los e2e y del smoke. Las tiendas de prueba (`scripts/redTestShops.ts`) nunca se asignan ni se piden en producción. ona-api la lee al arrancar |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_WEBHOOK_SECRET` / `TELEGRAM_BOT_USERNAME` | Optional: Mimo on Telegram (PRO-313, [specs/telegram.md](../specs/telegram.md)). Off unless all three are set (webhook and `POST /telegram/link-code` answer 404). Not set anywhere today: the channel is offered to nobody until Legal's OK. After setting them, register the webhook with `setWebhook` and `secret_token` (command in the spec) |
| `ADVISOR_MONTHLY_BUDGET_EUR` / `ADVISOR_MONTHLY_BUDGET_PLUS_EUR` | Mimo's monthly cap per person, euros (Miguel, 2026-12-11): the first for Esencial, the trial, the beta and no plan (default 6), the second for Plus (default 15, so production needs nothing set). Users see them as credits (1.000 per euro), never euros ([specs/billing.md](../specs/billing.md)). In staging, set the Plus one low too, next to the other low caps |
| `COST_PRICE_OVERRIDES` | Optional JSON over the cost-ledger price table, e.g. `{"openai/gpt-realtime":{"perMinute":0.15}}` |

`ona-web`:

| Var | Notes |
|---|---|
| `RAILPACK_BUILD_CMD` | `pnpm install && pnpm --filter @ona/shared build && pnpm --filter @ona/web build` |
| `RAILPACK_START_CMD` | `node apps/web/.next/standalone/apps/web/server.js` |
| `NEXT_PUBLIC_API_URL` | `https://ona-api-production.up.railway.app` (no trailing slash) |
| `NEXT_PUBLIC_ERROR_REPORTING` | Optional. `false` switches the browser error reporter off (it is on in production builds by default); `true` turns it on under `next dev`. See `specs/errors.md` |
| `NEXT_PUBLIC_RELEASE` | Optional build label sent with client error reports. Unset → `RAILWAY_GIT_COMMIT_SHA` or `RAILWAY_DEPLOYMENT_ID` if Railway exposes them at build time, else none |
| `NEXT_PUBLIC_CF_BEACON_TOKEN` | Optional. Cloudflare Web Analytics site token (cookieless, aggregated visits; `specs/privacy.md`). Baked at build time: set it, then redeploy ona-web. Unset → no beacon |
| `NEXT_PUBLIC_BASKET_EXTENSION_ID` | Opcional. Id de la extensión del navegador a la que la web manda la cesta del súper (`specs/shop-orders.md`); con una extensión por cadena, sus ids separados por comas (la web usa la que sabe llenar la web de la tienda). Se mete en la build: ponla **antes** de desplegar ona-web (cambiarla = volver a desplegar). Vacía = la web no habla con ninguna extensión y no sale el botón. Va con `BASKET_EXTENSION_EMAILS` en ona-api |
| `PORT` | `3000` |

## Schema migrations

Drizzle migrations live in `apps/api/src/db/migrations/`. Generate them with:

```bash
pnpm --filter @ona/api db:generate    # after editing apps/api/src/db/schema.ts
```

Apply them locally with:

```bash
pnpm --filter @ona/api db:migrate
```

CI applies the same migrations (`db:migrate`) to a fresh Postgres in the smoke and e2e jobs, and the `test` job runs `apps/api/scripts/check-schema-drift.sh`, which fails if `schema.ts` has changes no committed migration captures (`drizzle-kit generate` must say "No schema changes"). If it fails, run `db:generate` and commit the migration.

**Never run `drizzle-kit push` against a migrated database (prod or dev).** Some objects exist only in hand-written migration SQL because drizzle can't express them, and `push` would drop them: the partial unique index `uq_pantry_items_household_ingredient` (0016, relied on by the pantry upsert), the FK + partial index on `recipes.copied_from_recipe_id` (0025) and the `recipes_frequency_check` CHECK (0026). `push` also reports false-positive diffs for array defaults and the expression index `idx_unit_cache_key`.

In production, `db:migrate` runs automatically on every deploy as part of `RAILPACK_START_CMD`. If you ever need to run it manually:

```bash
DATABASE_URL=$(railway variables --service Postgres --kv | grep ^DATABASE_PUBLIC_URL= | cut -d= -f2-) \
  pnpm --filter @ona/api db:migrate
```

The `DATABASE_URL` injected into `ona-api` uses the internal hostname (`postgres.railway.internal`) which only resolves inside Railway's network. To run psql/migrate from your laptop you need the **public URL** instead:

```bash
railway variables --service Postgres --kv | grep ^DATABASE_PUBLIC_URL=
# → postgresql://…@interchange.proxy.rlwy.net:26066/railway
```

## Restoring a backup

Every night the office keeps an encrypted copy of the production database on Oracle Cloud, Madrid, for 14 days (D-138). Whoever restores one (`hq restaurar`, or by hand) runs this **against the restored database before the API takes traffic** (PRO-1122, `specs/privacy.md` «Backups and restoring one»):

```bash
DATABASE_URL=<restored db> ERASURES_FROM_URL=<db being replaced, or the newest copy> \
  pnpm --filter @ona/api db:apply-erasures
```

It erases again the accounts, household persons and health data erased since the copy, from the erasure log (`erasure_log`, 15 days) of both databases. Exit code 1 → do not open the service. Pass both URLs in the environment, never on the command line. Without `ERASURES_FROM_URL` it only uses the restored copy's own log, which misses everything erased after that copy.

## Recipe seed

The seed (`apps/api/src/seed/index.ts`) inserts ingredients (idempotent via `onConflictDoNothing`) and the system recipe catalog. **It is intentionally NOT in `RAILPACK_START_CMD`** because for any system recipe whose `name` matches an existing row, the seed wipes its `recipe_ingredients` and `recipe_steps` and re-inserts them — overriding any local edits curators may have made on `/curator`.

Run it manually only when you've meaningfully changed `apps/api/src/seed/recipes.ts` or `apps/api/src/seed/ingredients.ts`:

```bash
DATABASE_URL=… pnpm --filter @ona/api db:seed
```

User-created recipes (`recipes.author_id IS NOT NULL`) and user-owned data (`users`, `user_favorites`, `menus`, `shopping_lists`) are never touched by the seed.

## Troubleshooting

### "No start command detected"
You're hitting Railway's old Nixpacks builder without Railpack vars. Check that both `RAILPACK_BUILD_CMD` and `RAILPACK_START_CMD` are set on the service (not just the legacy `NIXPACKS_*`).

### Build succeeds but old code keeps serving
- Check that the latest deploy actually finished (Railway dashboard → service → Deployments).
- `railway logs --build --service <name>` shows the most recent build.
- Hit `/health` directly (bypasses the CDN) to see live state.
- The Fastly edge in front of Railway can cache responses with long TTLs; a fresh deploy invalidates that cache automatically, but client-side service workers (`apps/web/public/sw.js`, generated by `next-pwa` during build) can serve stale chunks. Tell users to hard-refresh + DevTools → Application → Clear site data.

### Migration fails on production with `column "X" contains null values`
A `NOT NULL` column was added without a `DEFAULT`, and prod has rows that predate that column. Fix forward by editing the migration to use `ADD COLUMN X TYPE NOT NULL DEFAULT <value>` then `ALTER COLUMN X DROP DEFAULT`, OR backfill manually with `psql` against `DATABASE_PUBLIC_URL` before re-running migrate. **Never `DROP TABLE` — `users`, `menus`, and `shopping_lists` all reference `recipes.id` and you'll lose user data.**

If the prod DB is many migrations behind and a backfill is too risky to inline into the migrations folder (because dev DBs don't need it), you can hand-apply equivalent SQL inside a transaction and then mark the migrations as applied:

```sql
BEGIN;
-- run the migration SQL with backfill-aware ALTERs
-- e.g. ALTER TABLE recipes ADD COLUMN servings integer DEFAULT 4 NOT NULL;
--      ALTER TABLE recipes ALTER COLUMN servings DROP DEFAULT;

-- then record the migration as applied so drizzle skips it next deploy.
-- Hash is sha256 of the .sql file content, created_at is the `when`
-- field from apps/api/src/db/migrations/meta/_journal.json.
INSERT INTO drizzle.__drizzle_migrations(hash, created_at) VALUES
  ('<sha256-of-0001.sql>', <when-from-journal>);
COMMIT;
```

You can verify the hash with `shasum -a 256 apps/api/src/db/migrations/0000_smart_jamie_braddock.sql` — drizzle uses sha256 of the raw file bytes.
