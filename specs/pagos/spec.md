# Spec — Pagos y billetera

> Feature: `pagos` · Fecha: 2026-12-03  
> Blast: `specs/pagos/explore.md` (enmienda multi-moneda).  
> **🔔 Checkpoint aprobación DEV: PENDIENTE** (gate **sin sellar**).  
> Camino crítico nivel 3. Opt-out prototipo **prohibido**.

---

## ⚠️ FLUJOS SIN COBERTURA

- Cobro/webhook/ledger/carreras: sin tests → suite nivel 3 nueva.  
- Adapters Binance/QR: gated a preguntas abiertas.  
- Consumir `order.paid` / antifraude / entrega: **fuera**.  
- Crear pedido / columnas precio: **fuera** (Checkout / Catálogo).

---

## Problema

Hay maqueta de pago y DDL de payments/wallet, pero no cobro real ni transición `pending_payment`→`paid` con evento post-pago. Stakeholders reemplazan “todo en Bs”: el pedido lleva moneda; el pago confirma en **esa** moneda; BOB y USD usan métodos distintos.

## Scope (MoSCoW)

### Must

1. **Contrato Checkout (reconciliar)**  
   Checkout dueño hasta `pending_payment` y de columnas de order (incl. `currency`, totales en moneda del pedido, snapshots). Pagos: `pending_payment` → `paid` \| `expired`. No redefine precios de variante (Catálogo).

2. **Moneda ↔ método**  
   | Moneda pedido | Métodos permitidos |  
   |---|---|  
   | `BOB` | `qr_bob`, `wallet` (wallet solo con `user_id`) |  
   | `USD` | `binance_pay` únicamente |  
   - Pedido USD: **rechazar** wallet (`FORBIDDEN` / code tipado).  
   - Listar solo métodos `is_enabled` compatibles con la moneda del pedido. PayPal fuera.  
   - Admin enable métodos = fuera; código solo lee `is_enabled`.

3. **Crear pago**  
   - Pedido `pending_payment` no expirado + authz + método habilitado y compatible.  
   - `payments.currency = orders.currency`.  
   - `amount_expected` = total del pedido **en esa moneda** (server; nunca confiar en cliente).  
   - `amount_bob`: ver design (aditivo). Cambios de precio de catálogo **no** afectan pedidos existentes (Pagos solo lee el order congelado).  
   - ≤1 abierto `created|pending` por pedido. Rate limit.

4. **Consultar pago** — allowlist; sin secretos; rate limit.

5. **Confirmación externa** (tras adapter)  
   - Webhook: raw body + firma → `webhook_events` solo si válida.  
   - Disparador → **consulta oficial**; confirmar si `amount_received` coincide con `amount_expected` / total pedido **en la moneda del pedido**.  
   - Replay idempotente. Poll backup backoff+jitter.  
   - OK → `confirmed` + `paid` + evento `order.paid` misma TX.

6. **Wallet (solo BOB)**  
   - TX: lock order+wallet; `purchase_debit`; confirmed; paid; evento. Sin HTTP.  
   - Guest / pedido USD: rechazo antes de TX.

7. **Expiración** — job en `expires_at` → order/payments expired (UTC, clock inyectable).

8. **Bordes**  
   - Pago tardío post-`expired`: no `paid`; no evento entrega.  
     - Pedido BOB + user: refund `wallet` + un `refund_credit`.  
     - Invitado: `original_method` requested.  
     - Pedido USD: ver pregunta **Q-USD-REFUND** (default seguro: `original_method`; **no** acreditar wallet BOB sin regla).  
     - `needs_attention` + audit.  
   - Monto distinto → `mismatch` + refund path; no ocupa unique confirmed.  
   - Carreras: un confirmed; un débito; perdedor con fondos → refund.  
   - `purchase_reversal` solo si debit sin paid. Sin HTTP `admin_adjustment`.

9. **Reembolsos + admin**  
   - Un crédito ledger por refund.  
   - Única acción admin: completar `original_method` → `done` + audit.  
   - Ledger visible en billetera (paginado).

10. **Evento `order.paid` (punto de extensión antifraude)**  
    Al paid, insert job (interfaz Pagos — **estable**):  
    - `queue`: `post_payment`  
    - `type`: `order.paid`  
    - `dedup_key`: `order.paid:<orderId>`  
    - `payload`: `{ orderId, paymentId, paidAt, currency, amount }` (amount = confirmado en moneda del pedido; `paidAt` ISO UTC)  
    Pagos **no** escribe `fulfilling` ni encola `fulfillment`.  
    Una fase posterior (Antifraude) puede consumir este evento y decidir entregar ya / demora / retenido **antes** de iniciar entrega, **sin** cambiar esta interfaz. `specs/antifraude/` aún no existe — solo el punto de extensión.

11. **Tick** — `POST /api/internal/jobs/tick` + `CRON_SECRET` timingSafeEqual; expire/poll/retención; no consume `post_payment` ni fulfillment.

12. **Retención** — no borrar `webhook_events`; a 90d `raw_body`→`[redacted]`; jobs done borrables con data-safety / go-live dump.

13. **Migración Pagos (provisional `0005`)**  
    Aditiva dbmate. Orden provisional: Acceso → Catálogo-precios → Checkout → **Pagos** → Antifraude. No editar `0001`/`0002`. No tocar columnas de precio (Catálogo) ni de orders salvo lo estrictamente necesario vía contrato Checkout ya migrado.  
    Incluye índices open/reversal + cambio aditivo `amount_bob`/currency (design).

14. **UI conformidad** — `/checkout/pago` (+ `/qr` si BOB/qr); métodos según moneda; wallet solo BOB+sesión; tokens; errores catálogo.

15. **Seguridad** — sin bodies/secretos en logs; error-contract; rate limit; UTC; montos solo server.

### Should

- Codes `PAYMENT_*` / `WALLET_*` / `CURRENCY_METHOD_MISMATCH` / etc.  
- Heartbeat tick.  
- `data-testid` preservados donde aplique.

### Won't

- Crear pedido, stock, columnas precio variante, `exchange_rates` admin.  
- Diseñar antifraude / entrega / Vemper / chat.  
- Recarga wallet / admin_adjustment HTTP.  
- Stubs productivos de pasarelas.  
- Cron Dokploy desde agente.  
- Dependencia de descuentos/comisión/margen pendientes de stakeholders.

---

## Preguntas abiertas (DEV)

| ID | Tema | Opciones / notas |
|---|---|---|
| **Q-firma** | Firma webhook Binance | A RSA-SHA256+certs / B HMAC — una sola |
| **Q-QR** | Proveedor QR Bs | OpenBCB / ATC / otro+doc / ninguno aún |
| **Q-USD-USDT** | Etiqueta moneda Binance | Pedido `USD` vs settlement `USDT` en provider — cómo se nombra en `payments.currency` / seed |
| **Q-USD-REFUND** | Reembolso pedido USD (Binance) | Default propuesto: solo `original_method` manual. **¿Acreditar wallet BOB?** No sin regla explícita |
| **Q-CAT-DISC** | Descuentos variante / reseller global / comisión Vemper / piso margen | No asumir; Catálogo; Pagos no depende |
| **Q-RECON** | Disco Catálogo/Checkout aún “unit_price / solo Bs” | Confirmar enmienda Catálogo aterrizada y reconciliar shapes |

---

## Criterios de aceptación

### Contrato / migración

1. **AC-C1** Migración Pagos aditiva (provisional `0005_*`); no edita `0001`/`0002`; no inventa `0003`/`0004` ajenos.  
2. **AC-C2** Índices: ≤1 pago abierto/pedido; ≤1 `purchase_reversal`/payment.  
3. **AC-C3** Evento `order.paid` con cola `post_payment` y payload con `currency`+`amount`.  
4. **AC-C4** Design documenta cambio aditivo `amount_bob`/currency y RECONCILIAR Checkout/Catálogo.

### Moneda / create

5. **AC-M1** Pedido BOB: create solo `qr_bob`\|`wallet`; USD: solo `binance_pay`.  
6. **AC-M2** Wallet sobre pedido USD → rechazo tipado.  
7. **AC-M3** `payments.currency` = `orders.currency`; `amount_expected` = total pedido en esa moneda (server).

### Wallet / confirm / idempotencia

8. **AC-P2** Wallet BOB OK → TX paid + debit + job.  
9. **AC-P3** Doble gasto concurrente: un paid.  
10. **AC-W1–W5** Firma inválida; replay; mismatch en **moneda del pedido**; un confirmed; un job dedup.  
11. **AC-E1–E2** Expire; late payment sin paid + refund path (USD sin wallet credit hasta Q-USD-REFUND).

### Refunds / UI / jobs / tests

12. **AC-R1–R3** Un crédito/refund; admin audit; ledger UI BOB.  
13. **AC-U1–U3** Métodos por moneda; QR BOB; errores no crudos.  
14. **AC-J1–J3** Tick auth; lock; retención.  
15. **AC-T1–T3** Suite nivel 3 + mutation montos/idempotencia/firma/débito + clock.  
16. **AC-S1–S2** Logs limpios; allowlist writes.

---

## Testing

| Flujo | Nivel |
|---|---|
| Matriz moneda↔método | 2–3 |
| Wallet BOB + paid + job | **3** |
| Confirm monto en moneda pedido | **3** + mutation |
| Carreras | **3** BD |
| USD sin wallet / refund path | **3** |
| UI | gate visual + build |

---

## Paths en scope (apply futuro)

- `db/migrations/0005_pagos.sql` (nombre provisional)  
- `src/features/payments/**`, webhooks, tick  
- `src/app/(shop)/checkout/pago/**`, checkout feature cableado  
- billetera lectura + admin refund mínimo  
- tests + Stryker acotado  
- `.env.example` nombres  
- `specs/pagos/**`

---

## Diferidos (≤3)

| # | Qué | Fase dueña | Disparador |
|---|---|---|---|
| 1 | Adapter Binance | pagos | Q-firma (+ Q-USD-USDT) + creds |
| 2 | Adapter QR | pagos | Q-QR + creds |
| 3 | Consumir `order.paid` (gate → entrega) | antifraude / entrega | Esas fases |

---

## Aprobación

- Spec/design: **PENDIENTE DEV**  
- Gate approve: **NO sellar** en esta enmienda.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: [constitution-codigo/fases, explore.md, schema payments, specs/catalogo disco, specs/checkout, error-contract, data-safety, jobs-scheduling, mutation-testing]
