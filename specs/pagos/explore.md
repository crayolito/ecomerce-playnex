# Explore — Pagos y billetera (PlayNexStore)

> Feature: `pagos` · Fecha: 2026-12-03  
> **Enmienda stakeholders 2ª (misma fecha):** multi-moneda BOB/USD; reembolsos registrados **siempre** a wallet BOB cuando existe `user_id`; invitado = pregunta abierta **Q-GUEST-REFUND**.  
> **Única escritura:** `specs/pagos/`. Sin código / `schema.sql` / `package.json` / `.cursor` / editar `specs/antifraude/*`.

## Memoria / fuentes

- Catálogo enmienda 2ª: `specs/catalogo/*` (`0003`, `ResolvedUnitPrice`, sin `unit_price` en venta).
- Checkout: contrato vía `0004` (no carpeta `specs/checkout/` obligatoria en SDD; maquetas `checkout-pago` / `checkout-ui` en disco).
- Antifraude: `specs/antifraude/*` existe (`0006`) — **no editar** en esta sesión.
- Acceso: `0002_sessions` aplicado.

## CodeGraph — blast radius

| Área | Impacto |
|---|---|
| `PaymentMethodStep`, `/checkout/pago` | Métodos por `orders.currency` |
| Wallet UI | Ledger **solo BOB** |
| Webhooks Binance/QR | Firma + consulta oficial |
| Create order / precio variante | **FUERA** — Checkout + Catálogo |
| Antifraude consume `order.paid` | **FUERA** — conflicto documentado en STATUS |

---

## Dominio cerrado (enmienda 2ª)

1. `orders.currency` ∈ {BOB, USD} — columna/DDL dueño Checkout `0004`.
2. Mapeo: BOB → `qr_bob` \| `wallet` (wallet requiere `user_id`); USD → `binance_pay` únicamente.
3. `payments.currency = orders.currency`; `amount_expected` = total pedido en esa moneda (servidor).
4. **`amount_bob` NOT NULL** en payments — también pedidos USD (equivalente BOB al crear pago / confirmar, reglas en design).
5. Reembolso con `user_id`: **siempre** crédito wallet BOB — incluye pedidos USD:  
   `amount_bob = total_USD × orders.fx_rate_to_bob` congelado en compra, redondeo half-up 14,2. **Nunca** rate vivo ni `totalFee` USDT de Binance.
6. Invitado: **Q-GUEST-REFUND** (opciones A/B/C) → error tipado + sin ledger hasta decisión — diferido #2.
7. Binance: **no diferido** como stub — cliente real si credenciales; `is_enabled=false` sin creds; **prohibido** stub PAID.
8. QR: proveedor desconocido → puerto/adapter; v1 admin confirm manual + `audit_log`; adapter real diferido #1.
9. Evento `order.paid` en cola `post_payment` — interfaz estable para Antifraude.
10. Migración Pagos: **`0005`** (después Checkout `0004`, antes/Antifraude `0006` según orden acordado).

---

## Riesgo

| Eje | Valor |
|---|---|
| Tamaño | Grande |
| Riesgo | **ALTO** (dinero, webhooks, ledger, multi-moneda) |
| Testing | Nivel **3** + mutation |

---

## Flujos

| Flujo | Scope |
|---|---|
| Create/get payment por moneda | SÍ |
| Binance create + Query PAID + webhook RSA | SÍ (sin stub) |
| QR manual admin v1 | SÍ |
| Wallet purchase BOB | SÍ |
| Refund user → wallet BOB siempre | SÍ |
| Refund guest | Pregunta abierta |
| Consumir antifraude/entrega | NO |
| Columnas precio Catálogo | NO |

---

## Tensiones con vecinos

- `orders.currency` CHECK solo BOB en baseline — Checkout `0004`.
- Antifraude reject copy vs reembolso USD→wallet BOB — resolver en fase Antifraude.
- checkout-pago UI: PayPal/centavos — fuera de scope Pagos apply.

---

## Verdict

Dirección stakeholders cerrada salvo **Q-GUEST-REFUND**. Propose omitido.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**  
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**

📚 Referencias: [specs/catalogo/explore.md, specs/antifraude/STATUS.md, schema payments/orders, checkout-pago explore]