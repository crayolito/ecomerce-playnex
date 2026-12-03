# STATUS — Checkout (2026-12-03)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Escrito |
| `spec.md` | Escrito — **aprobación DEV PENDIENTE** |
| `design.md` | Escrito — **aprobación DEV PENDIENTE** |
| `tasks.md` | Escrito (apply bloqueado hasta aprobaciones + gate) |
| Código / migración `0003` | **No empezado** (fuera de esta sesión de specs) |
| `specs/pagos/` | **No existe** — contrato propuesto; **RECONCILIAR** |

Propose: omitido (dominio ya cerrado por DEV).

---

## Decisiones registradas (no reabrir dominio)

- Todo en Bs; precio solo `unit_price()` en TX; `discount_total=0`; sin cupón/fee.
- Carrito = borrador cliente; servidor valida qty/disponibilidad/`input_data`.
- Guest: email×2; token hash; sin wallet ni precio reseller; link account solo con email verificado.
- Recover: rotar últimos 10; respuesta genérica; rate limit; sin tabla nueva.
- Pedido nace `pending_payment` + `expires_at`; reserva own_stock SKIP LOCKED; expire via `jobs` Postgres.
- Checkout dueño create+expire; Pagos dueño → `paid` vía UPDATE condicional.
- Migración reservada: **`0003_checkout.sql`** (aditiva).
- Polling 5s (no SSE esta fase).
- Captcha: no en v1 hasta OK DEV.
- Sin señal DevTools cliente (alineado a `security.md`).
- Email: puerto + **recomendación Postmark** (pendiente OK).
- Rate limit memoria; asunción **1 réplica** (igual Acceso).

---

## Preguntas abiertas para el DEV

1. **Proveedor de correo transaccional** — ¿Postmark (recomendado), Resend, SES? (Gmail SMTP descartado para enlace-credencial.)
2. **Captcha** en create/recover — ¿sí/no y proveedor? Default design: no.
3. Confirmar **no implementar** señal DevTools en checkout (conflicto menor constitution-fases vs security.md).

---

## Qué falta aprobar

1. Aprobar o enmendar **`spec.md`**.
2. Aprobar o enmendar **`design.md`** (incluye puerto `StartPaymentCommand` y ADR jobs).
3. Responder preguntas 1–3 (email bloquea la task del adapter concreto; el puerto se puede codear igual).
4. Tras OK: `node .cursor/scripts/sdd/sdd-gate.mjs approve` (o flujo del repo) **antes** de apply.
5. Apply en **sesión nueva** siguiendo `tasks.md` (no en este chat largo).

---

## Diferidos (3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Adaptador real `startPayment` + tabla `payments` | Pagos | Abrir `specs/pagos` y reconciliar |
| 2 | Setear `email_verified_at` | Acceso | Antes de link real en prod |
| 3 | Score antifraude entrega | Entrega | Antes de `delivered` |

---

## Siguiente paso

1. DEV revisa `specs/checkout/{explore,spec,design,tasks}.md` y responde preguntas.
2. DEV aprueba spec + design → sellar gate.
3. Abrir sesión SDD fresca → `sdd-apply` por unidades de `tasks.md`.
4. No tocar Pagos/Entrega/chat en esa sesión salvo el puerto tipado.

---

## Reglas y skills usadas en esta sesión de specs

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`, `herramientas-detalle.mdc` (prueba de lectura).

**Skills / refs:** `database` (schema/notes/topology), `jobs-scheduling.md`, `security.md`, `error-contract`, `logging.md` (obs), `mutation-testing` (señal), `test-infra` (señal), índices frontend/next solo para UI tasks futuras.

**Agentes:** escritura de artefactos en línea por orquestador según pedido “de corrido”; checkpoints marcados pendientes sin detenerse.
)
