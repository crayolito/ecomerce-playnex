# Tasks — Admin (superficie restante)

> Feature: `admin` · Fecha: 2026-12-03 · **Aprobación DEV: APROBADA** (sello 2026-12-09) · Apply requiere su propia sesión (`sdd-gate approve specs/admin` ya ejecutado).
> Ejecutar en **sesión nueva**, por unidades, respetando los bloqueos de §Matriz de dependencias.
> **Enmienda 3 (2026-12-08):** U10 nueva (confirmación manual de QR, `Q-ADM-QR-MANUAL` → Admin ORD). `Q-ADM-START-PAYMENT` → Storefront: Admin **no** agrega unidad para eso.

---

## Reglas de ejecución

- Una unidad = un PR chico y revisable. No se mezclan unidades en un commit.
- Antes de escribir código: leer `constitution-codigo.mdc` (prueba de lectura) y citar el token/estado actual de la UI que se toca (regla `frontend-layers`).
- Tests obligatorios por unidad (§Testing). Rojo o sin correr = no hecho.
- Ninguna unidad toca `schema.sql` canónico ni migraciones `0001`–`0008`/`0010`.
- Nada destructivo: prohibido `DELETE` de negocio; `void`/`suspended`/allowlist.

---

## U0 — Preflight de verificación (solo lectura)

> Bloquea U2/U4/U5/U6 según tabla. No se asume ningún `NV-ADM-*`.

- [ ] 0.1 Verificar existencia y API de `src/lib/crypto/data-keyring.ts` (`getActiveKey`, `getKeyByVersion`, `encodeKeyringBlob`/`decodeKeyringBlob`). Si no existe: registrar `BLOQUEADO-U2` en `STATUS.md` y **no** crear un cargador paralelo.
- [ ] 0.2 Verificar `crypto.hkdfSync` en el runtime de Dokploy (Node ≥ 18) o dejar la ruta HKDF manual testeada (vector RFC 5869). Registrar la decisión.
- [ ] 0.3 **Estado verificado (2026-12-08):** `0004_checkout.sql` ya tiene `ck_orders_currency CHECK (currency IN ('BOB','USD'))` (`:7-10`) e `ix_orders_guest_email` (`:51-53`); `0003`–`0006` aplicadas, `0007`/`0008` **aún no existen**. Re-verificar en apply antes de cablear filtros.
- [ ] 0.4 **Estado verificado (2026-12-08):** `fraud_settings` **existe** (`0006_antifraude.sql:10`); `provider_balance_last_usd` (`0008`) e `ix_order_items_awaiting_manual` (`0007`) **no existen** ⇒ esos bloques del dashboard salen `unavailable` (AC-DASH-3/5), nunca inventados.
- [ ] 0.5 Verificar la firma real de `revokeAllSessions` (`{client, clock}`) y el tag de precio de Catálogo (`catalog:price*`).
- [ ] 0.6 Verificar el export de `flattenForView` de Entrega (`src/features/entrega/domain/content-envelope.ts`, reconoce `units[].fields`) — **RECONCILIAR-2 RESUELTO**, ya no hay decisión de forma plana alternativa.
- [ ] 0.7 Agregar `**/features/admin/**` a `.cursor/sdd.paths.json` (solo en apply; el gate ya dispara por `db/migrations/**`).
- [ ] 0.8 Registrar en `STATUS.md` el resultado de `EXPLAIN` que decide si se crea `0009` (§U1).
- [x] 0.9 **Reembolsos — CERRADO (2026-12-10, fundido de `ENMIENDA-01-u4-refund.md`, auditoría D-05):** Pagos **sí expone** `approveRefundRequest` (`src/features/payments/lib/approve-refund.ts`) y `rejectRefundRequest` (`src/features/payments/lib/reject-refund.ts`) tras la merge de `feat/pagos-reembolsos` a `main`; Admin ya delega (`src/features/admin/application/approve-refund.ts` / `reject-refund.ts` + `infra/refund-decision-adapter.ts`), con cobertura en `tests/admin/refund-queue.test.ts` y `tests/pagos/refund-approval.test.ts`. `BLOQUEADO-U4-REFUND` **levantado**: U4 pasa a implementable, no simulado (`NV-ADM-8` → RESUELTO).
- [ ] 0.10 **Acceso (enmienda 2, AC-PROC-2):** verificar si el APPLY de Acceso ya entregó `getSession()` con cookie real y `revokeAllSessions`. Si no: registrar `BLOQUEADO-U7` y **no** cablear contra `adminMocks.session` ni contra un guard de cliente.
- [ ] 0.11 **Enmienda 2:** verificar si `0007_entrega_chat.sql` ya está aplicada con `store_settings.support_email`/`support_whatsapp` y `refunds.guest_whatsapp`. Si no: CFG/ORD muestran “no disponible” (`NV-ADM-9`), **no** se inventan columnas ni valores.

**Criterio de cierre:** cada `NV-ADM-*` con respuesta y evidencia (comando/ruta), o bloqueo escrito.

---

## U1 — Migración `0009` (condicional)

- [ ] 1.1 Ejecutar `EXPLAIN (ANALYZE, BUFFERS)` de: listado de clientes (orden `created_at DESC, id`), listado de pedidos por email, conteo de `stock_units` por variante.
- [ ] 1.2 Si el plan es aceptable → **no** crear migración; documentar **liberación de `0009`** en `STATUS.md`.
- [ ] 1.3 Si hace falta → `db/migrations/0009_admin_indexes.sql` **aditiva** con solo los índices demostrados (`CREATE INDEX …`), `down` = `DROP INDEX IF EXISTS`. Sin columnas nuevas de clave.
- [ ] 1.4 Verificar apply/rollback en `playnex_test` (o documentar gated).

**AC:** §9 de `spec.md`. **Bloqueo:** U0.8.

---

## U2 — Contratos puros de stock (dominio + infra de crypto)

- [ ] 2.1 `domain/stock-payload.ts`: `UnitPayloadV1`, `validateUnitPayload` (20 campos, label 40, value 2000, blob 4096), tipos de error.
- [ ] 2.2 `domain/stock-canonical.ts`: `canonicalizeUnit` determinista (trim + NFC + orden por `label`,`value`).
- [ ] 2.3 `domain/stock-import.ts`: `parseImportText` (1 columna, `,`/`;`/tab, cabecera, comillas RFC 4180), `maxRows=1000`, rechazos `{row,reason,detail}` **sin contenido**.
- [ ] 2.4 `domain/stock-state.ts`: `canVoid(status)` (solo `available`), motivo requerido 1..500.
- [ ] 2.5 `infra/crypto.ts` (server-only): compone keyring de Entrega + HKDF/HMAC; **prohibido** reimplementar AES o el parser del keyring. **IKM = `getKeyByVersion(1)`** (versión fija), nunca `getActiveKey()`.
- [ ] 2.6 Tests unitarios de 2.1–2.4 (bordes: 20/21 campos, 40/41 label, 2000/2001 value, 4096/4097 blob, 1000/1001 filas, comillas, columnas inconsistentes).
- [ ] 2.7 Tests de 2.5: round-trip cifrar→descifrar, `k_hash ≠ k_enc`, mismo canonical ⇒ mismo hash, cambio de valor ⇒ hash distinto, **y test de rotación: con la activa en v1 y luego v2, `contentHashFor(mismoCanonical)` da los mismos bytes y el reimport sigue siendo `DUPLICATE`**.
- [ ] 2.8 **Mutation** (Stryker) sobre `stock-payload`, `stock-canonical`, `stock-import`, `stock-state`.

**AC:** AC-INV-1..4, AC-INV-6. **Bloqueo:** U0.1, U0.2.

---

## U3 — Inventario: importación + listado + anulación

- [x] 3.1 `data/stock-batches.ts` / `data/stock-units.ts`: inserts/selects parametrizados; conteos por variante; nunca exponer `payload_enc`/`content_hash`.
- [x] 3.2 `application/import-stock.ts`: parse→validar→cifrar/hashear (fuera de TX)→`withTransaction` (lote + unidades `ON CONFLICT DO NOTHING` en chunks ≤ 200 + contadores); lote > 1000 → `STOCK_IMPORT_TOO_LARGE`.
- [x] 3.3 `application/list-inventory.ts`: variantes `own_stock` + conteos + `low_stock_threshold` de BD + paginación server-side.
- [x] 3.4 `application/void-stock-unit.ts`: `UPDATE ... WHERE status='available'` + audit; guards 404/409/422.
- [x] 3.5 `actions/import-stock.ts` y `actions/void-stock-unit.ts` (`'use server'`): `requireAdmin` + Zod + rate limit + audit.
- [x] 3.6 Pantalla `/admin/inventario` real: `DataTable` + `AdminImportModal` extendido (resultado real con rechazos por fila), estados loading/vacío/error/éxito, `aria-live`.
- [x] 3.7 Tests nivel 3: 1 columna, CSV con cabecera, comillas, filas inválidas, duplicados intra/inter lote, concurrencia (2 imports → 1 unidad), TX atómica, variante no `own_stock` → 422.
- [x] 3.8 Tests de anulación: `available`→`void`; `reserved`/`delivered` → 409; motivo vacío → 422; inexistente → 404; audit sin contenido.
- [x] 3.9 Tests de stock bajo: umbral desde `store_settings` (no constante); cambiar setting cambia `isLowStock`.
- [x] 3.10 **IDOR/BFLA:** sin sesión → 401; `customer`/`reseller` → 403; input manipulado/extra → `VALIDATION_FAILED`/ignorado; variante inexistente → 404.
- [x] 3.11 **Mutation** sobre `application/import-stock.ts` — 97.56% (break 90); 2 mutantes equivalentes documentados en `STATUS.md`.

**AC:** AC-INV-5..15, AC-SEC-1..5. **Bloqueo:** U2, U0.1, U0.6.

---

## U4 — Pedidos admin

- [ ] 4.1 `data/orders.ts`: listado dinámico parametrizado (status, needs_attention, currency, email) + paginación `(created_at DESC, id)`; detalle con items/payments/refunds `id`/`conversations.id`; **sin** `content_enc`/`payload_enc`.
- [ ] 4.2 `application/list-orders.ts` / `get-order.ts`: DTO allowlist (`OrderRowDTO`/`OrderDetailDTO`); `failure_reason` visible (interno) pero nunca al cliente.
- [ ] 4.3 `application/clear-order-attention.ts`: `UPDATE ... WHERE needs_attention=true` + `reason` + audit; idempotente; 404 si no existe.
- [ ] 4.4 `actions/clear-order-attention.ts`: guard admin + Zod + RL + audit sin email.
- [ ] 4.5 Pantallas `/admin/pedidos` y `/admin/pedidos/[id]` reales: **quitar** “marcar pagado”, “cambiar estado” y “eliminar” (`admin-orders-view.tsx:140,146,258-260`); filtros server-side; drawer/detalle; enlaces a conversación y reembolso (referencias).
- [ ] 4.6 Tests: filtros combinados; paginación; detalle sin contenido; despeje idempotente; intento de cambiar estado → `ORDER_STATUS_READONLY`; seller/anonimizado no aplica aquí.
- [ ] 4.7 **IDOR/BFLA:** 401 sin sesión, 403 no-admin, pedido inexistente 404, campos extra ignorados.
- [ ] 4.8 `data/refund-requests.ts`: cola FIFO **por ítem** de `refunds.status='requested'` (design §6.3b, enmienda 2026-12-09), parametrizada, con `clientEmail` (contacto, enmascarado si `anonymized_at`), `itemTitle`, `itemStatus`, `itemDelivered` y `clientLabel`; `amountBob` = prorrateo de la línea (nunca global); **sin** contenido entregado ni totales por pedido.
- [ ] 4.9 `ports/refund-decision-port.ts` + adapter que llama Pagos `approveRefundRequest`/`rejectRefundRequest`/`adminMarkRefundDone` con el **destino elegido** (`wallet` | `original_method`). Admin **no** calcula montos, no toca `wallets` ni `wallet_ledger`, **no** llama al puerto de correo ni escribe `jobs` (notifica Pagos por outbox, AC-ORD-17b).
- [ ] 4.10 `application/approve-refund.ts` / `reject-refund.ts`: guardas de estado (`requested`), destino/tipo (`wallet` ↔ registrado; `original_method` ↔ invitado), motivo de rechazo 1..300, `audit_log` (`refund.approve`/`refund.reject`) sin email ni contenido; mapear 404/409 y los códigos por ítem de Pagos (`REFUND_ITEM_NOT_IN_ORDER` no aplica acá: la solicitud ya trae su ítem).
- [ ] 4.11 `actions/refund-decision.ts`: `requireAdmin` + Zod (allowlist: `refundId`, `externalRef?`, `reason`) + rate limit + audit.
- [ ] 4.12 Pantalla `/admin/pedidos/reembolsos`: `DataTable` FIFO de `requested` (sección "Solicitudes") + sección "Devoluciones a coordinar" (`approved`), filtros por `destination` y búsqueda, badge "ítem ya entregado"; botones **"Acreditar a saldo"** (solo registrado), **"Coordinar devolución"** (todos, `external_ref` opcional), **"Marcar devuelto"** (solo `approved`) y **"Rechazar"** (motivo obligatorio), cada uno con `AlertModal`; estados loading/vacío/error; `no-store`.
- [ ] 4.13 Tests nivel 3: aprobar registrado ⇒ `done` + 1 asiento `refund_credit`; aprobar invitado ⇒ `done` + `external_ref` y **cero** ledger/`wallets` intacta; rechazar ⇒ `rejected` + audit con motivo; 2 aprobaciones concurrentes ⇒ 1 asiento y 409; `refundId` inexistente 404; destino incompatible 409; ítem `delivered` se decide igual; cola no muestra `done|rejected`; **enmienda por ítem:** cola con 2 solicitudes activas de ítems distintos del mismo pedido (2 filas), `amountBob` por línea; **AC-ORD-17b:** cero llamadas al puerto de correo desde `features/admin` y motivo interno solo en `audit_log`.
- [ ] 4.14 **IDOR/BFLA + audit:** sin sesión 401, no-admin 403, input extra ignorado, audit sin PII/contenido.
- [ ] 4.15 **Mutation** sobre las guardas de `approve-refund`/`reject-refund` (estado/destino/tipo). El caso de uso de dinero es de Pagos: no se muta desde Admin.
- [ ] 4.16 **WhatsApp del invitado (AC-ORD-16):** el DTO de la cola incluye `guestWhatsapp` (solo si `0007` aplicada; `NULL` si no) y se muestra **solo** en `/admin/pedidos/reembolsos` y en el detalle de la solicitud. Test: `OrderDetailDTO`/`OrderRowDTO` **no** lo incluyen; `audit_log` del approve/reject sin el valor.
- [ ] 4.17 **AC-ORD-13/14 (retiro funcional):** test de que no existe action/endpoint de eliminar pedidos ni de marcar pagado: POST con `action=delete|mark-paid` ⇒ 404/`VALIDATION_FAILED` y la BD no cambia. Complementa U9 (retiro del DOM).

**AC:** AC-ORD-1..12, AC-SEC-6. **Bloqueo:** U0.3 (filtros moneda/email), U0.4 (nada crítico), U0.9 (Pagos `approveRefundRequest`/`rejectRefundRequest`).

---

## U5 — Clientes / revendedores

- [ ] 5.1 `domain/user-roles.ts`: guardas puras (self, admin, deleted, anonymized, estado).
- [ ] 5.2 `data/users.ts`: listado paginado + filtros rol/estado + email (exacto/prefix); gasto **por moneda** (`paid|fulfilling|completed`).
- [ ] 5.3 `application/list-users.ts`: DTO con `maskedEmail` cuando `anonymized_at`; sin `password_hash`/sesiones.
- [ ] 5.4 `application/suspend-user.ts` / `reactivate-user.ts`: TX (`UPDATE` guardado + `revokeAllSessions` al suspender + audit); self/admin → 403.
- [ ] 5.5 `application/grant-reseller.ts`: `UPDATE` con `reseller_authorized_by/at` (constraints), sin revocar.
- [ ] 5.6 `application/revoke-reseller.ts`: `UPDATE` a `customer` + `revokeAllSessions` + audit; **post-commit** `PriceCachePort.invalidateRolePrices()`.
- [ ] 5.7 `ports/price-cache-port.ts` + implementación con `revalidateTag("catalog:price")` (feature-detect; no-op correcto si no hay caché).
- [ ] 5.8 `actions/user-status.ts` / `user-role.ts`: guard admin + Zod + RL + audit (sin email/nombre).
- [ ] 5.9 Pantalla `/admin/clientes` real: badges de rol/estado, acciones con confirmación, masking, sin borrado.
- [ ] 5.10 Tests nivel 3: suspender (sesión revocada + `getSession` null), reactivar, autorizar (constraints `ck_reseller_*`), revocar (rol + sesiones + invalidación), self/admin/deleted/anonymized → 403, concurrencia suspender+login.
- [ ] 5.11 **Mutation** sobre `user-roles` y `revoke-reseller`.
- [ ] 5.12 **IDOR/BFLA:** 401/403, id inexistente 404, no actuar sobre el admin ni uno mismo, campos extra ignorados.

**AC:** AC-CLI-1..8. **Bloqueo:** U0.5, U0.7 (tag de precio).

---

## U6 — Dashboard + Configuración

- [ ] 6.1 `data/metrics.ts`: pedidos por estado; ventas **por moneda**; manual vencidos (setting Entrega); stock bajo; saldo proveedor y cola fraude con feature-detect.
- [ ] 6.2 `application/get-dashboard-metrics.ts`: DTO con `unavailable`/`fxMissing`; `no-store`.
- [ ] 6.3 Pantalla `/admin` real: `StatCard` por bloque, moneda explícita, banner FX faltante, enlaces a pantallas dueñas; sin `asOfDate` mock.
- [ ] 6.4 `application/get-config-overview.ts`: tabla de propiedad (setting → pantalla dueña), valores actuales, `fxMissing`.
- [ ] 6.5 `application/update-low-stock-threshold.ts` + `actions/update-settings.ts`: validación entera ≥ 0, `updated_by`/`updated_at`, RL, audit.
- [ ] 6.6 Pantalla `/admin/configuracion` real: `low_stock_threshold` **y** `support_email`/`support_whatsapp` editables (AC-CFG-6); resto solo lectura con enlace a Catálogo A4/A-FX, Entrega, Checkout, Vemper. **AC-CFG-7 (enmienda 2026-12-09, completada 2026-12-10):** bloque **Antifraude** que edita `fraud_settings` **columna por columna** (25 editables: `enabled`, ambos umbrales, `delay_minutes`, `score_delay_at`, `score_hold_at`, 9 `points_*`, `new_account_max_hours`, `burst_window_minutes`, `burst_count`, `fingerprint_enabled`, `max_accounts_per_fingerprint`, `multi_account_enabled`, `max_accounts_per_ip_24h`, `multi_account_window_hours`, `block_ip_enabled`, `block_disposable_email_enabled`) vía `ports/fraud-settings-port.ts` (implementado por Antifraude); label/ayuda de cada control = su `CHECK` real; aviso `enabled=false` (patrón `FX_RATE_MISSING`); **ningún** knob editable por env.
- [ ] 6.6b **Test de contrato CFG (AC-CFG-7):** leer `information_schema.columns` de `fraud_settings` y fallar si una columna editable no tiene control; cada control rechaza fuera de rango con `SETTINGS_INVALID` 422; `enabled=true` con umbrales nulos/invertidos ⇒ 422; `grep -R "process.env.*FRAUD" src/features/antifraud` vacío.
- [ ] 6.7 Tests: pedido USD no suma BOB; estados sin dinero excluidos; FX ausente ⇒ banner; cambio de umbral ⇒ audit; valor inválido ⇒ 422.
- [ ] 6.8 **Mutation** sobre `get-dashboard-metrics.ts`.
- [ ] 6.9 **Contacto de soporte (AC-CFG-6):** `actions/update-settings.ts` acepta allowlist `{ lowStockThreshold?, supportEmail?: string|null, supportWhatsapp?: string|null }`; email validado en servidor, WhatsApp E.164 (`^\+[1-9][0-9]{7,14}$`), `NULL` permitido. `audit_log` acotado (sin el valor previo si es `NULL`).
- [ ] 6.10 Tests de 6.9: WhatsApp inválido ⇒ `SETTINGS_INVALID` 422; email inválido ⇒ 422; `NULL` limpia el canal; sin sesión 401; `customer` 403; el valor persiste y `/pedido`/`/soporte` lo leen (contrato de Entrega-Chat).

**AC:** AC-DASH-1..8, AC-CFG-1..4. **Bloqueo:** U0.4 (bloques condicionales).

---

## U7 — Wiring de authz real y retiro de mocks

- [ ] 7.1 `infra/require-admin.ts` (`getSession` + rol) reutilizable por actions y RSC.
- [ ] 7.2 `src/app/(admin)/admin/layout.tsx` **server**: `getSession`; `null` → `/login`; `role!=='admin'` → `/` (UX). Retirar `adminMocks.session`/`AdminSessionProvider` de las 5 rutas huérfanas.
- [ ] 7.3 `AdminGuard` de cliente se conserva solo como UX (no frontera) o se retira del shell; documentar.
- [ ] 7.4 Eliminar `permissions[]` de `AdminUser`, `data/admin.ts` y de las pantallas cableadas.
- [ ] 7.5 Retirar `ADMIN_STOCK_LOW_THRESHOLD`/`ADMIN_MANUAL_WAIT_HOURS_THRESHOLD` de las pantallas cableadas.
- [ ] 7.6 Mantener mocks de las rutas vecinas (productos, entregas, proveedores, soporte) hasta que sus fases las cableen.
- [ ] 7.7 Test de frontera: RSC/action sin sesión no renderiza datos; `role!=='admin'` no accede (401/403 o redirect UX).
- [ ] 7.8 **Matriz action → 401/403 (AC-SEC-9):** enumerar **todas** las actions exportadas; test que importa el módulo de actions y **falla** si alguna no tiene entrada en la matriz. Test de bypass del `AdminGuard`: POST al Route Handler sin pasar por la UI ⇒ 401/403 (el guard de cliente no se usa como frontera).

**AC:** AC-SEC-1, AC-PROC-1.

---

## U8 — Suite transversal de seguridad y verificación

- [ ] 8.1 Suite **IDOR/BFLA por acción** (matriz): 401 sin sesión, 403 no-admin, 404 entidad inexistente, 409 guards de estado, 422 validación.
- [ ] 8.2 Rate limit por acción (bajo/sobre umbral, `Retry-After`).
- [ ] 8.3 `audit_log` de cada mutación sin email/nombre/contenido/hash (test de allowlist).
- [ ] 8.4 Contract test del envelope v1 ↔ render de Entrega (AC-INV-15).
- [ ] 8.5 `npm run sdd:verify` / lint / typecheck / arch (`.dependency-cruiser.cjs`) verdes.
- [ ] 8.6 Correr toda la suite (unidad + integración no gated) y adjuntar evidencia en `STATUS.md`.
- [ ] 8.7 Actualizar `STATUS.md`: unidades cerradas, `0009` creada o liberada, deudas y pendientes.
- [ ] 8.8 **Cobertura de authz por action (AC-SEC-9):** la suite IDOR/BFLA enumera todas las actions y falla si falta una; incluye el intento de bypass del `AdminGuard` de cliente.

---

## U9 — Retiro de acciones inexistentes del mock (enmienda 2)

> Del front **mock**, no se implementa nada: estas acciones **no existen** por diseño (D17). Se eliminan del DOM y de `data/admin.ts`.

- [ ] 9.1 `admin-orders-view.tsx`: retirar “Eliminar seleccionados” (`:140`) y “Marcar pagado” (`:146-153`, toast `:153`), incluido el diálogo “Eliminar pedidos” (`:258-260`).
- [ ] 9.2 `admin-customers-view.tsx`: retirar “Eliminar seleccionados” (`:99`) y el diálogo “Eliminar clientes” (`:122-124`).
- [ ] 9.3 `admin-entregas-view.tsx`: retirar “Credenciales enviadas” (`:74`), “Marcar como entregado y notificar al cliente” (`:210`) y el bloque “Credenciales” (`:230`). La entrega es de Entrega (`0007`).
- [ ] 9.4 Sin acciones huérfanas: `grep -R "Eliminar pedidos\|Eliminar clientes\|Marcar pagado\|Credenciales enviadas" src/features/admin` vacío; ningún handler/estado queda sin uso (sin `TODO`).
- [ ] 9.5 Tests de DOM: las tres pantallas no ofrecen esas acciones; los botones de fila solo exponen lo permitido (suspender/reactivar, despejar `needs_attention`, enlaces de solo lectura).
- [ ] 9.6 **No** tocar los mocks de productos/proveedores/soporte más allá de lo listado (los cablean otras fases); si aparece “Eliminar productos” (`admin-products-view.tsx:257,402`), se registra como defecto ajeno, **no** se retira en esta unidad.

**AC:** AC-ORD-13, AC-ORD-14, AC-ORD-15, AC-SEC-9. **Depende de:** U7 (layout real). **No** depende de BD.

---

## U10 — Confirmación manual de QR BOB (enmienda 3, `Q-ADM-QR-MANUAL`)

> Superficie resuelta: **Admin ORD** decide; la mutación de dinero sigue en **Pagos** (`adminConfirmQrBobPayment`, `qr-bob.ts:39-87`). `features/pagos` **no** se toca.
> **Bloqueo:** U7 / APPLY de Acceso (`requireAdmin` con `getSession` real). Sin eso ⇒ `BLOQUEADO-U10`.

- [ ] 10.1 `data/pending-qr.ts`: listado FIFO parametrizado (`method_code='qr_bob'` AND `status IN ('created','pending')`, `created_at ASC, id`), paginado; **sin** `qr_payload`/`raw_confirmation`; conteo de badge con el mismo `WHERE`.
- [ ] 10.2 `application/list-pending-qr-payments.ts`: `PendingQrPaymentDTO` (allowlist design §8) + `isExpired` derivado de `expires_at`; `no-store`.
- [ ] 10.3 `ports/qr-confirm-port.ts` + adapter que importa `adminConfirmQrBobPayment` de Pagos y **recibe el `PoolClient`** de la TX de Admin.
- [ ] 10.4 `application/confirm-qr-payment.ts`: abre TX, valida que el pago sea `qr_bob` (la lib igual lo hace), delega en el puerto, escribe `audit_log admin.qr_confirm` (`actorUserId`, `ip`, `correlationId`, `orderId`; sin email ni monto), `COMMIT`; mapea 404/403/409 reales.
- [ ] 10.5 `actions/confirm-qr-payment.ts` (`'use server'`): `requireAdmin` + Zod **allowlist `{ paymentId: uuid }`** + rate limit `admin:qr-confirm:*` 60/h. **Prohibido** aceptar `amount`, `status` o cualquier campo extra (⇒ `VALIDATION_FAILED`, AC-SEC-5).
- [ ] 10.6 UI `/admin/pedidos` — pestaña **"Pagos por confirmar"**: `DataTable` con pedido, `amount_expected` + moneda, `created_at`, `expires_at` (badge "vencido"), acción **Confirmar pago** con `AlertModal` irreversible, `aria-live` del resultado, estados loading/vacío/error. Reusar `DataTable`/`AlertModal`/`toast`/`ADMIN_*` (citar tokens antes de tocar).
- [ ] 10.7 Tests nivel 3 (PG real): `pending`→`confirmed` + `orders.paid` + 1 job `order.paid` + audit `payments.qr_bob.confirm`; doble confirmación ⇒ `alreadyConfirmed:true`, 1 job; **monto:** body con `amount` ⇒ 422 y se usa `amount_expected` de la DB; `paymentId` inexistente 404; método ≠ `qr_bob` 403; `expired` 409; **concurrencia** 2 confirmaciones ⇒ 1 job.
- [ ] 10.8 **IDOR/BFLA + audit:** sin sesión 401; `customer`/`reseller` 403; la pestaña no lista `wallet`/`binance_pay`; `audit_log` sin email/monto/`qr_payload`; el DTO no expone `qr_payload`.
- [ ] 10.9 Registrar en la matriz action→401/403 (tasks 7.8) la nueva action.

**AC:** AC-ORD-17, AC-ORD-14 (excepción delegada), AC-SEC-4, AC-SEC-5, AC-SEC-6, AC-SEC-9. **Depende de:** U7 (APPLY de Acceso). **No** modifica Pagos ni agrega migración.

---

## Matriz de dependencias

| Unidad | Depende de | Bloqueos potenciales |
|---|---|---|
| U0 | — | — |
| U1 | U0.8 | Evidencia `EXPLAIN` |
| U2 | U0.1, U0.2 | Keyring y HKDF |
| U3 | U2, U0.6 | Keyring real (`NV-ADM-1`); render Entrega: **contrato cerrado** (`RECONCILIAR-2` resuelto) |
| U4 | U3 (helpers), U0.3, ~~U0.9~~ (cerrado) | `orders.currency`/`ix_guest_email`: **verificados en `0004`** (re-verificar en apply); `approveRefundRequest`/`rejectRefundRequest` **existen en Pagos** (`BLOQUEADO-U4-REFUND` levantado, enmienda fundida 2026-12-10) |
| U5 | U2, U0.5, U0.7 | Tag de precio de Catálogo (`NV-ADM-3`) |
| U6 | U4/U5 (DTO), U0.4, U0.11 | `0006` **existe**; `0007`/`0008` no ⇒ bloques `unavailable` (`support_*`/`guest_whatsapp` incluidos) |
| U7 | U3–U6, **APPLY de Acceso** (U0.10) | Sin `getSession` real ⇒ `BLOQUEADO-U7` (AC-PROC-2); no se cablea contra mocks |
| U8 | todas | — |
| U9 | U7 | — (solo DOM/mock) |
| U10 | U7, **APPLY de Acceso** (`requireAdmin`) | Sin `getSession` real ⇒ `BLOQUEADO-U10`; no se cablea contra mocks |

---

## Mapa tarea → AC

| Unidad | AC cubiertos |
|---|---|
| U1 | §9 (migración) |
| U2 | AC-INV-1..4, AC-INV-6 |
| U3 | AC-INV-5..15, AC-SEC-1..5 |
| U4 | AC-ORD-1..12, AC-ORD-16, AC-ORD-17b, AC-SEC-6 |
| U5 | AC-CLI-1..8 |
| U6 | AC-DASH-1..8, AC-CFG-1..7 |
| U7 | AC-SEC-1, AC-SEC-9, AC-PROC-1, AC-PROC-2 |
| U8 | AC-SEC-2..9, AC-INV-15 |
| U9 | AC-ORD-13..15, AC-SEC-9 |
| U10 | AC-ORD-17, AC-ORD-14 (excepción delegada), AC-SEC-4..6, AC-SEC-9 |

---

## Checkpoint

**Aprobación DEV: APROBADA** (sellado 2026-12-09). Este `tasks.md` no autoriza ejecución por sí solo: el apply corre en sesión propia.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
