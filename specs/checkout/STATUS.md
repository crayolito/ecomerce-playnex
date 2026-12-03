# STATUS — Checkout (ENMIENDA 2026-12-03)

## Estado
| Artefacto | Estado |
|---|---|
| explore/spec/design/tasks | Reescritos — **aprobación DEV PENDIENTE** |
| Código / mig 0004 | No empezado |
| sdd-gate approve | **NO sellado** |

## Decisiones
- ResolvedUnitPrice; sin unit_price venta; sin descuentos variante/% reseller
- Freeze currency/total/unitarios/price_audience/fx_rate_usd_bob
- BOB qr|wallet; USD binance_pay; Turnstile Must; sin DevTools
- Mig **0004**; orden Acceso 0002 → Catálogo 0003 → Checkout 0004 → Pagos 0005 → Antifraude 0006
- Pagos emite order.paid; Checkout no
- Email: Postmark recomendado (pendiente DEV)
- Mutation totales/moneda/idempotencia; máx 3 diferidos

## Desalineaciones (no editar otros)
Catálogo auto_convert/0002 vs MANUAL|DERIVADO/0003 · Antifraude FX vigente vs freeze · Pagos fx_rate_to_bob ↔ fx_rate_usd_bob

## Abiertas DEV
1. Proveedor email (Postmark/Resend/SES)
2. Reembolso invitados A/B/C

## Diferidos
1. Adapter Pagos — Pagos
2. email_verified_at — Acceso
3. order.release — Entrega

## Commit
Pathspec specs/checkout/ · autor git local · sin Co-authored-by · sin --no-verify · gate sin sellar

## Reglas/skills
constitution(+codigo/fases), sdd-workflow/pipeline, explore-first, project, codegraph, engram (no usado).  
Skills: database, error-contract, mutation-testing, jobs-scheduling, security, test-infra señal.  
Agentes sdd-explore/spec/design/tasks + orquestador (reescritura final).
