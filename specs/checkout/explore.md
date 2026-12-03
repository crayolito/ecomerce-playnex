# Explore — Checkout (ENMIENDA stakeholders 2026-12-03)

> Feature: `checkout` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> **INVALIDA** dirección previa (solo BOB, `unit_price()` SQL, mig `0003`, “`specs/pagos/` no existe”).  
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
| Captcha abierto | Turnstile Must guest create+recover |
| DevTools abierto | Sin DevTools |
| Congelado solo Bs | Freeze currency, total, unitarios, `price_audience`, `fx_rate_usd_bob` |

## Schema hoy
`orders.currency` CHECK solo BOB; faltan `price_audience` / `fx_rate_usd_bob`. `0002_sessions` aplicada. Checkout reserva `0004_checkout.sql`.

## Contratos cruzados (no editar)
| Spec | Disco | Checkout |
|---|---|---|
| Catálogo | autoConvert + mig doc 0002 | MANUAL\|DERIVADO + mig 0003; consume DTO |
| Pagos | 0005; CURRENCY_METHOD_MISMATCH; order.paid post_payment | Puerto tipado; no emite evento |
| Antifraude | FX vigente al score | Debe leer `orders.fx_rate_usd_bob` |

## Flujos
EN: create/expire/recover/claim/link/get, Turnstile, StartPaymentPort post-commit.  
FUERA: paid, order.paid emit, order.release, entrega, cupón, DevTools.

## Riesgo ALTO · nivel 3 + mutation totales/moneda/idempotencia

## Diferidos (3)
1. Adapter Pagos real + order.paid — Pagos  
2. email_verified_at — Acceso  
3. Consumir order.release — Entrega  

## Abiertas DEV
- Email: Postmark recomendado vs Resend vs SES  
- Reembolso invitados A original_method / B wallet tras link BOB / C datos email  

📚 Referencias: constitution-codigo, herramientas-detalle, database schema/notes, jobs-scheduling, security, specs cruzados, codegraph
