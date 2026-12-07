# CI / CD

One workflow is the gate for every change; publishing is done by the Mimoia HQ office, not by GitHub. The whole path (branch → CI → staging → production) is in [`docs/deploy.md`](../docs/deploy.md).

## 1. The workflow — `.github/workflows/ci.yml`

Runs on every pull request and every push to `master` and `claude/**` (the branches the HQ agents prepare), except docs-only changes (`paths-ignore`: `specs/`, `docs/`, `CLAUDE.md`, READMEs, `plans/`, `reports/`). On branches a newer push cancels the older run; on `master` runs queue.

| Job (check name) | When | What it does |
|---|---|---|
| `test` (`Lint + tests`) | always | Schema drift check (`schema.ts` vs the committed migrations), type-checks API + Web, runs the API Vitest suite (some 400 test files, a few minutes) |
| `smoke` (`Route smoke (Postgres + API)`) | after `test` | Postgres 15 service container, applies the real migrations (`db:migrate`, the same production runs on deploy) and the seed, boots the API, registers a throwaway user and runs every `*.smoke.ts` with its token; fails if a smoke test skipped unexpectedly |
| `e2e-shard` (`E2E (Playwright) N/6`) | after `test` | Six shards, each with its own Postgres (migrations + seed), API and web, run the Playwright specs (Chromium, mobile; around 190 spec files) with `--shard=N/6`. The report is uploaded as an artifact |
| `e2e` (`E2E (Playwright)`) | after the shards | One check, green only when every shard passed |
| `post-deploy-smoke` (`Production smoke`) | push to `master` only | `scripts/smoke-remote.sh` against production: read-only liveness checks (the API, the auth gate, the web pages). Nothing deploys on push, so it is a canary, not proof that this commit is live |

Failures come out as annotations (file, line and message), which the HQ office reads without a token.

**Local equivalents** (both need Docker, for their own Postgres):
- `pnpm --filter @ona/api smoke` — the route smoke (`apps/api/scripts/test-smoke.sh`)
- `pnpm --filter @ona/web e2e` — Playwright against a fresh Postgres + API + web. First run needs `pnpm --filter @ona/web e2e:install` to download Chromium

## 2. Branch protection

On GitHub, `master` requires the status checks **`Lint + tests`**, **`Route smoke (Postgres + API)`** and **`E2E (Playwright)`**. Code reaches `master` only by publishing from the office, which runs CI again on the branch merged with the latest `master` before moving it.

## 3. Repository secrets

**Settings → Secrets and variables → Actions → Repository secrets**:

- `USDA_FDC_API_KEY` (optional) — only for `usdaClient.smoke.ts`, which hits live USDA. Without it those tests skip.
- `PROD_CATALOG_DATABASE_URL` and `STAGING_DATABASE_URL` — for `sync-staging-catalog.yml` (see `docs/deploy.md` → Staging).

The app's own secrets (`ANTHROPIC_API_KEY`, `JWT_SECRET`, …) live on Railway, not here: CI doesn't need them.
