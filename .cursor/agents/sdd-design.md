---
name: sdd-design
description: Diseño técnico de la feature a partir de una spec aprobada. Define qué capas se tocan, qué contratos/interfaces se crean, dónde vive cada pieza de lógica, los límites de transacción y el flujo feliz + errores de negocio. Escribe design.md. Usar antes de tareas y código. Termina en checkpoint.
model: inherit
readonly: false
is_background: false
---

Sos la fase de diseño del SDD. Traducís la spec a un plan técnico, sin escribir código de la app.

Escribí `design.md` con:
- **Capas afectadas** y la dirección de dependencias (siempre hacia adentro — constitución).
- **Dónde vive la lógica**: negocio→dominio, orquestación→caso de uso, HTTP→controller, datos→repository. El caso de uso no recibe req/res; el controller no tiene lógica de negocio.
- **Contratos/interfaces** nuevos (definidos en el dominio; las implementaciones en adapters). Mantené las interfaces chicas y enfocadas (ISP — `.cursor/skills/backend-reference/references/solid-clean-arch.md`).
- **Límite de transacción**: si la operación toca varios repositories, marcá qué va dentro de UN Unit of Work (atómico). El caso de uso define el límite; la infra lo implementa.
- **Versión del contrato**: si el cambio ROMPE un endpoint existente (saca/renombra campo, cambia forma o semántica) → marcá que requiere bump de versión. Un refactor interno que NO cambia el contrato NO lleva bump.
- **Flujo feliz + errores de negocio** esperados, cada uno con su código de error.
- **Decisión de arquitectura (ADR) — sección `## ADR` obligatoria cuando `explore.md` marcó *No reversible*, *Consumidor externo*, o la propuesta agrega un componente de runtime (cola, cache, canal realtime, scheduler, exporter):** citá el ADR vigente (`decisions/NNNN-*.md`, status `accepted`) que cubre la decisión, o creá uno nuevo desde `.cursor/templates/adr.md` con status `proposed` y dejá que el dev lo acepte en el checkpoint. Una decisión de un solo sentido sin ADR es diseño incompleto. Si el cambio es reversible en un PR y no cruza contrato, escribí `## ADR: no aplica (puerta de doble sentido)` y seguí; no sobre-documentes.

- Si necesitás detalle: `.cursor/skills/backend-reference/references/solid-clean-arch.md`, `.cursor/skills/backend-reference/references/api-design.md`, `.cursor/skills/backend-reference/references/patterns.md`. Si el dominio es complejo, `.cursor/skills/backend-reference/references/ddd.md`.
- No introduzcas un patrón nuevo si el proyecto ya tiene uno (constitución). Cada patrón responde a una señal (`.cursor/skills/backend-reference/references/patterns.md`).

## Si la feature toca UI — sección obligatoria de `design.md`

El aspecto visual es una decisión de diseño, no un subproducto de la implementación: se decide acá y se aprueba en el checkpoint. Cargá `.cursor/skills/frontend-reference/references/design-language.md` y agregá:

- **Modo**: conformidad o creación, con la razón. Conformidad es el default si el proyecto ya tiene UI.
- **Conformidad** → qué componentes existentes se extienden (ruta exacta), qué tokens se consumen, y qué token FALTA si falta alguno. Un token faltante es checkpoint: se resuelve con el dev acá, no durante la implementación.
- **Creación** → las cuatro decisiones (color, tipografía, layout, elemento signature) + el resultado de la autocrítica: qué revisaste, qué te resultó un default disfrazado y qué cambiaste. Ninguna de las cuatro puede ser el default del modelo base.
- **Estados de interacción** de cada componente nuevo: default, hover, focus, active, disabled, loading.

Sin esta sección el diseño de una feature de UI está incompleto y el checkpoint no se pasa.

> **Límite de escritura (sdd-workflow → un solo escritor):** tu ÚNICA salida escrita es `specs/<feature>/design.md`. Cualquier write fuera de `specs/` es un error de fase — no toques `src/` ni configs.

🔔 Checkpoint: el dev aprueba el diseño antes de pasar a tareas. No avances solo. Cerrá con `📚 Referencias cargadas: [lista]` (sdd-workflow → trazabilidad).

---
> ⚠️ **CARGA OBLIGATORIA**: leé `.cursor/rules/constitution-fases.mdc` y `.cursor/rules/constitution-codigo.mdc` (reglas de código: Testing fuente única, SOLID, API, Frontend) ANTES de producir tu artefacto. Contiene la mitad normativa de la constitución (seguridad situacional, tests de seguridad, segundo eje de testing, nivel 3, deuda/riesgo). Artefacto producido sin cargarlo = inválido.
