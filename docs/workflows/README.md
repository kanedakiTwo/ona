# Cambios de workflow propuestos

Los agentes de Mimoia HQ no suben nada de `.github/` (lo aparta el filtro de la oficina). Cuando una tarea necesita cambiar un workflow, el cambio va aquí y lo aplica Miguel o la sesión del Mac:

- `ci-e2e-web-compilada.patch` (PRO-398): el job de e2e contra la web compilada (`next build` + el servidor standalone, `apps/web/scripts/boot-built-web.sh`) en vez de `next dev`, con la caché de `.next/cache`. Se aplica desde la raíz del repo con `git apply docs/workflows/ci-e2e-web-compilada.patch`.

2026-12-07 (auditoría mensual): aplicados la red de tiendas en el CI (PRO-404) y la documentación del CI (PRO-403). El de la web compilada (PRO-398) sigue aquí: con él fallan seis e2e que con `next dev` pasan (receta del día, foto propia, enlace a planes, registro abierto, navegación sin pantalla de carga y despensa por lugares); lo rehace el Taller.
