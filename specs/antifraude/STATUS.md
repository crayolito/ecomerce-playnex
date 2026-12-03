# STATUS — Antifraude (2026-12-03)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Escrito |
| `spec.md` | Escrito — **aprobación DEV PENDIENTE** |
| `design.md` | Escrito — **aprobación DEV PENDIENTE** |
| `tasks.md` | Escrito (apply bloqueado hasta aprobaciones + gate) |
| `nivel-b.md` | Escrito — **INACTIVO** (condicional) |
| Código / migración `0006` | **No empezado** (fuera de esta sesión de specs) |
| `sdd-gate approve specs/antifraude` | **NO sellado** |

Propose: embebido en `design.md` §Enfoque (opción A).

---

## Decisiones registradas (no reabrir sin enmienda)

- Núcleo de puntaje compartido Virtumall/Vemper; adaptado a guest/customer/reseller.
- Umbrales en **BOB** de referencia; conversión con tasa inyectada (pedido BOB\|USD vía contrato Pagos).
- Evaluación al consumir `order.paid` (`queue=post_payment`); outcomes `normal` \| `demora` \| `retención`.
- **No** entregar ni liquidar antes del gate; emitir `order.release` para Entrega.
- Cola admin **separada** de fallos de entrega y de `needs_attention` Pagos.
- Reject → cancel + stock + reembolso flujo Pagos.
- Config BD; seed `enabled=false` y montos NULL (sin inventar 100/500); todos los knobs editables en admin.
- Cliente solo «Procesando»; sin score/razones.
- Eventos append-only sin email/IP comprador.
- Migración provisional **`0006_antifraude.sql`** (después de Pagos `0005`).
- Fuera: DevTools, PayPal, KYC docs, referidos.
- Diferidos ≤3: Entrega consume release; Nivel B; renumerar 0006 si choca.

---

## Preguntas abiertas para el DEV

1. **¿Entra el nivel B?** (listas IP, dominios desechables, multi-cuenta, fingerprint)  
   - `sí` → sesión SDD fresca + enmienda  
   - `no` → Won’t  
   - `parcial` → indicar cuáles de B1–B4  
2. Confirmar approach fail-closed (`ASSESSMENT_FAILED` → retención) vs alternativa.  
3. ¿OK extender tick Pagos para `post_payment`+`fraud`, o preferís route tick dedicada?

---

## Reconciliaciones (sin editar otros specs aquí)

| Spec | Situación |
|---|---|
| `specs/pagos/` | Evento + cola `post_payment` + migración `0005` + multi-moneda — **contrato adoptado** |
| `specs/checkout/` | Disco aún BOB-only / diferido score — **RECONCILIAR** en dueño Checkout; antifraude asume puerto stock en reject |
| `specs/catalogo/` | Disco aún unit_price; stakeholders multi-precio — antifraude **no** redefine columnas; solo lee `exchange_rates` |

---

## Qué falta aprobar

1. Aprobar o enmendar **`spec.md`**.  
2. Aprobar o enmendar **`design.md`** (enfoque A + DDL + jobs).  
3. Responder pregunta Nivel B (+ 2–3 si querés cerrar tick).  
4. Tras OK: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/antifraude` **antes** de apply.  
5. Apply en **sesión nueva** siguiendo `tasks.md` (no en este chat).

---

## Diferidos (3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Consumir `order.release` | entrega | Ciclo Entrega |
| 2 | Nivel B | antifraude | Confirmación stakeholders |
| 3 | Renumerar `0006` | antifraude | Al apply si choca número |

---

## Engram

MCP Engram no disponible en la sesión de escritura. No bloquea. Fuente de verdad = `specs/antifraude/`.

---

## Siguiente paso

1. DEV revisa artefactos y responde **¿entra el nivel B?**  
2. DEV aprueba spec + design → sellar gate.  
3. Abrir sesión SDD fresca → `sdd-apply` por unidades.  
4. No codear antifraude en el chat de specs.

---

## Commit de esta carpeta

- Pathspec: `specs/antifraude/` únicamente.  
- Autor: identidad git del DEV (`user.name` / `user.email` locales).  
- Sin `Co-authored-by` / atribución IA.  
- Sin `--no-verify`.

---

## Reglas y skills usadas en esta sesión de specs

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`.

**Skills / refs:** `database` (schema/notes), `jobs-scheduling.md`, `data-safety.md`, `error-contract`, `mutation-testing`, `test-infra` (señal), `security.md`, `nextjs-reference` (`rol-por-archivo`), índice frontend (UI admin/cliente tasks).

**Agentes:** escritura de artefactos en línea por orquestador (“de corrido”); checkpoints pendientes sin detenerse salvo pregunta no bloqueante del Nivel B (documentada, no espera).
