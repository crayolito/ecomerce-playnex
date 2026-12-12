# Explore — Admin (superficie restante)

> Feature: `admin` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03
> Fase: **SOLO SPECS** (`explore → spec → design → tasks → STATUS`). Sin código, sin `package.json`, sin `schema.sql`, sin `.cursor/`, sin Dokploy, sin servidor.
> Fuente de verdad: el repo. Si una spec vecina contradice `schema.sql` / `db/migrations/`, **gana el repo**.
> Riesgo del cambio: **ALTO** (dinero, stock, autorización/roles).

---

## Propiedades del cambio

| Eje | Valor | Evidencia |
|---|---|---|
| **Riesgo** | **ALTO** | Toca dinero (precio revendedor), stock propio (`stock_units`), autorización/roles (`users.role/status`) y señales que consumen otras fases (`orders.needs_attention`) — ver `## 6. Evaluación de riesgo` |
| **Tamaño** | **GRANDE** | 5 superficies (INV/ORD/CLI/DASH/CFG) + migración `0009` + varias fases dueñas de estado |
| **Complejidad de dominio** | Media-Alta | Cada superficie tiene un dueño distinto; admin solo despeja, nunca eleva `needs_attention` |
| **Reversible** | Alta | Aditivo: soft delete / estados; sin DDL destructivo |
| **Volumen** | Crece | Listados no acotados ⇒ paginación server-side obligatoria |
| **Áreas sensibles disparadas** | admin (mutaciones privilegiadas), dinero, stock, auth/roles | `project.mdc` → módulos críticos |

**Consecuencias:** escalonado con rollback por paso, mutation en stock/rol, IDOR/BFLA en **cada** acción admin, DTO allowlist, `no-store`.

---

## Memoria previa consultada

Se consultó Engram (`mem_search`, proyecto `playnexstore`) antes de escribir. Resultados relevantes:

- **#1737 (decision) — Enmienda 1h: chat tipado + cola reembolsos admin**: el chat pasa a acciones tipadas y el admin decide en `/admin/pedidos/reembolsos` (D16, AC-ORD-7..12). Confirma que la cola ORD de reembolsos pertenece a `entrega-chat`, no a esta fase.
- **#1695 (decision) — Pulido visual extendido a resto del sitio**: `admin/page.tsx` ya recibió el pulido de elevación/targets; no re-tocar estética por iniciativa.

No existe memoria de arquitectura específica de la fase `admin`. Fuente de verdad = repo + artefactos en disco (el repo gana sobre cualquier memoria).

---

## 1. Objetivo de la fase

Planificar **solo lo huérfano** del panel admin. Todo lo que ya cubre una spec vecina se **referencia**, no se duplica.

Rutas admin observadas en el front (`src/app/(admin)/admin/`):

`/admin` · `/admin/productos` · `/admin/pedidos` · `/admin/clientes` · `/admin/inventario` · `/admin/configuracion` · `/admin/entregas-manuales` · `/admin/proveedores` · `/admin/soporte` · `/admin/tickets` (alias).

---

## 2. Evidencia del repo (verificada, no de memoria)

### 2.1 Esquema canónico — `.cursor/skills/database/schema/schema.sql`, migración `db/migrations/0001_baseline.sql`

Tablas y columnas que **ya existen** y son la base de esta fase:

| Tabla | Columnas relevantes (verbatim del baseline) | Uso en admin |
|---|---|---|
| `users` | `role text CHECK IN ('customer','reseller','admin')`, `status CHECK IN ('active','suspended')`, `reseller_authorized_by uuid REFERENCES users(id)`, `reseller_authorized_at`, `email_verified_at`, `last_login_at`, `anonymized_at`, `deleted_at`, `created_at`, `updated_at` | Clientes / revendedores |
| `users` constraints | `ck_reseller_authorized` (rol `reseller` ⇒ `authorized_by` y `authorized_at` NOT NULL), `ck_reseller_not_self` (`authorized_by IS DISTINCT FROM id`) | Autorizar/revocar revendedor |
| `users` índices | Solo `uq_users_email_active (email) WHERE deleted_at IS NULL` | **No hay índice para listado por fecha/rol** |
| `stock_import_batches` | `id`, `variant_id`, `filename`, `total_rows`, `valid_rows`, `rejected_rows`, `errors jsonb`, `created_by`, `created_at` | Lote de importación + rechazos por fila |
| `stock_units` | `id`, `variant_id`, `batch_id`, `payload_enc bytea NOT NULL`, `content_hash bytea NOT NULL`, `status CHECK IN ('available','reserved','delivered','void')`, `order_item_id`, `reserved_until`, `delivered_at`, `void_reason`, `created_at`, `updated_at` | Inventario / stock propio |
| `stock_units` constraints | `UNIQUE (variant_id, content_hash)`, `ck_stock_status_link` (available/void ⇒ `order_item_id IS NULL`; reserved/delivered ⇒ NOT NULL), `ck_stock_reserved_ttl` | Idempotencia de import + transiciones legales |
| `stock_units` índices | `ix_stock_available (variant_id, created_at) WHERE status='available'`, `ix_stock_reserved_expiry`, `ix_stock_order_item` | Conteo de disponibles/reservadas; **no hay índice para conteo `delivered`** |
| `store_settings` | `low_stock_threshold integer NOT NULL DEFAULT 3 CHECK (>=0)`, `reservation_ttl_minutes`, `reseller_discount_pct`, `default_commission_pct`, `min_margin_pct`, `price_rounding_step`, `provider_low_balance_usd`, `updated_by`, `updated_at` (singleton `id boolean`) | Umbral de stock bajo (fuente real) + consolidación de configuración |
| `orders` | `status CHECK IN ('pending_payment','paid','fulfilling','completed','expired','cancelled')`, `needs_attention boolean NOT NULL DEFAULT false`, `currency char(3) NOT NULL DEFAULT 'BOB' CHECK (currency='BOB')`, `subtotal`, `discount_total`, `total`, `expires_at`, `paid_at`, `completed_at`, `user_id`, `guest_email`, `public_code`, `created_at` | Pedidos admin / dashboard |
| `orders` índices | `ix_orders_user`, `ix_orders_status_time`, `ix_orders_attention (created_at) WHERE needs_attention`, `ix_orders_pending_expiry` | Listado/filtros; **no hay índice `guest_email`** (Checkout `0004` lo anuncia como `ix_guest_email`) |
| `order_items` | `fulfillment_status CHECK IN ('pending','reserved','processing','awaiting_manual','delivered','failed','cancelled')`, `failure_reason` (interno), snapshots `product_title`/`variant_name`, `quantity`, `unit_price`, `line_total`, `input_data` | Detalle de pedido |
| `deliveries` | `source CHECK IN ('own_stock','provider','admin_manual')`, `status`, `content_enc bytea`, `delivered_by`, `delivered_at` | **No se lee el contenido** desde admin |
| `exchange_rates` | `base_currency`, `quote_currency`, `rate numeric(14,6)`, append-only (`forbid_mutation`) | Aviso de tipo de cambio faltante |
| `audit_log` | `actor_type IN ('user','system','webhook')`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `before jsonb`, `after jsonb`, `ip inet`, `created_at` — append-only | Toda mutación admin |
| `provider_variants` / `provider_sync_runs` | espejo de Vemper (precio/costo/stock/sync/balance) | Proveedores (referencia a Vemper) |
| `fraud_settings` / `fraud_decisions` | **No existen en el baseline**: los crea Antifraude `0006` | Cola antifraude del dashboard (dependencia) |

### 2.2 Migraciones

| Archivo | Estado | Qué aporta |
|---|---|---|
| `db/migrations/0001_baseline.sql` | aplicado (baseline) | Todo el modelo anterior |
| `db/migrations/0002_sessions.sql` | **aplicado** | `sessions` + `purge_expired_sessions()` + grants |

Orden cerrado de vecinas (no se toca): `0003` Catálogo → `0004` Checkout → `0005` Pagos → `0006` Antifraude → `0007` Entrega-Chat → `0008` Vemper → **`0009` (slot libre para esta fase)** → `0010` Cuenta (`specs/cuenta`).

### 2.3 Código de servidor ya existente (Acceso `0002`, en `main`)

| Pieza | Path | Uso que hará admin |
|---|---|---|
| `getSession(): SessionDTO \| null` | `src/lib/session/get-session.ts` | Authz de cada acción (`null` ⇒ `UNAUTHENTICATED`) |
| `SessionDTO = { userId, role }` | `src/lib/session/types.ts` | `role === 'admin'` es la única autorización (un solo admin) |
| `revokeAllSessions(userId)` | `src/lib/session/revoke-all-sessions.ts` | Suspender / revocar revendedor |
| `getPool()` / `withTransaction(fn)` | `src/lib/db/pool.ts`, `src/lib/db/with-transaction.ts` | Queries y límites de TX |
| `checkRateLimit` + `Clock` | `src/lib/rate-limit/memory-rate-limit.ts` | Rate limit de mutaciones admin |
| `codes.ts` (`UNAUTHENTICATED`, `FORBIDDEN`, `RATE_LIMITED`, `VALIDATION_FAILED`, `CONFIG_MISSING`) | `src/lib/errors/codes.ts` | Contrato de errores; faltan codes de dominio |
| `hashOpaqueToken` / `verifyOpaqueToken` | `src/lib/tokens/opaque-token.ts` | **No se usa en admin** (no hay tokens propios) |

**Ausencias verificadas:**

- **No existe `src/app/api/`** (cero Route Handlers): hoy no hay ninguna superficie HTTP admin.
- **No existe `src/lib/crypto/`**: el cargador de keyring (`src/lib/crypto/data-keyring.ts`) es la **Unidad 0 de Entrega** (`specs/entrega-chat/design.md` §3.1) y **todavía no está implementado**. Admin lo **reusará**; no crea otro.
- **No existe `src/features/admin/data/`**: el front admin no tiene capa de datos, solo mocks.
- **No existe `src/features/admin/actions/`**: cero Server Actions admin.

### 2.4 Front admin actual — 100% mock

| Ruta | Archivo | Componente | Naturaleza |
|---|---|---|---|
| `/admin` | `src/app/(admin)/admin/page.tsx` | `AdminDashboard` | Mock: `sumSalesForDate`, `countPendingOrders`, `countLowStock`, cola manual |
| `/admin/productos` | `.../productos/page.tsx` | `AdminProductsView` | Mock; cubierto por Catálogo `0003` |
| `/admin/pedidos` | `.../pedidos/page.tsx` | `AdminOrdersView` | Mock: **permite cambiar estado y "marcar pagado" y borrar** (inaceptable en real) |
| `/admin/clientes` | `.../clientes/page.tsx` | `AdminCustomersView` | Mock: **borrado masivo** (inaceptable) |
| `/admin/inventario` | `.../inventario/page.tsx` | `AdminInventoryView` + `AdminImportModal` | Mock: el modal **solo cuenta líneas**, no parsea ni persiste |
| `/admin/configuracion` | `.../configuracion/page.tsx` | `AdminPlaceholderView` | Placeholder sin formulario |
| `/admin/entregas-manuales` | `.../entregas-manuales/page.tsx` | `AdminEntregasView` | Mock; cubierto por Entrega `0007` |
| `/admin/proveedores` | `.../proveedores/page.tsx` | `AdminProveedoresView` | Mock; cubierto por Vemper `0008` |
| `/admin/soporte` | `.../soporte/page.tsx` | `AdminSoporteView` | Mock; cubierto por Entrega `0007` (chat) |
| `/admin/tickets` | `.../tickets/page.tsx` | `redirect("/admin/soporte")` | Alias legacy |

Piezas de infraestructura front relevantes:

- `src/app/(admin)/admin/layout.tsx` inyecta `adminMocks.session` y monta `AdminSessionProvider` → `AdminGuard` → `AdminShell`. **`AdminGuard` no es frontera de confianza** (solo `router.replace("/login")`).
- `src/features/admin/lib/can-access-admin.ts`: `canAccessAdmin(role) => role === "admin"` — correcto en intención, pero **cliente**.
- `data/admin.types.ts` → `AdminUser` incluye **`permissions: string[]`** y `data/admin.ts` lo puebla con `["products","orders",...]`. **Decisión cerrada: se elimina `permissions[]`** (un solo admin, sin roles granulares).
- `data/admin.ts` → `ADMIN_STOCK_LOW_THRESHOLD = 10` y `ADMIN_MANUAL_WAIT_HOURS_THRESHOLD = 12`: **constantes mock** que contradicen la BD (`store_settings.low_stock_threshold` default **3**; `manual_fulfillment_alert_minutes` 15–30, default **20** en Entrega `0007`). En real se leen de BD.
- `src/features/admin/lib/manual-delivery.ts` → drafts de credenciales con `CredentialField` (union cerrada `CredentialFieldKey` en `data/order-confirmation.types.ts`). El payload real de stock necesita **label libre** (cabecera CSV) ⇒ reconciliação en apply (ver §8).
- `src/features/admin/components/data-table.tsx` (TanStack Table) ya soporta paginación/búsqueda/facets client-side. En real, el **filtro y la paginación van al servidor** (colección no acotada).

### 2.5 Specs vecinas — cobertura ya decidida (no duplicar)

| Vecina | Migración | Qué cubre de admin | Evidencia |
|---|---|---|---|
| `specs/catalogo` | `0003` | CRUD productos/variantes **A1–A4**, 4 slots de precio, `is_enabled`, `input_schema`, **A-FX** (`exchange_rates`), `price_rounding_step` en A4 | `design.md` §6 |
| `specs/checkout` | `0004` | `orders.currency BOB|USD`, `fx_rate_usd_bob` congelado, `ix_guest_email`, `idempotency_keys`, reserva de stock `own_stock`, TTL | `design.md` §Mig 0004 |
| `specs/pagos` | `0005` | Confirmación de pago (incl. QR manual admin), reembolsos (`refunds`), `order.paid` | `STATUS.md`, `design.md` |
| `specs/antifraude` | `0006` | `fraud_settings` singleton, cola de revisión delay/hold, approve/reject, listas IP/dominios | `design.md` §Persistencia/API/UI |
| `specs/entrega-chat` | `0007` | Entrega manual admin (`deliverManualItem`, `delivered_by` de sesión), cola `/admin/entregas-manuales`, **chat admin `/admin/conversaciones`**, `manual_fulfillment_alert_minutes`, `chat_*`, keyring Unidad 0 | `design.md` §3.1/§6.3/§8 |
| `specs/vemper` | `0008` | Sync espejo, linking variante↔proveedor, saldo del proveedor (`provider_balance_last_usd`), `purge_provider_requests` | `design.md`/`STATUS.md` |
| `specs/cuenta` | `0010` | Cuenta del cliente, verificación de correo, password reset/change (`revokeAllSessionsExcept`) | `STATUS.md` |

---

## 3. MATRIZ DE COBERTURA (ruta admin → spec)

| Ruta admin | Superficie | ¿Cubierta? | Disposición de esta fase |
|---|---|---|---|
| `/admin/productos` | Productos, variantes, 4 slots, FX | **Sí — Catálogo `0003`** (A1–A4, A-FX) | **Referenciar.** No se define contrato nuevo |
| `/admin/entregas-manuales` | Cola manual + entrega | **Sí — Entrega `0007`** | **Referenciar.** Admin solo cablea sesión |
| `/admin/soporte`, `/admin/tickets` | Chat/inbox admin | **Sí — Entrega `0007`** (`/admin/conversaciones`) | **Referenciar.** `tickets` es alias |
| `/admin/proveedores` | Sync, linking, saldo proveedor | **Sí — Vemper `0008`** | **Referenciar** (solo lectura de estado) |
| `/admin/configuracion` (bloque fraude) | `fraud_settings` | **Sí — Antifraude `0006`** | **Referenciar** |
| `/admin/configuracion` (bloque catálogo/FX) | `price_rounding_step`, `exchange_rates` | **Sí — Catálogo `0003`** (A4, A-FX) | **Referenciar** |
| **`/admin/inventario`** | Stock propio: importar, listar, anular | **No** | **HUÉRFANA — planificar** |
| **`/admin/pedidos`** | Listado/detalle/filtros + despejar `needs_attention` | **No** | **HUÉRFANA — planificar** |
| **`/admin/clientes`** | Usuarios, suspender, autorizar/revocar revendedor | **No** | **HUÉRFANA — planificar** |
| **`/admin` (dashboard)** | Métricas derivadas | **No** | **HUÉRFANA — planificar** |
| **`/admin/configuracion` (consolidación)** | Índice de settings + dueño + aviso FX | **No** | **HUÉRFANA — planificar** |
| `/admin/configuracion` (bloque chat/entrega) | `chat_*`, `manual_fulfillment_alert_minutes` | **Sí — Entrega `0007`** | **Referenciar** |

**Conclusión:** se planifican **5 superficies huérfanas**; el resto se referencia.

---

## Blast radius (codegraph)

```
specs/admin (esta fase)
  ├─ stock_import_batches / stock_units  ── escribe ──► Checkout (reserva) y Entrega (entrega)
  ├─ users.role/status/reseller_*        ── afecta ──► Acceso (sesión/rol) y Catálogo (precio revendedor)
  ├─ orders.needs_attention              ── señal ───► Pagos / Entrega / Antifraude
  ├─ store_settings.low_stock_threshold  ── lee ─────► dashboard + inventario
  └─ audit_log                           ── escribe ──► auditoría global
```

- **Stock propio** es la pieza crítica del primer hito: sin unidades importadas, `v_variant_availability` marca `own_stock` como no disponible y no hay nada que entregar.
- **Cambio de rol** invalida la caché de precios por rol de Catálogo (`catalog:price*`) y **debe** revocar sesiones al revocar/suspender (Acceso).
- **`needs_attention`**: la fase **solo despeja**; nunca eleva (Pagos/Entrega/Antifraude deciden elevarlo).
- **Contenido entregado** (`stock_units.payload_enc`, `deliveries.content_enc`): admin **no** lo ve. Admin solo ve metadatos/códigos de estado de la unidad.

---

## 5. Flujos conectados y disposición

| Flujo | Disposición | Plan de prueba |
|---|---|---|
| Reserva de stock (Checkout `0004`, `FOR UPDATE SKIP LOCKED`) | **No se toca**; admin solo importa/anula `available` | Unit/concurrencia: anular no afecta `reserved` |
| Entrega `own_stock` (descifra `payload_enc`) | **Dependencia de contrato**: el payload que admin cifra es el que Entrega descifra | Contract test del envelope v1 |
| `v_variant_availability` (own_stock disponible) | Se beneficia de la importación; no se redefine | Integración: importar ⇒ disponible |
| Rol revendedor (Catálogo precio) | Cambio de rol invalida caché | Test de invalidación de tag |
| Sesiones (Acceso) | Suspender/revocar ⇒ revoke-all | Integración con `sessions` |
| `needs_attention` (Pagos/Entrega/Antifraude) | Solo despeje con audit | Test: no re-eleva |
| `audit_log` | Escritura en toda mutación, sin secretos/contenido | Test de allowlist |
| FX faltante | Banner si no hay `exchange_rates` | Test de derivación |

---

## 6. Evaluación de riesgo

| Eje | Valor | Motivo |
|---|---|---|
| **Riesgo del cambio** | **ALTO** | Toca dinero (precio revendedor), stock propio, autorización/roles y señales que usan otras fases |
| Complejidad de dominio | Media-Alta | 5 superficies, varias fases dueñas de estado |
| Reversibilidad | Alta (aditiva; nada se borra) | Soft delete / estados; sin DDL destructivo |
| Volumen | Crece | Listados no acotados ⇒ paginación server-side obligatoria |

**Consecuencias de diseño:** escalonado por unidades con rollback por paso; mutation en las piezas de stock/rol; IDOR/BFLA en **cada** acción admin; DTO allowlist; `no-store`.

---

## 7. Baseline de testing de los flujos tocados

| Flujo | Tests hoy | Qué exige esta fase |
|---|---|---|
| Importación de stock | **Ninguno** | Nivel 3 + mutation (parseo, cifrado, hash, dedupe, rechazos) |
| Cambio de rol/estado de usuario | **Ninguno** | Nivel 3 + mutation (guardas de rol) + concurrencia |
| Despeje de `needs_attention` | **Ninguno** | Nivel 2/3 + audit |
| Dashboard | **Ninguno** | Nivel 2 (agregaciones por moneda) |
| Wire de sesión admin | Smoke UI (`admin.smoke.mjs`) | Nivel 2 (401/403 real) |
| Módulos vecinos | No se re-testean aquí | Contract tests de DTO/payload |

---

## 8. Reconciliaciones detectadas (no se editan specs vecinas)

| # | Hallazgo | Acción de esta fase |
|---|---|---|
| R1 | `data/order-confirmation.types.ts` define `CredentialField = { label: CredentialFieldKey; value: string }` con union **cerrada**; el payload real usa **label libre** (cabecera CSV) | El envelope v1 usa `{ label: string; value: string }`; en apply se amplía el tipo del front (aditivo) o se crea un tipo de entrega propio. Documentado, no se edita ahora |
| R2 | Entrega `0007` deja `Q-STOCK-PAYLOAD-SHAPE` **NO VERIFICADO** y hace **passthrough** | Esta fase **cierra** el shape (v1) y el límite de tamaño; Entrega no cambia |
| R3 | `ADMIN_STOCK_LOW_THRESHOLD = 10` (mock) vs `store_settings.low_stock_threshold` default **3** | Real lee BD; el 10 del mock se retira |
| R4 | `ADMIN_MANUAL_WAIT_HOURS_THRESHOLD = 12` (mock) vs `manual_fulfillment_alert_minutes` 15–30 (Entrega `0007`) | Dashboard/lista manual leen el setting de Entrega |
| R5 | `AdminUser.permissions[]` y acciones "eliminar"/"marcar pagado"/"cambiar estado" del mock | Se eliminan: un solo admin sin permisos; el admin **no** cambia estado de pedido (lo poseen Pagos/Entrega/Antifraude) |
| R6 | `orders.currency` baseline `CHECK (currency='BOB')`; multi-moneda llega en Checkout `0004` | El dashboard separa BOB/USD **cuando `0004` esté aplicado**; hasta entonces solo BOB. No se adelanta DDL |
| R7 | `orders` sin índice `guest_email`; `users` sin índice de listado | Candidato a `0009` **solo con EXPLAIN** en apply (ver design §Migración) |
| R8 | `fraud_settings` / `provider_balance_last_usd` no existen hasta `0006`/`0008` | Dashboard degrada el bloque a "no disponible" si la tabla/columna no existe (feature detect por migración aplicada), sin inventar |

---

## 9. NO VERIFICADO heredado (no se asume)

| ID | Dato | Estado | Impacto |
|---|---|---|---|
| `NV-ADM-1` | Formato exacto del keyring (`PLAYNEX_DATA_KEYRING`) y API de `src/lib/crypto/data-keyring.ts` | **NO VERIFICADO** (Entrega U0 no implementada) | Bloquea cifrado/hash reales (U3) |
| `NV-ADM-2` | Si `pg` expone `hkdfSync` en la versión de Node del host (Node ≥ 18: `crypto.hkdfSync`) | **NO VERIFICADO** en runtime Dokploy | Alternativa: HKDF manual con `createHmac`, equivalente y testeada |
| `NV-ADM-3` | Existencia de `catalog:price*` tag de Catálogo (`revalidateTag`) | **NO VERIFICADO** (Catálogo no aplicado) | La invalidación se cablea cuando Catálogo exista |
| `NV-ADM-4` | Columna `orders.currency` BOB\|USD y `ix_guest_email` | **NO VERIFICADO** (Checkout `0004`) | Filtros multi-moneda y por email dependen de `0004` |
| `NV-ADM-5` | Tabla `fraud_settings` y columnas de Vemper (`provider_balance_last_usd`) | **NO VERIFICADO** (`0006`/`0008`) | Bloques del dashboard condicionados |
| `NV-ADM-6` | Índice `ix_order_items_awaiting_manual` | **NO VERIFICADO** (`0007`) | Métrica de vencidos depende de `0007` |
| `NV-ADM-7` | Firma final de `revokeAllSessions` (params `{client,clock}`) | Verificado en repo actual por design de Acceso; **re-verificar en apply** | Revocación de sesiones |

Ninguno bloquea la **aprobación de specs**; sí condicionan unidades concretas del apply.

---

## 10. Contratos con vecinos (resumen)

| Vecino | Contrato | Dueño |
|---|---|---|
| Entrega `0007` | Envelope v1 `{v, fields[]}` en `stock_units.payload_enc`; keyring único; `flattenForView` | Entrega descifra/renderiza; Admin produce |
| Checkout `0004` | Reserva `own_stock` (`reserved` + TTL) y `releaseStockForOrder` | Checkout |
| Catálogo `0003` | `catalog:price*` invalidable; A4/A-FX dueño de sus settings | Catálogo |
| Acceso `0002` | `getSession`, `revokeAllSessions`, rate-limit, codes | Acceso |
| Pagos `0005` | Estado `paid` y reembolsos | Pagos |
| Antifraude `0006` | `fraud_decisions` (cola) | Antifraude |
| Vemper `0008` | `provider_balance_last_usd`, sync | Vemper |

---

## 11. Conclusión de explore

- Existe un panel admin **completo en apariencia y vacío en datos**: 9 rutas mock, cero `src/app/api/`, cero capa de datos admin.
- El schema ya soporta **todo** el modelo de stock propio (lotes con `errors jsonb`, unidades con `payload_enc`/`content_hash`/estados, anulación con `void_reason`).
- Lo huérfano es acotado y de **alto riesgo**: inventario, pedidos, clientes, dashboard, consolidación de configuración.
- Las decisiones de producto del DEV (payload `{v,fields[]}`, HMAC con clave derivada, cancelación diferida, `0009` solo con evidencia) se registran en `spec.md`/`design.md`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias: `schema.sql`/`0001_baseline.sql`, `db/migrations/0002_sessions.sql`, `specs/{catalogo,checkout,pagos,antifraude,entrega-chat,vemper,acceso,cuenta}`, `src/lib/{session,db,errors,rate-limit,tokens}`, `src/app/(admin)/admin/**`, `src/features/admin/**`, `data/admin*.ts`, `data/order-confirmation.types.ts`.
