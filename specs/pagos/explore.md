# Explore — Pagos y billetera

> Feature: `pagos` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> **Enmienda stakeholders (misma fecha):** multi-moneda BOB/USD; deja de valer “todo en Bs” / confirmación solo contra total BOB.  
> **Única escritura:** `specs/pagos/`. Sin código de app / `package.json` / `schema.sql` / `.cursor/` / Dokploy / otros specs.  
> Dinero = camino crítico nivel 3: **opt-out de prototipo no vale**.

---

## Memoria previa consultada

- Engram MCP **no** disponible. Fuente de verdad = artefactos + repo.
- Leídos: `specs/catalogo/*`, `specs/checkout/*` (existe en disco), `specs/acceso/*`, `specs/base/*`, `specs/checkout-pago/*`, schema, `src/`.
- `specs/antifraude/` **no existe** aún.

---

## Lectura Catálogo (disco 2026-12-03) vs instrucción DEV

| En disco `specs/catalogo/*` | Instrucción DEV / stakeholders (fuente de verdad de **precios**) |
|---|---|
| Precio único vía SQL `unit_price(...)` | **4 precios** editables por variante: cliente BOB, cliente USD, revendedor BOB, revendedor USD |
| Todo en Bs; Won’t `exchange_rates` / FX UI | `auto_convert` opcional: BOB = USD × `exchange_rates` (server, al leer/comprar; **sin** BOB almacenado a recalcular) |
| Sin selector de moneda | Usuario elige **BOB \| USD**; precio = rol + moneda |
| Checkout/pagos fuera de scope Catálogo | Catálogo **dueño** de columnas de precio; Pagos **no** las redefine |

**Implicación Pagos:** no inventar ni especificar columnas de precio de variante. Consume el **pedido ya congelado** por Checkout (montos/moneda del order). Si el disco de Catálogo aún no refleja la enmienda → **RECONCILIAR** cuando aterrice; el contrato operativo de Pagos es el modelo stakeholder + Checkout.

**No asumir (pregunta abierta stakeholders, diseño sin depender):** descuentos por variante, descuento global revendedor, comisión sobre costo Vemper, piso de margen.

---

## CodeGraph — blast radius

| Símbolo / path | Impacto |
|---|---|
| `PaymentMethodStep` / QR views | EN SCOPE — métodos según **moneda del pedido**; sin PayPal |
| `AccountWallet` / header saldo | EN SCOPE lectura — ledger **solo BOB** |
| `getSession` / TX / errors / rate-limit | Reuso Acceso |
| Creación pedido / snapshots precio | **FUERA** — Checkout (+ Catálogo al comprar) |
| Consumir entrega / Vemper | **FUERA** — Entrega; antifraude interpone gate **después** del evento Pagos |
| Admin completo | **FUERA** salvo completar refund `original_method` + audit |

---

## Resumen de 10 líneas

1. Baseline: `payments` con `currency`, `amount_expected`/`received`, `amount_bob` NOT NULL, `rate_to_bob`; wallet ledger solo BOB; `orders.currency` CHECK = `BOB` hoy (Checkout deberá abrir USD).
2. Migraciones aplicadas: `0001`, `0002`. Orden provisional **no aplicado:** Acceso → Catálogo-precios → Checkout → **Pagos** → Antifraude.
3. Reserva Pagos: migración aditiva provisoria **`0005`** (números provisionales; nada aplicado).
4. Existe `specs/checkout/` en disco (aún “todo Bs” / `unit_price`) → reconciliar moneda/total.
5. UI pago = maqueta; opt-out prototipo invalidado.
6. Acceso: pool, TX, sesión, RFC 9457, rate-limit.
7. Métodos: `binance_pay`, `qr_bob`, `wallet` (disabled default). Mapeo pago: **BOB→qr_bob|wallet**; **USD→binance_pay**; USD **sin** wallet.
8. Invariantes: un confirmed/pedido; ref única; ledger append-only.
9. Sin credenciales pasarela; Binance docs OK; QR Bs sin proveedor elegido.
10. `specs/antifraude/` ausente — Pagos solo deja **punto de extensión** del evento `order.paid`.

---

## Propiedades del cambio

| Eje | Valor |
|---|---|
| Tamaño | Grande |
| Riesgo | **ALTO** |
| Dominio | Alta — multi-moneda + ledger BOB + webhooks |
| Testing | Nivel **3** + 2º eje + mutation |
| Opt-out prototipo | Prohibido |

---

## Dominio cerrado (esta enmienda)

- Pedido tiene moneda propia (`BOB` \| `USD`) — columnas de order: **Checkout**.
- Pago: monto + moneda propios; confirmar vs pedido **en su moneda** (numeric; cero float).
- BOB → `qr_bob` y/o `wallet` (wallet solo BOB, solo user_id). USD → `binance_pay` únicamente.
- Wallet atómico con `paid` + job; sin HTTP en TX.
- Webhook firma raw body → consulta oficial; poll backup.
- Al `paid`: emitir evento `order.paid` (interfaz fija); **no** iniciar entrega.
- Extensión antifraude: el consumidor del evento puede gatear (ya / demora / retenido) **antes** de fulfillment, sin cambiar lo que Pagos inserta.

---

## Flujos

| Flujo | Disposición |
|---|---|
| Create/get pago según moneda pedido | EN SCOPE |
| Confirm / expire / mismatch / late | EN SCOPE |
| Wallet BOB + ledger UI | EN SCOPE |
| Refund BOB→wallet; guest→original_method | EN SCOPE |
| Refund USD Binance | EN SCOPE path `original_method`; **crédito wallet BOB = pregunta abierta** |
| UI `/checkout/pago` (+ QR si BOB) | EN SCOPE conformidad |
| Migración aditiva Pagos | EN SCOPE |
| Columnas precio variante / FX admin | FUERA (Catálogo) |
| Snapshots order / create order | FUERA (Checkout) |
| Gate riesgo / entrega | FUERA (Antifraude / Entrega) |

---

## Proveedores (sin inventar)

- **Binance Pay:** create + query oficiales; firma saliente HMAC-SHA512; webhook RSA vs HMAC = **Q-firma** abierta. Camino natural = cobro **USD** (seed schema USDT — alinear etiqueta USD/USDT con DEV).
- **QR Bs:** OpenBCB / ATC / otro — **Q-QR** abierta; sin cliente hasta elección.

---

## Jobs / evento

Tabla `jobs` existente. Tick interno + poll + expire + retención.  
Evento al paid: ver design (cola `post_payment`, no `fulfillment` directo).

---

## Diferidos (≤3)

1. Adapter Binance productivo — disparador: Q-firma (+ creds; moneda USD/USDT cerrada con Catálogo/Checkout).  
2. Adapter QR Bs — disparador: Q-QR + creds.  
3. Consumir `order.paid` (gate antifraude → entrega) — fases **antifraude** / **entrega**.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: [constitution-codigo, herramientas-detalle, codegraph checkout/pago, schema.sql payments/wallet/jobs/orders, specs/catalogo/* (disco aún unit_price), specs/checkout/*, specs/acceso/*, jobs-scheduling, data-safety, docs Binance/OpenBCB/ATC]
