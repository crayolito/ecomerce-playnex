# Contrato de disparo — requisitos R1…R9 (derivado del registro)

> **Config sólo fuera del repo.** El mecanismo que invoca los ticks vive en la
> plataforma (hoy: **scheduled jobs de Dokploy**, decisión D-1 = opción (a)); el
> repo fija el **contrato**: URL exacta, método, auth, cadencia, timeout, política
> de fallo y no-solapamiento. La config del panel se **deriva** de este bloque; una
> divergencia es drift y se corrige en el repo, nunca en el panel.
> `node scripts/ops-tick-config.mjs --check` compara este bloque con
> `src/lib/ops/tick-registry.ts` (corre en `npm run test:ops`).

## Bloque de config (verbatim del registro)

```jsonl
{"id":"chat-auto-close-tick","method":"POST","route":"/api/internal/jobs/chat-auto-close-tick","auth":"bearer:cron_secret","cadence":{"minutes":60,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{"ok":[200],"retry":"next-cadence","noRetryOn":[401,403],"alertAfterMisses":2},"onOverlap":"200:skipped-locked"}
{"id":"email-tick","method":"POST","route":"/api/internal/jobs/email-tick","auth":"bearer:cron_secret","cadence":{"minutes":15,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{"ok":[200],"retry":"next-cadence","noRetryOn":[401,403],"alertAfterMisses":2},"onOverlap":"200:skipped-locked"}
{"id":"fraud-tick","method":"POST","route":"/api/internal/jobs/fraud-tick","auth":"bearer:cron_secret","cadence":{"minutes":2,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{"ok":[200],"retry":"next-cadence","noRetryOn":[401,403],"alertAfterMisses":2},"onOverlap":"200:skipped-locked"}
{"id":"fulfillment-tick","method":"POST","route":"/api/internal/jobs/fulfillment-tick","auth":"bearer:cron_secret","cadence":{"minutes":2,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{"ok":[200],"retry":"next-cadence","noRetryOn":[401,403],"alertAfterMisses":2},"onOverlap":"200:skipped-locked"}
{"id":"pagos-tick","method":"POST","route":"/api/cron/pagos-tick","auth":"bearer:cron_secret","cadence":{"minutes":5,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{"ok":[200],"retry":"next-cadence","noRetryOn":[401,403],"alertAfterMisses":2},"onOverlap":"200:skipped-locked"}
{"id":"provider-sync","method":"POST","route":"/api/internal/jobs/provider-sync","auth":"bearer:cron_secret","cadence":{"minutes":15,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{"ok":[200],"retry":"next-cadence","noRetryOn":[401,403],"alertAfterMisses":2},"onOverlap":"200:skipped","providerParam":"provider"}
{"id":"provider-tick","method":"POST","route":"/api/internal/jobs/provider-tick","auth":"bearer:cron_secret","cadence":{"minutes":1,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{"ok":[200],"retry":"next-cadence","noRetryOn":[401,403],"alertAfterMisses":2},"onOverlap":"200:skipped-locked","providerParam":"provider"}
{"id":"purge-tick","method":"POST","route":"/api/internal/jobs/purge-tick","auth":"bearer:cron_secret","cadence":{"minutes":1440,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{"ok":[200],"retry":"next-cadence","noRetryOn":[401,403],"alertAfterMisses":2},"onOverlap":"200:skipped-locked"}
```

## R1…R9

| # | Requisito | Valor concreto (del registro) |
|---|---|---|
| R1 | `POST` a la URL exacta del registro, sobre red interna si el scheduler corre en el mismo host | 8 rutas del bloque; destino interno `http://127.0.0.1:3000` (D-8, loopback dentro del contenedor) |
| R2 | `Authorization: Bearer <CRON_SECRET>`; el secreto vive **sólo** en el almacén del scheduler | `auth:"bearer:cron_secret"`; el registro guarda el esquema, jamás el valor. El comando del job hereda el env del contenedor |
| R3 | Cadencia = `cadence.minutes`, por tick, con **horarios escalonados** (no todos en `:00`) | chat-auto-close 60 · email 15 · fraud 2 · fulfillment 2 · pagos 5 · purge 1440 · provider-sync 15 · provider-tick 1; offsets 0/15/30/45 s (D-7) |
| R4 | Timeout por request = `timeoutSeconds` (≤ 30 s) | 30 s en los 8; el presupuesto interno corta antes (25 s en fulfillment, provider-sync y provider-tick) |
| R5 | **No solapar**: la garantía es del servidor | advisory lock por tick (6 claves fijas) o por proveedor (`hashtext`); la segunda corrida es `200 {skipped}` sin efectos |
| R6 | **Reintento** en la cadencia siguiente, nunca inmediato; nunca reintentar `401/403` | `failurePolicy: {ok:[200], retry:"next-cadence", noRetryOn:[401,403]}` |
| R7 | **Alerta** si no hay corrida OK en `2 × cadencia` (canal: monitor externo, D-4) | `maxSilenceMinutes = 2 × cadence`; consultas en `docs/ops/heartbeat.md` |
| R8 | La config se **deriva** del registro; divergencia = drift en el repo | `node scripts/ops-tick-config.mjs --check` (en `npm run test:ops`) |
| R9 | Si el scheduler cae, el backlog **no se pierde** | los jobs quedan `pending` y drenan al volver (`docs/ops/runbook-ticks.md` §Parada) |

## Expansión por proveedor

Los 2 ticks de proveedores declaran `providerParam:"provider"`. El scheduler crea
**un job por proveedor habilitado** — una fila de `provider_accounts` con
`enabled = true` — tomando la línea base del bloque y agregando `?provider=<name>`:

```text
POST /api/internal/jobs/provider-sync?provider=<name>   cada 15 min
POST /api/internal/jobs/provider-tick?provider=<name>   cada 1 min
```

El repositorio **no conoce** la lista de proveedores: no la deriva del código. Un
proveedor habilitado sin job se detecta por el heartbeat (nunca aparecerá en
`provider_sync_runs` dentro de 30 min). `?provider=` ausente usa el default
documentado `zonamovie`; un proveedor desconocido o no habilitado ⇒
`422 VALIDATION_ERROR` sin ejecutar trabajo.

## Tabla status → acción del scheduler

| Respuesta | Significado | Acción |
|---|---|---|
| `200 { data: … }` | Corrió (cero ítems también es 200 con ceros) | OK: marcar corrida |
| `200 { skipped: "locked" }` / `200 { skipped: "in_progress" }` | Otra corrida tiene el lock | OK (no-op): marcar corrida |
| `401 INTERNAL_TICK_UNAUTHORIZED` | Token ausente/incorrecto | Error de configuración: **no** reintentar, alertar |
| `503 INTERNAL_TICK_NOT_CONFIGURED` | `CRON_SECRET` no configurado en el servidor | Error de configuración: **no** reintentar, alertar |
| `500 INTERNAL_ERROR` | Fallo al procesar | Transitorio: reintentar en la cadencia siguiente |
| timeout del cliente | Excedió `timeoutSeconds`; puede seguir viva | Transitorio: reintentar en la cadencia siguiente (el lock evita solapar) |

`429` no aplica (interno con Bearer, sin rate limit). Sin CORS ni CSRF
(server-to-server, sin cookies). `provider-sync` responde `200 {data:{status:"failed"}}`
aunque el sync falle: su alerta va por `provider_sync_runs`, no por HTTP.

## Opciones de mecanismo evaluadas (D-1 eligió **(a)**)

| Opción | Qué vive fuera del repo | Cómo se versiona | Ventaja | Riesgo / si se cae |
|---|---|---|---|---|
| **(a) Programador de la plataforma** — Dokploy scheduled job | Un job por tick: URL, método, header, cadencia, timeout | Se documenta en el repo y se aplica **a mano** en el panel ⇒ drift posible | Cero infra nueva; lo opera quien ya opera el deploy | Config invisible en el repo y sin revisión |
| (b) crontab / systemd timer del host | Unidad `systemd`/línea de crontab con `curl` y `EnvironmentFile` | El archivo puede vivir en `docs/ops/` pero se instala por SSH ⇒ drift host↔repo | Independiente del panel; `journald`; reintento declarativo | Credencial en el host fuera del gestor de secretos de la app; opaco para el panel |
| (c) Proceso propio en loop | Un servicio más con loop, backoff y secreto por env | Código en el repo, testeable en CI; sólo el deploy es externo | Single-flight y backoff propios y testables | Un componente de runtime más en el VPS; **nunca** in-process en Next |

**Decisión DEV (D-1): (a) scheduled jobs de Dokploy v0.28.8.** Ajustes que impuso la
evidencia: el comando del job es un shell **dentro del contenedor**
(`scheduleType:"application"`, `timezone:"UTC"`, `enabled:true`), no un request del
panel; `node:20-alpine` **no trae `curl`** (se usa `node -e 'fetch(...)'`); el panel
no tiene timeout por corrida (se usa `timeout 30` en el comando); el secreto se
hereda del env del contenedor y **no** se pega en el panel. El comando concreto y
la activación P0…P5 viven en `docs/ops/runbook-ticks.md`.

## Checklist de humo (sin secretos pegados en el doc)

```sh
# Secreto desde el entorno de la shell, nunca impreso.
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:3000/api/internal/jobs/email-tick            # 401
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "authorization: Bearer $CRON_SECRET" \
  http://127.0.0.1:3000/api/internal/jobs/email-tick                                                            # 200
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "authorization: Bearer $CRON_SECRET" \
  'http://127.0.0.1:3000/api/internal/jobs/provider-sync?provider=no_existe'                                     # 422
```

Sin `CRON_SECRET` en el servidor las 8 responden `503 INTERNAL_TICK_NOT_CONFIGURED`.
