# Postgres de producción — provisión en Dokploy

> **Estado: PARCIAL. Backups: dirección A/B adoptada por el dev (2026-12-15),
> destino/credenciales aún pendientes del DEV; hoy no hay backup automático
> configurado ni prueba de restauración ejecutada → `GO_LIVE_DATA_BLOCKED` por
> defecto. Excepciones puntuales registradas: la carga de catálogos Vemper/ZonaMovie
> aprobada por el dueño en `odd/tasks/sync-proveedores-produccion.md` y la operación
> `odd/tasks/deploy-prod-binance-recarga-catalogo-usd.md` (variables `BINANCE_SAPI_*`,
> migraciones `0050`–`0052` y deploy de `main` `e3a31b5`, sin dump por autorización
> explícita del dueño 2026-12-23) y la operación
> `odd/tasks/deploy-prod-precios-region-billetera-usd.md` (migraciones `0053`–`0055` y
> deploy de `main` `ad2d354`, **con** dump local previo, 2026-12-29) y la operación
> `odd/tasks/deploy-prod-observaciones-ene.md` (deploy de `main` y configuración
> mínima de pagos/legales en `playnex_pgprod`, **sin** dump por autorización
> explícita del dueño 2027-01-01); no declaran backups ni habilitan otros
> go-live.** Ver `docs/backups-go-live.md`. Servicio creado, con volumen
> persistente y solo red interna; roles restringidos `playnex_app_prod` /
> `playnex_migrator_prod` creados y `DATABASE_URL` de la app apuntando al rol de
> app. La decisión previa del 2026-12-13 (riesgo aceptado sin backups) quedó
> reemplazada en dirección por la del 2026-12-15; falta que el DEV aporte destino,
> job, credenciales y prueba de restauración. Mitigación mínima vigente: `pg_dump`
> local en el VPS antes de migraciones destructivas, en concreto antes de `0018`.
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

> El usuario `playnex_pgprod` es el **superusuario del servicio** y queda solo para
> administración y backups del panel. Los roles restringidos se crearon después
> (§2.3).

### 2.3 Roles restringidos (`playnex_app_prod` / `playnex_migrator_prod`)

Creados el 2026-12-12 con OK explícito del dev, por SSH + `docker exec` como
superusuario del servicio (sin DSN desde el agente).

| Rol | Atributos | Privilegios |
|---|---|---|
| `playnex_migrator_prod` | LOGIN, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOBYPASSRLS` | dueño de la base y del schema `public`; `CREATE` en base y schema |
| `playnex_app_prod` | igual | `CONNECT`; `USAGE` en `public`; `SELECT, INSERT, UPDATE` en tablas futuras del migrador; `USAGE, SELECT` en secuencias |

- `REVOKE ALL ON DATABASE playnex_pgprod FROM PUBLIC` y `CONNECT` solo a los dos roles.
- `REVOKE CREATE ON SCHEMA public FROM PUBLIC`.
- **Sin `DELETE`/`TRUNCATE` por defecto**: el allowlist (`product_images`, `jobs`,
  `provider_requests`, `idempotency_keys`, y `product_categories` desde 0046 porque
  el editor reemplaza los vínculos del producto) lo siguen otorgando las migraciones.
- `citext` es extensión *trusted* (verificado `trusted = t`): la puede crear el
  migrador como dueño de la base; no hace falta superusuario.
- Verificación: `has_database_privilege` app `CONNECT=t`, `CREATE=f`;
  `has_schema_privilege` app `USAGE=t`, `CREATE=f`; migrador `CREATE=t` en base y
  schema; TCP real `select 1` como app → `1`; `CREATE TABLE` como app →
  `permission denied`; como migrador → OK dentro de `BEGIN…ROLLBACK` (sin residuo).
- Passwords de 64 hex generadas en el host y aplicadas por **stdin** (nunca en
  `argv` ni en logs). El DSN del migrador queda en `/tmp/playnex-pgprod-roles.env`
  (0600) hasta que el dev lo guarde en su vault (deuda D-5).
- La base sigue con **0 tablas**: no se corrieron migraciones.

### 2.4 Hardening de datos — ACL y trigger (migraciones 0031–0033)

Aplicar como `playnex_migrator_prod` en el paso de deploy, después del dump
obligatorio (§4). Todas son idempotentes y guardadas por existencia de rol.

- **0031 (S1):** trigger `trg_page_versions_append_only` + función
  `forbid_page_version_mutation()`: `DELETE` rechazado; identidad inmutable;
  `draft` editable / publicable / archivable; `published` solo pasa a `archived`
  sin otros cambios; `archived` inmutable.
- **0032 (S2):** `REVOKE UPDATE ON TABLE public.schema_migrations` a
  `playnex_app_prod` y `playnex_app_qa`. `SELECT`/`INSERT` se conservan;
  `DELETE`/`TRUNCATE` siguen ausentes. **Deuda explícita:** `INSERT` en
  `schema_migrations` queda fuera de alcance (el pedido acota a `UPDATE`); el
  app no escribe esa tabla y se recomienda revocarlo en una unidad posterior.
  `down` restaura `UPDATE` solo a roles existentes (reversión de ACL, no de
  datos).
- **0033 (S3):** `ALTER DEFAULT PRIVILEGES FOR ROLE <migrador> IN SCHEMA public`
  para los pares `playnex_migrator_prod → playnex_app_prod` y
  `playnex_migrator_qa → playnex_app_qa` (si existen): `REVOKE ALL` + `GRANT
  SELECT, INSERT, UPDATE ON TABLES` y `REVOKE ALL` + `GRANT USAGE, SELECT ON
  SEQUENCES`. Sin `DELETE` ni `TRUNCATE` por defecto; los grants explícitos de
  migraciones siguen siendo la única vía para habilitar `DELETE`. `down` es
  no-op intencional (no se re-amplía el privilegio). No modifica ACL de objetos
  ya existentes.

**Inventario actual (medido por el dev el 2026-12-15, reporte de la unidad
`hardening-datos`; `[NO VERIFICADO]` en esta sesión, re-medir en deploy):**
42 relaciones con `UPDATE` efectivo para el rol app, 9 con `DELETE` efectivo,
0 con `TRUNCATE`. No se revocan los `DELETE` existentes porque el runtime los
usa (`order_access_tokens`, `user_identities`, tablas antifraude). **Riesgo
abierto documentado:** el allowlist de `DELETE` figura con 3 tablas
(`product_images`, `jobs`, `provider_requests`) en `scripts/pg-grants.test.mjs`
y con 4 (incluye `idempotency_keys`) en este documento y en grants de
migraciones; no se cambia contrato en esta unidad.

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
| Base / usuario del DSN | `playnex_pgprod` / `playnex_app_prod` |
| Redeploy de la app | **no** — la variable aplica en el próximo deploy |

El DSN de runtime usa el rol restringido de §2.3. `dsn-guards.ts` solo rechaza bases
`*_test` en runtime, así que `playnex_pgprod` pasa sin cambios de código; el guard no
valida el rol.

## 4. Backups — dirección A/B adoptada; destino pendiente del DEV (actualizado 2026-12-15)

**Decisión vigente (dev, 2026-12-15):** se adopta la recomendación **A/B** de
`docs/backups-go-live.md` (backup gestionado de Dokploy a destino S3-compatible o
`pg_dump` cifrado + copia off-site, retención 7–14 días) con **prueba de
restauración aislada antes del go-live**. La infraestructura, el destino y las
credenciales concretas las aporta el DEV (fuera del alcance del agente). La
decisión del 2026-12-13 (sin backups, riesgo aceptado) quedó reemplazada en
dirección, no en hechos: **hoy no hay backup automático configurado ni destino
declarado** (`destination.all` → `[]` al último relevamiento) **ni prueba de
restauración ejecutada**. Por eso el gate **`GO_LIVE_DATA_BLOCKED`** sigue vigente
para go-live con datos reales hasta que el DEV complete el checklist de
`docs/backups-go-live.md` y declare destino presente. La excepción de
`odd/tasks/sync-proveedores-produccion.md` cubre únicamente la sincronización e
importación Vemper/ZonaMovie; no marca el checklist ni autoriza otras operaciones.
La excepción de `odd/tasks/deploy-prod-binance-recarga-catalogo-usd.md` cubre
únicamente las variables `BINANCE_SAPI_*` en Dokploy, las migraciones `0050`–`0052`
en `playnex_pgprod` y el deploy de `main` `e3a31b5` sin dump (dueño, 2026-12-23);
tampoco marca el checklist ni autoriza otras operaciones.
No se marcan casillas en nombre del DEV.

**Mitigación mínima obligatoria (se conserva):** antes de cada migración destructiva
(`DROP`, `ALTER` destructivo, cambios de esquema irreversibles) se corre un
`pg_dump` local en el VPS, guardado fuera del contenedor y con timestamp. En
particular, **antes de aplicar `0018`** hay que tomar ese dump. Esta mitigación no
reemplaza un backup off-site: solo acota el daño de un cambio propio, no cubre un
fallo de disco ni un borrado accidental amplio.

| Aspecto | Estado actual |
|---|---|
| Backup automático | **No configurado** (dirección A/B adoptada 2026-12-15, pendiente infra/credenciales DEV) |
| Destino S3 / off-site | **No declarado ni configurado** (pendiente DEV) |
| Prueba de restauración | **No ejecutada** (obligatoria antes del go-live con datos reales) |
| RPO / RTO | Objetivo propuesto RPO ≤24 h y RTO por definir con el proveedor `[NO VERIFICADO]`; aún no acordados/declarados |
| Mitigación actual | `pg_dump` local en el VPS antes de migraciones destructivas (esp. `0018`) |
| Gate go-live | **`GO_LIVE_DATA_BLOCKED`** por defecto hasta destino presente + restauración OK; excepciones puntuales registradas solo para sync/import de Vemper y ZonaMovie (`sync-proveedores-produccion`) y `deploy-prod-binance-recarga-catalogo-usd` (variables SAPI, migraciones 0050–0052 y deploy sin dump) |

Referencia: `docs/backups-go-live.md`, regla de datos destructivos de la
constitución (dump antes + aviso) y `backend-reference/references/data-safety.md`.

## 5. Prueba de restauración — pendiente (requerida antes del go-live)

Hoy no hay backup configurado del cual restaurar: la prueba de restauración
aislada **no fue ejecutada** y permanece como requisito bloqueante de go-live con
datos reales (procedimiento y checklist en `docs/backups-go-live.md`). La decisión
del 2026-12-13 que la cancelaba quedó reemplazada por la dirección A/B del
2026-12-15; no se marca como hecha hasta que el DEV la ejecute con resultado OK
sobre una base aislada `playnex_restore_test` que se destruye al terminar.

La única verificación disponible hoy es la del `pg_dump` local de la mitigación
mínima: después de tomarlo, comprobar que `pg_restore --list` lo puede leer (no
restaura sobre prod ni toca datos productivos).

## 6. Deuda y riesgos explícitos

| # | Deuda | Efecto |
|---|---|---|
| D-1 | **Backups: dirección A/B adoptada (2026-12-15) pero sin destino/credenciales ni prueba ejecutada** | Hoy persiste el riesgo de pérdida total ante fallo de disco/corrupción/error; `GO_LIVE_DATA_BLOCKED` por defecto. Excepciones puntuales registradas en `odd/tasks/sync-proveedores-produccion.md` (sync/import de proveedores) y `odd/tasks/deploy-prod-binance-recarga-catalogo-usd.md` (variables SAPI, migraciones 0050–0052 y deploy sin dump). Mitigación mínima: `pg_dump` local antes de migraciones destructivas (esp. `0018`). Ver `docs/backups-go-live.md` |
| D-2 | `DATABASE_URL` cargada pero **app sin redeploy** | La variable no está en el contenedor actual; aplica en el próximo deploy |
| D-3 | `main` no compila (`cacheComponents`, ver `docs/proveedores/webhook-registro.md` §5) | Mientras no compile, no hay redeploy que tome `DATABASE_URL` |
| D-4 | Roles restringidos ya creados (§2.3) y `DATABASE_URL` apunta a `playnex_app_prod`; **faltan migraciones** y verificar los grants por tabla en runtime | Sin migraciones la app no tiene tablas; los grants por tabla se aplican al migrar |
| D-5 | El DSN del migrador vive en `/tmp/playnex-pgprod-roles.env` (0600); `/tmp/playnex-pgprod.env` ya se borró con `shred` | Guardar el DSN del migrador en un vault y borrar el archivo temporal |
| D-6 | `postgres.*` devuelve `databasePassword` en las respuestas | Cualquier lectura futura debe redactarse |
| D-7 | `.env.local` contiene metacaracteres de shell en `VPS_SSH_ROOT_PASSWORD` | **No sourcear** `.env.local` en bash: parsearlo con Node. Un `. ./.env.local` ejecuta sustitución de comandos |
| D-8 | Destino S3/off-site **pendiente del DEV**: la dirección A/B se adoptó el 2026-12-15 | Falta que el DEV elija/configure destino A o B, job, retención, credenciales y prueba de restauración; `GO_LIVE_DATA_BLOCKED` sigue aplicando salvo las excepciones puntuales de sync/import de proveedores y de `deploy-prod-binance-recarga-catalogo-usd` |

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

- **Paso 3.1 — DSN de runtime:** `application.saveEnvironment` con el DSN anterior
  (superusuario `playnex_pgprod`). No hubo redeploy, así que no hay impacto en
  runtime todavía.
- **Paso 3.2 — roles:** la base está vacía y no tienen objetos propios. Revertir es
  devolver el ownership de base y schema al superusuario y recién después
  `DROP ROLE playnex_app_prod, playnex_migrator_prod`. Sin dump: no hay datos.
- **Paso 2:** `postgres.remove` borra el contenedor **y el volumen**. Es
  destructivo: exige dump previo y OK explícito. Hoy la base está vacía, pero la
  regla no cambia.
- **Backups:** ver `docs/backups-go-live.md`; dirección A/B adoptada el
  2026-12-15 con destino/credenciales/restauración pendientes del DEV.

## 9. Bitácora

| Fecha (UTC) | Acción | Resultado |
|---|---|---|
| 2026-12-12T20:08Z | Lecturas de verificación (proyecto, versión, destinos, app) | PlayNex sin PG; Dokploy v0.28.8; PG 18; sin destino S3 |
| 2026-12-12T20:11:17Z | `postgres.create` | `dD7dzVauUHlPnIof22KV7`, `playnexstore-pgprod-vw5ujb` |
| 2026-12-12T20:11Z | `postgres.deploy` | `done`; PG 18.7; volumen montado; puerto externo `null` |
| 2026-12-12T20:14Z | Rotación de contraseña (`ALTER USER` + `postgres.update`) | `ALTER ROLE`; TCP `select 1 → 1`; panel `true` |
| 2026-12-12T20:15Z | `application.saveEnvironment` | 6 → 7 variables; previas preservadas; `DATABASE_URL` presente |
| 2026-12-12T23:49Z | `CREATE ROLE` + ownership + ACL + verificación (§2.3) | app/migrator OK; DDL de app denegado; DDL de migrador OK con rollback |
| 2026-12-12T23:52Z | Re-chequeo del destino S3 (`destination.all` y tabla `destination`) | `[]` / `0` — **no registrado** |
| 2026-12-12T23:56Z | `application.saveEnvironment` (DSN → `playnex_app_prod`) | 7 variables; otras 6 byte a byte; sin redeploy |
| 2026-12-12T23:58Z | `shred -u -z /tmp/playnex-pgprod.env` | archivo eliminado |
| — | Backups y restauración | **NO ejecutados** (destino S3 ausente) |
| 2026-12-13 | Decisión del dev: **sin backups ni destino S3** (riesgo aceptado); mitigación `pg_dump` local antes de migraciones destructivas (esp. `0018`) | Pasos 4/5 y destino S3 cancelados |
| 2026-12-15 | Decisión del dev: se adopta la recomendación **A/B** de `docs/backups-go-live.md` (backup gestionado S3-compatible o `pg_dump` cifrado off-site con prueba de restauración antes del go-live) | Dirección adoptada; infraestructura/destino/credenciales pendientes del DEV; sin destino presente ni restauración OK ⇒ `GO_LIVE_DATA_BLOCKED` para datos reales |
| 2026-12-22 | El dueño autoriza excepción puntual sin backup para sincronizar e importar Vemper y ZonaMovie | Se acepta riesgo de pérdida total sin RPO/RTO definidos; el estado de backup sigue ausente y el gate permanece para cualquier otra operación |
| 2026-12-23 | El dueño autoriza excepción puntual sin backup para subir variables `BINANCE_SAPI_*`, aplicar migraciones `0050`–`0052` en `playnex_pgprod` y desplegar `main` `e3a31b5` («go sin backups ni nada») | Se aplica `--no-dump`; se acepta riesgo de pérdida total sin RPO/RTO definidos; el estado de backup sigue ausente y el gate permanece para cualquier otra operación |

## 10. Para cerrar

1. Completar el checklist DEV de `docs/backups-go-live.md`: dirección A/B
   adoptada (2026-12-15), pendiente que el DEV configure destino A o B, job diario,
   retención 7–14 días, credenciales y prueba de restauración aislada con OK. Hasta
   entonces rige `GO_LIVE_DATA_BLOCKED` por defecto; las excepciones actuales son
   sync/import de Vemper y ZonaMovie en `odd/tasks/sync-proveedores-produccion.md`
   y `odd/tasks/deploy-prod-binance-recarga-catalogo-usd.md` (variables SAPI,
   migraciones 0050–0052 y deploy sin dump).
2. Guardar el DSN del migrador (`/tmp/playnex-pgprod-roles.env`) en un vault y
   borrar el archivo.
3. **Obligatorio:** `pg_dump` local en el VPS antes de la migración `0018` (y de
   cualquier migración destructiva posterior).
4. Correr las migraciones con `playnex_migrator_prod` y verificar los grants por tabla
   del rol de app.
5. La app toma `DATABASE_URL` recién en el próximo deploy, que depende de D-3.
6. Limpiar los artefactos temporales que guardan la contraseña **rotada** del paso 2
   (`/tmp/playnex-pgprod-create.json`, `/tmp/playnex-pgprod-deploy.json`) — pendiente
   del OK del dev, tras confirmar que `DATABASE_URL` tiene la contraseña vigente.
