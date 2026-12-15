# Runtime — topología de producción (fuente de verdad del entorno)

> Espejo de `schema/`. la exploración (ODD) lo lee en cambios recurrentes o de infra. Los números de acá alimentan los presupuestos de la spec (N queries, T segundos, V ítems). Vacío o desactualizado = el agente pregunta, no asume.

## Entornos de datos

> **Fuente única** de la política de entornos. El resto del repo solo enlaza acá (una línea). No duplicar esta matriz.

### Matriz

| Entorno | Dónde corre | Bases / roles | Quién migra | Quién puede conectarse |
|---|---|---|---|---|
| **LOCAL** (Docker en la máquina del DEV) | Tests, QA, regeneración de `schema.sql` (`dbmate dump`), integración, grants | `playnex_test` (tests; rol `playnex_test`); `playnexstore_qa` **si se usa** (QA local) | DEV o agente **solo** contra DSN local (`localhost` / `127.0.0.1`) | **Único lugar** donde un agente puede abrir sesión a una BD |
| **VPS** (`pg-prod`) | **Solo producción** | `playnexstore` + `playnex_app_prod` / `playnex_migrator_prod` | **Solo el usuario**, como paso de deploy. Antes: `pg_dump` manual + comparar esquema local vs producción | App/runtime y el DEV humano. **Agente: NUNCA** |

### Guardias (no negociable)

1. Cualquier `DATABASE_URL` / `DATABASE_URL_TEST` / `DBMATE_DATABASE_URL` en sesión de agente debe apuntar a host `localhost` o `127.0.0.1`. Si no → el agente **se detiene y reporta**.
2. Runner de tests: base `*_test` y rol `playnex_test`. Detalle: `docs/pg-test-local.md` + skill `test-infra`.
3. **Túnel SSH** y **QA en el VPS**: retirados. No son procedimiento vigente.
4. En el VPS: `playnexstore_qa` y `playnex_test` **sin uso**; limpieza pendiente solo con OK explícito del usuario.

### Migrate en producción

`dbmate` aparte del boot. El usuario aplica migrate a `playnexstore` en el deploy; el agente no se conecta al VPS.

## Hosts
| Host | vCPU | RAM | Servicios que lo comparten | Notas |
|---|---|---|---|---|
| VPS Hostinger `187.127.17.128` | ? | **7940 MiB** (2026-12-03); swap 2 GiB | Dokploy; PlayNexStore; **`pg-prod` PG18** | Allowlist Vemper = esta IP. |
| LOCAL (máquina DEV) | — | — | Docker `postgres:18` `playnex_test` (+ QA local) | Loopback. Puerto canónico `:5433` + `cluster_name=playnex-local-test`. `:15437` legacy (túnel) rechazado. |

## Base de datos — `pg-prod` (producción en VPS)

| Servicio | Host | Memoria (limit/reserve) | Params PG | Listen | Alerta | Notas |
|---|---|---|---|---|---|---|
| `pg-prod` | VPS `187.127.17.128` | **1536 MB** / **512 MB** | `shared_buffers` **384MB**; `effective_cache_size` **1GB**; `work_mem` **4MB**; `max_connections` **60** | `127.0.0.1:5432` | **75%** | Solo prod. Agente no se conecta. |

| Base | Owner | Rol app | Rol migrador | Estado |
|---|---|---|---|---|
| `playnexstore` | `playnex_migrator_prod` | `playnex_app_prod` | `playnex_migrator_prod` | **En uso** |
| `playnexstore_qa` | `playnex_migrator_qa` | `playnex_app_qa` | `playnex_migrator_qa` | Sin uso en VPS; limpieza con OK usuario |
| `playnex_test` | `playnex_test` | — | `playnex_test` | Sin uso en VPS; tests en LOCAL |

## Observabilidad / Jobs / Tablas grandes
Vacío — ver plantilla previa; el DEV completa al medir.

## Presupuestos por defecto
- Job recurrente: ≤ 20 queries/corrida; ≤ 30 s con 500 ítems; un proceso a la vez.
- Endpoint público: p95 ≤ 500 ms.

_Última actualización: 2026-12-05 — política **Entornos de datos**._
