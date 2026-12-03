# Explore — Checkout (creación de pedido, reserva, expiración, acceso por token)

> Feature: `checkout` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> **Única escritura de esta fase (explore):** este archivo. Sin código de app, sin commits en este paso, sin tocar `src/`, `package.json`, `.cursor/`, `schema.sql`, Dokploy ni otros specs.  
> Dirección de dominio **YA CERRADA** por el DEV (no reabrir): precios solo `unit_price()` SQL; carrito = borrador cliente; invitado con enlace secreto; pedido nace `pending_payment`; expiración + reserva own_stock; sin cupones/fee; Pagos dueño de `pending_payment → paid`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

---

## Memoria previa consultada

- Engram MCP / CLI: no se usó como fuente de verdad en esta sesión fresca (pedido explícito: sesión nueva sin memoria del chat anterior). Fuente = repo + artefactos `specs/`.
- Artefactos leídos: `schema.sql`, `notes.md`, `specs/acceso/*`, `specs/catalogo/*`, `specs/base/STATUS.md`, `specs/checkout-ui/*`, `specs/checkout-pago/*`, `docs/*`, front `src/features/checkout/**`, `src/lib/{db,session,tokens,errors,rate-limit}/**`, `jobs-scheduling.md`, `topology.md`.
- `specs/pagos/`: **no existe**.

---

## CodeGraph

- Existe `.codegraph/`. Se usó MCP `codegraph_explore` (query checkout / pedido / getSession / stock).
- Hallazgo: **no hay** caso de uso de creación de pedido ni reserva de stock en `src/`. El grafo conecta UI mock.

## Blast radius (codegraph)

| Símbolo / archivo | Dependientes / nota |
|---|---|
| `CheckoutViewClient` (`src/features/checkout/components/checkout-view-client.tsx`) | Renderizado por `CheckoutPage`; orquesta `AccountStep`, `DiscountCode` (cupón mock DEMO10), `CheckoutOrderSummary`, CTA → `router.push("/checkout/pago")`. **Sin persistencia.** |
| `getOrderConfirmationById` (`data/order-confirmation.ts`) | Callers: `src/app/(shop)/pedido/[id]/page.tsx`. Fixture por id mock (`pnx-1001`…); **sin token hash.** |
| `getSession` (`src/lib/session/get-session.ts`) | Contrato Acceso entregado; Checkout lo consumirá. Guest = `null`. |
| `opaque-token` (`src/lib/tokens/opaque-token.ts`) | Helper reutilizable para `orders.access_token_hash` y (futuro) `conversations.access_token_hash`. |
| `CartPageBody` / carrito | Mock `cartViewMocks`; CTA a `/checkout`. Totales en centavos cliente — **conflicto** con Bs servidor. |
| Creación pedido / `stock_units` / `jobs` expire | **Cero callers** en app. Radio de blast al aplicar = módulos **nuevos** + reemplazo de mocks de checkout/pedido. |

---

## 1. Qué existe hoy (evidencia)

### Schema (fuente de verdad de pedidos)

| Pieza | Evidencia |
|---|---|
| `unit_price(...)` | `schema.sql` ~L62–71 — precio final Bs; promo + reseller + piso margen |
| `store_settings.reservation_ttl_minutes` | default 15 |
| `orders` | `buyer_type` guest\|customer\|reseller; `access_token_hash`; status incl. `pending_payment`/`expired`; `expires_at`; `currency=BOB`; `total = subtotal - discount_total` |
| `order_items` | snapshots + `input_data` jsonb; `fulfillment_status` incl. `reserved`/`cancelled` |
| `stock_units` | `available\|reserved\|delivered\|void`; índice available; comentario `FOR UPDATE SKIP LOCKED` |
| `v_variant_availability` | view disponibilidad efectiva |
| `jobs` | cola Postgres; `dedup_key` unique parcial pending/processing |
| `conversations` | `topic=order_issue` exige `order_id`; `access_token_hash` propio |
| `payments` | tabla existe; **Checkout no inserta** (contrato Pagos) |
| Soft-delete / grants | `notes.md`: orders nunca DELETE; allowlist DELETE app = `product_images`, `jobs`, `provider_requests` |
| Recuperar pedido | `notes.md` AC-E3: sin tabla; rotar últimos 10; respuesta genérica; rate limit |

### Migraciones

| Archivo | Estado |
|---|---|
| `db/migrations/0001_baseline.sql` | = schema baseline — **no editar** |
| `db/migrations/0002_sessions.sql` | Acceso — sessions + purge; grants app |
| `0003_*` | **Libre** — Checkout reserva `0003_checkout.sql` (aditiva) |

### Acceso (piso entregado)

| Pieza | Path | Estado |
|---|---|---|
| Pool | `src/lib/db/pool.ts` | OK |
| TX helper | `src/lib/db/with-transaction.ts` | OK |
| Token opaco | `src/lib/tokens/opaque-token.ts` | OK (timingSafeEqual) |
| Sesión | `src/lib/session/*` | Guest = `null`; admin intacto; **no** chequea `email_verified_at` |
| Errores | `src/lib/errors/*` | RFC 9457 + Action shape; codes base Acceso |
| Rate limit | `src/lib/rate-limit/memory-rate-limit.ts` | Map in-process; **1 réplica** documentada |
| Login | `src/lib/auth/login.ts` | Sin UI; no setea `email_verified_at` |

### Catálogo (contrato precio + input_schema)

| Pieza | Estado |
|---|---|
| `unit_price` solo SQL | Spec/design Catálogo — apply puede estar parcial; Checkout **debe** recalcular en TX con misma fórmula |
| `input_schema` v1 | Spec Catálogo: ≤6 campos; `text\|email\|textarea`; Zod server-only path `src/features/product-detail/lib/input-schema.v1.ts` |
| Zod en deps | `package.json` tiene `zod@4.6.7` |
| Archivo `input-schema.v1.ts` | **Ausente** en árbol al explore — Checkout debe crearlo si sigue ausente (mismas reglas v1; no inventar contrato) |
| `reseller_pct` | Acceso: guest/customer/admin display → 0; reseller → settings; admin DTO intacto |

### Front mock (prototipos previos — NO camino prod)

| Área | Evidencia |
|---|---|
| `/checkout` | `CheckoutViewClient` + cupón DEMO10 + draft in-memory |
| `/checkout/pago` + `/qr` | UI mock métodos/QR; sin API |
| `/pedido/[id]` | Fixture `getOrderConfirmationById` |
| Carrito | Mock; totales centavos; sin fee real |
| Specs | `specs/checkout-ui`, `specs/checkout-pago` = prototipo UI; **no** sustituyen esta feature `checkout` |

### Docs / runtime

| Pieza | Estado |
|---|---|
| `jobs-scheduling.md` | Nivel 2 = cola Postgres SKIP LOCKED; sin Redis; Next: no scheduler en `instrumentation.ts` |
| `topology.md` | Sin jobs corriendo; sin observabilidad vendor; presupuestos default job ≤20 queries / ≤30s; endpoint p95 ≤500ms |
| `specs/pagos/` | **No existe** → Checkout propone contrato `StartPaymentCommand` para reconciliar |

### Env correo

- `.env.example` menciona SMTP Gmail (comentado). **No** es canal adecuado para enlace-credencial (topes, reputación). Proveedor transaccional = decisión abierta (pregunta DEV).

---

## 2. Flujos conectados

| Flujo | Relación con Checkout | Disposición |
|---|---|---|
| Catálogo precio / disponibilidad | Checkout lee `unit_price` + `v_variant_availability` + `input_schema` | **EN SCOPE** (consumo); no CRUD catálogo |
| Acceso sesión / token / errores / RL | Reutilizar helpers | **EN SCOPE** (consumo) |
| Carrito UI | Borrador cliente → payload create order | **EN SCOPE** (cablear create; quitar cupón en apply) |
| Página pedido | Token → estado + polling | **EN SCOPE** |
| Recuperar pedidos | Rotar hash últimos 10 + email | **EN SCOPE** |
| Reclamar (entrada chat) | Crear conversación `order_issue` | **EN SCOPE** (solo alta; chat = otra fase) |
| Vincular pedido a cuenta | Tras email verificado | **EN SCOPE** use-case; setear `email_verified_at` = **diferido Acceso** |
| Pagos `pending_payment→paid` | Checkout llama puerto post-commit | **CONTRATO**; implementación adaptador = **diferido Pagos** |
| Billetera / wallet pay | Schema tiene método `wallet` | Invitado **rechazado** en Checkout; ejecución = Pagos |
| Entrega / Vemper / chat UI | — | **FUERA** |
| Cupón / fee servicio | UI mock tiene DEMO10 | **FUERA** (quitar; dominio cerrado sin cupones) |

---

## 3. Riesgo y complejidad

| Dimensión | Valor | Motivo |
|---|---|---|
| **Riesgo** | **ALTO** | Dinero (totales), reserva stock concurrente, token = credencial de acceso, expiración vs pago, email con secreto |
| **Complejidad de dominio** | **ALTA** | Máquina de estados parcial, outbox, idempotencia, tres buyer_types, guest vs sesión |
| **Tamaño de proceso** | **Grande** | Varios archivos/capas/flujos → pipeline completo de artefactos; propose omitible (dirección ya cerrada) |
| **Reversibilidad** | Código reversible; DDL `0003` aditiva (down dropea objetos nuevos); filas `orders` son historial (no DELETE) | — |
| **Nivel testing** | **Nivel 3** camino crítico + segundo eje (concurrencia stock/idempotency, tiempo expiry, contrato errores, invariante dinero) + mutation | — |

### Señales de seguridad situacional (presentes)

| Señal | Control |
|---|---|
| API pública (create, recover, poll, claim) | Rate limit IP (+ tope blando email en recover) |
| Cookie sesión | Ya `SameSite=lax` (Acceso) |
| Mutación crítica reintenteable | Idempotency key en create |
| Llamada externa (email) | Fuera de TX; timeout; outbox |
| Checkout e-commerce | Precio solo servidor; total cliente ≠ servidor → log seguridad; **sin** señal DevTools cliente (security.md prohíbe; ver STATUS pregunta) |
| Captcha | Skill seguridad **no** define captcha → pregunta abierta DEV |

---

## 4. Patrón detectado / gaps

**Patrón a seguir:** feature folders + `server-only` data/use-cases + pool/sesión Acceso + error-contract + Zod frontera + jobs tabla schema (sin Redis).

**Gaps a cerrar en apply (no en explore):**

1. Migración `0003`: `idempotency_keys`, índice `guest_email`, unique parcial conversación `order_issue` abierta, GRANT DELETE `idempotency_keys`.
2. Use-cases: create order, expire, recover, claim entry, link-to-account, get-order-by-token.
3. Worker jobs + barrido expiry + cleanup retention.
4. Puerto `TransactionalEmail` + adaptador (proveedor TBD).
5. Puerto `startPayment` (stub tipado / interfaz; adaptador Pagos diferido).
6. UI: quitar cupón; `/pedido/[token]`; polling; Bs servidor.
7. Tests nivel 3 + Stryker mutate set dinero/authz/expiry.
8. `input-schema.v1.ts` si ausente.

---

## 5. Nivel de tests hoy en flujos afectados

| Flujo | Cobertura hoy |
|---|---|
| Create order / reserva / expiry | **Cero** |
| Token order access | Helper Acceso testeado; **cero** binding a orders |
| Recover / claim / link | **Cero** |
| Checkout UI mock | Opt-out prototipo (build/smoke) — **no** sustituye nivel 3 |
| Acceso pool/session/RL | Suite Acceso (gated PG) — reutilizar harness |

---

## 6. Preguntas abiertas (no bloquean escritura de artefactos)

1. **Proveedor email transaccional** (Postmark recomendado vs Resend vs SES; Gmail SMTP descartado para enlace-credencial).
2. **Captcha** en create/recover (skill no lo nombra).
3. Conflicto documental DevTools en `constitution-fases.mdc` vs `security.md` (esta fase: **no** señal cliente).

---

## 7. Handoff a spec/design

- Dominio cerrado del DEV + decisiones técnicas del plan → spec con AC verificables nivel 3.
- Propose: **omitido** (dirección ya aprobada); checkpoint propose = N/A.
- Checkpoints **spec** y **design** quedan **pendientes de aprobación DEV** (marcados en STATUS); escritura de corrido sin esperar.
- Contrato Pagos propuesto → reconciliar cuando exista `specs/pagos/`.
- Diferidos máx. 3: adaptador Pagos; setear `email_verified_at` (Acceso); score antifraude entrega (Entrega).

📚 Referencias cargadas: `constitution-codigo.mdc`, `herramientas-detalle.mdc`, `database/schema/{schema.sql,notes.md}`, `database/runtime/topology.md`, `backend-reference/references/jobs-scheduling.md`, `backend-reference/references/security.md`, `error-contract/SKILL.md`, `specs/acceso/*`, `specs/catalogo/{explore,spec,design}.md`, codegraph_explore
)
