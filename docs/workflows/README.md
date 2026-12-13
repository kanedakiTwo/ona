# Cambios de workflow propuestos

Los agentes de Mimoia HQ no suben nada de `.github/` (lo aparta el filtro de la oficina). Cuando una tarea necesita cambiar un workflow, el cambio va aquí y lo aplica Miguel o la sesión del Mac:

<<<<<<< e86390a5e00fd8ae4ebec8ee2b1f9188365db8d6
- `ci-e2e-web-compilada.patch` (PRO-398): el job de e2e contra la web compilada (`next build` + el servidor standalone, `apps/web/scripts/boot-built-web.sh`) en vez de `next dev`, con la caché de `.next/cache` y, desde PRO-1408, las fotos subidas en los e2e servidas por la API (`IMAGE_PUBLIC_URL_BASE`, como en producción). Se aplica desde la raíz del repo con `git apply docs/workflows/ci-e2e-web-compilada.patch`.
=======
- `ci-e2e-web-compilada.patch` (PRO-398): el job de e2e contra la web compilada (`next build` + el servidor standalone, `apps/web/scripts/boot-built-web.sh`) en vez de `next dev`, con la caché de `.next/cache`. Se aplica desde la raíz del repo con `git apply docs/workflows/ci-e2e-web-compilada.patch`.
- `ci-tandas-por-duracion.patch` (E-161, PRO-1441, 2026-12-11): el E2E en 8 tandas cortadas por el tiempo medido de cada spec (`E2E_SHARD=N/8`, `apps/web/e2e/shards.mjs` y `durations.json`) en vez de `--shard=N/6`, que cuenta pruebas; las tandas y el smoke de rutas sin esperar a `Lint + tests`; las rutas se precompilan mientras se instala Chromium, y esa instalación se reintenta una vez; las pruebas del reparto en `Lint + tests`; y el agregador `E2E (Playwright)` imprime los minutos de cada tanda (el tiempo de cada spec lo imprime cada tanda como avisos `E2E durations`, que lee `apps/web/scripts/e2e-durations.mjs update <run>`; eso ya va sin el parche). Objetivo: el CI entero en ≤ 20 min (hoy 23–35). Se aplica desde la raíz con `git apply docs/workflows/ci-tandas-por-duracion.patch`. Todo lo demás ya está en el código: sin el parche, el CI sigue como antes.
>>>>>>> 7d115fae73ae26efd8438b51cb329c5b3c4e8aa3
