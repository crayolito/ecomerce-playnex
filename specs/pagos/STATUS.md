# STATUS — Pagos y billetera (2026-12-03)

## Estado del ciclo

| Fase | Artefacto | Estado |
|---|---|---|
| Explore | `explore.md` | Escrito |
| Propose | (embebido en `design.md` §Enfoque) | Escrito; **🔔 aprobación dirección PENDIENTE** |
| Spec | `spec.md` | Escrito; **🔔 aprobación PENDIENTE** |
| Design | `design.md` | Escrito; **🔔 aprobación PENDIENTE** |
| Tasks | `tasks.md` | Escrito; apply **NO** autorizado |
| Apply / Verify / Archive | — | No iniciados |

Sello `sdd-gate.mjs approve specs/pagos`: **no emitido**.

## Decisiones cerradas (no reabrir)

- Métodos: `binance_pay`, `qr_bob`, `wallet`; pedido en Bs (`BOB`).
- Dueño Checkout hasta `pending_payment`; Pagos: `pending_payment` → `paid` | `expired`.
- Confirmación: webhook (firma raw body) dispara → consulta oficial confirma; poll lento backup.
- Wallet: débito + paid + job en una TX; invitado sin billetera; sin recarga.
- Reembolsos: wallet (cliente) / original_method manual (invitado); un crédito por refund; una acción admin + audit.
- Al paid: encolar `order.paid` (`fulfillment`); no entregar en esta fase.
- Migración reservada: **`0004`** (Checkout reserva `0003`; no existe aún).
- Cola: tabla `jobs` existente (no pg-boss/Redis en este ciclo).
- Opt-out prototipo de checkout-pago: **invalidado** para dinero.

## Preguntas abiertas (bloqueantes para adapters U7)

1. **Q1 Binance moneda:** A tasa USDT verificable / B fiat BOB si merchant lo soporta / C dejar off.  
2. **Q2 Firma webhook Binance:** A RSA-SHA256+certs / B HMAC-SHA512 — una sola.  
3. **Q3 Proveedor QR Bs:** OpenBCB / ATC Red Enlace / otro documentado / ninguno aún.

## Qué falta aprobar (DEV)

1. Spec (`spec.md`) — criterios AC + diferidos.  
2. Design (`design.md`) — capas, TX, contrato Checkout provisional, evento job.  
3. Dirección escalonada (design §Enfoque A).  
4. Luego: `sdd-gate.mjs approve specs/pagos` antes de apply.  
5. Antes de U7: Q1–Q3 + credenciales en env.  
6. Antes de U6 Stryker: OK para tocar `package.json` (P5 tasks).

## Diferidos (≤3)

| # | Ítem | Fase dueña | Disparador |
|---|---|---|---|
| 1 | Cliente Binance productivo | pagos | Q1+Q2 + creds |
| 2 | Cliente QR productivo | pagos | Q3 + creds |
| 3 | Consumir `order.paid` | entrega | Ciclo Entrega |

## Contrato Checkout

`specs/checkout/` **no existe**. Contrato propuesto en `design.md` marcado **RECONCILIAR**.

## Engram

MCP Engram no disponible en la sesión de escritura. No bloquea. Artefactos en `specs/pagos/` son la fuente de verdad.

## Siguiente paso

1. DEV responde Q1–Q3 (o confirma “adapters después”) y **aprueba** spec/design.  
2. `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/pagos` (comando exacto según scripts del repo).  
3. Abrir sesión apply (`sdd-apply`) U1→U6; U7 gated.  
4. No codear en el chat de specs; sesión fresca para apply.

## Commit de esta carpeta

- Pathspec: `specs/pagos/` únicamente.  
- Autor: identidad git del DEV (`user.name` / `user.email` locales).  
- Sin `Co-authored-by` / atribución IA.  
- Sin `--no-verify`.
