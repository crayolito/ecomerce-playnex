# Estado de producción — Dokploy / VPS (verificación de solo lectura)

> **Medición:** 2026-12-13, ~16:51–16:58 UTC.
> **Rol:** verificación de solo lectura del entorno de producción. No se modificó Dokploy ni el VPS, no se desplegó, no se crearon jobs, no se escribió en ninguna base. **No se imprimen valores de variables**: solo nombres y estado (`SET` / `EMPTY` / `MISSING`).
> **Worktree:** rama `ops/dokploy-estado`, base `origin/main` @ `bff62c3`. `npm ci` ejecutado (exit 0).
> **BD dedicada prevista:** `playnex_estado_test` — **no se creó ni se usó**; la verificación de datos fue por `SELECT` de introspección sobre las bases existentes, sin escrituras.
>
> **Plataforma medida:** host `srv1567416` · Ubuntu 24.04.4 LTS · 2 vCPU / 7.8 GiB RAM · Docker `29.3.1` (Swarm `active`) · Dokploy `v0.28.8` · Traefik `v3.6.7`.
> **App:** `web` / `playnexstore-web-jomfk5` (`applicationId` `BkJWAT5796PoXLsaCUlX2`, proyecto PlayNexStore, entorno production).

---

## Resumen de hallazgos (leer primero)

1. **Réplicas: 1/1. OK.** Una sola instancia corriendo.
2. **Sin CDN.** El dominio resuelve directo al VPS y Traefik es el único borde. `TRUST_PROXY_HOPS = 1`.
3. **Dokploy v0.28.8 sí ofrece scheduled jobs** (`schedule.*`), pero **hoy hay cero jobs** (`schedule.list` → `[]`). El secreto de doble clave se leería del env del contenedor, nunca del panel.
4. **Bloqueante de variables:** la app configurada tiene **7** variables (**no** incluye `CRON_SECRET`); el contenedor **en ejecución** tiene **solo 2** (`NODE_ENV`, `NEXT_PUBLIC_APP_URL`) → sin `DATABASE_URL`, sin `CRON_SECRET`, sin `VEMPER_*`. Además, **el build desplegado no tiene rutas `/api`** (0 `route.js` salvo `favicon.ico`): **las 7 rutas de ticks no existen en la imagen que corre**.
5. **Dominio y TLS: OK.** Let's Encrypt válido (hasta 2027-03-02), HTTP/2 + h3, `:80` redirige a `:443`.
6. **Disco: amplio (82 GiB libres).** Pero **el destino del `pg_dump` previo a 0018 es ambiguo/bloqueante**: la `DATABASE_URL` configurada apunta a un Postgres **recién provisionado y vacío (0 tablas)**, mientras el esquema real vive en el contenedor `pg-prod` (`playnexstore`, 31 tablas, ledger de migraciones atrasado en 0001–0002).

> **No ejecutado por diseño:** ningún cambio en Dokploy/VPS, ningún deploy, ningún scheduled job, ninguna escritura en bases, ningún valor de variable impreso.

---

## 1. Réplicas, instancias y recursos

| Ítem | Medición | Evidencia |
|---|---|---|
| `replicas` (Dokploy app) | **1** | `application.one` → `"replicas": 1` |
| Modo Swarm del servicio | `replicated` **1/1** | `docker service ls` → `playnexstore-web-jomfk5 … replicated 1/1` |
| Contenedores en ejecución | **1** (`playnexstore-web-jomfk5.1`) | `docker service ps` → 1 `Running` + 2 `Shutdown` históricos |
| Imagen / arranque | `playnexstore-web-jomfk5:latest`, `StartedAt` 2026-12-02T02:06:53Z | `docker inspect` del contenedor |
| Límites de CPU | **ninguno** | `TaskTemplate.Resources` → `{"Limits":{},"Reservations":{}}` |
| Límites de memoria | **ninguno** | idem (en `docker stats` el tope mostrado es la RAM del host: 7.755 GiB) |
| Reservas CPU/memoria | **ninguna** | idem |
| Uso en vivo (app) | ~74 MiB RAM, 0.94 % del host, 0 % CPU (snapshot) | `docker stats --no-stream` |
| Política de reinicio | `any`, `MaxAttempts: 0` (sin tope) | `TaskTemplate.RestartPolicy` |
| Update config | `start-first`, `Parallelism: 1` | `Spec.UpdateConfig` |
| Postgres de Dokploy | servicio `playnexstore-pgprod-vw5ujb` **1/1**, sin límites | `docker service ls` / `inspect` |

**Conclusión (1):** cumple “debe ser 1”. Corre **una** instancia, sin límites ni reservas de CPU/memoria declarados (comparte el host de 2 vCPU / 7.8 GiB con ElayBet y Dokploy).

---

## 2. CDN / proxy delante del dominio y `TRUST_PROXY_HOPS`

### Lo medido

- **DNS:** `playnexstore.com` → `187.127.17.128` (IP del VPS, registro A directo). Sin CNAME a CDN.
- **Cabeceras públicas** (`https://playnexstore.com` y `https://www.playnexstore.com`):

```text
HTTP/2 200
alt-svc: h3=":443"; ma=2592000
cache-control: s-maxage=31536000
x-nextjs-cache: HIT
x-nextjs-prerender: 1
x-powered-by: Next.js
# NO hay cf-ray, server: cloudflare, x-cache de CDN ni x-served-by
```

- **Puerto 80:** `301 Moved Permanently` → `https://playnexstore.com/`.
- **Peer TLS:** `remote=187.127.17.128:443` (el propio VPS; no hay salto intermedio).
- **Traefik (`/etc/dokploy/traefik/traefik.yml`):** providers `swarm`, `docker`, `file`; entryPoints `web` (:80, redirect a `websecure`) y `websecure` (:443, http3); **sin bloque `forwardedHeaders`** y **sin `trustedIPs`**.
- **Router de la app (`playnexstore-web-jomfk5.yml`):** `Host(...)` → `websecure` con `tls.certResolver: letsencrypt` → service `url: http://playnexstore-web-jomfk5:3000`, `passHostHeader: true`.

### Cadena

```text
cliente → DNS A 187.127.17.128 → Traefik v3.6.7 (VPS, :443 websecure, termina TLS)
        → red overlay del servicio `playnexstore-web-jomfk5`:3000 → contenedor Next.js
```

Hay **un solo proxy delante de la app (Traefik)**. No hay Cloudflare ni otro CDN.

### Valor que corresponde

**`TRUST_PROXY_HOPS = 1`.**

Razonamiento (según `src/lib/net/client-ip.ts`, que cuenta desde la derecha con `.at(-hops)`):
- Traefik, con `forwardedHeaders` por defecto (`insecure=false`, sin `trustedIPs`), **no confía** en un `X-Forwarded-For` que venga del cliente y fija el `X-Forwarded-For` con la IP del peer inmediato (el cliente real). La app recibe **una** entrada confiable.
- Con `hops=1`, `.at(-1)` devuelve esa IP → correcto.
- Si algún día se pone un CDN delante (p. ej. Cloudflare) **sin** que Traefik confíe en él, el hop pasaría a 2 y este valor tendría que subir; si Traefik se configura con `trustedIPs` del CDN, se re-evalúa.

> ⚠️ **Caveat de verificación:** el contenido exacto de `X-Forwarded-For` **no se pudo observar en la app** (no hay endpoint que lo refleje). El valor `1` se deriva de la configuración del borde (un único proxy, sin override de `forwardedHeaders`), no de un echo del header.

---

## 3. Tareas programadas en Dokploy v0.28.8 (mecanismo, sin configurar)

### Mecanismo verificado

- Dokploy corre **v0.28.8** (imagen `dokploy/dokploy:v0.28.8`, contenedor healthy).
- El router **`schedule.*`** existe y responde. Consulta de solo lectura:
  - `schedule.list` con `{ scheduleType: "application", id: <app> }` → **`[]`** (cero jobs).
  - (La variante con `applicationId` responde `400` de validación; el campo correcto es `id` + `scheduleType`.)
- Es un **job de shell dentro del contenedor** de la app, **no** un request del panel: `scheduleType:"application"`, `timezone:"UTC"`, `shellType:"sh"`, `enabled:true` y un `command` (según `specs/ops/design.md` §6, D-1).

### Cómo llamaría a las rutas de ticks (derivado del registro de `specs/ops`)

Un job por tick, con `timeout 30` (el panel no tiene timeout por corrida) y `fetch` de Node (la imagen **no trae `curl`**; sí trae `node`, `wget` y `timeout` — verificado en el contenedor):

```sh
timeout 30 node -e 'fetch("http://127.0.0.1:3000/api/internal/jobs/email-tick",{method:"POST",headers:{authorization:"Bearer "+process.env.CRON_SECRET}}).then(r=>r.text()).then(t=>console.log(t)).catch(e=>{console.error(e);process.exit(1)})'
```

| Tick | Ruta | Cadencia |
|---|---|---|
| `email-tick` | `POST /api/internal/jobs/email-tick` | 15 min |
| `pagos-tick` | `POST /api/cron/pagos-tick` | 5 min |
| `fraud-tick` | `POST /api/internal/jobs/fraud-tick` | 2 min |
| `fulfillment-tick` | `POST /api/internal/jobs/fulfillment-tick` | 2 min |
| `purge-tick` | `POST /api/internal/jobs/purge-tick` | 1/día (solo con dry-run + dump) |
| `provider-sync` | `POST /api/internal/jobs/provider-sync?provider=<name>` | 30 min (piso; due-check por proveedor) |
| `provider-tick` | `POST /api/internal/jobs/provider-tick?provider=<name>` | 1 min |

### Secreto de doble clave

- La auth (`src/lib/auth/cron-auth.ts`) acepta **`CRON_SECRET`** (primario) y **`CRON_SECRET_PREVIOUS`** (solo ventana de rotación). Comparación timing-safe; `401` si el token no coincide, `503` si falta `CRON_SECRET` en el servidor.
- El job **hereda el env del contenedor** y lee `process.env.CRON_SECRET`: **el secreto no se pega en el panel**.
- Rotación sin downtime (4 pasos): la app carga el secreto nuevo en `CRON_SECRET` y el viejo en `CRON_SECRET_PREVIOUS` → redeploy; actualizar el scheduler tick por tick (ambos válidos); quitar `CRON_SECRET_PREVIOUS` → redeploy; verificar viejo=401 / nuevo=200.

### Estado real hoy (bloqueante, medido)

- **Cero scheduled jobs** (no hay nada configurado).
- La imagen que corre **no tiene rutas `/api`**: `ls .next/server/app/api` → *No such file or directory*; el único `route.js` es `favicon.ico`. El deploy es del **2026-12-02** (anterior al código de `specs/ops`).
- El contenedor en ejecución **no tiene `CRON_SECRET`** (solo `NODE_ENV` y `NEXT_PUBLIC_APP_URL`). Aun con jobs, las rutas devolverían error de conexión/404 hoy; y con el código nuevo, `503` si no se carga el secreto.

---

## 4. Variables de la app vs `docs/ops/env-produccion.md` (solo nombres)

### App configurada en Dokploy — 7 variables, todas `SET`

`NODE_ENV`, `NEXT_PUBLIC_APP_URL`, `VEMPER_API_BASE_URL`, `VEMPER_API_KEY`, `VEMPER_SECRET_KEY`, `VEMPER_WEBHOOK_SECRET`, `DATABASE_URL`.

- **Vacías:** ninguna.
- **En el doc de env:** 6 de esas 7.
- **Sobra respecto del doc:** `NODE_ENV` (variable de runtime; no figura en la tabla del doc).

### Discrepancia crítica: contenedor en ejecución vs configuración

| Fuente | Variables |
|---|---|
| Env **configurado** en Dokploy (aplica en el próximo deploy) | 7 (arriba) |
| Env **real del contenedor** que corre (2026-12-02) | **2**: `NODE_ENV`, `NEXT_PUBLIC_APP_URL` |

→ La app desplegada **no tiene `DATABASE_URL` ni `CRON_SECRET` ni `VEMPER_*`**. Coincide con la nota de `specs/ops` (D-1, punto 4): “la app desplegada hoy sólo tiene `NODE_ENV` y `NEXT_PUBLIC_APP_URL`”.

### Faltan respecto de `docs/ops/env-produccion.md` (37 de 43 variables que el código lee)

Agrupadas por impacto (todas `MISSING` en la app; `SET`/`EMPTY` no aplica):

- **Ops / ticks (crítico):** `CRON_SECRET`; `CRON_SECRET_PREVIOUS` (opcional, rotación).
- **IP de cliente / seguridad:** `TRUST_PROXY_HOPS`.
- **Correo transaccional:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`.
- **Cifrado en reposo:** `PLAYNEX_DATA_KEYRING`.
- **Pagos:** `BINANCE_PAY_API_KEY`, `BINANCE_PAY_API_SECRET`, `BINANCE_PAY_BASE_URL`, `BINANCE_PAY_MERCHANT_ID`, `BINANCE_PAY_WEBHOOK_PUBLIC_KEY`; `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`.
- **Proveedores:** `ZONAMOVIE_API_BASE_URL`, `ZONAMOVIE_API_KEY`, `ZONAMOVIE_HTTP_TIMEOUT_MS`, `ZONAMOVIE_MIN_INTERVAL_MS`; `VEMPER_API_URL`, `VEMPER_HTTP_TIMEOUT_MS`, `VEMPER_HTTP_CONNECT_TIMEOUT_MS`.
- **Media:** `CLOUDINARY_CLOUD_NAME`.
- **Antifraude:** `ANTIFRAUD_PURGE_DAYS`.
- **Solo test/CI o scripts (no requeridas en runtime de producción):** `DATABASE_URL_TEST`, `DBMATE_DATABASE_URL`, `DBMATE_ALLOW_DOWN`, `DBMATE_CONFIRM_DATABASE`, `PLAYNEX_TEST_CONTAINER`, `PLAYNEX_TEST_DB`, `PLAYNEX_TEST_PASSWORD`, `PLAYNEX_DB_HARNESS`, `PLAYNEX_REQUIRE_DB`, `PLAYNEX_ALLOW_LEGACY_TEST_PORT`.

> Nota: el doc de `env-produccion.md` lista el universo de variables que el código lee; no todas son obligatorias en prod (varias son de test/dev o de features que pueden estar apagadas). La única **ausencia bloqueante para el go-live de ops** marcada por la spec es `CRON_SECRET` (más `DATABASE_URL`, que hoy está configurada pero **no** desplegada al contenedor).

---

## 5. Estado del dominio y TLS

| Ítem | Medición |
|---|---|
| Dominios configurados | `playnexstore.com` y `www.playnexstore.com` (`https: true`, puerto 3000, `certificateType: letsencrypt`) |
| DNS | A → `187.127.17.128` (VPS) |
| HTTPS | HTTP/2 `200`; `ssl_verify_result=0` (válido); `alt-svc: h3` anunciado |
| Certificado | `subject=CN=playnexstore.com`; `issuer=Let's Encrypt (CN=YR2)`; `notBefore=2026-12-02`, `notAfter=2027-03-02` |
| `:80` | `301` permanente → `https://playnexstore.com/` |
| Routers Traefik | `web` (redirect) + `websecure` (`tls.certResolver: letsencrypt`) → `http://playnexstore-web-jomfk5:3000` |

**Conclusión (5):** dominio y TLS operativos; certificado LE vigente y con renovación automática (ACME `httpChallenge`). Sin CDN delante (ver §2).

---

## 6. Disco del VPS y volumen de Postgres (para el `pg_dump` previo a 0018)

### Disco del VPS

```text
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        96G   15G   82G  16% /
```

- **Libre: 82 GiB (16 % usado).**
- `docker system df`: imágenes 8.15 GB (7.51 GB recuperables), volúmenes 1.383 GB (90.5 MB recuperables), contenedores 9.3 MB.

### Volúmenes de Postgres

| Volumen | Tamaño | Servicio / contenedor | Path |
|---|---|---|---|
| `playnexstore-pgprod-vw5ujb-data` | **64 MB** | `playnexstore-pgprod-vw5ujb` (Dokploy, `postgres:18`, sin puerto público) | `/var/lib/docker/volumes/playnexstore-pgprod-vw5ujb-data/_data` |
| `pg-prod-data` | **86 MB** | `pg-prod` (`postgres:18`, `127.0.0.1:5432`, límite 1.5 GiB) | `/var/lib/docker/volumes/pg-prod-data/_data` |

### Bases (introspección `SELECT`, sin escrituras)

| Instancia | Base | Tamaño | Tablas públicas | Ledger `schema_migrations` |
|---|---|---|---|---|
| `playnexstore-pgprod-vw5ujb` (nueva) | `playnex_pgprod` | 7 774 kB | **0** | **no existe** |
| `pg-prod` (vieja) | `playnexstore` | 9 846 kB | **31** | **0001, 0002** |
| `pg-prod` | `playnexstore_qa` | 9 846 kB | — | 0001, 0002 |
| `pg-prod` | `playnex_test` | 10 MB | — | — |

- En `pg-prod/playnexstore`: `webhook_events` existe con las columnas `raw_body` y `payload`, **sin** `body_sha256`, y **0 filas**. No existe la tabla `provider_accounts`.

### Hallazgo crítico para el dump de 0018

- La `DATABASE_URL` **configurada** (valor no impreso) resuelve al servicio **`playnexstore-pgprod-vw5ujb`**, base **`playnex_pgprod`**, que **está vacía** (0 tablas, sin ledger de migraciones). Es un Postgres recién provisionado (2026-12-12, 21 h de vida).
- El **esquema real** de PlayNexStore vive en el contenedor **`pg-prod`** (base `playnexstore`, 31 tablas), con el **ledger de migraciones atrasado en 0001–0002** y sin la tabla `provider_accounts`.
- El contenedor de la app **no tiene `DATABASE_URL`** (ver §4), así que la app desplegada hoy no escribe en ninguna de las dos.

**Conclusión (6):** el disco alcanza de sobra (82 GiB libres; un dump lógico de estas bases es del orden de < 10 MB). Pero **“el `pg_dump` previo a 0018” no tiene hoy un destino único y coherente**: hay que **reconciliar primero** qué base será la de producción (la configurada vacía o la legacy atrasada) y llevarla al estado pre-0018. Recién entonces el dump tiene valor de rollback. La migración `0018_webhook_events_contract.sql` es **destructiva** (elimina el cuerpo `raw_body`/`payload`) y exige como precondición dura que el código nuevo ya esté desplegado.

---

## 7. NO VERIFICADO / límites de esta medición

- **`TRUST_PROXY_HOPS` a nivel header:** derivado de la config del borde (un proxy, sin `forwardedHeaders` override), **no** observado en la app (no hay endpoint que refleje `X-Forwarded-For`).
- **Autoridad de la base para 0018:** no se determinó cuál de las dos instancias es la “oficial”; se midió el estado de ambas. La brecha `DATABASE_URL` configurada → base vacía vs esquema legacy en `pg-prod` **no está reconciliada**.
- **Estado de migraciones en `pg-prod/playnexstore`:** el ledger dice 0001–0002, pero hay 31 tablas; no se inspeccionó si el esquema se cargó por otro mecanismo (snapshot SQL). No se deduce más allá de lo medido.
- **Esquema de `schedule.create`:** no se introspeccionó (no se creó ningún job). Solo se verificó que `schedule.list` existe y devuelve `[]`.
- **Valores de variables:** no se leyeron ni imprimieron (solo nombres y `SET`/`EMPTY`).
- **DNS completo:** se observó el registro A; no se enumeraron otros registros (AAAA/TXT/CAA).

---

## 8. Evidencia (comandos ejecutados)

Dokploy (API `application.one` / `postgres.one` / `schedule.list` con API key **redactada**), y en el VPS por SSH root:
`docker service ls|ps|inspect`, `docker ps`, `docker stats --no-stream`, `docker inspect`, `df -h /`, `du -sh /var/lib/docker/volumes/*`, `cat /etc/dokploy/traefik/{traefik.yml,dynamic/*.yml}`, y `psql -tAc "select …"` (solo `SELECT`/introspección, sin escrituras).
Público: `getent hosts playnexstore.com`, `curl -sS -D - https://playnexstore.com`, `curl -I http://playnexstore.com`, `openssl s_client -connect playnexstore.com:443`.
Repo: `git worktree add ../playnex-ops-estado -b ops/dokploy-estado origin/main`; `npm ci` (exit 0).

---

## 9. Lo que NO se hizo

- No se modificó Dokploy ni el VPS; no se desplegó; no se creó, editó ni borró ningún scheduled job.
- No se escribió en ninguna base (solo `SELECT` de introspección); no se creó `playnex_estado_test`.
- No se imprimieron valores de variables (solo nombres y estado).
- No se tomó el `pg_dump` (requiere decidir la base de producción; ver §6).

## Próximos pasos sugeridos (no ejecutados)

1. **Reconciliar la base de producción** (configurada vacía vs `pg-prod` legacy) y llevar el target al estado pre-0018.
2. **Redeploy del código actual** (el build en ejecución es del 2026-12-02 y no tiene rutas `/api`).
3. **Cargar el env de verdad**: `DATABASE_URL` (al target correcto), `CRON_SECRET`, `TRUST_PROXY_HOPS=1` y las variables de las features activas.
4. **`pg_dump` con timestamp** de `webhook_events` antes de aplicar `0018` (gate de datos destructivos).
5. **Crear los scheduled jobs** por tick, con OK explícito del dev por acción (P0…P5 del runbook).

---

## Adenda 2026-12-16 05:47 (UTC-4) — bloque de env actualizado (solo lectura)

> Verificación de solo lectura del bloque de variables de la app (`application.one` por API directa, `x-api-key`; **no** se ejecutó ningún `saveEnvironment`, **no** hubo deploy). Solo nombres, longitudes y hash8 (sha256[:8]); ningún valor impreso ni persistido. El origen de las cargas previas del bloque **no se registra** (a pedido del dev).

- El bloque configurado ya **no** tiene 7 variables (§4 de esta medición del 13-dic): hoy son **22**, todas `SET` (bloque: len=1119, hash8 `6ce25330`), incluidas `CRON_SECRET`, `TRUST_PROXY_HOPS`, `PLAYNEX_DATA_KEYRING`, el bloque `SMTP_*`, `TURNSTILE_*`, `VEMPER_*` (4), `ZONAMOVIE_MIN_INTERVAL_MS`, `ADMIN_GATE_SECRET` y `CLOUDINARY_*` (4). `buildArgs` intacto (`NEXT_PUBLIC_APP_URL`, len=44).
- `CLOUDINARY_API_KEY` (len=15, hash8 `06c1e5df`) y `CLOUDINARY_API_SECRET` (len=27, hash8 `336ee748`) **ya están cargadas** y sus huellas coinciden byte a byte con `.env.local`. `CLOUDINARY_CLOUD_NAME` también coincide (len=8, hash8 `c0c3594c`) → misma cuenta de Cloudinary.
- El código lee además `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` y `CLOUDINARY_UPLOAD_FOLDER` (opcional; default `playnexstore`, igual al valor local) en `src/lib/cloudinary/sign-upload.ts` (`readCloudinaryUploadConfig`) — la lista de Cloudinary de `docs/ops/env-produccion.md` quedó actualizada en consecuencia (regenerada con `scripts/audit-env.mjs`, cambio sin commitear pendiente de revisión del dev).
- **Este §4 quedó desactualizado a propósito**: es la medición congelada del 13-dic; el estado vigente del bloque es esta adenda.
