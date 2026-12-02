# Túnel SSH → PostgreSQL (PlayNexStore)

Contrato de acceso local al Postgres del VPS. Postgres **nunca** se expone en puerto público.

## Listen (VPS)

| Pieza | Valor |
|---|---|
| Listen PG | `127.0.0.1:5432` |
| Público | **Prohibido** — solo loopback del host |

## Túnel (máquina del DEV)

Comando exacto (dejar la sesión abierta; `-N` = sin shell remoto):

```bash
ssh -N -L 15437:127.0.0.1:5432 <user>@187.127.17.128
```

| Pieza | Valor |
|---|---|
| Puerto local | `15437` |
| Destino remoto | `127.0.0.1:5432` (listen del PG en el VPS) |
| Host | `187.127.17.128` |
| `<user>` | Usuario SSH de ops (`VPS_SSH_*`); no se documenta aquí |

## Clientes locales

Todos los clientes (psql, dbmate, harness, GUI) apuntan a:

```text
127.0.0.1:15437
```

No conectar a `187.127.17.128:5432` ni a ningún puerto público del VPS.

## Smoke (criterio de éxito)

Ejecutar **con el túnel activo**. La corrida real queda tras create de `pg-prod` (pasos posteriores); acá solo el contrato de verificación.

### `pg_isready`

```bash
pg_isready -h 127.0.0.1 -p 15437
```

Éxito: salida que indique que el servidor acepta conexiones (típicamente `accepting connections`). Fallo: timeout, “no response” o connection refused → túnel caído o PG no listen en loopback.

### `\conninfo` (psql)

```bash
psql "host=127.0.0.1 port=15437 user=<rol> dbname=<base>" -c '\conninfo'
```

Éxito: `\conninfo` muestra conexión vía `127.0.0.1` / puerto `15437` (no IP pública del VPS). Sustituir `<rol>` / `<base>` por el par permitido (p.ej. test: `playnex_test` / `playnex_test`) — **sin** pegar passwords en este doc.

## Notas

- El puerto local `15437` es el túnel PlayNex al PG Dokploy; **no** es el compose Virtumall `virtumall-test`.
- Credenciales y usuarios SSH viven fuera del repo (env / ops humano).
