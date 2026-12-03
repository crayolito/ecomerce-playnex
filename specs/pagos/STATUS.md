# STATUS — Pagos y billetera (2026-12-03)

## Estado del ciclo

| Fase | Estado |
|---|---|
| Explore / Spec / Design / Tasks | **Enmendados** (multi-moneda + extensión antifraude) |
| Checkpoints aprobación | **PENDIENTE DEV** |
| `sdd-gate approve specs/pagos` | **NO sellado** (pedido explícito) |
| Apply / Verify / Archive | No iniciados |

## Enmienda stakeholders (esta sesión)

Reemplaza “todo en Bs” / confirmar solo total BOB:

- Pedido con moneda; pago confirma en **esa** moneda.  
- BOB → `qr_bob` \| `wallet`; USD → `binance_pay`; USD **sin** wallet.  
- Catálogo dueño 4 precios + `auto_convert` + FX; Checkout dueño order; Pagos solo su fase.  
- Evento `order.paid` en cola `post_payment` (extensión antifraude antes de entrega).  
- Migración Pagos provisional **`0005`**; orden: Acceso → Catálogo-precios → Checkout → Pagos → Antifraude.

## Lectura Catálogo / Antifraude

- `specs/catalogo/*` en disco (mtime 2026-12-02): aún `unit_price` / solo Bs / Won’t FX.  
  Instrucción DEV: Catálogo es fuente de verdad del **nuevo** modelo — Pagos **no redefine** columnas; marca **Q-RECON**.  
- `specs/antifraude/`: **no existe**. Solo punto de extensión del evento.  
- `specs/checkout/`: existe; aún solo BOB — **RECONCILIAR**.

## Decisiones cerradas

- Dueño Checkout → `pending_payment`; Pagos → `paid` \| `expired`.  
- Confirmación: webhook + consulta oficial; monto en moneda del pedido.  
- Wallet solo BOB, atómica con paid + job; sin recarga.  
- Cola evento: `post_payment` / `order.paid` (no fulfillment directo).  
- Opt-out prototipo invalidado.  
- Gate approve: no sellar en esta enmienda.

## Preguntas abiertas (para vos)

1. **Q-firma** — webhook Binance RSA vs HMAC.  
2. **Q-QR** — proveedor QR Bs.  
3. **Q-USD-USDT** — `USD` pedido vs `USDT` Binance en `payments.currency`.  
4. **Q-USD-REFUND** — ¿acreditar wallet BOB tras Binance? Default docs: **no**; solo `original_method`.  
5. **Q-CAT-DISC** — descuentos/comisión/margen (no asumir).  
6. **Q-RECON** — cuándo Catálogo/Checkout en disco reflejan multi-moneda.

## Diferidos (≤3)

| # | Ítem | Fase | Disparador |
|---|---|---|---|
| 1 | Adapter Binance | pagos | Q-firma + Q-USD-USDT + creds |
| 2 | Adapter QR | pagos | Q-QR + creds |
| 3 | Consumir `order.paid` | antifraude / entrega | Esas fases |

## Qué falta aprobar

1. Spec + design enmendados.  
2. Luego (cuando digas): `sdd-gate.mjs approve specs/pagos`.  
3. P5 Stryker antes de U6; P2 antes de U7.

## Siguiente paso

1. Responder preguntas abiertas + aprobar artefactos.  
2. Asegurar enmienda Catálogo/Checkout en disco (Q-RECON).  
3. Sesión apply fresca tras approve.

## Commit

- Pathspec: `specs/pagos/` únicamente.  
- Autor: identidad git local del DEV.  
- Sin `Co-authored-by` / atribución IA.  
- Sin `--no-verify`.  
- Commit previo ciclo: `e50f65b`; esta enmienda = commit nuevo sobre ese.
