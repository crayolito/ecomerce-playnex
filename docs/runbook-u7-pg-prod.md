# Runbook Unidad 7 — create `pg-prod` (Paso 2)

> **OPS VPS.** El agente **no** ejecuta este runbook. Cada bloque exige **OK DEV explícito**.
> Spec: `specs/base/tasks.md` Unidad 7 · ADR `decisions/0001-playnex-pg-single-instance-dokploy.md`.

## Gates (parar si aplica)

| Código | Condición | Acción |
|---|---|---|
| `OPS_BLOCKED_NO_SWAP_EVIDENCE` | Falta evidencia paso 0 (`free -m` post-swap **y** `docker stats`) | **No create** |
| `OPS_BLOCKED_NO_DEV_OK` | Falta OK DEV explícito para create | **No create** |

## Evidencia paso 0 (pegar salidas del VPS)

### `free -m` (post-swap +2 GB) — medido 2026-12-03

```
               total        used        free      shared  buff/cache   available
Mem:            7940        4054        1612         219        2899        3886
Swap:           2047           0        2047
```

Assert: swap total ≥ 2048 MiB visible. → **OK** (`/swapfile` 2 GiB = 2047 MiB por redondeo; 0 B usado).
`cat /proc/sys/vm/swappiness` → **10**. `df -h /` → 96G total / 82G avail (15%).

### `docker stats` (contenedores actuales, **antes** de create)

```
pg-prod                                        88.35MiB / 1.5GiB   5.75%
playnexstore-web-jomfk5.1.<redacted>           65.7MiB / 7.755GiB  0.83%
elaybet-frontend-<redacted>                    155.4MiB / 7.755GiB 1.96%
elaybet-backend-<redacted>                     139.6MiB / 7.755GiB 1.76%
elaybet-elaybetbd-<redacted> (postgres:18)     177.2MiB / 7.755GiB 2.23%
elaybet-redis-<redacted> (redis:7)             56.23MiB / 7.755GiB 0.71%
dokploy-postgres.1.<redacted> (postgres:16)    35.11MiB / 7.755GiB 0.44%
dokploy.1.<redacted>                          1012MiB / 7.755GiB  12.74%
dokploy-redis.1.<redacted>                     8.074MiB / 7.755GiB  0.10%
dokploy-traefik                                62.73MiB / 7.755GiB  0.79%
```

Assert: salida presente. Sin ambas evidencias + OK DEV → stop. → **OK**.
Margen RAM: 7940 MiB total − 4054 MiB usados = 3886 MiB disponibles; reservando 1536 MiB para `pg-prod` queda > 1 GiB de margen. `Docker 29.3.1`.

## Params exactos (Must #3)

| Parámetro | Valor |
|---|---|
| Nombre servicio / instancia | `pg-prod` |
| Motor | PostgreSQL **18** |
| Límite memoria contenedor | **1536 MB** (= `1610612736` bytes) |
| Reserva memoria | **512 MB** (= `536870912` bytes) |
| `shared_buffers` | **384 MB** |
| `effective_cache_size` | **1 GB** |
| `work_mem` | **4 MB** |
| `max_connections` | **60** |
| Alerta | **75%** RAM del contenedor |
| Listen | **`127.0.0.1:5432`** (nunca público) |

## Procedimiento (panel Dokploy — no API inventada)

1. Confirmar gates arriba en verde (evidencia + OK DEV).
2. En el panel Dokploy del VPS `187.127.17.128`, crear instancia PostgreSQL **18** con nombre **`pg-prod`**.
3. Aplicar límite **1536 MB**, reserva **512 MB**, y los params PG de la tabla.
4. Bind / publish solo a **loopback** `127.0.0.1:5432` — **prohibido** exponer puerto público.
5. Configurar alerta al **75%** de RAM del contenedor (mecanismo del panel / monitor que use el DEV).
6. **No** crear bases/roles en este paso (Unidad 8). **No** migrate. **No** Environment app.

El nombre exacto del contenedor Docker lo confirma el DEV con `docker ps` tras el create (no asumir un id).

## Verificación

En el VPS (SSH), sustituir `<container>` por el nombre/id real de `docker ps`:

```bash
docker ps --filter name=pg-prod
# o listar y localizar el contenedor de pg-prod

docker inspect -f '{{.HostConfig.Memory}} {{.HostConfig.MemoryReservation}}' <container>
# Esperado: 1610612736 536870912
```

Params PG (vía `docker exec` + `psql` como superusuario local del contenedor — **sin** pegar passwords en este doc):

```bash
docker exec -it <container> psql -U postgres -c "SHOW shared_buffers;"
docker exec -it <container> psql -U postgres -c "SHOW effective_cache_size;"
docker exec -it <container> psql -U postgres -c "SHOW work_mem;"
docker exec -it <container> psql -U postgres -c "SHOW max_connections;"
docker exec -it <container> psql -U postgres -c "SHOW listen_addresses;"
```

| Check | Esperado |
|---|---|
| Contenedor up | `docker ps` muestra `pg-prod` running |
| Memory / Reservation | `1610612736` / `536870912` |
| `shared_buffers` | 384MB |
| `effective_cache_size` | 1GB |
| `work_mem` | 4MB |
| `max_connections` | 60 |
| `listen_addresses` | `127.0.0.1` (o equivalente solo loopback) |
| `docker stats --no-stream` post-create | Pegar valores iniciales para validar presión |

## Resultado de ejecución (2026-12-03) — verificado

`pg-prod` ya existía al iniciar esta sesión (creado por el DEV vía panel; `Up` previo). Verificación real, sin cambios destructivos:

| Check | Esperado | Obtenido | Estado |
|---|---|---|---|
| Contenedor | `pg-prod` running | `pg-prod` `postgres:18` Up | OK |
| Imagen | PostgreSQL 18 | `postgres:18`, server `18.6 (Debian 18.6-1.pgdg13+2)` | OK |
| Memory / Reservation | `1610612736` / `536870912` | `1610612736` / `536870912` | OK |
| `shared_buffers` | 384MB | `49152` × 8kB = 393216 kB = **384MB** | OK |
| `effective_cache_size` | 1GB | `131072` × 8kB = **1GB** | OK |
| `work_mem` | 4MB | `4096` kB | OK |
| `max_connections` | 60 | `60` | OK |
| `listen_addresses` | solo loopback | `*` dentro del contenedor **+** publish host `127.0.0.1:5432` únicamente | OK* |
| `ss -ltnp` 5432 | solo `127.0.0.1` | `127.0.0.1:5432` (docker-proxy) — sin `0.0.0.0:5432` | OK |
| Volumen | persistente | `pg-prod-data` → `/var/lib/postgresql` | OK |
| Restart policy | — | `unless-stopped` | OK |
| `docker stats` | registrar | `88.35MiB / 1.5GiB` (`5.75%`) | OK |
| Alerta 75% | configurada | **pendiente** (mecanismo del panel/monitor del DEV) | ⚠️ DEV |

\* `listen_addresses='*'` es el default de la imagen oficial y **no** expone nada: el único binding del host es `127.0.0.1:5432` (verificado con `ss`). Cambiarlo a `127.0.0.1` dentro del contenedor **rompería** el port-forward de Docker y el túnel `:15437`; el aislamiento efectivo lo da el publish en loopback.

## Rollback (instancia **vacía**, sin datos de negocio)

1. OK DEV explícito para destruir.
2. Detener y eliminar la instancia `pg-prod` desde el panel Dokploy (o `docker stop` + remove del contenedor **y** volumen vacío asociado).
3. Confirmar con `docker ps -a` que ya no existe.
4. **Prohibido** este rollback si ya hay datos de negocio → dump primero (constitución data-safety).

## Siguiente

Tras verificación OK → Unidad 8 (`docs/runbook-u8-roles-grants.md`) con **otro** OK DEV.
