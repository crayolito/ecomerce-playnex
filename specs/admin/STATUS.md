# STATUS — `specs/admin`

> Feature: **Superficie admin restante** (inventario/stock propio, pedidos, clientes/revendedores, dashboard, configuración consolidada)
> Proyecto: PlayNexStore `ecommerce` · Fecha: 2026-12-03
> Fase ejecutada: **SOLO SPECS** (`explore → spec → design → tasks → STATUS`).
> **Aprobación DEV: SELLADA 2026-12-10** (`sha256:5042bad0c02b`; incluye la decisión DP-3) · **Apply NO ejecutado** (sesión nueva).

---

## 1. Estado de los artefactos

| Artefacto | Path | Estado | Contenido |
|---|---|---|---|
| Explore | `specs/admin/explore.md` | ✅ escrito | Evidencia de `schema.sql`/`0001`/`0002`, front mock, blast radius, matriz de cobertura, riesgo ALTO, `NV-ADM-*` |
| Spec | `specs/admin/spec.md` | ✅ escrito + enmienda 3 + cierre 2026-12-10 — **SELLADA 2026-12-10** (`sha256:5042bad0c02b`) | Problema, D1–D18, MoSCoW, AC-INV/ORD (hasta AC-ORD-17, destino al aprobar)/CLI/DASH/CFG (AC-CFG-7 por columna)/SEC/PROC, testing + mutation, códigos, diferidos, NO VERIFICADO, §11.1 resuelta, §12 DP-3 cerrada |
| Design | `specs/admin/design.md` | ✅ escrito + enmienda 3 + cierre 2026-12-10 | ADR-1..7, capas/paths, contratos, TX, queries (incl. §6.3c), actions+errores, DTO/PII, migración, UI (destino al aprobar), mutation set, §13.1 resuelta |
| Tasks | `specs/admin/tasks.md` | ✅ escrito + enmienda 3 | U0–U10, dependencias, mapa tarea→AC, bloqueos |
| Status | `specs/admin/STATUS.md` | ✅ este archivo | Cierre de fase y traspaso a apply |

**No se escribió código de aplicación.** Sin cambios en `package.json`, `schema.sql`, `.cursor/`, Dokploy ni specs vecinas.

---

## 2. Matriz de cobertura (ruta → dueño)

| Ruta admin | Superficie | Dueño | Acción de esta fase |
|---|---|---|---|
| `/admin/productos` | Productos/variantes/4 slots/FX | Catálogo `0003` (A1–A4, A-FX) | **Referenciar** |
| `/admin/entregas-manuales` | Cola manual + entrega | Entrega `0007` | **Referenciar**; Admin **retira del mock** “Credenciales/notificar” (D17, U9.3) |
| `/admin/soporte`, `/admin/tickets` | Chat/inbox | Entrega `0007` | **Referenciar** (alias) |
| `/admin/proveedores` | Sync/linking/saldo | Vemper `0008` | **Referenciar** |
| `/admin/configuracion` (fraude) | `fraud_settings` | Antifraude `0006` | **Referenciar** |
| `/admin/configuracion` (catálogo/FX) | `price_rounding_step`, `exchange_rates` | Catálogo `0003` | **Referenciar** |
| **`/admin/inventario`** | Stock propio (importar/listar/anular) | **admin** | **Planificar** |
| **`/admin/pedidos`** | Listado/detalle/despeje atención | **admin** | **Planificar** |
| **`/admin/pedidos/reembolsos`** | Cola de solicitudes `requested` + decisión (aprobar/rechazar) | **admin** (superficie) + Pagos (ejecución) | **Planificar** |
| **`/admin/pedidos` (pestaña "Pagos por confirmar")** | Confirmación manual de QR BOB (enmienda 3) | **admin** (superficie) + Pagos (`adminConfirmQrBobPayment`) | **Planificar (U10)** |
| **`/admin/clientes`** | Usuarios/revendedores | **admin** | **Planificar** |
| **`/admin`** | Dashboard | **admin** | **Planificar** |
| **`/admin/configuracion`** | Consolidación de settings + `support_email`/`support_whatsapp` (enmienda 2) | **admin** | **Planificar** |

---

## 3. Decisiones fijadas (detalle en `spec.md` §3 / `design.md` §2)

| # | Decisión | Estado |
|---|---|---|
| D1 | Un solo admin, sin `permissions[]`; authz server-side + RL + audit en toda mutación | Fijada |
| D2 | Payload v1 `{ v:1, fields:[{label,value}] }` (mismo formato que entrega manual) | Fijada |
| D3 | 1 línea/fila = 1 unidad; 1 columna → label `Código`; CSV con cabecera → labels de cabecera | Fijada |
| D4 | Límites: ≤20 campos, `value` ≤2000, `label` ≤40, blob ≤4 KiB | Fijada |
| D5 | `content_hash` = HMAC-SHA256 con clave HKDF dedicada (`playnex:stock:content-hash:v1`) sobre **`getKeyByVersion(1)`** — **nunca** la clave activa (rotación rompería el dedupe) | Fijada (enmienda 2026-12-08) |
| D6 | Reusar keyring único de Entrega; sin segundo cargador; sin columnas de versión | Fijada |
| D7 | `void` solo desde `available`, con motivo; nunca borrar | Fijada |
| D8 | Cancelación manual `pending_payment` **diferida** (DIF-1) | Fijada |
| D9 | Admin **no** cambia estado de pedido; solo despeja `needs_attention` | Fijada |
| D10 | Suspender/revocar ⇒ `revokeAllSessions`; revocar ⇒ invalidar `catalog:price*`; autorizar no revoca | Fijada |
| D11 | Respetar `anonymized_at` (masking); anonimizar **diferido** (DIF-2) | Fijada |
| D12 | Nada se borra (soft delete/estados) | Fijada |
| D13 | Admin nunca ve contenido entregado | Fijada |
| D14 | `numeric`/string para dinero; UTC; ventas por moneda | Fijada |
| D15 | Sin API externa dentro de TX (import cifra/hashea local) | Fijada |
| D16 | **Decisión de reembolsos en Admin ORD** (enmienda 1h): el admin aprueba/rechaza `refunds.status='requested'` en `/admin/pedidos/reembolsos`; Pagos ejecuta el dinero (`approveRefundRequest`/`rejectRefundRequest`). Registrado ⇒ billetera BOB; invitado ⇒ `original_method` manual (solo estado + `external_ref`) | Fijada |
| D17 | **Acciones inexistentes** (enmienda 2): nada de eliminar pedidos/clientes, “marcar pagado” (solo Pagos confirma) ni “enviar credenciales” libre (solo Entrega entrega); se retiran del mock, sin sustituto | Fijada |
| D18 | **Confirmación manual de QR BOB = Admin ORD, superficie** (enmienda 3): `confirmQrBobPaymentAction` (`requireAdmin` + RL + audit `admin.qr_confirm`) delega en Pagos `adminConfirmQrBobPayment`; monto de la DB; idempotente; `features/pagos` sin cambios | Fijada |

---

## 4. Migración `0009`

- **El diseño NO la requiere**: `0001` ya trae `stock_import_batches`, `stock_units`, `users.role/status/reseller_*`, `orders.needs_attention`, `store_settings.low_stock_threshold`, `audit_log`.
- **Decisión:** `0009` **no se reserva**. En apply (U0.8/U1) se corre `EXPLAIN (ANALYZE, BUFFERS)`.
  - Si los listados son aceptables → **se libera el número** (Cuenta ya usa `0010`; dejar `0009` vacío no rompe nada).
  - Si falta un índice → `0009_admin_indexes.sql` **aditiva** con solo los índices demostrados (`users(created_at DESC,id)`, `orders(guest_email)` si Checkout no lo trae, `stock_units(variant_id,status)`).
- **Prohibido** meter en `0009` columnas para versionar la clave (la versión vive en el blob del keyring).

---

## 5. Riesgos y mitigaciones

| # | Riesgo | Mitigación en el diseño |
|---|---|---|
| R1 | **Import masivo con credenciales en claro** en logs/errores/audit | `errors` guarda `{row,reason,detail}` estructural, **nunca** el valor; audit sin contenido |
| R2 | **Doble import / duplicados** entre réplicas | `UNIQUE (variant_id, content_hash)` + `ON CONFLICT DO NOTHING` + test de concurrencia |
| R3 | **Reutilizar la clave de cifrado para HMAC** | HKDF con `info` dedicado; test explícito `k_hash ≠ k_enc` |
| R3b | **`k_hash` derivado de la clave activa** ⇒ rotar la clave cambia todos los hashes y el dedupe se rompe (re-importa stock duplicado) | IKM = `getKeyByVersion(1)` fija; la versión 1 se conserva para siempre; test de rotación v1→v2 con mismo hash y `DUPLICATE` |
| R4 | **Segundo cargador de keyring** (dos fuentes de verdad) | Solo `src/lib/crypto/data-keyring.ts` (Entrega); admin compone |
| R5 | **Escalar privilegios / auto-ascenso** | Guardas SQL `id <> actor`, `role <> 'admin'`, `deleted/anonymized`; `ck_reseller_not_self` |
| R6 | **Revocar revendedor y dejar sesión/caché viva** | `revokeAllSessions` en TX + invalidación post-commit |
| R7 | **Admin “marca pagado” y salta Pagos** | ADR-5: no se muta `orders.status`; allowlist |
| R8 | **Fuga de contenido entregado** en listado/detalle/log | DTO sin `payload_enc`/`content_enc`; allowlist de lectura |
| R9 | **Mezclar BOB y USD** en dashboard | Sumas `GROUP BY currency`; test de no-mezcla |
| R10 | **Render roto en Entrega** (`units[].fields`) | **Cerrado:** `flattenForView` reconoce `units[].fields` (Entrega, enmienda 2026-12-08); AC-INV-15 verifica el export en U0.6 |
| R11 | **Métrica inventada** si falta `0006`/`0007`/`0008` | `unavailable: true` / banner; nunca valor plausible |

---

## 6. NO VERIFICADO / preguntas abiertas

| ID | Dato | Estado | Dueño |
|---|---|---|---|
| `NV-ADM-1` | API/formato de `src/lib/crypto/data-keyring.ts` (Entrega U0) | NO VERIFICADO | Entrega `0007` / apply |
| `NV-ADM-2` | `crypto.hkdfSync` en el runtime de Dokploy | NO VERIFICADO | apply (alternativa HMAC manual) |
| `NV-ADM-3` | Tag/API de invalidación de precio de Catálogo | NO VERIFICADO | Catálogo `0003` |
| `NV-ADM-4` | `orders.currency BOB\|USD` + `ix_guest_email` | **RESUELTO (2026-12-08)**: `0004_checkout.sql:7-10` y `:51-53`. Migraciones presentes: `0001`–`0006` | Checkout `0004` |
| `NV-ADM-5` | `fraud_settings` + `provider_balance_last_usd` | **`fraud_settings` EXISTE** (`0006:10`); `provider_balance_last_usd` **NO EXISTE** (`0008` no aplicada) | Antifraude `0006` / Vemper `0008` |
| `NV-ADM-6` | `ix_order_items_awaiting_manual` | **NO EXISTE** (`0007` no aplicada) ⇒ métrica `unavailable` | Entrega `0007` |
| `NV-ADM-7` | Firma final de `revokeAllSessions` | NO VERIFICADO | Acceso / apply |
| `NV-ADM-8` | `approveRefundRequest`/`rejectRefundRequest` en Pagos | **RESUELTO (2026-12-10, fundido de `ENMIENDA-01-u4-refund.md` — auditoría D-05, aprobado por el dev):** Pagos expone `approveRefundRequest` (`src/features/payments/lib/approve-refund.ts`) y `rejectRefundRequest` (`src/features/payments/lib/reject-refund.ts`) desde la rama `feat/pagos-reembolsos` mergeada a `main`; Admin delega vía `src/features/admin/application/approve-refund.ts` / `reject-refund.ts` + `infra/refund-decision-adapter.ts`, cubierto por `tests/admin/refund-queue.test.ts` y `tests/pagos/refund-approval.test.ts` | U4 implementable: `BLOQUEADO-U4-REFUND` levantado; no se simula (el caso de uso real existe) |
| `Q-REFUND-GUEST-CONTACT` | Canal para contactar al invitado y coordinar el reembolso `original_method` (¿`orders.guest_email`? ¿teléfono?) | **ABIERTA (DEV)** — no hay mailer verificado. La cola muestra `clientEmail` como contacto | DEV (bloquea operación, no specs) |

Ninguna bloquea la aprobación; todas condicionan unidades concretas (ver `tasks.md` §U0).

---

## 7. Diferidos (3 / máximo 3)

| # | Ítem | Motivo | Fase dueña | Disparador |
|---|---|---|---|---|
| DIF-1 | Cancelación manual `pending_payment` | Carrera con Pagos; el pedido expira solo y Checkout libera stock; post-pago = reembolso | Checkout `0004` | Primer caso real |
| DIF-2 | Acción de anonimizar usuario desde admin | Sub-flujo de privacidad (retención, PII, pedidos/soporte) | `cuenta` / data-privacy | Pedido legal o del DEV |
| DIF-3 | Materializar métricas del dashboard | Sobreingeniería con volumen bajo | `admin` (ciclo 2) | p95 > 500 ms o > 100k pedidos |

Ninguno bloquea el primer hito.

---

## 8. Reconciliaciones con vecinas (no se editaron specs ajenas)

| # | Ítem | Acción |
|---|---|---|
| RECONCILIAR-1 | `CredentialFieldKey` es union cerrada; el payload necesita label libre | Ampliar el tipo del front (aditivo) o tipo propio en apply |
| RECONCILIAR-2 | `flattenForView` de Entrega no reconocía `units[].fields` | **RESUELTO (2026-12-08):** Entrega fija `content-envelope.ts` que aplana `units[].fields`; Admin importa solo `{v:1,fields[]}`. Verificar export en U0.6 |
| RECONCILIAR-3 | Constantes mock 10 / 12 h | Reemplazar por `store_settings.low_stock_threshold` y `manual_fulfillment_alert_minutes` |
| RECONCILIAR-4 | `AdminUser.permissions[]` | Eliminar (D1) |
| RECONCILIAR-5 | Acciones destructivas del mock (borrar / marcar pagado / cambiar estado) | Eliminar (ADR-5) |
| RECONCILIAR-6 | `Q-MIGRATION-0009` | Decidir en apply con `EXPLAIN`; si no, liberar |
| RECONCILIAR-7 | `sdd.paths.json` sin `**/features/admin/**` | Agregar en U0.7 (apply) |
| RECONCILIAR-8 | **Pagos expone `approveRefundRequest`/`rejectRefundRequest`** (enmienda 1h): actualizan la fila `requested` existente, nunca `createRefund`. Registrado ⇒ `done` + `wallet_ledger`; invitado ⇒ `done` + `external_ref`. **RESUELTO (2026-12-10, fundido de `ENMIENDA-01-u4-refund.md`):** existen en `main` (`approve-refund.ts` / `reject-refund.ts` de Pagos); Admin ya delega vía `refund-decision-adapter` con tests (`tests/admin/refund-queue.test.ts`, `tests/pagos/refund-approval.test.ts`) | Pagos + Admin (design §6.3b, tasks U0.9/U4) |

---

## 8b. Enmienda (2026-12-08) — hash estable, estado real de migraciones, refunds

- **D5 / AC-INV-6 / test de rotación:** `k_hash = HKDF-SHA256(getKeyByVersion(1), "playnex:stock:content-hash:v1")`, **nunca** `getActiveKey()`. Rotar la clave activa no cambia el hash ⇒ el `UNIQUE (variant_id, content_hash)` sigue deduplicando. Invariante: la versión 1 del keyring **no se retira**. Design §4.3 y tasks 2.5/2.7 actualizados.
- **NV-ADM-4 RESUELTO:** `ck_orders_currency CHECK (currency IN ('BOB','USD'))` (`0004:7-10`) e `ix_orders_guest_email` (`0004:51-53`) ya existen.
- **NV-ADM-5/6 actualizados:** `fraud_settings` existe (`0006:10`); `provider_balance_last_usd` (`0008`) e `ix_order_items_awaiting_manual` (`0007`) **no** existen → bloques del dashboard `unavailable` (AC-DASH-3/5). Migraciones presentes: `0001`–`0006`.
- **RECONCILIAR-2 RESUELTO:** Entrega confirma `flattenForView` con `units[].fields`; sin forma plana alternativa ni decisión abierta.
- **`Q-REFUND-APPROVAL-OWNER` RESUELTA (enmienda 1h, DEV):** el **admin** decide desde `/admin/pedidos/reembolsos` (D16, AC-ORD-7..12). Deja de ser referencia ajena: Admin es dueño de la superficie de decisión; Pagos ejecuta el dinero.
- **`Q-REFUND-GUEST-CONTACT` ABIERTA (enmienda 1h):** cómo se contacta al invitado para el reembolso manual (¿`orders.guest_email`?). No bloquea la superficie de decisión; sí el copy final del aviso.

### Enmienda 1h (2026-12-08) — cola de reembolsos y ejecución en Pagos

Vínculo con `specs/entrega-chat` (misma decisión DEV). Cambios:
- **Spec:** nueva **D16**; MoSCoW ORD suma la cola de reembolsos; **AC-ORD-7..12** (cola FIFO, aprobar registrado, aprobar invitado, rechazar con motivo, ítem `delivered`, sin precios/contenido); AC-CFG-5 ya no dice "no hay dueño"; códigos `REFUND_NOT_FOUND`/`REFUND_ALREADY_PROCESSED`/`REFUND_ACTION_NOT_ALLOWED`/`REFUND_REJECT_REASON_REQUIRED`.
- **Design:** §6.3b query FIFO de `refunds.status='requested'`; §7 `approveRefundAction`/`rejectRefundAction`; §8 `RefundRequestRowDTO`; §12 criterios de test; §13 reconciliaciones.
- **Tasks:** U0.9 (preflight de contratos Pagos) y U4.8–U4.15 (data/port/use cases/action/pantalla/tests/mutation).
- **Aprobación DEV:** la decisión es vinculante; gate sellado 2026-12-09 (autorización explícita del DEV a este agente).
- Aprobación DEV: **APROBADA** (sellado 2026-12-09). Sin `Co-authored-by`, sin `--no-verify`.

### Enmienda 2 (2026-12-08) — acciones inexistentes, contacto de soporte, authz por action

- **D17 / AC-ORD-13..15 / tasks U9:** el panel **no** elimina pedidos ni clientes, **no** “marca pagado” y **no** envía credenciales libremente. Evidencia del mock retirado: `admin-orders-view.tsx:140,146,258-260` (eliminar/marcar pagado), `admin-customers-view.tsx:99,122-124` (eliminar clientes), `admin-entregas-view.tsx:74,210,230` (credenciales). Sustitutos: estados, suspensión, flujo de Entrega y confirmación de pago de Pagos.
- **`Q-REFUND-GUEST-CONTACT` RESUELTA (DEV):** correo del pedido + WhatsApp **opcional** E.164 capturado por Entrega-Chat en la solicitud; visible **solo** en Admin ORD (`refunds.guest_whatsapp`, DTO `RefundRequestRowDTO`), nunca en listados/DTO de cliente/logs; purgado a los **30 días** del estado terminal (`purge_refund_guest_contact`, DDL 0007). **AC-ORD-16**, design §6.3b/§8, tasks U4.16.
- **Contacto del admin en CFG:** `store_settings.support_email`/`support_whatsapp` editables en `/admin/configuracion` (E.164/email o `NULL`), leídos en `/pedido` y `/soporte`; `updateSupportContactAction` (design §7), **AC-CFG-6**, tasks U6.9/6.10. Depende de DDL 0007 (`NV-ADM-9` → “no disponible” si no está aplicada).
- **AC-SEC-9:** **cada** action valida rol en servidor; `AdminGuard` de cliente es cosmético y su bypass (POST/RSC directo) devuelve 401/403. Matriz action→test 401/403 con test de regresión que falla si falta una action (tasks 7.8/8.8).
- **AC-PROC-2:** `WIRE` depende del **APPLY de Acceso** (`getSession` real); sin él, `BLOQUEADO-U7` y no se cablea contra mocks.
- **Superficies sin dueño (§13.1):** ~~`Q-ADM-START-PAYMENT` y `Q-ADM-QR-MANUAL` ABIERTAS~~ → **RESUELTAS en la enmienda 3** (abajo).
- Aprobación DEV: **APROBADA** (sellado 2026-12-09).

### Enmienda 3 (2026-12-08) — superficies resueltas y QR manual

- **`Q-ADM-START-PAYMENT` → Storefront** (`POST /api/orders`, `POST /api/orders/[token]/payment`): Admin **no** participa ni agrega unidad.
- **`Q-ADM-QR-MANUAL` → Admin ORD (U10, AC-ORD-17):** `confirmQrBobPaymentAction` + pestaña "Pagos por confirmar" en `/admin/pedidos`. Expone los errores **reales** de `adminConfirmQrBobPayment` (`qr-bob.ts:39-87`): `ORDER_NOT_FOUND` 404, `FORBIDDEN` 403 (método ≠ `qr_bob`), `ORDER_NOT_PAYABLE` 409; doble confirmación ⇒ `alreadyConfirmed:true` sin segundo job; monto solo de `payments.amount_expected`. **No** se modifica `features/pagos`.
- **Dependencia:** APPLY de Acceso (`requireAdmin`/`getSession` real) ⇒ `BLOQUEADO-U10` hasta entonces. Es la dependencia que cierra la venta `qr_bob` de punta a punta (`GL-SF-1` de Storefront).
- Aprobación DEV: **APROBADA** (sellado 2026-12-09).

---

## 9. Verificación de la fase

| Check | Resultado |
|---|---|
| Solo se escribieron archivos en `specs/admin/` | ✅ |
| `package.json` intacto | ✅ |
| `db/` y `schema.sql` intactos | ✅ |
| `.cursor/` intacto | ✅ |
| Dokploy intacto | ✅ |
| Specs vecinas intactas | ✅ |
| Gate sellado | ✅ (2026-12-09, autorización explícita del DEV) |
| `sdd-apply` ejecutado | ❌ **NO** (correcto: sesión nueva) |

### Cómo lo verifica el DEV

```bash
git status --porcelain          # solo specs/admin/* (más lo ya staged de cuenta, ajeno a este commit)
git diff --stat -- package.json db .cursor
npm run sdd:verify              # sin cambios de app, no debe romper
```

---

## 10. Próximos pasos (fuera de esta sesión)

1. DEV revisa `explore → spec → design → tasks` y responde las preguntas de §6 (o las acepta como bloqueos de apply). **DP-3 cerrada** (2026-12-10): no hay superficie de ajuste manual de saldo; Admin mueve dinero solo con `refund_credit` (`spec.md` §12).
2. DEV aprueba la spec y sella: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/admin`.
3. Sesión nueva de **apply**, empezando por **U0 (preflight)** y **U2 (contratos puros)**; U1 (migración) solo con evidencia.
4. Cierre: `sdd-verify` + mutation + `STATUS` con evidencia real.

> **Enmienda de cierre 2026-12-10:** ver `specs/pagos-reembolsos` (destino al aprobar, outbox, `REFUND_ORDER_NOT_RELEASED`, `0011`). Admin cambia: botones "Acreditar a saldo" / "Coordinar devolución" / "Marcar devuelto" / "Rechazar" (AC-ORD-8/9/9b/10), `approved` visible en "Devoluciones a coordinar", notificación por outbox (AC-ORD-17b) y CFG Antifraude **columna por columna** (AC-CFG-7). Sello previo invalidado.

---

## 11. Notas de commit

- Commit **solo** de `specs/admin/` con pathspec explícito.
- Autor = identidad git local (`CrayolitoBC <jsahonero@bancosol.com.bo>`).
- **Sin** `Co-authored-by` ni atribución IA/Cursor/agente. **Sin** `--no-verify`.
- Verificación obligatoria: `git log -1 --format=%B | grep -i co-authored` → **vacío**.

---

## 12. Lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias: `specs/admin/{explore,spec,design,tasks}.md`, `schema.sql`/`0001`, `db/migrations/0002`, `specs/{catalogo,checkout,pagos,antifraude,entrega-chat,vemper,acceso,cuenta}`, `src/lib/**`, `src/features/admin/**`, `data/admin*.ts`.

---

## 13. Apply U3 — Inventario (sesión Admin 4, 2026-12-10)

Rama `feat/admin-4` (worktree `../playnex-admin-4`). BD propia: `playnex_admin4_test`
en `playnex-pg-test` (:5433), DSN en `reports/mutation/local-pg.env` (gitignored).
Precondición cumplida: `sdd:verify` verde sobre `main` y `spec.md` con aprobación
del dev (`sha256:7e3795491af0`).

### Commits (todos con `sdd:verify` verde inmediatamente antes)

| Hash | Líneas | Unidad |
|---|---|---|
| `8112bbc` | 342 | U3.1 data: lotes/unidades, dedupe `ON CONFLICT (variant_id, content_hash)` |
| `04220ec` | 398 | U3.2–3.4 use cases: importar, listar, anular |
| `84a70f1` | 375 | U3.5 actions + authz matrix + tests de import |
| `d3a2b53` | 255 | U3.8/3.9 tests de anulación e inventario |
| `8744fe4` | 215 | U3.11 mutation + tests endurecidos (carrera UNIQUE, rate limit, orden) |
| `4b26f7f` | **430** | U3.6 UI real `/admin/inventario` + modal de import |

- **Deuda explícita:** `4b26f7f` excede el presupuesto de 400 por 30 líneas
  (312+/118−; el resto de los commits queda por debajo). No hay hook de
  pre-commit instalado en este worktree, así que el gate de presupuesto no
  bloqueó; reescribir la historia exigiría `reset`/`rebase`, prohibidos en esta
  sesión. Se deja registrado para el dev.
- Sin trailers de IA: `git log -1 --format=%B | grep -iE "co-authored|made-with|generated with|cursoragent"` → vacío en los 6 commits.

### Evidencia de tests

`npm run test:admin-suite` → **97 pass / 0 fail** (incluye 12 de
`stock-import.test.ts` y los de `stock-inventory.test.ts`, nivel 3 con PG real).
Mutation U3.11 (`npm run mutation:admin-stock-import`, break 90):
**97.56 %** (80 killed / 2 survived). Sobrevivientes, ambos equivalentes:
`STOCK_IMPORT_WINDOW_MS` (60×60 min no observable en los tests) y el
`instanceof StockDomainError` defensivo de `toBusinessError`.

### Cambios que tocan artefactos previos (declarados)

- `tests/admin/refund-queue.test.ts`: el chequeo estático vetaba `payload_enc`
  en TODO `src/features/admin/**`. AC-INV-5 manda **escribirlo** en la
  importación; D13 prohíbe **leerlo/mostrarlo**. Se acotó el escaneo a los
  módulos de lectura y se afirmó que el writer sigue insertando la columna. No
  se relajó ningún invariante de lectura.

### Deudas de U3 (no bloquean PAC)

1. El selector de variante del modal usa las variantes ya cargadas (≤ 50 por
   página): con más de 50 variantes `own_stock` no se puede elegir una que no
   esté en la tabla sin cargar más páginas. Un buscador server-side de variantes
   es la solución natural.
2. `voidStockUnitAction` no tiene UI todavía (U3.6 solo pedía listado + import).
3. `stock-inventory.test.ts` cubre la anulación por caso de uso, no por pantalla.
