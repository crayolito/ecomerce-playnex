# Webhook de Vemper — registro en producción

> Estado: **NO REGISTRADO**. El receptor existe en el código, pero el artefacto
> desplegado no lo incluye, la app de producción no tiene base de datos y `main`
> **no compila** (B-5): registrar la URL hoy apuntaría a un 404. Este documento
> deja el contrato, la URL canónica elegida, el estado del entorno y el
> procedimiento exacto para cerrarlo.
>
> Sin secretos: acá no hay ni puede haber valores de `VEMPER_WEBHOOK_SECRET`,
> `VEMPER_API_KEY` ni `VEMPER_SECRET_KEY`.

## 1. Receptor (contrato verificado en el código)

| Dato | Valor | Evidencia |
|---|---|---|
| Ruta | `POST /api/webhooks/vemper` | `src/app/api/webhooks/vemper/route.ts:26` |
| Runtime | `nodejs`, `dynamic = "force-dynamic"` | `route.ts:16-17` |
| Firma | `X-Webhook-Signature: sha256=<hex>`, HMAC-SHA256 sobre el **body crudo** | `src/features/vemper/domain/webhook-signature.ts:11-45` |
| Comparación | `timingSafeEqual`, prefijo `sha256=` obligatorio, 64 hex | `webhook-signature.ts:14-21,44` |
| Secreto | `VEMPER_WEBHOOK_SECRET` (trim; si falta → 401 sin tocar BD) | `route.ts:36,44-48` |
| Rate limit | 120 req/min por IP → 429 RFC 9457 | `route.ts:27-34` |
| Idempotencia | clave `<order_id>:<status>` (el payload no trae id de evento) | `src/features/vemper/application/handle-webhook.ts`, `docs/proveedores/vemper-api.md` §7 |
| Credenciales del cliente | `VEMPER_API_KEY` + `VEMPER_SECRET_KEY` + `VEMPER_API_BASE_URL` (las tres o ninguna) | `adapters/vemper/http-vemper-client.ts:48-70` |

Rechazo sin firma: **401**. Hoy devuelve `{"code":"WEBHOOK_UNAUTHORIZED"}` en JSON
plano, no `application/problem+json` (ver H-2).

`VEMPER_WEBHOOK_URL` **no la lee ningún archivo**: solo existe comentada en
`.env.example:75`. Es config muerta (ver H-1).

## 2. URL canónica

Medición del 2026-12-12 con `curl -sI` (HEAD) y `curl -X POST` sin firma:

| Host | `GET /` | `POST /api/webhooks/vemper` |
|---|---|---|
| `https://playnexstore.com` | `200`, sin cabecera `Location` | `404` `text/html` |
| `https://www.playnexstore.com` | `200`, sin `Location` (mismo `etag`) | `404` `text/html` |

Ninguno de los dos redirige. Canónica elegida: **apex**, sin `www`:

```
https://playnexstore.com/api/webhooks/vemper
```

Un `POST` con redirección 3xx falla del lado del proveedor, así que se registra el
host que responde directo. `www` queda como alias del mismo deployment.

## 3. Entorno de producción (Dokploy)

| Dato | Valor |
|---|---|
| App | `web` · `playnexstore-web-jomfk5` |
| `applicationId` | `BkJWAT5796PoXLsaCUlX2` |
| Source | git `crayolito/ecomerce-playnex`, rama `main`, Dockerfile, `autoDeploy: true` |
| Dominios | `playnexstore.com`, `www.playnexstore.com` (https, letsencrypt) |
| Último deploy | 2026-12-02, commit `5e8fa52`, `status: done` |
| `origin/main` al 2026-12-12 | `efc4cd0` (sí incluye el webhook) |

Variables del env **antes** de esta sesión (2): `NEXT_PUBLIC_APP_URL`, `NODE_ENV`.

Variables de Vemper agregadas el 2026-12-12 (merge con respaldo previo; el resto del
env quedó byte a byte): `VEMPER_API_BASE_URL`, `VEMPER_API_KEY`, `VEMPER_SECRET_KEY`,
`VEMPER_WEBHOOK_SECRET`. Verificación posterior: 2 → 6 variables, ninguna perdida.

## 4. Secretos

- `.env.local`: `VEMPER_WEBHOOK_SECRET` **rotado** (el anterior quedó expuesto).
- Dokploy: valor **distinto** del local, escrito en `/tmp/vemper-webhook-dokploy.env`
  (`0600`, fuera del repo) y cargado al env de la app. No se imprime ni se documenta.
- Ese archivo es el único portador del valor de producción: si se pierde antes del
  registro, hay que rotar de nuevo y re-registrar. No se versiona.

## 5. Bloqueos para registrar

| # | Bloqueo | Evidencia | Efecto |
|---|---|---|---|
| B-1 | El deploy no trae la ruta | `POST` a `/api/webhooks/vemper`, `/api/orders` y `/api/health` → `404` HTML | Vemper recibiría 404 y reintentaría en vano |
| B-2 | La app no tiene base de datos ni `DATABASE_URL` | proyecto PlayNexStore: `postgres: []`; env: 6 variables, ninguna de BD | Un evento firmado llega a `getPool()` y responde 500 |
| B-3 | El 401 no cumple la spec de errores | `route.ts:45-48` vs `specs/vemper/spec.md:322` | Contrato de error inconsistente (H-2) |
| B-4 | E-1 (secretos en reposo) no está en producción | `docs/auditoria/INFORME-2.md` | Decisión del dev: Vemper sigue inactivo en la tienda |
| B-5 | `main` no compila: `next build` falla con 57 errores | `cacheComponents: true` (`next.config.ts:6`) vs 26 `export const runtime` + 31 `export const dynamic` en `src/app/**`; `npm run build` → exit 1 | Ningún redeploy de `main` reemplaza el contenedor; B-1 y B-2 quedan inalcanzables |

B-5 es el primer bloqueo en el orden real: mientras `main` no compile, no hay deploy
que pueda traer la ruta ni la BD. La doc de la versión instalada (`next@16.4.6`,
`node_modules/next/dist/docs/.../cacheComponents.md`) lo dice explícito: "Remove any
`runtime` export, including `runtime = 'nodejs'`". El deploy en producción
(`5e8fa52`) no tiene ninguno de esos exports —0 archivos con `runtime`, 0 con
`dynamic`— y por eso compiló. El primero en introducirlos fue `196f9e7` (Binance Pay
client y webhook).

B-1 y B-2 se cierran con un deploy que compile y tenga `DATABASE_URL` cargada. Recién
ahí el webhook tiene sentido operativo.

Dos caminos para B-5, decididos en el ciclo SDD (no acá):

1. Quitar `cacheComponents` + `partialPrefetching` de `next.config.ts` (1 archivo):
   el código ya está escrito para el modelo clásico (`force-dynamic` en 31 rutas).
2. Migrar los 57 sitios a Cache Components (borrar `runtime`, reemplazar `dynamic`):
   modelo nuevo, pero reescribe el borde HTTP y arriesga cachear datos por usuario.

## 6. Procedimiento para cerrar (con OK del dev por acción)

```sh
# 0) El build tiene que pasar ANTES de tocar producción (hoy falla: B-5)
npm run build

# 1) Con DATABASE_URL cargada en el env: redeploy (Dokploy)
#    Verificar que la app arranca y que la ruta existe:
curl -sS -o /dev/null -w '%{http_code} %{content_type}\n' -X POST \
  https://playnexstore.com/api/webhooks/vemper -H 'Content-Type: application/json' --data '{}'
#    Esperado: 401 application/problem+json (hoy: 401 application/json → H-2)

# 2) Lectura previa: ¿hay un registro viejo con el secreto expuesto?
node --env-file=.env.local scripts/vemper-webhook-register.mjs --list

# 3) Registro (el secreto se lee de la variable; nunca se imprime)
node --env-file=.env.local scripts/vemper-webhook-register.mjs --register \
  --url=https://playnexstore.com/api/webhooks/vemper \
  --events=order.completed,order.failed

# 4) Confirmación
node --env-file=.env.local scripts/vemper-webhook-register.mjs --list
```

Reglas del registro: un request por vez, respetar `429` + `Retry-After`, imprimir
solo status e id. El `secret` es obligatorio en el `POST /webhooks`: si se omite, el
proveedor genera uno aleatorio que no conocemos (`docs/proveedores/vemper-api.md` §7).

## 7. Hallazgos de código (fuera del alcance de escritura de esta sesión)

- **H-1** `VEMPER_WEBHOOK_URL` no la lee nadie: borrarla de `.env.example` o usarla.
- **H-2** El 401 de la ruta usa `Response.json({ code })` en vez de
  `toProblemResponse`, que ya usa el 429 de la misma ruta. La spec exige
  `application/problem+json` con `code` y `correlationId` en superficies propias.
  Corregirlo toca `src/app/api/webhooks/**` → exige ciclo SDD, no va de paso.
- **H-3** No existe `src/instrumentation.ts`: sin `onRequestError` no hay manejador
  global de errores, que la constitución exige siempre.
- **H-4** El recibo de `sdd:verify` no corre `next build`: valida `tsc`, lint, arch,
  unit y las suites, pero un build roto pasa verde. `main` acumuló 57 errores de
  build sin que ningún gate los viera. Cerrarlo es una señal nueva en el recibo
  (`.cursor/sdd.receipt.json`), no una regla de prosa.

## 8. Bitácora

| Fecha | Acción | Resultado |
|---|---|---|
| 2026-12-12 | Contrato del receptor verificado en código | firma, env y ruta confirmadas |
| 2026-12-12 | URL canónica medida | apex sin redirección; `www` alias |
| 2026-12-12 | Secretos rotados (local y Dokploy, distintos) | escritos solo con `scripts/env-set.mjs` |
| 2026-12-12 | Env de Dokploy: 4 variables de Vemper agregadas | 2 → 6, ninguna perdida |
| 2026-12-12 | Servicios del proyecto PlayNexStore | sin `postgres` (vacío); el único de la org es `ElayBetBD`, ajeno |
| 2026-12-12 | `npm run build` en `main` | **exit 1**, 57 errores `cacheComponents` (B-5) |
| 2026-12-12 | Registro del webhook | **NO ejecutado** (B-5, B-1, B-2) |
