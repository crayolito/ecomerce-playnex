# STATUS — Antifraude (2026-12-03, enmienda nivel B + alineación)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Enmendado (alineación) |
| `spec.md` | Enmendado — **aprobación DEV: PENDIENTE** |
| `design.md` | Enmendado — **aprobación DEV: PENDIENTE** |
| `tasks.md` | Enmendado (apply bloqueado hasta aprobaciones + gate) |
| `nivel-b.md` | **ACTIVO** (Must de la fase) |
| Código / migración `0006` | **No empezado** (fuera de esta sesión de specs) |
| `sdd-gate approve specs/antifraude` | **gate sin sellar** |

Propose: embebido en `design.md` §Enfoque (opción A + tick dedicado).

---

## Decisiones registradas (no reabrir sin enmienda)

- Núcleo de puntaje compartido Virtumall/Vemper; adaptado a guest/customer/reseller.
- Umbrales en **BOB**; conversión USD con tasa **congelada en el pedido** **`orders.fx_rate_to_bob`** (nombre único, creada por Checkout `0004`); no último `exchange_rates` ni `payments.rate_to_bob`.
- Evaluación al consumir `order.paid` (`queue=post_payment`); outcomes `normal` \| `demora` \| `retención`.
- **FAIL-CLOSED:** error/timeout/tasa ausente → retención + alerta admin; nunca libera solo. `enabled=false` → skip + release.
- **No** entregar ni liquidar antes del gate; emitir `order.release` para Entrega.
- Cola admin **separada** de fallos de entrega y de `needs_attention` Pagos.
- Reject → cancel + stock + reembolso flujo Pagos: **user** → wallet BOB (USD con `orders.fx_rate_to_bob`); **guest** → `original_method` manual + alerta admin.
- Config BD; seed `enabled=false` y montos NULL; todos los knobs A+B editables en admin.
- Cliente solo «Procesando»; sin score/razones/hash.
- Eventos append-only sin email/IP/hash comprador.
- **Nivel B ENTRA:** IP, dominios desechables, multi-cuenta, fingerprint (registro/login/checkout según design).
- Tick **dedicado** `fraud-tick` (motivo: contrato Pagos + jobs-scheduling).
- Migración **`0006_antifraude.sql`** (A+B). Orden: Acceso `0002` → Catálogo `0003` → Checkout `0004` → Pagos `0005` → Antifraude `0006`.
- Fuera: DevTools, PayPal, KYC docs, referidos, mailer.
- Diferidos (2): Entrega consume release; Cron Dokploy `fraud-tick`.

---

## Tabla de cruce final (sin contradicciones)

| Tema | Fuente de verdad (repo) | Checkout (0004) | Pagos (0005) | Antifraude (0006) |
|---|---|---|---|---|
| Moneda del pedido | `orders.currency` ∈ {BOB,USD}; VES prohibido | Fija `currency` al crear; BOB→`qr_bob`\|`wallet` (wallet solo `user_id`); USD→`binance_pay` | `payments.currency = orders.currency`; `amount_expected` en esa moneda | Umbrales en BOB; convierte el monto del pedido a BOB |
| Columnas de moneda y FX | `orders.currency`; `orders.fx_rate_to_bob` numeric(14,6) NOT NULL >0; `orders.total` en `orders.currency`; **no existe `total_usd`** | Crea `orders.fx_rate_to_bob` (0004); lo congela SIEMPRE (también BOB) | Lee `orders.fx_rate_to_bob` congelado para refund USD; `payments.amount_bob` NOT NULL; `rate_to_bob` informativo | Lee `orders.fx_rate_to_bob` congelado; nunca tasa viva ni `payments.rate_to_bob` |
| Estados del pedido | CHECK baseline: `pending_payment, paid, fulfilling, completed, expired, cancelled`; sin valores nuevos | Dueño de `pending_payment`/`expired` | `pending_payment`→`paid` (+job); no escribe `fulfilling` | Mantiene `paid` en demora/retención; reject→`cancelled` |
| Evento de pagado | tabla `jobs` | NO lo emite | Inserta `queue=post_payment`, `type=order.paid`, `dedup_key=order.paid:<orderId>` en la TX de paid | Lo consume; emite `order.release` (`queue=fulfillment`) |
| Números de migración | `0001` baseline + `0002` sessions aplicadas | **0004** | **0005** | **0006** |
| Reembolsos | `refunds` (`amount_bob`, `destination` wallet\|original_method, `status`, `processed_by`/`processed_at`, `external_ref`) | N/A (expone ports) | `user_id`→wallet BOB (USD con `fx_rate_to_bob`); guest→`original_method` manual, sin ledger | reject: guest→refund `original_method` + alerta; user→wallet BOB |

---

## Preguntas abiertas

Ninguna: Nivel B = sí; fail-closed = sí; tick = dedicado. Alineación 2026-12-03 resuelta (FX único, reject guest+user).

---

## Alineación con vecinos (resuelta)

| Spec | Estado |
|---|---|
| `specs/pagos/` | `0005`; `order.paid` en `post_payment`; refund user→wallet BOB, guest→`original_method`. **Contrato adoptado**. |
| `specs/catalogo/` | `0003` (manual/derivado). Consume `ResolvedUnitPrice`. |
| `specs/checkout/` | **Existe**; `0004` crea `orders.fx_rate_to_bob` + `orders.currency`; puerto `assertCheckoutAllowed`. |
| `specs/acceso/` | Construido. Cablear puertos B en apply; no reescribir Acceso. |

---

## Qué falta aprobar

1. Aprobar o enmendar **`spec.md`**.
2. Aprobar o enmendar **`design.md`**.
3. Tras OK: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/antifraude` **antes** de apply.
4. Apply en **sesión nueva** siguiendo `tasks.md` (no en este chat).

---

## Diferidos (2)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Consumir `order.release` | entrega | Ciclo Entrega |
| 2 | Cron Dokploy → `fraud-tick` | ops/deploy | Go-live del cron |

---

## Engram

Sesión sin memoria (pedido explícito). Fuente de verdad = `specs/antifraude/`.

---

## Siguiente paso

1. DEV revisa artefactos enmendados y aprueba spec + design.
2. Sellar gate (humano).
3. Abrir sesión SDD fresca → `sdd-apply` por unidades.
4. No codear antifraude en el chat de specs.

---

## Commit de esta carpeta

- Pathspec: `specs/antifraude/` (en esta enmienda el commit incluye `specs/checkout/` y `specs/pagos/`).
- Autor: identidad git del DEV (`user.name` / `user.email` locales).
- Sin `Co-authored-by` / atribución IA.
- Sin `--no-verify`.

---

## Reglas y skills usadas en esta sesión de enmienda

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc` (referencia ciclo), `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc` (sin mem_* por pedido).

**Skills / refs:** `database` (schema/notes), `jobs-scheduling.md`, `data-safety.md`, `error-contract`, `mutation-testing`, `test-infra` (señal), `security` (señal), `nextjs-reference` (rol-por-archivo), índice frontend (UI admin/cliente).

**Agentes:** escritura de artefactos en línea por orquestador; gate sin sellar; sin apply.
