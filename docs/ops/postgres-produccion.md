# Postgres de producción — provisión en Dokploy

> **Estado: PARCIAL y BLOQUEADO.** Servicio creado, con volumen persistente y solo
> red interna; `DATABASE_URL` cargada en el env de la app. **Backups y prueba de
> restauración NO ejecutados**: no hay destino S3 configurado (`destination.all` → `[]`).
>
> Sin secretos: este documento no contiene ni puede contener contraseñas, API keys
> ni claves de acceso. Solo IDs, nombres y resultados.

## 0. Alcance

- Solo PlayNex. `ElayBetBD` no se leyó ni se modificó.
- No se desplegó la app, no se corrieron migraciones, no se tocó nada fuera del
  proyecto `PlayNexStore`.
- Worktree: `/root/proyectos/playnex-ops-postgres-prod`, rama `ops/postgres-prod`
  desde `origin/main` (`57e3abd`).
- Fence aplicado: cada acción de escritura en Dokploy se ejecutó después de un OK
  escrito del dev, mostrando la acción exacta.

## 1. Verificación previa (solo lectura)

| Chequeo | Resultado | Evidencia |
|---|---|---|
| Proyecto | `PlayNexStore` · `O6X-lh2EQ7eV4PHbBHbbd` | `project.one` |
| Entorno | `production` · `0ScbGcDJ5IYV1BkiaZxuH` | `project.one` |
| ¿Postgres en PlayNex? | **No**: `postgres: []` (y `mariadb/mysql/mongo/redis/compose: []`) | `project.one` |
| Postgres en la org | Solo `ElayBetBD` (`environmentId XBwemwrDjM1HDiLGixyPH`), ajeno | `postgres.search` |
| App | `web` · `BkJWAT5796PoXLsaCUlX2` · `playnexstore-web-jomfk5` · `done` | `application.one` |
| Env de la app (antes) | 6 variables, **sin** `DATABASE_URL` | `application.one` (solo nombres) |
| `NODE_ENV` de la app | `production` | `application.one` |
| Versión Dokploy | **v0.28.8** | `settings.getDokployVersion` |
| ¿Dokploy ofrece PG 18? | **Sí**: `postgres.create.dockerImage.default = "postgres:18"` | `settings.getOpenApiDocument` |
| Destinos de backup | **`[]`** — ninguno configurado | `destination.all` |
| Servidores remotos | `0` (instancia local) | `server.count` |

El preset MCP (`DOKPLOY_TOOL_PRESET=core` + tags `project,server,application,postgres`)
no expone `backup.*` ni `destination.*`; esas lecturas se hicieron contra la API
directa (`GET /api/<router>.<proc>`), solo lectura.

## 2. Servicio creado

| Dato | Valor |
|---|---|
| `postgresId` | `dD7dzVauUHlPnIof22KV7` |
| `name` | `PlayNexStore PG Prod` |
| `appName` (host interno) | `playnexstore-pgprod-vw5ujb` |
| Base | `playnex_pgprod` |
| Usuario | `playnex_pgprod` |
| Imagen | `postgres:18` |
| Motor verificado | **PostgreSQL 18.7** (`Debian 18.7-1.pgdg13+5`, x86_64) |
| Estado | `done` |
| Puerto externo | `null` — **sin puerto público** |
| Volumen persistente | `playnexstore-pgprod-vw5ujb-data` → `/var/lib/postgresql/18/docker` |
| Tablas de usuario | `0` (base vacía; no se corrieron migraciones) |
| Backups configurados | `[]` |

Acciones ejecutadas, con OK previo:

1. `POST /api/postgres.create` con `dockerImage: "postgres:18"`, `environmentId`
   de producción y `externalPort` sin definir. Dokploy agregó el sufijo `-vw5ujb`
   al `appName`.
2. `POST /api/postgres.deploy` → contenedor arriba. Verificación:
   `postgres.one` → `applicationStatus: "done"`, `externalPort: null`, volumen
   montado; `docker exec … psql` → `PostgreSQL 18.7`, `0` tablas de usuario.
3. Nunca se llamó `postgres.saveExternalPort`: la base solo existe en la red
   interna de Dokploy.

### 2.1 Nombre de la base: `playnex_pgprod`, no `playnex_pgprod_test`

El pedido original decía `playnex_pgprod_test`. Se cambió a `playnex_pgprod` con
OK del dev porque el guard de runtime del repo rechaza cualquier base `_test`:

```76:78:src/lib/db/dsn-guards.ts
  if (info.database === "playnex_test" || /_test$/i.test(info.database)) {
    throw new DbConfigError(APP_DSN_FORBIDDEN, `${APP_DSN_FORBIDDEN}: runtime app no usa DB de test (${info.database})`);
  }
```

Ese guard corre en `getPool()` (`src/lib/db/pool.ts:20`), es decir en el primer
acceso a BD de la app en producción. Con `playnex_pgprod_test`, el paso 3 habría
dejado la app con un `APP_DSN_FORBIDDEN` garantizado.

### 2.2 Contraseña

- Generada con `openssl rand -hex 24` (48 hex, 192 bits) y escrita **sin
  imprimirla** con `scripts/env-set.mjs` en `/tmp/playnex-pgprod.env` (`0600`,
  fuera del repo). El repo no la contiene.
- Enviada a Dokploy por la API en el body de `postgres.create`.

**Incidente y rotación.** La API de Dokploy devuelve `databasePassword` en las
respuestas de `postgres.create/deploy/one`; un script local no redactó la salida
de `deploy` y la contraseña inicial quedó visible en la sesión del agente. Se
rotó antes de cablear la app:

1. `ALTER USER playnex_pgprod WITH PASSWORD …` vía `docker exec -i … psql` con el
   SQL por **stdin** (no por `argv`).
2. `POST /api/postgres.update` con la nueva contraseña para que el panel quede
   consistente (`HTTP 200 → true`).
3. Verificación TCP real desde dentro del contenedor con `.pgpass` temporal por
   stdin: `select 1` → `1`.

Contraseña vigente: longitud 48, `sha256` `5fdd4760…` (el valor no se documenta).
Toda lectura posterior de `postgres.*` se redacta.

> El usuario `playnex_pgprod` es el **superusuario del servicio**. Los roles
> restringidos `playnex_app_prod` / `playnex_migrator_prod` de `.env.example` no
> se crearon: quedan fuera de este pedido y son deuda explícita (§6).

## 3. `DATABASE_URL` en la app

Acción: `POST /api/application.saveEnvironment`.

```json
{
  "applicationId": "BkJWAT5796PoXLsaCUlX2",
  "env": "<6 variables actuales byte a byte> + DATABASE_URL=<dsn interno>",
  "buildArgs": null,
  "buildSecrets": null,
  "createEnvFile": false
}
```

| Verificación | Resultado |
|---|---|
| Variables antes / después | 6 → **7** |
| Líneas previas preservadas | **sí, byte a byte** |
| Variable agregada | `DATABASE_URL` (solo se reporta el nombre) |
| Host interno del DSN | `playnexstore-pgprod-vw5ujb` |
| Base / usuario del DSN | `playnex_pgprod` / `playnex_pgprod` |
| Redeploy de la app | **no** — la variable aplica en el próximo deploy |

## 4. Backups — 🛑 BLOQUEADO

`destination.all` devolvió `[]`: **no hay destino S3 compatible configurado**.
`backup.create` exige `destinationId`, así que no se puede crear ningún backup.
No se usó disco local como respaldo único (prohibido por el pedido y por la
constitución).

Datos exactos que faltan para desbloquear:

| Dato | Para qué |
|---|---|
| `provider` | AWS / Cloudflare R2 / Backblaze / MinIO / otro |
| `endpoint` | URL S3 |
| `region` | región del bucket |
| `bucket` | bucket destino |
| `accessKey` / `secretAccessKey` | credenciales con permiso de escritura al prefijo |
| `name` | etiqueta del destino en Dokploy |
| `serverId` | el contrato de v0.28.8 lo exige y la instancia no tiene servidores (`server.count = 0`); hay que definir con qué valor se crea en local |

Config propuesta una vez creado el destino (pendiente de confirmación):

| Campo | Valor propuesto |
|---|---|
| `schedule` | `0 3 * * *` (diario, 03:00) |
| `keepLatestCount` | `7` (retención 7 días) |
| `prefix` | `playnex-pgprod` |
| `backupType` | `database` |
| `databaseType` | `postgres` |
| `database` | `playnex_pgprod` |
| `postgresId` | `dD7dzVauUHlPnIof22KV7` |

## 5. Prueba de restauración — 🛑 BLOQUEADO

Depende del paso 4: sin backup no hay "último backup" que restaurar. Procedimiento
previsto cuando exista:

1. `POST /api/backup.manualBackupPostgres` → confirmar el objeto en
   `backup.listBackupFiles`.
2. Descargar el último dump desde el destino S3 al host (fuera del repo).
3. Crear una base temporal `playnex_restore_test` en el mismo servicio (rol
   superusuario del servicio) y restaurar con `pg_restore`.
4. Comparar `count(*)` por tabla entre `playnex_pgprod` y
   `playnex_restore_test`; guardar la tabla de conteos como evidencia.
5. `DROP DATABASE playnex_restore_test` al terminar (destructivo pero aislado;
   no toca la base principal).

Hoy el conteo por tabla daría `0` tablas en ambos lados: la prueba será
significativa recién cuando la app tenga esquema y datos (migraciones fuera de
este pedido).

## 6. Deuda y riesgos explícitos

| # | Deuda | Efecto |
|---|---|---|
| D-1 | **Sin backups** (paso 4 bloqueado) | RPO/RTO no definidos; un fallo del volumen no tiene recuperación |
| D-2 | `DATABASE_URL` cargada pero **app sin redeploy** | La variable no está en el contenedor actual; aplica en el próximo deploy |
| D-3 | `main` no compila (`cacheComponents`, ver `docs/proveedores/webhook-registro.md` §5) | Mientras no compile, no hay redeploy que tome `DATABASE_URL` |
| D-4 | Usuario de app = superusuario del servicio | Falta `playnex_app_prod` restringido y `playnex_migrator_prod`; sin grants ni migraciones |
| D-5 | `/tmp/playnex-pgprod.env` es efímero | Guardar la contraseña en un vault; el panel de Dokploy la conserva, pero el archivo no es durable |
| D-6 | `postgres.*` devuelve `databasePassword` en las respuestas | Cualquier lectura futura debe redactarse |
| D-7 | `.env.local` contiene metacaracteres de shell en `VPS_SSH_ROOT_PASSWORD` | **No sourcear** `.env.local` en bash: parsearlo con Node. Un `. ./.env.local` ejecuta sustitución de comandos |

## 7. Reproducción (sin secretos)

```sh
# Versión
curl -sS -H "x-api-key: $DOKPLOY_API_KEY" "$DOKPLOY_URL/api/settings.getDokployVersion"

# Estado del servicio (redactar databasePassword)
curl -sS -H "x-api-key: $DOKPLOY_API_KEY" \
  "$DOKPLOY_URL/api/postgres.one?postgresId=dD7dzVauUHlPnIof22KV7"

# Destinos de backup
curl -sS -H "x-api-key: $DOKPLOY_API_KEY" "$DOKPLOY_URL/api/destination.all"
```

## 8. Reversión

- **Paso 3:** `application.saveEnvironment` con las 6 variables originales
  (sin `DATABASE_URL`). No hubo redeploy, así que no hay impacto en runtime
  todavía.
- **Paso 2:** `postgres.remove` borra el contenedor **y el volumen**. Es
  destructivo: exige dump previo y OK explícito. Hoy la base está vacía, pero la
  regla no cambia.
- **Backups:** desactivar el backup no borra lo ya subido al destino S3.

## 9. Bitácora

| Fecha (UTC) | Acción | Resultado |
|---|---|---|
| 2026-12-12T20:08Z | Lecturas de verificación (proyecto, versión, destinos, app) | PlayNex sin PG; Dokploy v0.28.8; PG 18; sin destino S3 |
| 2026-12-12T20:11:17Z | `postgres.create` | `dD7dzVauUHlPnIof22KV7`, `playnexstore-pgprod-vw5ujb` |
| 2026-12-12T20:11Z | `postgres.deploy` | `done`; PG 18.7; volumen montado; puerto externo `null` |
| 2026-12-12T20:14Z | Rotación de contraseña (`ALTER USER` + `postgres.update`) | `ALTER ROLE`; TCP `select 1 → 1`; panel `true` |
| 2026-12-12T20:15Z | `application.saveEnvironment` | 6 → 7 variables; previas preservadas; `DATABASE_URL` presente |
| — | Backups y restauración | **NO ejecutados** (sin destino S3) |

## 10. Para cerrar

1. Pasar los datos del destino S3 (§4) y confirmar retención (`7` días / 03:00).
2. Crear el destino, el backup diario y verificar el primer objeto.
3. Ejecutar la prueba de restauración (§5) y anexar los conteos por tabla.
4. La app toma `DATABASE_URL` recién en el próximo deploy, que depende de D-3.
