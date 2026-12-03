# Spec — Checkout (creación de pedido hasta pending_payment)

> Feature: `checkout` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> Fuentes: `specs/checkout/explore.md` + dominio cerrado DEV.  
> **Checkpoint aprobación DEV: PENDIENTE** (no bloquea escritura de design/tasks).  
> Sin código de app en este ciclo de specs.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314

---

## ⚠️ FLUJOS SIN COBERTURA HOY (se cubren en esta feature)

- Creación de pedido (guest/customer/reseller) + recalculo `unit_price` + validación stock/`input_data`: **sin tests** → suite nivel 3 + mutation.
- Reserva `own_stock` + expiración + liberación: **sin tests** → concurrencia PG + reloj inyectable + carrera vs `paid`.
- Acceso `/pedido` por token + recover + claim entry + link account: **sin tests** → IDOR + anti-enum + rate limit.
- Correo transaccional outbox: **sin tests** → job idempotente + payload limpio post-envío.
- UI mock checkout/pedido: opt-out prototipo → **reemplazo** con cableado real (sin deuda de cupón).

---

## Problema

El carrito y el checkout son mocks: precios en centavos cliente, cupón DEMO10, CTA a pago sin pedido en BD. El schema ya define pedidos en Bs, reserva de stock, token de acceso y cola `jobs`. Falta el camino servidor que: valida el borrador, recalcula totales, reserva, nace `pending_payment`, expone el pedido por enlace secreto, recupera pedidos, inicia el punto de entrada a reclamo, y expira liberando stock — sin ejecutar pagos ni entrega.

---

## Scope (MoSCoW)

### Must

1. **Create order** (guest | customer | reseller): Server Action / use-case; carrito = borrador; servidor recalcula con `unit_price()`; ignora precios/totales/rol/cupón del cliente; valida cantidades, `v_variant_availability`, `is_enabled`, `deleted_at`; valida `input_data` vs `input_schema` v1; nace `pending_payment` con `expires_at` desde `reservation_ttl_minutes`; reserva `own_stock` con `FOR UPDATE SKIP LOCKED`; encola expire + email en la misma TX; post-commit llama puerto `startPayment` (sin insertar `payments` aquí).
2. **Idempotencia** create: header/campo `Idempotency-Key` UUID; tabla `idempotency_keys` (migración 0003); misma key+hash → mismo pedido; misma key+otro body → `IDEMPOTENCY_CONFLICT`.
3. **Guest**: email confirmado dos veces (Zod); sin wallet; sin `reseller_pct`; solo hash en `access_token_hash`; enlace `/pedido/{token}`.
4. **Expire job**: cola Postgres (`jobs`); `UPDATE` condicional `pending_payment` + `expires_at <= now()` → `expired`; liberar stock reserved → available; ítems → `cancelled`; barrido de seguridad cada 5 min con advisory lock (≤20 por corrida).
5. **Get order by token**: timing-safe; allowlist campos; polling 5s solo en `pending_payment`; pause visibility; stop en terminal.
6. **Recover orders**: sin tabla nueva; rotar hash últimos 10; respuesta siempre genérica; rate limit; email con enlaces nuevos.
7. **Claim entry**: conversación `order_issue` idempotente (unique parcial abierta); token conversación; **sin** UI chat.
8. **Link order to account**: sesión + `email_verified_at` + mismo email; set `user_id` + `buyer_type`; sin recalcular snapshots; si no verificado → `EMAIL_NOT_VERIFIED`.
9. **Errores** error-contract; **rate limits** documentados; **audit_log** + security logs; **UTC** en API; reloj inyectable.
10. **Migración 0003** aditiva dbmate (no editar baseline).
11. **Tests nivel 3** + mutation en módulos dinero/authz/expiry; segundo eje concurrencia/tiempo/contrato/invariante.
12. **Retención**: cleanup `idempotency_keys` 24h; vaciar payload email post-send; DELETE jobs email `done` ≥24h.

### Should

- Presupuestos: create p95 ≤500ms (volumen actual vacío → medir en `playnex_test` con fixture ≥20 variantes); job expire ≤20 queries / ≤30s / batch ≤20.
- Observabilidad negocio vía `audit_log` + logs estructurados (sin vendor nuevo).
- UI: quitar cupón; resumen en Bs servidor; página pedido real.

### Won't

- Ejecución de pagos / webhooks / `payments` insert (fase Pagos).
- Entrega, Vemper, chat UI, billetera debit.
- Cupones / fee servicio.
- SSE (polling justificado).
- Editar `schema.sql` / `0001` / `.cursor/` / Dokploy desde este ciclo de specs.
- Setear `email_verified_at` (dueño Acceso).
- Score antifraude de entrega (dueño Entrega).

---

## Dominio cerrado (no negociar en apply)

| Tema | Regla |
|---|---|
| Moneda | Solo Bs (`BOB`) |
| Precio | Solo `unit_price()` en SQL dentro de la TX de create |
| `discount_total` | `0` (promo/reseller ya dentro de `unit_price`) |
| Cupón / fee | No |
| Cliente no confiable | Ignorar price/total/role del body; mismatch total → security log + total servidor |
| Guest | Sin wallet, sin reseller price |
| Token | Solo hash en BD; compare constante |
| Externals | Nunca HTTP dentro de TX |
| Pagos | Checkout dueño hasta `pending_payment` + expire; Pagos dueño → `paid` |

---

## Criterios de aceptación (verificables)

### C1 — Create order (nivel 3 — dinero)

**Funcionales**

1. Guest con email confirmado dos veces crea pedido `buyer_type=guest`, `user_id IS NULL`, `guest_email` set, `status=pending_payment`, `currency=BOB`, `discount_total=0`, `total=subtotal`, `expires_at = now + reservation_ttl_minutes`.
2. Customer autenticado: `buyer_type=customer`, `user_id` de sesión, `reseller_pct=0` en args de `unit_price`.
3. Reseller autenticado: `buyer_type=reseller`, `reseller_pct = store_settings.reseller_discount_pct` (si >0 y piso no aplasta → unit_price ≤ list).
4. Admin autenticado en tienda: DTO role `admin` intacto; para precio se trata como customer (`reseller_pct=0`).
5. Body con `unitPrice`/`total`/`role`/`coupon` distintos → **ignorados**; totales = SQL; si `clientTotal` presente y ≠ servidor → evento security log (pedido igual se crea con total servidor).
6. Variante `is_enabled=false` o `deleted_at` o producto no activo o `v_variant_availability.is_available=false` → error `VARIANT_UNAVAILABLE`; **cero** filas order.
7. `own_stock` con stock insuficiente para quantity → `INSUFFICIENT_STOCK`; rollback completo; **cero** `stock_units` reserved huérfanas.
8. `own_stock` OK → exactamente `quantity` unidades `reserved` con `order_item_id` y `reserved_until=expires_at`; item `fulfillment_status=reserved`.
9. `manual_chat|provider_*` disponibles → items `fulfillment_status=pending`; **cero** touch a `stock_units`.
10. `input_data` inválido vs schema v1 → `INPUT_DATA_INVALID` (422 + fields); cero order.
11. Guest + `methodCode=wallet` → `WALLET_NOT_FOR_GUEST` **antes** de persistir o **antes** de llamar Pagos (no crea pago wallet).
12. Misma `Idempotency-Key` + mismo request hash → mismo `orderId`/`publicCode` (no segundo pedido).
13. Misma key + body distinto → `IDEMPOTENCY_CONFLICT` (409).
14. Tras commit exitoso se encolaron jobs `order.expire` (`run_at=expires_at`) y email `order_access` en la misma TX (visibles en `jobs`).
15. Post-commit se invoca puerto `startPayment` **fuera** de TX; fallo del puerto no borra el pedido (recovery: pedido existe, pago reintentable por Pagos).
16. Quantity por línea > 20 → `VALIDATION_FAILED`.
17. Guest emails mismatch (confirm ≠ email) → `GUEST_EMAIL_MISMATCH`.

**Tests**

| # | Caso | Assert |
|---|---|---|
| T1 | Happy guest own_stock | order + reserved units + jobs |
| T2 | Happy customer | buyer_type customer |
| T3 | Happy reseller precio | unit_price args reseller_pct >0 cuando settings >0 |
| T4 | Client total mismatch | security log + total SQL |
| T5 | Unavailable variant | no order |
| T6 | Insufficient stock | rollback; units available |
| T7 | Concurrencia N=2 create misma última unidad | exactamente 1 success |
| T8 | Idempotency retry | same order |
| T9 | Idempotency conflict | 409 |
| T10 | input_data invalid | 422 INPUT_DATA_INVALID |
| T11 | Invariante | `line_total = unit_price * quantity`; `order.total = sum(line_total)` |

### C2 — Expire (nivel 3 — tiempo + concurrencia)

18. Reloj adelantado past `expires_at` + job expire → status `expired`; units reserved del pedido → `available` + `order_item_id NULL`; items `cancelled`.
19. Pedido ya `paid` → expire **no** cambia status ni libera stock (UPDATE 0 rows).
20. Dos workers concurrentes sobre mismo job/pedido → un solo efecto (SKIP LOCKED / update condicional).
21. Barrido: ≤20 pedidos vencidos por corrida; advisory lock → segunda corrida solapada no procesa.
22. Heartbeat log: start/end/count con `correlationId`.

**Tests:** reloj congelable; carrera expire vs marcar paid (simulado UPDATE paid); solapamiento barrido.

### C3 — Acceso por token + página

23. Token válido → DTO allowlist (publicCode, status, totals, expiresAt, items snapshots, **sin** failure_reason interno, **sin** hash).
24. Token inválido / corto / de otro pedido → `ORDER_NOT_FOUND` uniforme (anti-enum); timing-safe path.
25. `public_code` o uuid de order como path **no** autorizan (solo token opaco).
26. Polling endpoint rate-limited 60/min/IP; solo necesario mientras `pending_payment`.

**Tests:** IDOR token B sobre pedido A; length mismatch verify false; contract DTO.

### C4 — Recover

27. Email existente o no → **misma** respuesta genérica success.
28. Si hay pedidos: rotar `access_token_hash` de los **últimos 10** (por `guest_email` o user email vinculado); tokens viejos dejan de resolver.
29. Rate limit IP 5/hora → `RATE_LIMITED` + Retry-After; tope blando por email: no envía, respuesta genérica igual.
30. Email outbox `order_recovery` fuera de TX de rotación? → rotación + enqueue en TX; send fuera.

### C5 — Claim entry

31. Actor autorizado (token order o sesión dueña) crea/obtiene conversación `topic=order_issue` ligada al `order_id`; idempotente (segunda llamada mismo id).
32. Respuesta incluye path/token de entrada chat (**sin** implementar chat).
33. Rate limit 10/hora/IP (o user).

### C6 — Link to account

34. Sesión + `email_verified_at NOT NULL` + email == `guest_email` → set `user_id`, `buyer_type` según role actual (`customer`|`reseller`); snapshots intactos.
35. Sin verificación → `EMAIL_NOT_VERIFIED`.
36. Email distinto → `FORBIDDEN` / mismatch code estable.
37. Rate limit 10/hora/usuario.

### C7 — Errores, seguridad, retención, obs

38. Todos los errors públicos usan codes de la tabla abajo + `correlationId`.
39. Security log en: rate limit hit, token fail/IDOR, client total mismatch, authz denied.
40. Audit: ORDER_CREATED, ORDER_EXPIRED, ORDER_ACCESS_ROTATED, ORDER_LINKED, CONVERSATION_CLAIM_OPENED.
41. Cleanup job: DELETE `idempotency_keys` older 24h; DELETE `jobs` email done older 24h; clear email payload after successful send.
42. Nunca loguear plaintext token ni hash.

### C8 — Migración + tooling

43. `0003_checkout.sql` up/down en `playnex_test` (gated); grants DELETE solo `idempotency_keys` (+ allowlist previa intacta).
44. Mutation Stryker: mutate set `order totals/args`, `verify order token`, `expire conditional update` — mutantes de authz/dinero vivos = ❌.
45. `npm run sdd:verify` verde en apply; tests PG gated documentados.

### AC-MUT.1 / AC-PROC.1

- Mutation ejecutada sobre mutate set Checkout (o setup extendido desde Acceso).
- Gate `sdd-gate` sellado **antes** de apply de código (DEV `approve`).

---

## Códigos de error (contrato)

Reusar: `UNAUTHENTICATED`, `FORBIDDEN`, `RATE_LIMITED`, `VALIDATION_FAILED`.

Agregar:

| Code | HTTP | Cuándo |
|---|---|---|
| `IDEMPOTENCY_CONFLICT` | 409 | Misma key, otro body |
| `VARIANT_UNAVAILABLE` | 409 | No vendible |
| `INSUFFICIENT_STOCK` | 409 | own_stock corto |
| `INPUT_DATA_INVALID` | 422 | input_data vs schema |
| `GUEST_EMAIL_MISMATCH` | 422 | confirm ≠ email |
| `WALLET_NOT_FOR_GUEST` | 422 | guest+wallet |
| `EMAIL_NOT_VERIFIED` | 403 | link sin verify |
| `ORDER_NOT_FOUND` | 404 | token inválido (uniforme) |

---

## Rate limits

| Endpoint | Límite |
|---|---|
| Create order | 10 / 10 min / IP |
| Recover | 5 / hora / IP (+ tope blando email) |
| Poll status | 60 / min / IP |
| Claim | 10 / hora / IP |
| Link | 10 / hora / userId |

Asunción: **1 réplica** (mismo que Acceso). Multi-réplica = deuda explícita si escala.

---

## Contrato con Pagos (propuesto — reconciliar)

Ver `design.md` § puerto `startPayment`. Checkout **no** hace `pending_payment → paid`.

---

## Diferidos (máx. 3)

| # | Qué | Dueño | Disparador | Motivo |
|---|---|---|---|---|
| 1 | Adaptador real `startPayment` + insert `payments` | Pagos (`specs/pagos`) | Abrir fase Pagos y reconciliar tipo | Fuera de alcance; interfaz tipada sí entra |
| 2 | Setear `email_verified_at` (flujo verify email) | Acceso | Antes de que usuarios reales vinculen pedidos | Columna existe; Acceso no la setea hoy; use-case+test Checkout sí |
| 3 | Score antifraude entrega automática | Entrega | Antes de `delivered` | Esta fase no entrega; sin umbrales en `project.mdc` |

---

## Pedido incompleto / deuda aceptada

Ninguna deuda de producción stub/TODO dentro del Must. Diferidos arriba son los únicos.

**Preguntas DEV (no bloquean sellado de spec si se aceptan defaults del design):**

1. Proveedor email (recomendación Postmark).
2. ¿Captcha en create/recover? (default design: no, hasta que DEV elija proveedor).
3. Confirmar no-DevTools-signal (default: sí, alineado a security.md).

🔔 **Checkpoint:** aprobación formal de esta spec por el DEV — **PENDIENTE**.

📚 Referencias cargadas: `constitution-codigo.mdc`, `constitution-fases.mdc`, `error-contract/SKILL.md`, `backend-reference/references/security.md`, `backend-reference/references/jobs-scheduling.md`, `database/SKILL.md` (señal migración), `mutation-testing/SKILL.md` (señal nivel 3), `test-infra/SKILL.md` (señal PG), `explore.md`
)
