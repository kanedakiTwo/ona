# Cambios de workflow propuestos

Los agentes de Mimoia HQ no suben nada de `.github/` (lo aparta el filtro de la oficina). Cuando una tarea necesita cambiar un workflow, el cambio va aquí y lo aplica Miguel o la sesión del Mac:

- `menu-probe.yml` (PRO-396): la sonda diaria del menú. Falta que Miguel cree en GitHub los secretos `PROBE_USERNAME` y `PROBE_PASSWORD` de la cuenta de prueba; sin ellos fallaría cada día.

Los otros tres (e2e contra la web compilada, la red de tiendas en el CI y la documentación del CI) se aplicaron el 2026-12-07 (auditoría mensual).
