# STATUS — Antifraude (2026-12-03, enmienda nivel B)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Enmendado |
| `spec.md` | Enmendado — **aprobación DEV PENDIENTE** |
| `design.md` | Enmendado — **aprobación DEV PENDIENTE** |
| `tasks.md` | Enmendado (apply bloqueado hasta aprobaciones + gate) |
| `nivel-b.md` | **ACTIVO** (Must de la fase) |
| Código / migración `0006` | **No empezado** (fuera de esta sesión de specs) |
| `sdd-gate approve specs/antifraude` | **NO sellado** |

Propose: embebido en `design.md` §Enfoque (opción A + tick dedicado).

---

## Decisiones registradas (no reabrir sin enmienda)

- Núcleo de puntaje compartido Virtumall/Vemper; adaptado a guest/customer/reseller.
- Umbrales en **BOB**; conversión USD con tasa **congelada en el pedido** (`fxRateUsed`); no último `exchange_rates`.
- Evaluación al consumir `order.paid` (`queue=post_payment`); outcomes `normal` \| `demora` \| `retención`.
- **FAIL-CLOSED:** error/timeout/tasa ausente → retención + alerta admin; nunca libera solo. `enabled=false` → skip + release.
- **No** entregar ni liquidar antes del gate; emitir `order.release` para Entrega.
- Cola admin **separada** de fallos de entrega y de `needs_attention` Pagos.
- Reject → cancel + stock + reembolso flujo Pagos.
- Config BD; seed `enabled=false` y montos NULL; todos los knobs A+B editables en admin.
- Cliente solo «Procesando»; sin score/razones/hash.
- Eventos append-only sin email/IP/hash comprador.
- **Nivel B ENTRA:** IP, dominios desechables, multi-cuenta, fingerprint (registro/login/checkout según design).
- Tick **dedicado** `fraud-tick` (motivo: contrato Pagos + jobs-scheduling).
- Migración **`0006_antifraude.sql`** (A+B). Orden: Acceso `0002` → Catálogo `0003` → Checkout `0004` → Pagos `0005` → Antifraude `0006`.
- Fuera: DevTools, PayPal, KYC docs, referidos, mailer.
- Diferidos (2): Entrega consume release; Cron Dokploy `fraud-tick`.

---

## Preguntas abiertas

Ninguna de las tres previas: Nivel B = sí; fail-closed = sí; tick = dedicado.

---

## Reconciliaciones (sin editar otros specs aquí)

| Spec | Situación |
|---|---|
| `specs/pagos/` | Evento + cola `post_payment` + `0005` + multi-moneda — **contrato adoptado**. STATUS aún dice antifraude «no existe» / catálogo `unit_price` → drift ajeno. |
| `specs/catalogo/` | Enmienda 4 precios + freeze FX. STATUS aún documenta migración provisional `0002_*` vs número cerrado **`0003`**. |
| `specs/checkout/` | **No existe** en disco. Freeze `fxRateUsed` + puerto `assertCheckoutAllowed` → sesión Checkout `0004`. |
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

- Pathspec: `specs/antifraude/` únicamente.  
- Autor: identidad git del DEV (`user.name` / `user.email` locales).  
- Sin `Co-authored-by` / atribución IA.  
- Sin `--no-verify`.

---

## Reglas y skills usadas en esta sesión de enmienda

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc` (referencia ciclo), `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc` (sin mem_* por pedido).

**Skills / refs:** `database` (schema/notes), `jobs-scheduling.md`, `data-safety.md`, `error-contract`, `mutation-testing`, `test-infra` (señal), `security` (señal), `nextjs-reference` (rol-por-archivo), índice frontend (UI admin/cliente).

**Agentes:** escritura de artefactos en línea por orquestador; gate sin sellar; sin apply.
