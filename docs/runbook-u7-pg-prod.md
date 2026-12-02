# Runbook Unidad 7 — create `pg-prod` (Paso 2)

> **OPS VPS.** El agente **no** ejecuta este runbook. Cada bloque exige **OK DEV explícito**.
> Spec: `specs/base/tasks.md` Unidad 7 · ADR `decisions/0001-playnex-pg-single-instance-dokploy.md`.

## Gates (parar si aplica)

| Código | Condición | Acción |
|---|---|---|
| `OPS_BLOCKED_NO_SWAP_EVIDENCE` | Falta evidencia paso 0 (`free -m` post-swap **y** `docker stats`) | **No create** |
| `OPS_BLOCKED_NO_DEV_OK` | Falta OK DEV explícito para create | **No create** |

## Evidencia paso 0 (pegar salidas del VPS)

### `free -m` (post-swap +2 GB)

```
(pegar aquí la salida completa de `free -m`)
```

Assert: swap total ≥ 2048 MiB visible.

### `docker stats` (contenedores actuales, **antes** de create)

```
(pegar aquí la salida de `docker stats --no-stream` o captura acordada)
```

Assert: salida presente. Sin ambas evidencias + OK DEV → stop.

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

## Rollback (instancia **vacía**, sin datos de negocio)

1. OK DEV explícito para destruir.
2. Detener y eliminar la instancia `pg-prod` desde el panel Dokploy (o `docker stop` + remove del contenedor **y** volumen vacío asociado).
3. Confirmar con `docker ps -a` que ya no existe.
4. **Prohibido** este rollback si ya hay datos de negocio → dump primero (constitución data-safety).

## Siguiente

Tras verificación OK → Unidad 8 (`docs/runbook-u8-roles-grants.md`) con **otro** OK DEV.
