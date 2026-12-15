# Spec — Admin (superficie restante)

> Feature: `admin` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03
> Fuente: `specs/admin/explore.md` (evidencia del repo) + decisiones cerradas del DEV.
> **Única escritura de esta fase:** artefactos en `specs/admin/`. Sin código, sin `package.json`, sin `schema.sql`, sin `.cursor/`, sin Dokploy, sin `sdd-gate approve`, sin `sdd-apply`.
> **Aprobación DEV: SELLADA 2026-12-10** (`sha256:fcca67bbef95`) — **INVALIDADA por la enmienda Proveedores v2 del 2026-12-10**; queda **PENDIENTE de re-sellado por el DEV** (el agente no sella).
>
> **Enmienda Proveedores v2 (2026-12-10):** esta spec **cede** la superficie `/admin/proveedores` a `specs/vemper` (que hoy corre con la pantalla mock y debe reemplazarla por datos reales), `AC-DASH-5` pasa a leer **por proveedor** desde `provider_accounts` y `AC-CFG-1` saca `provider_low_balance_usd` de la tabla de propiedad (ahora vive por proveedor). Sin código, sin migraciones: solo se corrige lo que quedó desactualizado.
>
> **Enmienda 4 (2026-12-12, sesión de enmiendas; origen `specs/admin-proveedores`):** (a) **AC-CFG-1** cambia el dueño de `price_rounding_step`, `min_margin_pct`, `default_commission_pct`, `reservation_ttl_minutes` y `reseller_discount_pct` a `specs/admin-proveedores` (tarjeta “Precios y reservas” de `/admin/configuracion`; AC-PRECIOS-2 de esa spec); (b) la superficie de proveedores suma la **ruta hija** `/admin/proveedores/[provider]` y `/admin/proveedores` pasa a **índice** que linkea a ella (AC-PAN); (c) se corrigen las líneas `Lectura:` de `spec.md`/`explore.md`/`design.md`/`tasks.md`/`STATUS.md` (sin backticks ni negritas) y se agrega `herramientas-detalle.mdc` donde faltaba. El sello `sha256:7135a73914e6` queda **invalidado**; el re-sello es solo del DEV.
>
> **Enmienda de cierre 2026-12-10 (reembolso por ítem):** el **destino lo elige el admin al aprobar** (`wallet` ⇒ `requested→done` en la misma TX con ledger; `original_method` ⇒ `requested→approved` y luego "Marcar devuelto" `approved→done`); se persiste `refunds.destination` final al aprobar. La notificación pasa a **outbox** (`jobs` en la misma TX, consumida por Pagos). En CFG, **cada columna editable de `fraud_settings`** tiene su control (AC-CFG-7) — nada de umbrales solo-BD ni solo-env. Ajuste manual de saldo (`admin_adjustment`): **no se agrega** (§12).
>
> **Enmienda 3 (2026-12-08):** se resuelven las dos superficies sin dueño de §11.1. **`Q-ADM-START-PAYMENT` → Storefront** (Admin no participa: el disparo vive en `POST /api/orders` / `POST /api/orders/[token]/payment`). **`Q-ADM-QR-MANUAL` → Admin ORD**: Action wrapper (`requireAdmin` + rate limit + auditoría + idempotencia) sobre `adminConfirmQrBobPayment` (Pagos, sin cambios) + pantalla "Pagos por confirmar" en `/admin/pedidos` (AC-ORD-17, §5.2). Depende del **APPLY de Acceso** (`getSession` real) igual que el resto de ORD. Es la dependencia que cierra la venta QR de punta a punta en Storefront (`GL-SF-1`).
>
> **Enmienda 2 (2026-12-08):** prohibidas por diseño **eliminar pedidos**, **eliminar clientes**, **“marcar pagados”** (el pago lo confirma **solo** Pagos) y **“enviar credenciales”** libre; se retiran del mock (AC-ORD-13..15, D17). Contacto del admin (`store_settings.support_email`/`support_whatsapp`) editable en **CFG** y WhatsApp opcional del invitado visible **solo** en ORD (dependencia de Entrega `0007`). Toda action valida rol **en servidor** (AC-SEC-9). Superficies sin dueño registradas en §11.1.

---

## Paths en scope

- `src/features/admin/**` (components existentes + nueva capa `data/`, `actions/`, `domain/`, `application/`, `ports/`)
- `src/app/(admin)/admin/**` (las 5 rutas huérfanas + layout/authz)
- `src/lib/errors/codes.ts` (solo **agregar** codes; no renombrar existentes)
- `src/features/product-detail/lib/format-variant-price.ts` y formateadores afines (**solo lectura/consumo**)
- `tests/admin/**`
- `specs/admin/**`

**Fuera de scope (se referencia, no se toca):** `features/catalogo|productos` (Catálogo `0003`), `features/entrega|chat` (`0007`), `features/pagos` (`0005` — Admin **invoca** su caso de uso de reembolso, no lo implementa), `features/antifraude` (`0006`), `features/vemper` (`0008`), `features/cuenta` (`0010`), `schema.sql` canónico, migraciones `0001`–`0011` y `0013` (las presentes en `main`).

---

## 2. Problema

El panel admin existe **solo como maqueta**: las rutas renderizan datos de `data/admin.ts`, el `layout.tsx` inyecta `adminMocks.session` y `AdminGuard` es un guard de cliente (`router.replace("/login")`). No hay `src/app/api/`, no hay capa de datos admin, y varias acciones del mock son **inaceptables en producción** (borrar pedidos/clientes, "marcar pagado", cambiar estado de pedido).

**Enmienda 2 — acciones que NO existen y se retiran del mock** (evidencia verificada en el repo):

| Acción del mock | Evidencia | Por qué no existe |
|---|---|---|
| **Eliminar pedidos** | `src/features/admin/components/admin-orders-view.tsx:140,258-260` | El pedido es historial financiero; estados (`cancelled`/`expired`) lo reemplazan; nada se borra (D12) |
| **Eliminar clientes** | `src/features/admin/components/admin-customers-view.tsx:99,122-124` | Soft delete/anonimización son de `cuenta`/privacidad (DIF-2); el admin solo suspende/reactiva |
| **“Marcar pagado”** | `admin-orders-view.tsx:146-153` | El pago lo confirma **solo Pagos** (webhook/consulta al proveedor o confirmación manual de QR, `specs/pagos/spec.md:79`); admin no muta `orders.status` (D9, AC-ORD-4) |
| **“Enviar credenciales” libre** | `src/features/admin/components/admin-entregas-view.tsx:74,210,230` | La entrega es de Entrega (`0007`): cifra, enruta y audita; admin no redacta ni envía credenciales por su cuenta |

Además, sin **inventario de stock propio** la tienda no puede cumplir su primer hito: `own_stock` no tendría unidades `available`, y Entrega no tendría qué descifrar. Entrega `0007` dejó `Q-STOCK-PAYLOAD-SHAPE` **NO VERIFICADO** y hace *passthrough*; esa forma y su límite deben cerrarse aquí.

Falta también la operación diaria: listar/depurar pedidos con `needs_attention`, **resolver las solicitudes de reembolso** que registra el soporte (`refunds.status='requested'`, hoy sin superficie), gestionar clientes y revendedores, ver un dashboard con métricas reales (sin mezclar monedas) y una configuración consolidada que no duplique a Catálogo/Antifraude.

- `data/admin*.ts` (retirar mocks de las 5 superficies huérfanas; **no** se editan acá)

---

## 3. Decisiones cerradas (no reabrir sin enmienda)

| # | Decisión |
|---|---|
| **D1** | **Un solo administrador.** Sin `permissions[]` ni roles admin granulares. Toda mutación exige `role === 'admin'` verificado **en servidor**, rate limit y `audit_log`. |
| **D2** | **Payload de unidad v1** = `{ "v": 1, "fields": [ { "label": string, "value": string } ] }`. Es el mismo formato `{label,value}` que ya usa la entrega manual, así Entrega lo muestra sin trabajo extra. |
| **D3** | **Importación:** una línea (o fila CSV) = una unidad. Una sola columna → un campo con label `"Código"`. CSV con cabecera → las labels salen de la cabecera (sirve para código+PIN, correo+clave). |
| **D4** | **Límites del payload:** ≤ 20 campos por unidad; `value` ≤ 2000 caracteres; `label` ≤ 40 caracteres; blob JSON total ≤ 4096 bytes (4 KiB). |
| **D5** | **`content_hash`** = HMAC-SHA256 sobre el contenido **normalizado** (trim + NFC + orden fijo de campos) con una **clave derivada aparte** de la de cifrado: `k_hash = HKDF-SHA256(ikm = getKeyByVersion(1), info = "playnex:stock:content-hash:v1")`, tomando la **versión fija 1** del keyring de Entrega. **Nunca** se reutiliza la clave AES-GCM y **nunca** se deriva de la clave activa: si dependiera de `getActiveKey()`, rotar la clave cambiaría todos los hashes y `UNIQUE (variant_id, content_hash)` dejaría de deduplicar (el mismo stock se re-importaría como nuevo). Invariante operativa: la versión 1 **se conserva para siempre** en el keyring aunque rote la activa. |
| **D6** | **Cifrado:** se reusa el **cargador único server-only** de Entrega (Unidad 0, `src/lib/crypto/data-keyring.ts`) y su `encodeKeyringBlob`/`decodeKeyringBlob`. **No** se crea otro cargador. **No** se agregan columnas para versionar la clave: la versión vive en el blob del keyring. |
| **D7** | **Estado de unidad:** se importa `available`; se anula a `void` **con motivo obligatorio**; `reserved`/`delivered` **no** se anulan desde admin. **Nunca se borra** una unidad. |
| **D8** | **Cancelación manual de pedido** (`pending_payment`): **diferida** (DIF-1). Motivo: carrera con Pagos (si el cliente paga o se confirma el QR mientras se cancela, queda dinero cobrado sobre un pedido cancelado). El pedido ya expira solo y Checkout libera el stock. Después del pago, se resuelve por reembolso. |
| **D9** | **El admin no cambia el estado del pedido.** Solo **despeja** `needs_attention` (que Pagos/Entrega/Antifraude elevan) con audit. Estados `paid`/`fulfilling`/`completed` tienen dueño en las fases vecinas. |
| **D10** | **Revocar revendedor** ⇒ `revokeAllSessions(userId)` + invalidar caché de precios por rol (`catalog:price*`). **Suspender** ⇒ `revokeAllSessions`. **Autorizar/ascender** a revendedor **no** revoca sesiones (el rol se relee por request). |
| **D11** | **Anonimización:** el listado **respeta** `users.anonymized_at` (oculta el email y deshabilita acciones). La **acción** de anonimizar queda diferida (DIF-2). |
| **D12** | **Nada se borra.** Soft delete donde el schema lo permite (`users.deleted_at`, `product…deleted_at`); en el resto, estados (`void`, `cancelled`, `rejected`). |
| **D13** | **Admin no ve contenido entregado**: nunca `stock_units.payload_enc`, `deliveries.content_enc` ni créditos entregados. Ve metadatos de unidades (id, estado, fechas) y estados de entrega. |
| **D14** | **Dinero** siempre `numeric` (string en DTO), **nunca** float; **todo** en UTC (`timestamptz`). Ventas **por moneda**, sin sumar BOB con USD. |
| **D15** | **Sin API externa dentro de una transacción.** La importación cifra/hashea **local** (no es API externa); no se llama a Vemper ni a pasarelas desde admin. |
| **D16** | **Decisión de reembolsos = Admin ORD (enmienda 1h; por ítem en enmienda 2026-12-09; destino al aprobar en cierre 2026-12-10).** El admin aprueba o rechaza solicitudes de reembolso **por ítem** desde `/admin/pedidos/reembolsos` (una fila por solicitud; una activa por ítem). Admin es **superficie**; la ejecución (lock, prorrateo, ledger, idempotencia) vive en **Pagos** (`approveRefundRequest`/`rejectRefundRequest`/`adminMarkRefundDone`). **El destino lo elige el admin al aprobar:** "Acreditar a saldo" (`wallet`, solo si `orders.user_id` no es nulo; `requested→done` + ledger `refund_credit` en la misma TX) o "Coordinar devolución" (`original_method`, registrado o invitado; `requested→approved` y luego "Marcar devuelto" `approved→done` con `external_ref` opcional). Invitado: solo `original_method`. El `refunds.destination` de la solicitud es **provisional** y el final se persiste al aprobar. Admin **no** calcula montos: usa `refunds.amount_bob` ya fijado al solicitar (prorrateo de línea de Pagos, `specs/pagos-reembolsos` AC-R-21). Ítem ya `delivered`: la solicitud existe y la decisión es solo del admin. La notificación de estado al usuario es responsabilidad de **Pagos** por **outbox** (`jobs` + puerto `TransactionalEmail`, AC-ORD-17b): Admin no envía correo. **Ajuste manual de saldo (`admin_adjustment`):** **decisión DEV 2026-12-10 — no existe superficie y no se agrega** (§12); el dinero que mueve Admin es solo `refund_credit` de una solicitud aprobada. |
| **D18** | **Confirmación manual de QR BOB = Admin ORD (enmienda 3).** La operación de dinero sigue siendo de **Pagos** (`adminConfirmQrBobPayment`, `qr-bob.ts:39-87`: lock `FOR UPDATE`, exige `method_code='qr_bob'`, delega en `confirmPayment` dentro de la misma TX y escribe `audit_log payments.qr_bob.confirm`). Admin aporta **solo la superficie**: Action `confirmQrBobPaymentAction` con `requireAdmin` + rate limit + audit de la acción y la pestaña "Pagos por confirmar" en `/admin/pedidos`. El monto se usa de `payments.amount_expected` (nunca del cliente). Idempotente por `paymentId`. `features/pagos` **no se modifica**. Depende del APPLY de Acceso. |
| **D17** | **Acciones inexistentes (enmienda 2, no reabrir):** el panel **no** elimina pedidos ni clientes, **no** “marca pagado” (solo Pagos confirma) y **no** envía credenciales libremente (solo Entrega entrega). No se implementan endpoints ni actions; se **retiran del mock**. Sustitutos permitidos: estados (`void`/`cancelled`/`rejected`), suspender/reactivar, el flujo de Entrega y la confirmación de pago **de Pagos** |

---

## 4. Scope (MoSCoW)

### Must

- **INV — Inventario / stock propio**
  - Importación por pegado/CSV por variante `own_stock`, con parseo, validación y rechazo por fila en `stock_import_batches.errors` (`jsonb`).
  - Cifrado (`payload_enc`) con el keyring de Entrega; `content_hash` HMAC con clave derivada; dedupe idempotente por `UNIQUE (variant_id, content_hash)`.
  - Listado por variante con conteos `available/reserved/delivered/void` y umbral de stock bajo desde `store_settings.low_stock_threshold`; **sin** contenido en claro.
  - Anulación de unidad `available` con motivo (nunca borrar).
- **ORD — Pedidos admin**
  - Listado paginado con filtros (estado, `needs_attention`, moneda, email) y detalle **sin** contenido entregado.
  - Acción **despejar `needs_attention`** con audit; no re-eleva.
  - Enlaces (no ejecución) a la solicitud de soporte del pedido (Entrega `0007`) y a los reembolsos del pedido (Pagos `0005`).
  - **Solicitudes de reembolso por ítem:** cola de solicitudes **por ítem** (`refunds.status='requested'`, una fila por `order_item_id`; pedido, cliente, ítem, monto prorrateado de la línea, destino provisional, antigüedad), sección "Devoluciones a coordinar" (`approved`) y decisión **"Acreditar a saldo" / "Coordinar devolución" / "Marcar devuelto" / "Rechazar"** por solicitud. El destino lo elige el admin al aprobar (el de la solicitud es provisional). Una activa por ítem (`uq_refunds_one_active_per_item` de Pagos `0011`); un pedido puede tener varias activas de ítems distintos. Invitado: solo `original_method` (coordinación fuera del sistema). **Sin cálculo de dinero en la pantalla.**
- **CLI — Clientes / revendedores**
  - Listado paginado con filtros (rol, estado) y gasto **por moneda** (sin mezclar).
  - Suspender/reactivar; autorizar/revocar revendedor respetando `ck_reseller_authorized` y `ck_reseller_not_self`; revocación de sesiones y caché según D10.
  - Respeto de `anonymized_at` y `deleted_at` (solo lectura/masking).
- **DASH — Dashboard**
  - Pedidos por estado; ventas **por moneda** (BOB y USD separadas); ítems `awaiting_manual` vencidos; stock bajo; saldo del proveedor; cola antifraude; aviso de tipo de cambio faltante.
- **CFG — Configuración consolidada**
  - Índice de qué setting edita qué pantalla (sin duplicar Catálogo A4/A-FX ni Antifraude); editable aquí **solo** lo que pertenece a admin (`low_stock_threshold`) más **el contacto público de soporte** (`store_settings.support_email`, `support_whatsapp`, enmienda 2) que se muestra en `/pedido` y `/soporte`; aviso visible si no hay tipo de cambio.
- **ORD (enmienda 3) — Confirmación manual de QR BOB**
  - Pestaña "Pagos por confirmar" (`qr_bob` en `created|pending`) + Action idempotente `confirmQrBobPaymentAction` que delega en Pagos; monto solo de la DB; 401/403/404/409 reales; doble confirmación no duplica job ni dinero (AC-ORD-17).
- **SEC — Transversal**
  - Authz `admin` en servidor en **cada** acción; rate limit; `audit_log` sin datos sensibles; IDOR/BFLA testeados; DTO allowlist; `no-store`.
- **WIRE — Authz real del panel**
  - Reemplazar `adminMocks.session`/`AdminGuard` mock por `getSession()` real en servidor (layout/RSC) + guard de servidor; el guard de cliente queda como UX, **nunca** como frontera. **Dependencia dura:** `getSession()`/sesión con cookie real los entrega el **APPLY de Acceso**; hasta que esté, WIRE no se cablea contra un mock (ver AC-PROC-2).
- **ORD (enmienda 2)** — contacto del admin y del invitado:
  - **CFG** edita `support_email` (citext) y `support_whatsapp` (E.164); lectura pública en `/pedido` y `/soporte` (Entrega-Chat).
  - **ORD** muestra `refunds.guest_whatsapp` (opcional, capturado por Entrega-Chat al solicitar) **solo** a admin, en la cola de reembolsos; nunca en listados de pedidos, DTO de cliente, logs ni audit.

### Should

- Historial de lotes de importación por variante (últimos N con sus contadores y errores descargables como texto/JSON en pantalla).
- Conteo de unidades por lote en el listado.
- Búsqueda server-side por `public_code` y `guest_email` en pedidos.

### Could

- Exportar el resultado de una importación (rechazos) a CSV.
- Filtro de rango de fechas en pedidos y clientes.

### Won't (este ciclo)

- Cancelar pedidos `pending_payment` desde admin (D8 / DIF-1).
- Anonimizar usuarios desde admin (D11 / DIF-2).
- Cambiar estado de pedido, **“marcar pagado”**, **eliminar pedidos/clientes** (D9/D12/D17): no hay endpoint ni action; el mock se retira (AC-ORD-13..15).
- **“Enviar credenciales” libre** desde admin (D17): la entrega y la notificación son de Entrega (`0007`); admin solo consulta metadatos (D13).
- Ver/descargar contenido entregado (D13).
- Editar `exchange_rates`, `fraud_settings`, `price_rounding_step`, `chat_*` desde esta pantalla (dueños: Catálogo/Antifraude/Entrega).
- Home dinámico, cuenta del cliente, verificación de correo (otras sesiones).
- Proveedores: se **cede** la superficie `/admin/proveedores` a `specs/vemper` y, desde la **enmienda 2026-12-12**, también su **ruta hija** `/admin/proveedores/[provider]` (que es dueña `specs/admin-proveedores`). Hoy la ruta existe con datos **mock** (`src/features/admin/components/admin-proveedores-view.tsx` + `adminMocks.suppliers`): Proveedores la reemplaza por `provider_accounts`/`provider_sync_runs` reales, convierte el listado en **índice** que linkea cada cuenta a su pantalla y **retira el mock** en su propio PR (`NV-ADM-10`).
- Permisos granulares / multi-admin.
- Adapter real de proveedor o cualquier llamada externa.

---

## 5. Criterios de aceptación

### 5.1 INV — Inventario / stock propio

1. **AC-INV-1 (contrato v1)** Una unidad se cifra desde `{ v: 1, fields: [{ label, value }] }`; `v` es `1`; `fields` tiene 1..20 entradas; cada `label` es string no vacío ≤ 40 tras trim; cada `value` es string no vacío ≤ 2000 tras trim; el JSON serializado ≤ 4096 bytes.
2. **AC-INV-2 (parseo — una columna)** Texto pegado sin delimitador (ni `,` ni `;` ni tab): cada línea no vacía produce una unidad con un único campo `{ label: "Código", value: <línea> }`.
3. **AC-INV-3 (parseo — CSV con cabecera)** Si la primera línea tiene ≥ 2 columnas y es cabecera: las labels salen de la cabecera (trim; no vacías; sin duplicados); cada fila siguiente produce una unidad con un campo por columna en orden. Filas con nº de columnas ≠ cabecera → rechazada. CSV entrecomillado (RFC 4180 básico: comillas dobles, comas y saltos dentro de comillas) es soportado.
4. **AC-INV-4 (rechazo por fila)** Toda fila inválida (payload vacío, > 20 campos, label > 40, value > 2000, blob > 4096, columnas inconsistentes, JSON no serializable) **no** aborta el lote: se rechaza y se registra en `stock_import_batches.errors` (jsonb) con `{ row: <n>, reason: <code>, detail?: <sin contenido> }`. `total_rows/valid_rows/rejected_rows` cuadran (`valid + rejected = total`).
5. **AC-INV-5 (cifrado)** `payload_enc` se produce con el cargador único de Entrega (Unidad 0). **No** existe un segundo lector de `PLAYNEX_DATA_KEYRING`. Sin clave/`:keyring` inválido → error tipado (`CONFIG_MISSING`/`KEYRING_INVALID`) y **cero** unidades insertadas (no se finge importación).
6. **AC-INV-6 (hash)** `content_hash = HMAC-SHA256(k_hash, canonical_v1)` donde `canonical_v1` aplica trim + NFC a `label`/`value`, ordena `fields` por (`label`, `value`) y serializa determinísticamente; `k_hash = HKDF-SHA256(ikm = getKeyByVersion(1), info = "playnex:stock:content-hash:v1")`.
   - **Estabilidad ante rotación (obligatorio):** `k_hash` **no** depende de la clave activa. Test: con `getActiveKey()` rotada a la versión 2, el hash del **mismo** contenido normalizado es **idéntico** al calculado con la versión 1 activa (el `UNIQUE` sigue deduplicando); un test que derive de `getActiveKey()` debe **fallar** por diseño.
   - Test: dos importaciones del mismo contenido normalizado con espacios distintos (trim) generan el **mismo** hash; cambiar un `value` genera otro.
   - Test explícito de separación de propósito: `k_hash ≠ clave de cifrado` **ni** HKDF con otro `info`.
7. **AC-INV-7 (idempotencia)** Reimportar el mismo contenido en la misma variante no inserta duplicados: `INSERT ... ON CONFLICT (variant_id, content_hash) DO NOTHING`. Los duplicados cuentan como `rejected` con `reason: "DUPLICATE"` (no como error de validación). Dos importaciones concurrentes del mismo contenido dejan **exactamente una** unidad (test de concurrencia).
8. **AC-INV-8 (atomicidad del lote)** La creación del lote y la inserción de las unidades válidas ocurren en **una** transacción; si la TX falla, no queda lote huérfano ni unidades parciales. La fila de lote se inserta con sus contadores finales.
9. **AC-INV-9 (límites de lote)** Un lote acepta hasta **1000 filas**; por encima → `STOCK_IMPORT_TOO_LARGE` (no se procesa) y no se inserta nada.
10. **AC-INV-10 (listado)** El listado por variante devuelve `available/reserved/delivered/void` y `isLowStock` (ver AC-INV-11) **sin** `payload_enc`, sin contenido, sin `content_hash` en claro. Paginado en servidor.
11. **AC-INV-11 (stock bajo)** `isLowStock = available_count < store_settings.low_stock_threshold`. El valor sale de BD (default `3`), **no** de una constante de mock. Cambiar el setting cambia `isLowStock` en la siguiente lectura.
12. **AC-INV-12 (anular)** Solo unidades `available` pasan a `void` con `void_reason` no vacío (≤ 500) y `order_item_id` NULL (respeta `ck_stock_status_link`). Anular `reserved`/`delivered`/`void` → `STOCK_UNIT_NOT_VOIDABLE` (409). Unidad inexistente → `STOCK_UNIT_NOT_FOUND` (404). Nunca `DELETE`.
13. **AC-INV-13 (sole un tipo)** Solo variantes `fulfillment_type='own_stock'` aceptan importación/anulación; otra → `STOCK_VARIANT_NOT_OWN_STOCK` (422).
14. **AC-INV-14 (authz/RL/audit)** Importar y anular exigen `role === 'admin'` en servidor, rate limit y `audit_log` (`stock.import`, `stock.unit.void`) con `before/after` **sin** contenido ni `payload_enc`.
15. **AC-INV-15 (render compatible)** El envelope v1 se presenta al cliente como pares `{label, value}` (misma presentación que la entrega manual). Contrato **cerrado** con Entrega (RECONCILIAR-2 **RESUELTO** en `design.md` §13): `flattenForView` reconoce `units[].fields`; Admin importa **solo** `{v:1,fields[]}`. Test de contrato: unidad importada ⇒ filas label/value en el render, **sin** mostrar `v` ni JSON crudo.

### 5.2 ORD — Pedidos admin

15. **AC-ORD-1 (listado)** Paginado en servidor con filtros combinables: `status` (enum del schema), `needs_attention` (bool), `currency` (BOB/USD cuando `0004` exista; hoy BOB), y búsqueda por email (`guest_email` o `users.email`). Orden por `created_at DESC, id`.
16. **AC-ORD-2 (detalle sin contenido)** El detalle incluye pedido (`public_code`, `status`, `currency`, `subtotal`, `discount_total`, `total`, `needs_attention`, fechas), ítems (snapshot, `quantity`, `unit_price`, `line_total`, `fulfillment_status`, `failure_reason` interno) y pagos (método, estado, montos). **Nunca** `deliveries.content_enc`, `stock_units.payload_enc` ni créditos.
17. **AC-ORD-3 (despejar `needs_attention`)** Acción `UPDATE orders SET needs_attention = false WHERE id = $1 AND needs_attention = true`. Si ya es `false` → **idempotente** (no error, no-op con audit opcional). Exige un `reason` no vacío (≤ 300) y escribe `audit_log` (`order.attention.clear`) con `{reason}` (sin email). `order` inexistente → `ORDER_NOT_FOUND` (404).
18. **AC-ORD-4 (no mutar estado)** Ninguna acción admin cambia `orders.status` ni `order_items.fulfillment_status`. Cualquier intento en el wire se rechaza por allowlist (`ORDER_STATUS_READONLY`).
19. **AC-ORD-5 (cancelación diferida)** No existe acción de cancelación manual en este ciclo. La spec documenta el motivo (D8) y la condición de retomada: solo si no hay `payments` en `created|pending`, `UPDATE ... WHERE status='pending_payment'`, liberar stock vía `StockReleasePort` (Checkout) y audit.
20. **AC-ORD-6 (referencias del pedido)** El DTO expone `conversationId` (solicitud de soporte del pedido, Entrega `0007`) y `refundIds`/`hasRefund` (Pagos `0005`) como **referencias**; el detalle **no** responde la solicitud ni ejecuta reembolsos. La decisión de un reembolso vive en la cola dedicada (AC-ORD-7..12), no en el detalle del pedido.
21. **AC-ORD-7 (cola de solicitudes por ítem — enmienda 2026-12-09, cierre 2026-12-10)** `/admin/pedidos/reembolsos` lista **solo** `refunds.status='requested'` (**una fila por solicitud de ítem**: `order_item_id` obligatorio tras la enmienda por ítem de Pagos), paginado en servidor y ordenado FIFO por `created_at ASC, id`. La pantalla tiene una segunda sección "Devoluciones a coordinar" con los `approved` (`destination='original_method'`) pendientes de "Marcar devuelto" (AC-ORD-9b). Filtros: `destination` (`wallet|original_method`) y búsqueda por `public_code`/email. DTO: `refundId`, `orderCode`, `clientLabel` ("Invitado" si `orders.user_id IS NULL`), `clientEmail` (contacto para coordinar el reembolso manual; enmascarado si `users.anonymized_at IS NOT NULL`, misma regla que AC-CLI-2), `amountBob` (string `numeric`, **monto prorrateado de la línea**, nunca global), `destination` (**provisional** hasta la aprobación; la UI no lo presenta como definitivo), `requestedAt`, `itemTitle` + `itemStatus` (del `order_items` asociado), `itemDelivered` (bool), `clientRegistered` (bool). **Nunca** contenido entregado, `payload_enc`, `content_enc` ni tokens. `no-store`.
22. **AC-ORD-8 (aprobar a saldo — botón "Acreditar a saldo", solo registrado)** `approveRefundToWallet(refundId)` exige `orders.user_id IS NOT NULL` (si no ⇒ `REFUND_ACTION_NOT_ALLOWED` 409; el botón no se muestra para invitados). Ejecuta Pagos `approveRefundRequest(refundId, actorUserId, 'wallet')`: lock `SELECT ... FROM refunds WHERE id=$1 AND status='requested' FOR UPDATE` (0 filas ⇒ `REFUND_ALREADY_PROCESSED` 409), `UPDATE refunds SET status='done', destination='wallet', processed_by=$actor, processed_at=now()`, `INSERT wallet_ledger` `refund_credit` con `amount = refunds.amount_bob`, `refund_id`, `idempotency_key='refund:<refundId>'` (el `UNIQUE` parcial `uq_ledger_one_credit_per_refund` impide doble crédito), job de outbox `refund:<refundId>:done` en la misma TX y `audit_log` `refund.approve`. **Ningún monto llega del cliente ni se recalcula en Admin.**
23. **AC-ORD-9 (coordinar devolución — botón "Coordinar devolución", registrado o invitado)** `approveRefundToOriginalMethod(refundId, externalRef?)` ejecuta Pagos `approveRefundRequest(refundId, actorUserId, 'original_method')`: `UPDATE refunds SET status='approved', destination='original_method', processed_by=$actor, processed_at=now(), external_ref=$ref WHERE id=$1 AND status='requested'` (0 filas ⇒ `REFUND_ALREADY_PROCESSED` 409) — **sin** `wallet_ledger` y **sin** tocar `wallets`, con job de outbox `refund:<refundId>:approved` en la misma TX y `audit_log` `refund.approve` sin monto ni datos del cliente. `external_ref` opcional (≤ 120, texto) es la referencia de la devolución manual. La transferencia se coordina **fuera del sistema**; el reembolso queda `approved` hasta "Marcar devuelto". La UI lo advierte antes de confirmar.
23b. **AC-ORD-9b (marcar devuelto — solo sobre `approved`)** `adminMarkRefundDone(refundId, externalRef)` ejecuta Pagos `adminMarkRefundDone` (firma existente: `externalRef` **obligatorio**, `refunds.ts:118-127`): `UPDATE refunds SET status='done', processed_at=now() WHERE id=$1 AND status IN ('requested','approved')` (`done` ⇒ `alreadyDone` idempotente; estado terminal ≠ `done` ⇒ 409 `REFUND_ALREADY_PROCESSED`), job de outbox `refund:<refundId>:done` en la misma TX y `audit_log` `refund.done`. Solo aparece en "Devoluciones a coordinar" (`approved`); **nunca** sobre `requested` (eso es AC-ORD-8/9); la firma existente ya rechaza `wallet` (`FORBIDDEN`).
24. **AC-ORD-10 (rechazar — desde `requested` o `approved`)** `rejectRefund(refundId, reason)` con `reason` obligatorio (trim 1..300) ejecuta Pagos `rejectRefundRequest`: `UPDATE refunds SET status='rejected', processed_by=$actor, processed_at=now() WHERE id=$1 AND status IN ('requested','approved')` (0 filas ⇒ `REFUND_ALREADY_PROCESSED` 409), job de outbox `refund:<refundId>:rejected` en la misma TX y `audit_log` `refund.reject` con `{reason}`. **No** hay columna nueva para el motivo: vive en `audit_log`. `reason` vacío ⇒ `REFUND_REJECT_REASON_REQUIRED` (422). Rechazar un `approved` (aún no devuelto) es válido: revierte la coordinación sin tocar dinero (nunca se acreditó).
25. **AC-ORD-11 (ítem ya `delivered`)** La cola **incluye** las solicitudes sobre ítems `order_items.fulfillment_status='delivered'` y las marca visualmente ("ítem ya entregado"). No se resuelven automáticamente ni revierten la entrega: la decisión es **solo** del admin y sigue AC-ORD-8/9/9b. Un ítem no entregado (`awaiting_manual|failed`) usa exactamente la misma cola.
26. **AC-ORD-12 (authz/RL/audit + concurrencia)** Aprobar y rechazar exigen `role='admin'` en servidor, rate limit (`admin:refund-approve:*`, `admin:refund-reject:*`) y `audit_log` con `actor_user_id`, `entity_type='refund'`, `entity_id`, `ip`; sin email, sin monto del cliente, sin contenido. `refundId` inexistente ⇒ `REFUND_NOT_FOUND` (404, sin filtrar). Dos aprobaciones concurrentes ⇒ **una** fila en `wallet_ledger` y la segunda recibe 409. Tests IDOR/BFLA: sin sesión 401, `customer`/`reseller` 403, input extra ignorado.
26g. **AC-ORD-17b (notificación de la decisión — enmienda 2026-12-09, outbox 2026-12-10).** La **notificación al usuario** la emite **Pagos**: cada transición (`requested|approved|done|rejected`) encola un job en `jobs` **dentro de la misma TX** del cambio (`dedup_key='refund:<id>:<status>'`), consumido por el puerto `TransactionalEmail` (AC-R-10b/AC-C16 de `specs/pagos-reembolsos`): Admin **no** envía correo, no escribe `jobs` ni duplica la plantilla. La pantalla muestra el resultado de la acción (`aprobado`, `coordinado`, `devuelto`, `rechazado`) y el estado del refund en texto simple; **nunca** compone ni muestra el motivo interno de rechazo fuera del `audit_log`. Tests: 0 llamadas al puerto de correo y 0 inserts directos en `jobs` desde `features/admin`; el motivo vive solo en `audit_log`.
26b. **AC-ORD-13 (no se elimina nada)** **No existe** action/endpoint de eliminar pedidos ni clientes; cualquier `DELETE` simulado se rechaza por allowlist (`VALIDATION_FAILED` 422) y, si se intentara sobre el repositorio, la fila sigue existiendo. Sustitutos: estados (`cancelled`/`expired`, `void`, `rejected`) y suspensión/reactivación de usuario. Test: el mock deja de ofrecer “Eliminar seleccionados” en pedidos y clientes; `grep -R "Eliminar pedidos\|Eliminar clientes" src/features/admin` vacío tras el retiro (tasks U-RET).
26c. **AC-ORD-14 (“marcar pagado” no existe)** Ninguna action admin escribe `orders.status` ni `payments.status` por sí misma: el pago lo confirma **solo Pagos** (`confirmPayment`/webhook/consulta o la confirmación manual de QR de `specs/pagos/spec.md:79`). La **única** excepción es AC-ORD-17, que delega la mutación en `adminConfirmQrBobPayment` (Pagos, misma TX y audit de Pagos). Un intento con `status='paid'` en el body se rechaza (`ORDER_STATUS_READONLY` 422) y no escala privilegios. Test: mock sin la acción “Marcar pagado”; POST manipulado ⇒ 422 sin cambio en BD.
26d. **AC-ORD-15 (“enviar credenciales” libre no existe)** Admin **no** redacta ni envía credenciales: solo Entrega entrega (cifra, enruta y audita). No hay action de envío desde admin; el mock de `admin-entregas-view.tsx` (“Credenciales enviadas”, “Marcar como entregado y notificar”) se retira. Test: no existe ruta/action de envío y el DOM admin no ofrece el control.
26f. **AC-ORD-17 (confirmación manual de QR — `Q-ADM-QR-MANUAL` RESUELTA)**  
    - **Superficie:** `/admin/pedidos` gana la pestaña **"Pagos por confirmar"**: lista de `payments` con `method_code='qr_bob'` y `status IN ('created','pending')` (orden por `created_at ASC`), con `public_code` del pedido, `amount_expected` (string), `currency`, `created_at`, `expires_at` y `legible` de vencido. Paginado en servidor. `no-store`.
    - **Action** `confirmQrBobPaymentAction({ paymentId })` (`'use server'`): 1) `requireAdmin()` en servidor (AC-SEC-9); 2) Zod allowlist: **solo** `paymentId` UUID — el monto **jamás** llega del cliente; 3) rate limit `admin:qr-confirm:*` 60/h por actor; 4) abre TX y llama **Pagos** `adminConfirmQrBobPayment(client, { paymentId, adminUserId, ip })` (`qr-bob.ts:39-87`) — **Admin no escribe** `payments`/`orders`; 5) `COMMIT`; 6) devuelve `{ paymentId, orderId, alreadyConfirmed }`.
    - **Códigos reales de la lib (sin inventar):** `paymentId` inexistente → `ORDER_NOT_FOUND` 404; método ≠ `qr_bob` → `FORBIDDEN` 403; pago en estado terminal no confirmado (`expired|failed|mismatch`) → `ORDER_NOT_PAYABLE` 409 (lo emite `confirmPayment` tras el lock); pago ya `confirmed` → **idempotente** `alreadyConfirmed:true` (no error, no doble audit de dinero); pedido fuera de `pending_payment` → `ORDER_NOT_PAYABLE` 409. La mutación usa el `amount_expected` de la DB, nunca un monto cliente.
    - **Auditoría:** la escribe Pagos (`payments.qr_bob.confirm` con `actor_user_id`, `before/after`, `ip`) **en la misma TX**; Admin **no** duplica el evento de dinero. El wrapper solo registra el evento de seguridad de la acción (`admin.qr_confirm` con `actorUserId`, `ip`, `correlationId`, `orderId` — sin email ni monto). Nunca loguea `display_payload`/`qr_payload`.
    - **Concurrencia (TOCTOU):** dos confirmaciones simultáneas ⇒ el `FOR UPDATE` de `adminConfirmQrBobPayment` serializa; la segunda recibe `alreadyConfirmed:true` y **no** duplica el `jobs 'order.paid'` (dedup `order.paid:<orderId>` ya existente).
    - **Tests (nivel 3, PG real):** (a) confirmar `qr_bob pending` ⇒ `payments.status='confirmed'`, `orders.status='paid'`, 1 job `order.paid`, audit `payments.qr_bob.confirm`; (b) doble confirmación ⇒ 2.ª `alreadyConfirmed:true`, 1 job, 1 fila `wallet_ledger`/ninguna; (c) **monto:** body con `amount` extra ⇒ 422 `VALIDATION_FAILED` y el pago se confirma con `amount_expected` de la DB; (d) **IDOR/BFLA:** sin sesión 401, `customer`/`reseller` 403, `paymentId` inexistente 404, pago de otro método 403; (e) pago `expired` ⇒ 409 `ORDER_NOT_PAYABLE`; (f) la pestaña no lista `wallet`/`binance_pay`.
26e. **AC-ORD-16 (WhatsApp del invitado — solo Admin ORD)** Si existe, `refunds.guest_whatsapp` (opcional, E.164, capturado por Entrega-Chat) se muestra **solo** en la cola de reembolsos (Admin ORD) y en el detalle de la solicitud; **nunca** en listados de pedidos, DTO de cliente, `audit_log` ni logs. No es editable desde admin (solo lectura). Se purga a los 30 días del estado terminal (`purge_refund_guest_contact`, Entrega `0007`). Tests: DTO de pedido sin el campo; audit sin el valor.

### 5.3 CLI — Clientes / revendedores

27. **AC-CLI-1 (listado)** Paginado en servidor; filtros por `role` y `status`; muestra `id`, nombre, email (o enmascarado), rol, estado, `created_at`, `last_login_at`. Orden por `created_at DESC, id`.
28. **AC-CLI-2 (masking)** Si `anonymized_at IS NOT NULL`, el email se muestra enmascarado (`a***@dominio`) y las acciones de rol/estado se deshabilitan con `USER_ACTION_NOT_ALLOWED`. Si `deleted_at IS NOT NULL`, el usuario no se lista por defecto (o se lista marcado y sin acciones).
29. **AC-CLI-3 (suspender/reactivar)** `UPDATE users SET status='suspended' WHERE id=$1 AND role <> 'admin' AND id <> $actor AND deleted_at IS NULL AND anonymized_at IS NULL`. Reactivar: `status='active'` con las mismas guardas. No se puede suspender al admin ni a uno mismo → `USER_ACTION_NOT_ALLOWED` (403). Usuario inexistente → `USER_NOT_FOUND` (404).
30. **AC-CLI-4 (suspender revoca)** Suspender ejecuta `revokeAllSessions(userId)` (misma operación o post-commit garantizado). Test: tras suspender, `getSession` con el token previo devuelve `null` **y** la fila de sesión queda `revoked_at` no nulo.
31. **AC-CLI-5 (autorizar revendedor)** `UPDATE users SET role='reseller', reseller_authorized_by=$actor, reseller_authorized_at=now() WHERE id=$1 AND role='customer' AND id <> $actor AND deleted_at IS NULL AND anonymized_at IS NULL AND status='active'`. Cumple `ck_reseller_authorized` y `ck_reseller_not_self`. Estado no esperado → `RESELLER_STATE_INVALID` (409). Autorizarse a sí mismo → `USER_ACTION_NOT_ALLOWED`.
32. **AC-CLI-6 (revocar revendedor)** `UPDATE users SET role='customer', reseller_authorized_by=NULL, reseller_authorized_at=NULL WHERE id=$1 AND role='reseller'`. Después: `revokeAllSessions(userId)` + invalidación del tag de precios por rol (vía puerto, ver design). Test: el siguiente cálculo de precio deja de usar el descuento de revendedor; la sesión previa queda revocada.
33. **AC-CLI-7 (sin secretos)** El DTO nunca incluye `password_hash`, tokens, hashes ni `sessions`. `audit_log` de cambios de rol/estado guarda solo `{role, status, reseller_authorized_at}` (sin email ni nombre).
34. **AC-CLI-8 (gasto por moneda)** El total gastado se calcula **por moneda** (`orders.currency`), sumando solo pedidos en estados con dinero real (`paid|fulfilling|completed`). Nunca se suman BOB con USD ni se incluyen `cancelled`/`expired`/`pending_payment`.

### 5.4 DASH — Dashboard

35. **AC-DASH-1 (pedidos por estado)** Conteo por `status` en una ventana definida (p. ej. últimos 30 días, parámetro en servidor) + total de `needs_attention`.
36. **AC-DASH-2 (ventas por moneda)** Dos cifras **separadas**: ventas BOB y ventas USD (cuando `0004` exista), excluyendo `cancelled`/`expired`/`pending_payment`. Test: un pedido USD no incrementa el total BOB ni al revés. Valores `numeric` (string) sumados en SQL, nunca float.
37. **AC-DASH-3 (manual vencidos)** Conteo de `order_items.fulfillment_status='awaiting_manual'` con `updated_at <= now() - manual_fulfillment_alert_minutes` (setting de Entrega `0007`; fallback no inventado: si la migración `0007` no está aplicada, el bloque se muestra como "no disponible").
38. **AC-DASH-4 (stock bajo)** Conteo de variantes `own_stock` con `available_count < low_stock_threshold`.
39. **AC-DASH-5 (saldo por proveedor)** Una fila por proveedor con `provider_accounts.balance_amount` + `cost_currency` + estado de alerta (`low_balance_alerted_at`) + frescura (`balance_checked_at`). Si `provider_accounts` no existe (migración `0008` no aplicada) → "no disponible", nunca un valor inventado. **No** se usa `store_settings.provider_balance_last_usd` (no se va a crear).
40. **AC-DASH-6 (cola antifraude)** Conteo de decisiones abiertas delay/hold (Antifraude `0006`); si no existe la tabla → "no disponible".
41. **AC-DASH-7 (FX faltante)** Si no hay fila en `exchange_rates`, banner visible "Tipo de cambio no cargado" con enlace a la pantalla dueña (Catálogo A-FX). No se inventa una tasa.
42. **AC-DASH-8 (server-side, sin mezcla)** Todas las métricas se calculan en servidor, `no-store`, sin `'use cache'` y sin precios de revendedor mezclados con precios de cliente (usa `orders.total` congelado, no el resolver de Catálogo).

### 5.5 CFG — Configuración consolidada

43. **AC-CFG-1 (dueño único por setting)** Existe una **tabla de propiedad** visible: `price_rounding_step`, `min_margin_pct`, `default_commission_pct`, `reservation_ttl_minutes` y `reseller_discount_pct` → **Proveedores** (`specs/admin-proveedores`, AC-PRECIOS-2; se editan en la tarjeta “Precios y reservas” de `/admin/configuracion`, dueño de la lógica y validación: **enmienda 2026-12-12**); `exchange_rates` → Catálogo A-FX; `fraud_settings` → Antifraude (lógica) con editor en **Admin CFG** (AC-CFG-7); `chat_*`/`manual_fulfillment_alert_minutes` → Entrega; saldo/umbral/tasa de proveedor y `sync_interval_minutes`/`stale_after_intervals` → Proveedores (`provider_accounts`, pantalla por proveedor, no `store_settings.provider_low_balance_usd`); `low_stock_threshold` **y** `support_email`/`support_whatsapp` → Admin (esta fase). Ninguna pantalla duplica el editor de otra.
44. **AC-CFG-2 (editable aquí)** Solo `store_settings.low_stock_threshold` (entero ≥ 0), `support_email` (email o `NULL`) y `support_whatsapp` (E.164 o `NULL`) son **de esta spec** en `/admin/configuracion` (AC-CFG-6). La tarjeta “Precios y reservas” (5 campos) se implementa con el contrato de `specs/admin-proveedores` AC-PRECIOS-2 — mismo formulario, otra spec dueña; esta spec no valida ni audita esos campos por su cuenta. El resto se muestra en **solo lectura** con enlace a su pantalla dueña.
45. **AC-CFG-3 (aviso FX)** El bloque de tipo de cambio muestra la tasa vigente o, si no hay ninguna, el aviso de AC-DASH-7.
46. **AC-CFG-4 (validación/audit)** Cambio de setting: validación entera en servidor, `updated_by`/`updated_at`, rate limit y `audit_log` (`settings.update`) con `before/after` acotado al campo.
47. **AC-CFG-5 (reembolsos)** El bloque de operación enlaza la cola de solicitudes (`/admin/pedidos/reembolsos`, AC-ORD-7..12), que es la pantalla **dueña** de la decisión. `Q-REFUND-APPROVAL-OWNER` queda **RESUELTA** (el admin decide; Pagos ejecuta) y `NV-PAG-REFUND-APPROVE` condiciona el apply de la cola, no su diseño. Ninguna otra pantalla (detalle del pedido, configuración) ejecuta reembolsos.
47b. **AC-CFG-6 (contacto de soporte — enmienda 2)** `/admin/configuracion` edita `store_settings.support_email` (validación de email en servidor; `NULL` permitido) y `store_settings.support_whatsapp` (E.164 `^\+[1-9][0-9]{7,14}$` o `NULL`). Ambos son **lectura pública** en `/pedido` y `/soporte` (Entrega-Chat); `NULL` se renderiza como “sin canal configurado”, **nunca** un dato inventado. Cambio con `updated_by`/`updated_at`, rate limit y `audit_log` (`settings.update`) acotado a `{support_email?, support_whatsapp?}`, sin el valor anterior si es `NULL`. Tests: valor inválido ⇒ `SETTINGS_INVALID` 422; sin sesión 401; `customer` 403.
47c. **AC-CFG-7 (config de Antifraude — enmienda 2026-12-09, completada 2026-12-10).** El singleton **`fraud_settings`** (dueño `specs/antifraude`, AC-A5) se edita desde el bloque **Antifraude** de `/admin/configuracion` (pantalla `/admin/antifraude` referenciada desde CFG). **Cada columna editable tiene exactamente un control**, y el texto/label/ayuda de cada control coincide con la lógica real (constraint o regla del motor), nunca con una descripción genérica:
  - **General / bandas:** `enabled` (switch maestro; copy: “si está activo, ambos umbrales son obligatorios y revisión ≥ alto valor” — `ck_fraud_enable_thresholds`); `high_value_threshold_bob` (BOB ≥ 0, nullable) y `manual_review_threshold_bob` (BOB ≥ 0, nullable, ≥ alto valor); `delay_minutes` (0–1440, unidad minutos — `fraud_settings_delay_minutes_check`); `score_delay_at` y `score_hold_at` (enteros, `hold ≥ delay` — `ck_fraud_bands`).
  - **Puntos por señal (enteros ≥ 0):** `points_high_value`, `points_manual_review`, `points_new_account`, `points_first_purchase`, `points_burst`, `points_crypto`, `points_ip_blocked`, `points_disposable_email`, `points_multi_account` — una fila cada uno, con la señal nombrada; `0` significa “no puntúa”.
  - **Reglas nivel B:** `new_account_max_hours` (> 0), `burst_window_minutes` (> 0), `burst_count` (> 0), `fingerprint_enabled` (switch), `max_accounts_per_fingerprint` (> 0, copy “solo aplica con huella activa”), `multi_account_enabled` (switch), `max_accounts_per_ip_24h` (> 0), `multi_account_window_hours` (> 0), `block_ip_enabled` y `block_disposable_email_enabled` (switches).
  - **No editables:** `id`, `updated_by`, `updated_at` (los setea el servidor).
  Validación **en servidor** idéntica a los `CHECK` de `schema.sql` (rango, `hold ≥ delay`, `revisión ≥ alto valor` si `enabled`, no-null de umbrales si `enabled`), `SETTINGS_INVALID` 422 con campo; rate limit; `updated_by`/`updated_at`; `audit_log` `settings.update` con `before/after` acotado a las columnas cambiadas. **Ningún umbral es solo-BD ni solo-env:** `FRAUD_*` no existe ni existirá y `grep -R "process.env.*FRAUD" src/features/antifraud` debe quedar vacío; los defaults son los del DDL, visibles en el formulario. El bloque muestra el aviso `enabled=false` (patrón `FX_RATE_MISSING`). Tests: (a) test de contrato que lee `information_schema.columns` de `fraud_settings` y falla si una columna editable no tiene control en el form (detecta columnas nuevas sin UI); (b) cada control rechaza fuera de rango con 422; (c) `enabled=true` con umbrales nulos o invertidos ⇒ 422; (d) 0 knobs leídos por env; (e) sin sesión 401 / `customer` 403.

### 5.6 SEC / PROC — Transversal

48. **AC-SEC-1 (BFLA)** Toda acción/RSC admin: `getSession()` en servidor; `null` → `UNAUTHENTICATED` (401); `role !== 'admin'` → `FORBIDDEN` (403). **Ninguna** decisión de authz se toma en cliente.
49. **AC-SEC-2 (rate limit)** Toda mutación admin aplica `checkRateLimit` con clave por acción+actor (`admin:stock-import:*`, `admin:stock-void:*`, `admin:order-attention:*`, `admin:user-role:*`, `admin:user-status:*`, `admin:settings:*`); excedido → `RATE_LIMITED` + `Retry-After` en HTTP.
50. **AC-SEC-3 (audit sin sensibles)** `audit_log` en **toda** mutación con `actor_type='user'`, `actor_user_id` de la sesión, `entity_type`, `entity_id`, `before/after` allowlist, `ip`. **Prohibido**: contenido entregado, `payload_enc`, `content_hash` en claro, `password_hash`, tokens, email/nombre en `before/after`.
51. **AC-SEC-4 (IDOR/BFLA por acción)** Cada acción admin tiene tests: sin sesión → 401; `customer`/`reseller` → 403; admin con input manipulado (id de otro recurso / campos extra) → allowlist/guardas. Para `user-*`: admin no puede actuar sobre su propio id ni sobre el admin.
52. **AC-SEC-5 (mass assignment)** Las escrituras usan **allowlist de campos**; nunca el body completo al ORM/SQL. Campos desconocidos se ignoran o rechazan (`VALIDATION_FAILED`).
53. **AC-SEC-6 (sin contenido)** Audit, logs y DTO de admin no exponen contenido entregado (AC-D13).
54. **AC-SEC-7 (sin API externa en TX)** Ninguna operación admin llama a servicios externos dentro de una TX (la importación cifra/hashea localmente).
55. **AC-SEC-8 (timestamps/dinero)** Todo `timestamptz` en UTC; sumas monetarias con `numeric` en SQL y serialización a string en el DTO; cero `float`.
55b. **AC-SEC-9 (cada action valida rol en servidor — enmienda 2)** **Toda** Server Action/Route Handler/RSC de admin ejecuta la verificación en servidor (`getSession()` + `role === 'admin'`) **dentro** del handler, antes de leer o escribir. `AdminGuard` (`src/features/admin/components/admin-guard.tsx`) es **cosmético**: solo redirige UX y **no** protege nada; saltarlo (POST/RSC directo, JS deshabilitado, URL manipulada) debe devolver 401/403 sin efectos. Existe una **matriz action → prueba 401/403** que enumera **todas** las actions exportadas; ninguna action queda sin su test. Un test de regresión importa el módulo de actions y falla si aparece una action sin entrada en la matriz.
55c. **AC-PROC-2 (dependencia de APPLY de Acceso — enmienda 2)** `WIRE` y la authz real dependen del **APPLY de Acceso** (`getSession()` con cookie de sesión real, `revokeAllSessions`): mientras Acceso no lo haya aplicado, admin **no** se cablea contra `adminMocks.session` ni contra un guard de cliente; WIRE se declara **bloqueado** y el resto del admin se implementa con el contrato de `getSession` ya definido (sin fork). La dependencia se registra en el PR de apply.
56. **AC-PROC-1 (gate)** `sdd-apply` **NO** arranca hasta (a) OK DEV a esta spec y (b) `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/admin`. Esta sesión **no** corre approve ni apply.

---

## 6. Testing — escala y segundo eje (fuente única: constitución → Testing)

| Módulo | Nivel | Segundo eje | Mutation |
|---|---|---|---|
| Parseo de importación (1 col / CSV / cabecera / filas inválidas) | **3** | contrato (envelope v1), bordes (20 campos, 4 KiB, 1000 filas) | **Sí** |
| Cifrado + `content_hash` (HKDF, separación de claves) | **3** | invariantes (mismo contenido ⇒ mismo hash; `k_hash ≠ k_enc`) | **Sí** |
| Insert idempotente / concurrencia de import | **3** | **concurrencia** (2 importaciones → 1 unidad) | **Sí** |
| Anulación de unidad (estados) | **3** | invariantes (`available`→`void`; nunca `reserved`/`delivered`) | **Sí** |
| Cambios de rol/estado de usuario | **3** | **concurrencia** + contrato (constraints `ck_reseller_*`) | **Sí** |
| Despeje `needs_attention` | 2–3 | invariante (no re-eleva; monótono hacia abajo solo admin) | No |
| Decisiones de reembolso (aprobar/rechazar) | **3** | **concurrencia** (2 aprobaciones ⇒ 1 asiento) + contrato (404/409) + invitado sin ledger | **Sí** (guardas del caso de uso en Pagos) |
| Confirmación manual QR (`confirmQrBobPaymentAction`, AC-ORD-17) | **3** | **concurrencia** (doble confirmación ⇒ `alreadyConfirmed`, 1 job) + contrato (monto solo de DB; 401/403/404/409) | No (el caso de uso de dinero es de Pagos, ya mutado allí) |
| Dashboard (ventas por moneda) | **3** | invariante (no mezcla BOB/USD; excluye estados sin dinero) | **Sí** |
| Config (`low_stock_threshold`) | 2 | contrato | No |
| Authz de cada acción (IDOR/BFLA) | 2–3 | contrato de error (401/403/404/409) | No |

- **Mutation obligatoria** en: importación/cifrado/hash de stock (AC-INV-2..8) y cambios de rol (AC-CLI-3..6). Si Stryker no está configurado, `verify` ofrece setup una vez sin bloquear el archive; los tests de comportamiento nivel 3 siguen siendo obligatorios.
- **BD de tests:** efímera local Docker / `playnex_test` (gated). **QA = PROD prohibido**: nunca target de tests. Los tests de UI/sesión con PG quedan gated si no hay túnel, documentado.
- **IDOR/BFLA:** matriz por acción (AC-SEC-4) ejecutada como suite explícita.

---

## 7. Seguridad situacional (disparada)

| Señal | Control |
|---|---|
| API admin (mutaciones) | Rol admin server-side + rate limit + audit |
| Subida/pegado de archivo | Validación de tamaño (filas y bytes), parseo sin ejecutar, sin path traversal (no se guarda el archivo) |
| Cifrado en reposo | AES-GCM con keyring único; HMAC con clave derivada (separación de propósito) |
| Roles / sesiones | Cambio de rol invalidando sesiones/caché; fail-closed de Acceso |
| IDOR/BOLA | Acciones sobre usuarios: guardas self/admin/deleted/anonymized; objetos inexistentes → 404 sin filtrar |
| DTO | Allowlist de lectura; jamás contenido ni secretos |
| Inputs | Validación en frontera (Zod o equivalente), allowlist de campos, límites de longitud |
| Logs | Eventos de seguridad (authz denegada, cambio de rol, suspensión, importación, anulación) sin secretos ni contenido |

---

## 8. Códigos de error nuevos (RFC 9457; se agregan a `codes.ts`)

| Código | HTTP | Uso |
|---|---|---|
| `STOCK_VARIANT_NOT_OWN_STOCK` | 422 | Importar/anular sobre variante no `own_stock` |
| `STOCK_IMPORT_TOO_LARGE` | 422 | > 1000 filas |
| `STOCK_IMPORT_INVALID` | 422 | Lote sin filas válidas / formato irreconocible |
| `STOCK_UNIT_NOT_FOUND` | 404 | Unidad inexistente |
| `STOCK_UNIT_NOT_VOIDABLE` | 409 | Estado ≠ `available` |
| `STOCK_VOID_REASON_REQUIRED` | 422 | Motivo vacío/oversize |
| `ORDER_NOT_FOUND` | 404 | Pedido inexistente |
| `ORDER_STATUS_READONLY` | 422 | Intento de cambiar `orders.status` |
| `ORDER_ATTENTION_REASON_REQUIRED` | 422 | Despeje sin motivo |
| `USER_NOT_FOUND` | 404 | Usuario inexistente |
| `USER_ACTION_NOT_ALLOWED` | 403 | Self / admin / deleted / anonymized |
| `RESELLER_STATE_INVALID` | 409 | Rol/estado inesperado para autorizar/revocar |
| `SETTINGS_INVALID` | 422 | Valor de setting fuera de rango |
| `KEYRING_INVALID` | 500 | Keyring corrupto (import) |
| `CONFIG_MISSING` | 500 | Clave/entorno ausente (ya existe) |
| `REFUND_NOT_FOUND` | 404 | `refundId` inexistente (sin filtrar) |
| `REFUND_ALREADY_PROCESSED` | 409 | La solicitud ya no está en `requested\|approved` (otra acción ganó) |
| `REFUND_ACTION_NOT_ALLOWED` | 409 | Acción incompatible: "Acreditar a saldo" con pedido sin usuario, o "Marcar devuelto" sobre un estado ≠ `approved` |
| `REFUND_REJECT_REASON_REQUIRED` | 422 | Rechazo sin motivo |

Se reutilizan `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `RATE_LIMITED` (429), `VALIDATION_FAILED` (422).

**AC-ORD-17 no introduce códigos nuevos:** usa los **reales** de Pagos (`qr-bob.ts`/`confirm-payment.ts`): `ORDER_NOT_FOUND` 404, `FORBIDDEN` 403 (método ≠ `qr_bob`), `ORDER_NOT_PAYABLE` 409 (estado terminal no confirmado o pedido ya no `pending_payment`).

---

## 9. Migración `0009`

**El diseño no requiere `0009` de entrada.** El modelo de datos ya existe en `0001` (`stock_import_batches`, `stock_units`, `users`, `orders`, `store_settings`, `audit_log`).

- **Solo** si el apply demuestra con `EXPLAIN (ANALYZE, BUFFERS)` que un listado admin es lento por falta de índice, se crea `db/migrations/0009_admin_indexes.sql` **aditiva** con los índices mínimos demostrados (candidatos: `users (created_at DESC, id)`, `orders (guest_email)` si Checkout `0004` no lo creó, `stock_units (variant_id, status)`).
- Si no se demuestra, **el número `0009` se libera** (Cuenta ya tiene `0010`; dejar `0009` vacío no rompe nada).
- **Prohibido** meter en `0009` columnas nuevas para versionar la clave: la versión vive en el blob del keyring (D6).
- **Migración `db/migrations/0009_*`**: solo si el apply la demuestra necesaria (§9). Si no, el número se libera.

---

## 10. Diferidos (máximo 3)

| # | Ítem | Motivo | Fase dueña | Disparador |
|---|---|---|---|---|
| **DIF-1** | Cancelación manual de pedido `pending_payment` | Carrera con Pagos: cancelar mientras se paga/confirma QR deja dinero cobrado sobre un pedido cancelado. El pedido ya expira solo y Checkout libera stock; post-pago se resuelve por reembolso | Checkout `0004` | Primer caso real que lo pida |
| **DIF-2** | Acción de anonimizar usuario desde admin | Sub-flujo de privacidad (retención, anonimización de PII, impacto en pedidos/soporte) | `cuenta` / data-privacy | Pedido legal o del DEV |
| **DIF-3** | Materializar métricas del dashboard (vista materializada/caché) | Hoy es sobreingeniería (volumen bajo); el cálculo directo alcanza | `admin` (ciclo 2) | p95 del dashboard > 500 ms o > 100k pedidos |

Ninguno bloquea el primer hito. Condición de retomada de DIF-1 queda escrita en AC-ORD-5.

---

## 11. NO VERIFICADO (tareas de verificación, no supuestos)

| ID | Dato | Bloquea |
|---|---|---|
| `NV-ADM-1` | API/formato del cargador keyring de Entrega (U0) | U3 (cifrado/hash real) |
| `NV-ADM-2` | `crypto.hkdfSync` disponible en el runtime del host | U3 (alternativa HMAC manual testeada) |
| `NV-ADM-3` | Tag/API de invalidación de precio de Catálogo | U6 (revocación de revendedor, parte de caché) |
| `NV-ADM-4` | ~~`orders.currency` + `ix_guest_email`~~ **RESUELTO (2026-12-08):** `orders.currency` con `CHECK (currency IN ('BOB','USD'))` en `0004_checkout.sql:7-10`; `ix_orders_guest_email` parcial en `0004_checkout.sql:51-53`. Migraciones presentes hoy: `0001`–`0006` | U4 desbloqueada (filtros por moneda/email) |
| `NV-ADM-5` | `fraud_settings` **EXISTE** (`0006_antifraude.sql:10`). `provider_accounts` **NO EXISTE**: la migración `0008` de Proveedores aún no está en el repo | U5: cola antifraude real; saldo por proveedor **"no disponible"** hasta Proveedores (AC-DASH-5), nunca un valor inventado |
| `NV-ADM-6` | ~~`ix_order_items_awaiting_manual` **NO EXISTE**~~ **RESUELTO (2026-12-10):** `0007_entrega_chat.sql` está en el repo y el índice existe en `db/schema.sql:1798` | U5 desbloqueada para AC-DASH-3 (lectura real, no "no disponible") |
| `NV-ADM-7` | Firma final de `revokeAllSessions` | U6 (revocación) |
| `NV-ADM-8` | ~~`approveRefundRequest`/`rejectRefundRequest`/`adminMarkRefundDone` en Pagos~~ **RESUELTO (2026-12-10, fundido de `ENMIENDA-01-u4-refund.md` — auditoría D-05):** existen en `main` (`src/features/payments/lib/approve-refund.ts` y `reject-refund.ts` de la rama `feat/pagos-reembolsos` mergeada); Admin delega vía `infra/refund-decision-adapter.ts` con tests (`tests/admin/refund-queue.test.ts`, `tests/pagos/refund-approval.test.ts`) | U4 (`/admin/pedidos/reembolsos`) implementable: `BLOQUEADO-U4-REFUND` levantado; nunca se simula (el caso de uso real existe) |
| `NV-ADM-9` | ~~No existen~~ **RESUELTO (2026-12-10):** `store_settings.support_email`/`support_whatsapp` (`db/schema.sql:1046-1047`) y `refunds.guest_whatsapp` (`db/schema.sql:942`) existen; `0007_entrega_chat.sql` está en el repo | CFG (AC-CFG-6) y ORD (AC-ORD-16) pueden implementarse sobre columnas reales |
| `NV-ADM-10` | `/admin/proveedores` es **mock** (`adminMocks.suppliers`); su dueño real es Proveedores (`provider_accounts` no existe hasta `0008`) | U5/CFG: el dashboard muestra "no disponible" por proveedor hasta que Proveedores aplique `0008` y retire el mock |

Se resuelven en `U0` (preflight de lectura). **No** se asume ninguno.

### 11.1 Superficies sin dueño — enmienda 3: ambas RESUELTAS

Verificado contra el repo y las specs (V3: `qr-bob.ts:39-87`; callers actuales = solo tests).

| Superficie | Qué dice el repo/specs | Dueño registrado | Estado |
|---|---|---|---|
| **Iniciar pago (`start-payment`)** | Dominio en Pagos (`start-payment.ts:49`); Checkout lo compone en `createOrder` | **Storefront** (`specs/storefront` D2/§4.3: `POST /api/orders` y `POST /api/orders/[token]/payment`; T12/T14) | **RESUELTA `Q-ADM-START-PAYMENT`** — Admin **no** participa |
| **Confirmación manual de pago QR** | Pagos define la operación (`specs/pagos/spec.md:79`; `adminConfirmQrBobPayment` en `qr-bob.ts:39-87`, hoy sin caller de producción) | **Admin ORD** (AC-ORD-17: action wrapper + pestaña "Pagos por confirmar"); Pagos sigue siendo dueño de la mutación | **RESUELTA `Q-ADM-QR-MANUAL`** — depende del APPLY de Acceso (`requireAdmin`/`getSession`) y no cambia `features/pagos` |
| **Aprobación de reembolsos** | Admin ORD decide (`/admin/pedidos/reembolsos`), Pagos ejecuta | **Admin ORD** (D16, AC-ORD-7..12) | **RESUELTA** — se referencia como dependencia (`NV-PAG-REFUND-APPROVE`) |

**Regla:** la action de AC-ORD-17 es **wrapper**: valida rol, aplica rate limit, abre TX y delega en Pagos. Admin **no** duplica la escritura de `payments`/`orders` ni el `audit_log` de dinero; el mock "Marcar pagado" sigue retirado (AC-ORD-14).

---

## 12. Decisión cerrada por el DEV (cierre 2026-12-10)

| ID | Decisión | Resolución | Consecuencia |
|---|---|---|---|
| **DP-3** | **Ajuste manual de saldo (`admin_adjustment`)** | **CERRADA: no se agrega superficie.** El tipo `admin_adjustment` existe en `wallet_ledger_entry_type_check` (`0001_baseline.sql`) pero Admin no emite ese asiento: el reembolso a billetera se cubre con **"Acreditar a saldo"** (`refund_credit`, AC-ORD-8), que ya es la operación correcta y trazable | No hay action, ruta ni pantalla nueva; ningún ítem de ORD depende de esto. Si algún día aparece un caso real de compensación manual, va a su **propio ciclo SDD** (dinero + motivo obligatorio + rate limit + audit propio), no como hueco del reembolso |

**Regla:** el dinero que se mueve desde Admin es **solo** `refund_credit` por una solicitud aprobada. `admin_adjustment` queda sin emisor y así se declara; no se registra como diferido para no romper el tope de 3 de §10.

---

## 12. Pregunta de pedido incompleto

```
🛑 El pedido tal cual deja deuda (aceptar o cerrar en checkpoint):
- Falta / se saltea: cancelación manual de pending_payment | Costo: el admin no puede cancelar a mano; depende de la expiración automática | Para cerrarlo: DIF-1, dueño Checkout 0004
- Falta / se saltea: anonimización desde admin | Costo: PII solo se enmascara, no se anonimiza desde el panel | Para cerrarlo: DIF-2, dueño cuenta/privacidad
- Falta / se saltea: editar fraud_settings / FX / price_rounding_step / chat_* desde esta pantalla | Costo: el admin usa las pantallas dueñas | Para cerrarlo: no aplica (es diseño: evitar duplicación)
¿Lo cerramos bien, o lo dejo como deuda explícita?
```

**Propuesta:** aceptar como **deuda explícita** (DIF-1..DIF-3), tal como el DEV ya decidió para la cancelación.

**Enmienda 2 — preguntas abiertas adicionales:** ~~`Q-ADM-START-PAYMENT` y `Q-ADM-QR-MANUAL`~~ → **ambas RESUELTAS en la enmienda 3** (§11.1): iniciar pago es de Storefront; la confirmación manual de QR es de Admin ORD (AC-ORD-17), sin tocar Pagos.

---

## 13. Aprobación

**Aprobación DEV: APROBADA** (sellada 2026-12-09). Apply según su propio proceso (AC-PROC-1).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias: `specs/admin/explore.md`, `specs/{catalogo,checkout,pagos,antifraude,entrega-chat,vemper,acceso,cuenta}`, `schema.sql`/`0001`, `db/migrations/0002`, `src/lib/**`, `src/features/admin/**`, `data/admin*.ts`.

## Enmiendas (reconciliación 2026-12-14)

> Se registran las enmiendas ya descritas por `specs/paginas-html` y `specs/home-editable` (R8), sin agregar contrato nuevo. Re-sello autorizado por escrito por el dev.

| Origen | Sección / línea afectada | Enmienda |
|---|---|---|
| `specs/paginas-html` | matriz de superficies/authz y nav | Nueva superficie admin `/admin/paginas` (pantalla Páginas + nav). |
| `specs/home-editable` | matriz de superficies/nav, AC-CFG-1/2 | Agregar `/admin/home` a la matriz de superficies/nav; **AC-CFG-1/2 se mantienen**: `support_whatsapp` sigue siendo de CFG, el editor de home lo muestra en solo lectura; no se duplica el editor. |

Aprobado por dev: 2026-12-14 sha256:a335e366b52f
