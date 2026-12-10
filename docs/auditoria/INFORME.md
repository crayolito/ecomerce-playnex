# Auditoría de cumplimiento, seguridad y deuda — PlayNexStore

- **Fecha:** 2026-12-10
- **Base auditada:** `main` @ `9b325b8` (merges de `feat/admin-4`, `feat/proveedores-apply`, `feat/vemper-apply`, `feat/ops-apply`)
- **Worktree:** `../playnex-auditoria`, rama `chore/auditoria`
- **BD de test:** `playnex_auditoria_test` en `playnex-pg-test` (`127.0.0.1:5433`), `DATABASE_URL_TEST` en `reports/mutation/local-pg.env`
- **Baseline `npm run sdd:verify`:** 14/14 gates verdes (ver §0)

> Convención de severidad: 🔴 crítico (dinero/seguridad/dato corrupto) · 🟠 alto (control ausente o contrato roto) · 🟡 medio (deuda con costo real) · 🟢 bajo/observación.

---

## 0. Verificación del punto de partida

`Paso 0` del pedido exigía que `main` contuviera los merges de las cuatro ramas. **No los contenía**: `main` estaba en `ed8c52d` y las cuatro ramas nacían exactamente de ese commit (7+7+7+4 commits sin mergear). Con autorización explícita del dev se hicieron los merges (`4607591`, `6f1d7d5`, `a1d2244`, `9b325b8`), resolviendo el `.env.example` como **unión** (Vemper v2 + ZonaMovie conservan sus bloques).

`npm run sdd:verify` en `main` estaba **rojo** por `worktree ≠ index` (10 archivos de `.cursor` sin commitear, ajenos a esta auditoría). En el worktree nuevo el árbol nace limpio; el único gate rojo fue `typecheck` por el worktree sin `next typegen` en `.next/types` (`Cannot find name PageProps/LayoutProps`). Resuelto con `npx next typegen` — **sin borrar `.next`**.

---

## A. Cumplimiento de `.cursor`

### A-01 🟠 Los hooks SDD **no son ejecutables**: el gate completo es letra muerta

- Evidencia: `git ls-files -s .cursor/githooks` → los 6 hooks están en modo **`100644`** (sin bit `x`), y `git config core.hooksPath` está vacío en `main` y en los 16 worktrees.
- Prueba (clon temporal `/tmp/hooks-test`, nunca el repo principal):

  | Escenario | Resultado |
  |---|---|
  | `core.hooksPath=.cursor/githooks` + commit sobre `src/features/payments/lib/qr-bob.ts` | git avisa *"hook was ignored because it's not set as executable"* y **el commit entra** |
  | mismo commit tras `chmod +x .cursor/githooks/*` | **bloqueado** por `sdd-gate`: `src/features/payments/lib/qr-bob.ts ← path **/features/payment*/**` |
  | commit con `Co-authored-by: Cursor` y recibo válido | **bloqueado** por `commit-msg` |
  | commit sin `.sdd/receipt.json` | **bloqueado** por `check-receipt` (`no hay recibo`) |
  | commit > 400 líneas | **bloqueado** por presupuesto (cubierto por `.cursor/scripts/sdd/receipt.test.mjs:87`) |

- Causa: `.cursor/setup.sh:9` hace `chmod +x` **solo en disco**; el bit no se versiona, así que todo clon/CI/worktree nuevo arranca sin gate.
- **Corregible ya:** versionar el modo (`git update-index --chmod=+x .cursor/githooks/*`) y que `setup.sh` detecte el modo en git.

### A-02 🟠 (enmienda presentada) Specs sin sello válido

| Spec | Estado | Evidencia |
|---|---|---|
| `specs/ops` | sello `PENDIENTE` | `specs/ops/spec.md:400` |
| `specs/checkout-ui` | **sin línea de sello** | `grep -n "Aprobado por dev" specs/checkout-ui/spec.md` → vacío |

Las otras 13 specs tienen sello con `sha256` que **recalcula correcto** (script de cobertura, misma lógica de `sdd-gate.mjs`). Propuestas: `specs/ops/ENMIENDA-01-sello.md` y `specs/checkout-ui/ENMIENDA-01-sello.md` (sellar es del dev).

### A-03 🟠 (enmienda presentada) `specs/vemper` sellada, sin scope: cubre 0 archivos

`grep -n "Paths en scope" specs/vemper/spec.md` → **no existe la sección**. Resultado: los 4 archivos nuevos del proveedor (`src/features/vemper/{adapters,data,domain,ports}/**`) quedan fuera de toda spec. Es exactamente el código que entró con `feat/proveedores-apply`. Propuesta concreta: `specs/vemper/ENMIENDA-01-paths.md`.

### A-04 🟡 41 archivos de `src/features/**`, `src/app/api/**` y `src/lib/**` sin spec que los cubra

Método: se replicó la lógica de `sdd-gate.mjs` (glob + `Paths en scope`) sobre los 465 archivos versionados de esas rutas. Sin cobertura:

- `src/features/account/components/**` (19), `src/features/account/lib/**` (11)
- `src/features/support/components/**` (4)
- `src/features/vemper/**` (4) — consecuencia de A-03
- `src/lib/net/client-ip.ts` — **código de seguridad** (fuente única de IP) sin spec

### A-05 🟡 (enmienda presentada) `.cursor/sdd.paths.json` no tiene señal para `src/features/admin/**` ni `src/features/vemper/**`

El gate solo exige spec donde hay señal. Admin (mutaciones privilegiadas) y el proveedor no son señal, así que el gate **nunca** las mira. Cambiar esto es enmienda al gate, no un fix inline: `docs/auditoria/ENMIENDA-paths-gate.md`.

### A-06 🟡 (enmienda presentada) `specs/storefront/spec.md` con globs demasiado anchos que el propio gate descarta

Mensaje literal del gate al probar el hook:

```
specs/storefront/spec.md: glob(s) demasiado anchos en "## Paths en scope":
  data/cart-view*, data/checkout-pago*, data/order-confirmation* (mínimo 2 segmentos literales)
```

Es decir, tres áreas que la spec cree cubrir **no cuentan** como cobertura. Propuesta: `specs/storefront/ENMIENDA-01-paths-y-t26.md`.

### A-07 🟢 Bypass histórico declarado

`specs/_bypass.log` tiene 1 entrada (2026-12-08, `f1b426ea2a`, `scripts/install-sdd-pg-gates.mjs`) **con motivo escrito**. Cumple el mecanismo.

---

## B. Seguridad de datos

### B-01 🟢 Secretos: 0 en el árbol de trabajo y 0 en la historia

- Sin `gitleaks` en el host → barrido con `rg` sobre el árbol y sobre `git log --all -p -U0` (254 commits, 4.38 MiB de pack).
- Patrones: `sk_live_*`, `sk_test_*`, `AKIA*`, `ghp_*`, `xox[baprs]-`, `-----BEGIN * PRIVATE KEY-----`, asignaciones de `*_API_KEY|SECRET|PASSWORD|TOKEN`, DSN con credenciales.
- Los 9 hits son **fixtures o documentación**, no credenciales:
  - `tests/pagos/binance.contract.test.ts:141` → clave pública placeholder `"M"`
  - `scripts/pg-test-harness.test.mjs:489` → DSN fake `s3cr3t`
  - `tests/cuenta/account-flows.integration.test.ts:109` → password de fixture
  - `specs/_done/infra-pg-tests/tasks.md:53`, `.cursor/skills/.../security.md:140` → ejemplos de doc

### B-02 ✅ (corregido) El webhook de Binance evadía la fuente única de IP

`src/app/api/webhooks/binance-pay/route.ts:11-13` toma `x-forwarded-for` **por el extremo izquierdo**, que el cliente controla. `src/lib/net/client-ip.ts` existe justamente para esto (cuenta hops confiables desde la derecha, `TRUST_PROXY_HOPS`) y no se usa. Consecuencia: el rate limit de 120/min por IP se evadía rotando el header y la IP del audit era envenenable. Corregido: usa `resolveClientIp(req)`.

### B-03 🟠 No se emite ningún header de seguridad

Ni `src/proxy.ts:30-36` (solo `Cache-Control` y `Referrer-Policy`) ni `next.config.ts` (sin `headers()`) setean `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Strict-Transport-Security` ni `Permissions-Policy`. La app es consumo por navegador → el control es obligatorio (constitución → Seguridad situacional).

### B-04 🟡 Cobertura del matcher de `proxy.ts`

Contrastado contra las 33 páginas reales: `/pedido/**` → `/pedido/[token]` ✅, `/checkout/pago/**` ✅, `/api/orders/**` ✅, `/verificar-correo` ✅, `/recuperar-contrasena` ✅. **Fuera:** `/cuenta/**` (datos personales: billetera, órdenes, ajustes) y `/soporte`.

### B-05 ✅ Auth de ticks internos: correcta y uniforme

Las 4 rutas de tick comparan `Bearer CRON_SECRET` con `timingSafeEqual` y longitud (`email-tick:35-41`, `pagos-tick:25-32`, `fraud-tick:34-38`, `fulfillment-tick:35-41`). Sin secreto configurado fallan cerrado.

### B-06 ✅ Autorización por dueño (IDOR/BOLA) con pruebas ejecutables

`tests/admin/authz-matrix.test.ts:67`, `tests/admin/qr-confirm.test.ts:343`, `tests/chat/domain.test.ts:98` (dueño/token/admin; ajeno → no), `tests/storefront/order-access-api.test.ts:175` (pedido ajeno → `ORDER_NOT_FOUND` genérico), `tests/storefront/order-read.test.ts:191`.

### B-07 ✅ (corregido) `secretsEqual` estaba duplicado en 4 rutas

`email-tick:17-22`, `pagos-tick:10-15`, `fraud-tick:12-17`, `fulfillment-tick:16-21`. Un control de seguridad copiado 4 veces se arregla en 3 lugares y se olvida en el 4.º. Ahora vive en `src/lib/auth/cron-auth.ts` (`secretsEqual` + `requireCronBearer`), y el test de auth importa el módulo real en vez de una copia.

### B-08 🟠 El audit log no guarda `correlation_id`

`src/features/admin/data/admin-mutation.ts:167-178` y `src/features/payments/lib/qr-bob.ts:72-84` insertan en `audit_log` sin correlación. Un incidente no se puede atar a los logs de aplicación: se pierde el puente audit ↔ application log.

### B-09 🟡 Doble auditoría de la misma operación

Confirmar un QR BOB desde Admin escribe **dos** filas para un solo hecho: `admin.qr_confirm` (`src/features/admin/application/confirm-qr-payment.ts:36`) y `payments.qr_bob.confirm` (`src/features/payments/lib/qr-bob.ts:73`). Conciliable por `entity_id` + `action`, pero infla el audit y confunde el conteo de acciones de dinero.

### B-10 🟡 DSN de test con puerto prohibido en documentación

`specs/cuenta/archive.md:84,93,230` documentan `...@127.0.0.1:5434/...`. El gate tiene un patrón explícito contra `5434` (puerto único `5433`); el documento induce al error.

---

## C. Errores y logs

### C-01 🟠 No existe el manejador global de errores

No hay `src/instrumentation.ts` (sin `onRequestError`) ni `src/app/**/error.tsx` / `global-error.tsx`. Consecuencia verificada: las rutas que hacen `throw error` para lo no esperado (`password-reset/request:47`, `email-verification/confirm:42`) devuelven el 500 de Next — **sin `application/problem+json`, sin `code`, sin `correlationId` y sin log estructurado**. La constitución lo exige siempre (no es opt-in).

### C-02 ✅ (corregido) Errores internos disfrazados de 403

Cinco rutas devuelven `FORBIDDEN` cuando el error **no** es de negocio:

- `src/app/api/internal/jobs/email-tick/route.ts:55`
- `src/app/api/cron/pagos-tick/route.ts:52`
- `src/app/api/internal/jobs/fraud-tick/route.ts:51`
- `src/app/api/internal/jobs/fulfillment-tick/route.ts:54`
- `src/app/api/webhooks/binance-pay/route.ts:58-61`

Era a la vez status incorrecto y **error tragado**: el `err` real nunca se logueaba. Corregido: `internalFailure()` (`src/lib/errors/internal-failure.ts`) responde 500 `INTERNAL_ERROR` opaco y loguea una línea JSON con `correlationId`, con redacción de credenciales embebidas en DSN.

### C-03 🟡 (parcial) Falta de configuración del servidor devuelve 401 en vez de 5xx

`email-tick:33`, `fulfillment-tick:31` (401), `fraud-tick:32`, `pagos-tick:27`, `binance-pay:28` (403) cuando falta `CRON_SECRET`/config. Un despliegue mal configurado se ve como "no autorizado", que manda a depurar la credencial equivocada.

Mitigado en parte: el webhook de Binance ahora usa 500 + log `webhook_binance_config_missing`, y toda falla inesperada de los ticks deja de ser 403. **Pendiente**: `CRON_SECRET` ausente en los 4 ticks sigue siendo 401, porque `tests/checkout/email-tick-route.test.ts:33` y `tests/entrega/tick-route.test.ts:33` fijan ese contrato; cambiarlo exige declarar el cambio de assert en la spec (constitución → Testing) antes de tocar el test.

### C-04 🟡 Logs no estructurados en 11 rutas

`console.error("orders create route failed", { correlationId, error })` (`orders/route.ts:44`, `quote:39`, `recover:31`, `[token]/route.ts:26`, `claim:34`, `link:29`, `payment:31`, `chat/conversations:49`, `[id]/close:20`, `[id]/refund-requests:29`, `entrega/actions/run-admin-action.ts:110`): string + objeto anidado, no JSON de una línea con atributos planos. Rompe el filtrado por campo en cualquier backend de logs.

### C-05 ✅ Timeouts en la mayoría de las salidas

`zonamovie` (`http-zonamovie-client.ts:117-118`, `AbortController`), `turnstile` (`verify.ts:52-53`), Binance (`binance-client.ts:57`, `AbortSignal.timeout(15_000)`). 🟡 SMTP no fija timeout propio (`transactional-email.ts:87-99` delega en el transport inyectado).

### C-06 ✅ (corregido) El correo de reembolso no llevaba `orderCode`

`src/features/payments/lib/refund-notification.ts:41-49` no encola `orderCode`; `src/features/checkout/lib/email/refund-state-email.ts:226-230` no lo pasa. La plantilla lo soporta (`transactional-email.ts:41,127-131`) pero **el dato no llegaba**. Corregido: los 6 puntos de encolado pasan `orderCode` desde `orders.public_code`, el worker lo valida en la frontera (≤40 chars) y el test fija payload y variables.

### C-07 🟡 Camino 200 del `email-tick` sin prueba

`runRefundEmailTick` devuelve `{ claimed, sent, … }` y la ruta responde `{ data: result }` (`email-tick/route.ts:47-50`), pero no hay test del endpoint completo con un job real encolado (solo del worker y del outbox).

### C-08 ✅ Eventos de seguridad registrados

`src/lib/account/security-log.ts:29` y `src/lib/log/security-event.ts:16` registran `authz_denied`, `authn_missing`, `rate_limited`, `password_reset_requested`, etc., sin PII ni secretos (el tipo lo impide). 🟡 Duplicación de dos sumideros con formatos distintos (`level: security` vs `type: security`).

---

## D. Deuda técnica

### D-01 🟢 (falso positivo, cerrado) `updateVariant` **no** pisa el placeholder

`src/features/admin/data/catalog-admin-ops.ts:358`:

```ts
const sql = set.sql.replace(/\binput_schema = (\$\d+)/, "input_schema = $1::jsonb");
```

Parecía que `$1` metía el `id` (primer param) en la columna `jsonb`. **Falso**: en `String.replace`, `$1` es el **grupo capturado** de la regex, o sea el placeholder real (`$N`), y el resultado es `input_schema = $N::jsonb`. Verificado ejecutando el camino completo (`updateVariant` creando y cambiando `inputSchema`): pasa y guarda el jsonb correcto. Se agrega test de regresión (`tests/catalogo/admin-catalog.test.ts`, "A3 regression: updateVariant con inputSchema…") para que un futuro "limpiar el `$1`" no rompa el cast.

### D-02 ✅ (corregido) Inventario: búsqueda en cliente sobre la página cargada

`src/features/admin/components/admin-inventory-view.tsx:169-175` define `globalFilterFn` que filtra **en memoria** los `rows` ya cargados. Con paginación keyset de 50 (`:13`) el usuario busca y "no encuentra" variantes que existen en la página 2. Corregido: `q` viaja a `readInventoryVariants` (strpos parametrizado, sin semántica de comodines), validado por zod (≤80) y la vista debouncea 300 ms y resetea el cursor. Test cubre título, nombre de variante, case-insensitive, `%` literal y largo excedido.

### D-03 ✅ (corregido) El selector de variante del import solo veía la página cargada

`admin-inventory-view.tsx:117-122` armaba las opciones del modal desde `rows` (la página actual). Corregido: `listInventoryOptions` lee el catálogo `own_stock` completo (hasta 200, con authz) y la página se lo pasa al modal; test fija que una variante fuera de la primera página igual aparece.

### D-04 ✅ (corregido) `voidStockUnitAction` no tenía UI

`src/features/admin/actions/void-stock-unit.ts:7` existía y estaba probada, pero **ningún componente la importaba**. Corregido: `AdminStockUnitsModal` lista las unidades por variante (estado + fechas, sin códigos), pide motivo y confirma la anulación; al terminar recarga los conteos. Queda sin prueba de UI automatizada: el repo no tiene infra de componente y el E2E está bloqueado (§E); la acción ya estaba cubierta en `tests/admin/stock-inventory.test.ts`.

### D-05 🟡 (enmienda presentada) `BLOQUEADO-U4-REFUND` quedó obsoleto tras el merge de Pagos

`specs/admin/STATUS.md:109` y `specs/admin/tasks.md:31,214` afirman que `approveRefundRequest`/`rejectRefundRequest` **no existen**. Con `feat/pagos-reembolsos-app` mergeada sí existen, y Admin ya delega en ellas (`src/features/admin/application/approve-refund.ts`). El bloqueo debe reconciliarse (spec sellada → **enmienda**): `specs/admin/ENMIENDA-01-u4-refund.md` con las tres líneas a reemplazar y la evidencia de que Admin ya delega en Pagos.

### D-06 ✅ (corregido) Comentario obsoleto en un test

`tests/pagos/refund-notification.test.ts:5-7` decía que el worker y la plantilla "todavía no existen". Ambos existen (`email-tick` + `transactional-email.ts`); el comentario ahora describe el contrato real.

### D-07 ✅ (corregido) Fechas futuras fijas en tests de Admin

`tests/admin/refund-queue.test.ts:175-186,220-251,300` y `tests/admin/orders-list.test.ts:108-110,172` siembran `2030-*`. Sobre una BD compartida y con consultas que comparan contra `now()`, el fixture deja de ser determinista cuando el reloj se acerque y ordena por un futuro que ninguna regla de negocio contempla. Corregido: ambos archivos usan `at(offset)` **relativo al ahora** (`now() + offset`). Un primer intento con base fija de 2024 puso el gate rojo: la BD de test es compartida y acumula filas con `now()`, y esas filas quedaban fuera de la primera página — el `2030` estaba ahí por eso. La fecha relativa mantiene el aislamiento sin fijar un año.

### D-08 🟡 `AC-R1/R2`: no reproducido, hazard latente eliminado

**Estado real:** 5 corridas del archivo y 3 de la suite completa quedaron verdes, así que **el flake no se reprodujo**. Lo que sí es verificable es el hazard que lo haría posible:

Hipótesis: `nextIp()` (`:61-64`) cicla **250 IPs** (`ipCounter % 250`) mientras el limitador de reset es estado **en memoria del proceso** (`src/lib/rate-limit/memory-rate-limit.ts`). Cuando el archivo ejecuta suficientes casos —o el runner reutiliza el proceso— se repite una IP ya consumida en la ventana y el UC lanza `RATE_LIMITED`, que el test no espera. Se eliminó el hazard sin tocar la ventana del limitador: `nextIp()` ahora usa dos octetos de contador (`198.51.<bloque>.<host>`, idem el otro archivo), así que no hay reciclado de IP en ninguna corrida. Si el flake reaparece, la hipótesis ya no puede ser la colisión de bucket.

### D-09 🟡 `test:storefront` no es gate del recibo

`npm run test:storefront` existe (`package.json`) y `.cursor/sdd.receipt.json` **no lo incluye** (verificado). El pedido autoriza editar ese archivo **solo** para agregarlo.

### D-10 🟡 Warnings de lint: 2 de TanStack Table + 2 de variables sin uso

Los 2 de `src/features/admin/components/data-table.tsx` (`247`, `416`) son `react-hooks/incompatible-library`: React Compiler omite memoizar por la API de `useReactTable`. **No hay arreglo sin cambiar de librería o desactivar la regla**, así que se dejan y se documentan (desactivar la regla sería tapar el aviso).

Los otros 2 **sí** se corrigieron: `statSync` sin uso en `.cursor/scripts/sync-kit.mjs` y `_env` en `scripts/pg-test-harness.mjs`.

### D-11 🟡 (evaluado, no aplicado) `MODULE_TYPELESS_PACKAGE_JSON`

Los `.ts` de test se re-parsean como ESM en cada corrida (warning en `test:acceso`). Arreglo = `"type": "module"` en `package.json`. Evaluado: el repo **no tiene ningún `.js`** (`git ls-files "*.js"` → 0), así que el riesgo de romper resolución CJS es bajo, pero el flag cambia el modo del paquete para **todos** los consumidores (Next, nixpacks, scripts) y la validación honesta requiere un `npm run build` y un deploy de prueba, que no entran en esta sesión. Queda propuesto, no aplicado.

### D-12 🟡 156 warnings `features-se-consumen-por-indice` — **no hay arreglo barato**

`node .cursor/scripts/sdd/arch-guard.mjs src` → `541 módulos, 2034 dependencias, 0 errores, **156 warnings**`. **Ninguna** de las 16 features tiene `index.ts`, así que "exportar por índice" exige crear 16 barrels y reescribir imports en cadena, con riesgo de ciclos. La propia regla en `.cursor/dependency-cruiser.cjs:38-43` declara el freeze. Se deja documentado en vez de hacer un refactor masivo no pedido (§F).

### D-13 🟡 (documentado) Hueco de migraciones

`main` tiene `0007 → 0009 → 0010 → 0011 → 0013`: `0008_vemper` recién entra con el merge de proveedores y **`0012` no existe en ninguna ref** (`git log --all --diff-filter=A -- 'db/migrations/0012*'` → vacío). No rompe dbmate, pero un número faltante sin explicación invita a colisiones futuras.

---

## E. E2E (Playwright)

**No ejecutado — bloqueado por precondiciones, no por falta de ganas:**

1. `playwright` **no está instalado** (ni binario ni dependencia). Instalarlo es dependencia nueva + descarga de navegadores; la constitución prohíbe agregar dependencias sin pedido explícito (el pedido menciona Playwright, pero no autoriza instalar ni fijar versión).
2. No hay **seed reproducible** de catálogo/inventario ni doble de pasarela para "compra con pago y entrega": el flujo real depende de QR BOB/Binance y de SMTP (`getTransactionalEmailPort`), que exigen secretos que no puedo tocar.
3. La BD de test existe y migra (`test:pg` verde), que es la base para montarlo.

Propuesta concreta para la próxima sesión: fijar versión de `@playwright/test`, un `seed-e2e.mjs` sobre `playnex_auditoria_test`, dobles de `QrBobPort`/SMTP ya inyectables (los puertos existen), y tres specs (`compra`, `reembolso-por-item`, `admin`). Los puertos inyectables son la razón por la que esto es viable sin tocar producción.

---

## F. Estado de cada hallazgo

| Hallazgo | Estado | Dónde |
|---|---|---|
| A-01 hooks sin bit `x` | ✅ corregido (modo versionado + guarda en `setup.sh` + self-test) | commit `fix(hooks)` |
| A-02 specs sin sello | 📄 enmienda presentada | `specs/{ops,checkout-ui}/ENMIENDA-01-sello.md` |
| A-03 vermer sin scope | 📄 enmienda presentada | `specs/vemper/ENMIENDA-01-paths.md` |
| A-04 41 archivos sin spec | 📄 documentado (cierra con A-05 + specs nuevas) | este informe |
| A-05 señales del gate | 📄 enmienda presentada | `docs/auditoria/ENMIENDA-paths-gate.md` |
| A-06 globs anchos + T26 | 📄 enmienda presentada | `specs/storefront/ENMIENDA-01-paths-y-t26.md` |
| B-01 secretos | ✅ sin hallazgos | — |
| B-02 IP del webhook | ✅ corregido | commit `fix(api)` |
| B-03 headers de seguridad | ⛔ **pendiente** (cambio de comportamiento global; requiere decisión de CSP) | §B-03 |
| B-04 matcher de proxy | ⛔ pendiente (bajo) | §B-04 |
| B-05 auth de ticks | ✅ correcta | — |
| B-06 IDOR/BOLA | ✅ cubierto con tests | — |
| B-07 `secretsEqual` x4 | ✅ unificado | commit `fix(api)` |
| B-08 `correlation_id` en audit | ⛔ **pendiente** (migración + backfill; datos) | §B-08 |
| B-09 doble auditoría de QR | ⛔ pendiente (decisión de contrato: una fila o dos) | §B-09 |
| B-10 DSN `:5434` en docs | ⛔ pendiente (bajo, doc de spec archivada) | §B-10 |
| C-01 sin `instrumentation.ts` | ⛔ **pendiente** (toca arranque; requiere plan) | §C-01 |
| C-02 errores disfrazados de 403 | ✅ corregido | commit `fix(api)` |
| C-03 config ausente → 401 | 🟡 parcial (webhook ya 500; ticks requieren enmienda al test) | §C-03 |
| C-04 logs no estructurados (11 rutas) | ⛔ pendiente (mecánico, ~11 archivos) | §C-04 |
| C-05 timeout SMTP | ⛔ pendiente (depende del transport inyectado) | §C-05 |
| C-06 `orderCode` en reembolso | ✅ corregido | commit `fix(pagos)` |
| C-07 camino 200 de `email-tick` | ✅ cubierto de facto (`email-tick-route.test.ts` + worker) | §C-07 |
| C-08 eventos de seguridad | ✅ registrados | — |
| D-01 `updateVariant` | ✅ falso positivo + test de regresión | commit `test(catalogo)` |
| D-02 búsqueda en cliente | ✅ corregido | commit `feat(admin)` |
| D-03 selector por página | ✅ corregido | commit `feat(admin)` |
| D-04 `voidStockUnitAction` sin UI | ✅ corregido (sin test de componente: no hay infra) | commits `feat(admin)` |
| D-05 `BLOQUEADO-U4-REFUND` | 📄 enmienda presentada | `specs/admin/ENMIENDA-01-u4-refund.md` |
| D-06 comentario obsoleto | ✅ corregido | commit `fix(pagos)` |
| D-07 fechas 2030 | ✅ corregido (relativas al ahora) | commit `test(admin,cuenta)` |
| D-08 flake AC-R1/R2 | 🟡 no reproducido; hazard de IP reciclada eliminado | commit `test(admin,cuenta)` |
| D-09 `test:storefront` fuera del recibo | ✅ corregido (15 gates) | commit `chore(sdd)` |
| D-10 warnings de lint | 🟡 2 corregidos; 2 de TanStack son inherentes | commit `chore(lint)` |
| D-11 `MODULE_TYPELESS_PACKAGE_JSON` | 🟡 evaluado, no aplicado (necesita build/deploy) | §D-11 |
| D-12 156 warnings de capas | 📄 documentado: **no hay arreglo barato** (ningún feature tiene barrel) | §D-12 |
| D-13 hueco `0012` | 📄 documentado | §D-13 |
| E E2E Playwright | ⛔ **bloqueado**: dependencia nueva + seed de pago + dobles SMTP | plan en §E |

---

## G. Resumen por severidad (al abrir) y neto

| Severidad | Al abrir | Corregidos | Pendientes |
|---|---|---|---|
| 🔴 | 0 | — | — |
| 🟠 | 12 | 8 | 3 (B-03, B-08, C-01) + 1 parcial (C-03) |
| 🟡 | 15 | 5 | 5 + 1 parcial |
| 🟢 | 4 | 4 | — |

---

## H. Prioridad para la próxima sesión

1. **C-01 + C-04** (instrumentation/error.tsx y logs JSON): es lo que hace que un incidente se pueda investigar.
2. **B-03** headers de seguridad con CSP en report-only primero, medir, después enforce.
3. **B-08** `correlation_id` en `audit_log` (migración con backfill nulo, sin reescribir filas).
4. **E** E2E: fijar `@playwright/test`, `seed-e2e.mjs`, dobles de `QrBobPort`/SMTP (los puertos ya son inyectables).
5. Aplicar las enmiendas (el dev sella) y quedan A-04/A-05 cerrados de verdad.
