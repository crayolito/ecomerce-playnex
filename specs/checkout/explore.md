# Explore — Checkout (ENMIENDA alineación 2026-12-03)

> Feature: `checkout` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03
> **Enmienda de alineación (misma fecha):** columna única `orders.fx_rate_to_bob`, FX ausente = `FX_RATE_MISSING`, Turnstile también en recuperar pedidos, snapshots de `order_items` explicitados.
> Propose **omitido**. Engram no usado. Handoff → `sdd-spec`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

## CodeGraph / blast
Sin create-order/reserve/expire en `src/`. Consume Acceso (`getSession`, pool, token, RL) + Catálogo `ResolvedUnitPrice` + puerto Pagos. UI mock `CheckoutViewClient` (cupón DEMO10) a reemplazar.

## Invalidación
| Previo | Enmienda |
|---|---|
| Solo BOB | BOB\|USD + freeze |
| `unit_price()` + reseller% | `ResolvedUnitPrice` MANUAL\|DERIVADO (Catálogo); sin descuentos variante/fechas/% |
| Mig Checkout `0003` | Checkout **`0004`** (Acceso 0002 aplicada; Catálogo 0003; Pagos 0005; Antifraude 0006) |
| Pagos no existe | `specs/pagos/` SÍ; Pagos emite `order.paid`; Checkout no |
| Captcha solo create guest | Turnstile Must **create guest + recuperar pedidos** |
| DevTools abierto | Sin DevTools |
| Congelado solo Bs | Freeze currency, total, unitarios, `price_audience`, **`orders.fx_rate_to_bob`** (siempre, también BOB) |

## Schema hoy
`orders.currency` CHECK solo BOB; faltan `price_audience` / `fx_rate_to_bob`. `0002_sessions` aplicada. Checkout reserva `0004_checkout.sql`. No existe `orders.total_usd` (el monto vive en `orders.total`, en `orders.currency`).

## Contratos cruzados (alineados)
| Spec | Disco | Checkout |
|---|---|---|
| Catálogo | ResolvedUnitPrice + mig `0003` (manual/derivado) | Consume DTO; re-resuelve en TX; admin FX muestra aviso si no hay tasa |
| Pagos | `0005`; `CURRENCY_METHOD_MISMATCH`; `order.paid` en `post_payment` | Puerto tipado; no emite evento; congela `orders.fx_rate_to_bob` que Pagos usa para refund BOB |
| Antifraude | Lee `orders.fx_rate_to_bob` congelada (no tasa viva) | Provee la columna en `0004`; `0006` la consume |

## Flujos
EN: create/expire/recover/claim/link/get, Turnstile (create guest + recover), StartPaymentPort post-commit.
FUERA: paid, order.paid emit, order.release, entrega, cupón, DevTools.

## Riesgo ALTO · nivel 3 + mutation totales/moneda/idempotencia

## Diferidos (3)
1. Adapter Pagos real + order.paid — Pagos
2. email_verified_at — Acceso
3. Consumir order.release — Entrega

## Cerrado (enmienda correo + captcha 2026-12-03)
- Email: **Gmail SMTP** implementa el puerto `TransactionalEmail` (envío post-commit). Variables verificadas en `.env.example`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`. From distinto de `SMTP_USER` = **NO VERIFICADO**. Riesgo Gmail aceptado (topes diarios, app password, entregabilidad); migrar a proveedor transaccional = diferido #2 de `specs/cuenta`.
- Captcha: **Cloudflare Turnstile** Must (guest create + recover). Verify: `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` → `CAPTCHA_FAILED`. Nombres de variables site/secret = **NO VERIFICADO** (no están en `.env.example`); sin secret ⇒ falla cerrada.

## Abiertas DEV
- Reembolso invitados: **RESUELTA** por Pagos (=`original_method` manual), dueño Pagos; no es pregunta de Checkout.

📚 Referencias: constitution-codigo, herramientas-detalle, database schema/notes, jobs-scheduling, security, specs cruzados, codegraph
