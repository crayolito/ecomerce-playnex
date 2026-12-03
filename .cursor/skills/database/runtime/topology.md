# Runtime — topología de producción (fuente de verdad del entorno)

> Espejo de `schema/`. `sdd-explore` lo lee en cambios recurrentes o de infra. Los números de acá alimentan los presupuestos de la spec (N queries, T segundos, V ítems). Vacío o desactualizado = el agente pregunta, no asume.

## Hosts
| Host | vCPU | RAM | Servicios que lo comparten | Notas |
|---|---|---|---|---|
| VPS Hostinger `187.127.17.128` | ? (medir post go-live) | **7940 MiB** (medido 2026-12-03); swap `/swapfile` 2 GiB, `swappiness=10` | Dokploy panel `:3000`; ElayBet (existente); PlayNexStore Next (Dokploy, dominio `playnexstore.com`); **`pg-prod` PostgreSQL 18** | Allowlist Vemper = esta IP. DNS apex/`www` deben apuntar acá (no a `2.57.91.91`). vCPU pendiente. Docker 29.3.1. |

## Base de datos — `pg-prod`

| Servicio | Host | Memoria (limit/reserve) | Params PG | Listen | Alerta | Notas |
|---|---|---|---|---|---|---|
| `pg-prod` | VPS `187.127.17.128` | **1536 MB** / **512 MB** (`1610612736` / `536870912` bytes) | `shared_buffers` **384MB**; `effective_cache_size` **1GB**; `work_mem` **4MB**; `max_connections` **60** | host `127.0.0.1:5432` (publish loopback; `listen_addresses=*` dentro del contenedor, sin exposición) | **75%** RAM contenedor (**pendiente de configurar** en el monitor) | Imagen `postgres:18` (server 18.6); volumen `pg-prod-data`; `restart: unless-stopped`; túnel DEV `:15437` |

Bases y roles (detalle en `docs/runbook-u8-roles-grants.md`):

| Base | Owner | Migraciones | Rol app | Rol migrador |
|---|---|---|---|---|
| `playnexstore` | `playnex_migrator_prod` | `0001`,`0002` | `playnex_app_prod` | `playnex_migrator_prod` |
| `playnexstore_qa` | `playnex_migrator_qa` | `0001`,`0002` | `playnex_app_qa` | `playnex_migrator_qa` |
| `playnex_test` | `playnex_test` | `0001`,`0002` | — (tests con `SET ROLE playnex_grants_probe`) | `playnex_test` |

Quién migra: `dbmate` como proceso aparte del boot (nunca en `npm start` / Dockerfile), con el rol migrador de cada base. `0001`/`0002` contienen `BEGIN;`/`COMMIT;` → con dbmate 2.x hay que quitar esas líneas o correr sin transacción implícita.


## Observabilidad
| Exporter / agente | Destino | Estado hoy | Intervalo | Costo si el destino cae |
|---|---|---|---|---|
| — | — | no configurado | — | — |

## Jobs y polls que YA corren
| Nombre | Cadencia | Queries por corrida (medido) | Duración típica | Lock de solapamiento | Dónde corre (in-process / proceso aparte) | Límite CPU/RAM |
|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — |

> Criterio de dónde corre y cuánta CPU: `backend-reference/references/jobs-scheduling.md`.

## Tablas grandes (volumen real)
| Tabla | Filas hoy | Crecimiento estimado / mes | Índices faltantes conocidos |
|---|---|---|---|
| — | — | — | — |

## Presupuestos por defecto (si la spec no dice otra cosa)
- Job recurrente: ≤ 20 queries por corrida independientemente del volumen (batch/include, no loop); ≤ 30 s con 500 ítems; un solo proceso a la vez.
- Endpoint público: p95 ≤ 500 ms con el volumen real de la tabla.

_Última actualización: 2026-12-03 — `pg-prod` PostgreSQL 18 registrado (3 bases, 5 roles, `0001`+`0002` aplicadas); RAM del host medida (7940 MiB). Primer deploy Dokploy PlayNexStore (`playnexstore.com`) el 2026-12-01; vCPU aún sin medir._
