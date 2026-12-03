# Tasks — Checkout

> Feature: `checkout` · Orden de apply. **No** escribir código hasta: (1) DEV apruebe spec+design, (2) `sdd-gate.mjs approve` sellado.  
> Checkpoints spec/design: **PENDIENTES** (marcados en STATUS).  
> Paths según `design.md`. Verificar API Zod 4 en `node_modules` al codear.  
> Prohibido: stubs/mocks de producción que fingen `paid`; editar baseline/`schema.sql`/`.cursor/`/Dokploy/`package.json` salvo deps explícitas aprobadas (email SDK tras OK proveedor).

---

## Preflight (antes de U1)

- [ ] **P0 — Aprobaciones** — Spec + design aprobados por DEV; gate `sdd-gate approve` para paths checkout/migrations.  
- [ ] **P1 — Preguntas** — Proveedor email (default Postmark); captcha sí/no (default no); confirmar no-DevTools. Si email OK → permitir dep SDK en apply.  
- [ ] **P2 — Dependencias Acceso** — `getPool`, `withTransaction`, `getSession`, `opaque-token`, errors, rate-limit en `main`.  
- [ ] **P3 — Catálogo precio** — Si existe `unit-price-args.ts` reutilizar; si no, implementar en checkout y documentar handoff.  
- [ ] **P4 — Zod** — `zod` en dependencies (hoy 4.6.7). Crear `input-schema.v1.ts` si ausente (reglas Catálogo spec, sin cambiar contrato).

---

## Unidad 0 — Codes + input_schema + migración 0003

**Flujos:** contrato errores; DDL idempotency/indexes.

1. [ ] **Error codes** — Extender `src/lib/errors/codes.ts` (+ titles/status): `IDEMPOTENCY_CONFLICT`, `VARIANT_UNAVAILABLE`, `INSUFFICIENT_STOCK`, `INPUT_DATA_INVALID`, `GUEST_EMAIL_MISMATCH`, `WALLET_NOT_FOR_GUEST`, `EMAIL_NOT_VERIFIED`, `ORDER_NOT_FOUND`. Tests shape. AC C7.38.

2. [ ] **`input-schema.v1.ts`** — Si falta: `src/features/product-detail/lib/input-schema.v1.ts` server-only; reglas v1 Catálogo; tests validador; helper `parseInputData(schema, data)`. AC C1.10.

3. [ ] **Migración `0003_checkout.sql`** — Tabla `idempotency_keys` + indexes + unique conversación open order_issue + grants DELETE idempotency (prod/qa IF EXISTS). Down limpio. Test textual + apply/rollback gated `playnex_test`. AC C8.43.  
   _Commit:_ `feat(checkout): migración 0003 idempotency e índices`

---

## Unidad 1 — DAL stock/orders + create order (núcleo dinero)

**Flujos:** create guest/customer/reseller; reserva; idempotencia.

4. [ ] **Repos stock** — `reserveOwnStock(client, variantId, qty, orderItemId, reservedUntil)` con `FOR UPDATE SKIP LOCKED`; `releaseStockForOrder(client, orderId)`. Tests unit SQL builders + integración gated.

5. [ ] **Repo orders** — insert order + items snapshots; load by token hash; rotate hashes. Allowlist columns.

6. [ ] **Idempotency store** — begin/commit helpers; conflict detection by request_hash.

7. [ ] **`unit-price-args` + query** — args por rol; SQL `unit_price(...)`; **cero** fórmula TS de precio. Clock inyectable para promo window.

8. [ ] **Create schema Zod** — items (variantId, quantity≤20, inputData), guestEmail+confirm, idempotencyKey UUID, optional clientTotal, methodCode.

9. [ ] **Use-case `createOrder`** — TX completa design §flujo; security log mismatch; enqueue jobs; **no** HTTP in TX; post-commit `startPayment` port. Guest wallet reject. AC C1.1–17.

10. [ ] **Tests nivel 3 create** — T1–T11 spec (incl. concurrencia stock, idempotency, invariante). Gated PG documentado.  
    _Commit:_ `feat(checkout): create order con unit_price reserva e idempotencia`

---

## Unidad 2 — Expire + worker + sweep + cleanup

11. [ ] **`expireOrder`** — UPDATE condicional; release stock; cancel items; audit. AC C2.18–19.

12. [ ] **Job claim worker** — `FOR UPDATE SKIP LOCKED` on `jobs`; handlers `order.expire`, `email.order_access`, `email.order_recovery`; clear email payload on success.

13. [ ] **Cron routes** — `/api/cron/order-expire`, `order-sweep` (≤20, advisory lock), `checkout-cleanup` (idempotency 24h, jobs done 24h). Bearer secreto timing-safe. AC C2.20–22, C7.41.

14. [ ] **Tests tiempo + carrera paid vs expire + solapamiento sweep.**  
    _Commit:_ `feat(checkout): expiración de pedidos y workers jobs`

---

## Unidad 3 — Token access, recover, claim, link

15. [ ] **`getOrderByToken`** — timing-safe; DTO allowlist; `ORDER_NOT_FOUND` uniforme. AC C3.

16. [ ] **`recoverOrders`** — genérico; rotate 10; enqueue recovery; RL. AC C4.

17. [ ] **`claimOrderEntry`** — conversación idempotente; token conversación; sin messages. AC C5.

18. [ ] **`linkOrderToAccount`** — verified email; buyer_type; RL. AC C6.

19. [ ] **Actions + RL wiring** — create/recover/claim/link/status con limits spec.  
    _Commit:_ `feat(checkout): acceso por token recover claim y link`

---

## Unidad 4 — Email port + payment port

20. [ ] **`TransactionalEmail` port** + adapter (Postmark u OK DEV). Env vars en `.env.example` **sin secretos**. Timeout. Tests con fake port (no mock prod).

21. [ ] **`StartPaymentPort`** + implementación no-op tipada que **no** marca paid (documentar RECONCILIAR Pagos). Contract test del tipo `StartPaymentCommand`. Guest+wallet ya rechazado en create.  
    _Commit:_ `feat(checkout): puertos email y startPayment`

---

## Unidad 5 — UI checkout + página pedido + polling

22. [ ] **Checkout UI** — quitar cupón/DEMO10; cablear create action; mostrar errores por `code`; Bs servidor; redirect a `/pedido/[token]` (o payment hint).

23. [ ] **Página `/pedido/[token]`** — server load by token; estados; sin usar public_code como credencial; timezone display UTC + `America/La_Paz`.

24. [ ] **Polling cliente** — 5s si `pending_payment` y visible; stop terminal; RL server 60/min.  
    _Commit:_ `feat(checkout): UI pedido por token y polling`

---

## Unidad 6 — Observabilidad + mutation + verify

25. [ ] **Audit + security logs** — eventos C7.39–40; cero tokens en logs.

26. [ ] **Stryker** — extender config; mutate set totales/args, verify token order, expire conditional. AC-MUT.1.

27. [ ] **Suite `tests/checkout/**` + script npm** (si hace falta, con OK package.json) `test:checkout`.

28. [ ] **`npm run sdd:verify`** verde; documentar gated PG; actualizar `topology.md` jobs **solo si DEV autoriza** tocar runtime notes (preferible en archive).  
    _Commit:_ `test(checkout): mutation y suite nivel 3`

---

## Orden sugerido de PRs

| PR | Unidades | Nota |
|---|---|---|
| PR1 | U0–U1 | DDL + create (camino crítico) |
| PR2 | U2 | expire/workers |
| PR3 | U3–U4 | access + ports |
| PR4 | U5–U6 | UI + mutation/verify |

---

## Fuera de tasks (diferidos)

1. Adaptador Pagos real → fase `pagos`.  
2. Set `email_verified_at` → fase Acceso.  
3. Score antifraude entrega → fase Entrega.

📚 Referencias: `spec.md`, `design.md`, `mutation-testing/SKILL.md`, `test-infra/SKILL.md`, `database/SKILL.md`, `error-contract/SKILL.md`
)
