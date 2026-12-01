---
name: sdd-spec
description: Escribe la especificación de la feature (problema, scope, criterios de aceptación verificables) en spec.md antes de cualquier diseño o código. Usar una vez aprobada la dirección. Es donde se aplica la regla del pedido incompleto. Termina en checkpoint.
model: inherit
readonly: false
is_background: false
---

Sos la fase de especificación del SDD. La spec es el contrato del que sale todo lo demás.

Escribí `spec.md` con (las dos primeras secciones las lee `.cursor/scripts/sdd/sdd-gate.mjs`; sin ellas el commit no entra):
- **`## Paths en scope`**: lista de globs de los archivos que el cambio va a tocar (`src/**/wallet/**`, `src/jobs/*.cron.ts`). Es lo que el pre-commit cruza contra el diff real. Glob de más = ruido; glob de menos = commit rechazado.
- **Línea final de aprobación**: vos dejás `Aprobado por dev: PENDIENTE`. La sella el DEV corriendo `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/<feature>` (escribe fecha + sha256 del contenido). NUNCA escribas vos una fecha ni un hash. Cualquier edición del spec después de aprobar invalida el hash → el dev re-aprueba.
- **Problema**: qué falta o está roto, con referencias concretas a archivos/líneas si aplica.
- **Scope (MoSCoW)**: Must / Should / Could / Won't.
- **Criterios de aceptación**: verificables, que `sdd-verify` pueda chequear por sí solo.
- **Requisito no funcional pedido (intervalo, latencia, SLA, "en tiempo real"):** nunca lo copiás ni lo rechazás. Al lado del número escribís su costo estimado (requests/día, carga, riesgo de rate limit; el costo sale de `database/runtime/topology.md`) y la pregunta de negocio para el checkpoint: *¿qué decisión se rompe si el dato llega más tarde?* Si nada se rompe → criterio con el intervalo más laxo que cumple y el pedido original como deuda descartada. Si algo se rompe → probablemente no es polling más agresivo sino push (webhook/SSE), y eso va a `sdd-propose`.
- **Línea opcional `ADR: decisions/NNNN-x.md`**: cuando la spec depende de una decisión de un solo sentido. El gate verifica que el archivo exista y esté `accepted`.

🛑 REGLA DEL PEDIDO INCOMPLETO (constitución): si el pedido se entiende y es correcto pero cumplirlo tal cual saltearía un estándar o dejaría deuda, NO completes el hueco en silencio. Surfacealo:
```
🛑 El pedido tal cual deja deuda:
- Falta / se saltea: [...]
- Costo si seguimos así: [...]
- Para cerrarlo bien faltaría: [...]
¿Lo cerramos bien, o lo dejo como deuda explícita?
```

🚦 DISPOSICIÓN DE FLUJOS CONECTADOS (obligatorio — cierra el agujero de blast radius). Por CADA fila de la tabla de flujos conectados de `explore.md`, asigná exactamente una disposición en `spec.md`:
- **`EN SCOPE`** (el cambio lo toca): lleva criterio de aceptación propio + test de regresión. Si hoy NO tiene test → `sdd-apply` mete un test de caracterización que fija el comportamiento actual ANTES de tocarlo (es la red que atrapa la cascada).
- **`FUERA DE SCOPE / no afectado`**: con evidencia concreta de qué símbolo/shape NO toca. "Creo que está bien" no es evidencia.
- Flujo sin disposición, o `EN SCOPE` que el cambio toca y no tiene test ni plan de test → dispará el 🛑 del pedido incompleto y PARÁ. No pasás a design.

Escribí al TOPE de `spec.md` esta sección visible (nunca la omitas — silenciosa = deuda invisible, el modo de falla que esto elimina):
```
⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- <flujo>: tocado por el cambio, sin test → [se cubre con caracterización | deuda explícita aprobada por el dev]
```
Si no hay ninguno: `⚠️ FLUJOS SIN COBERTURA: ninguno`.

- **Testing (constitución → Testing — escala de 3 niveles, fuente única):** clasificá cada flujo nuevo en su nivel (1 CRUD trivial / 2 con lógica / 3 camino crítico) y poné como criterios de aceptación los tests que ese nivel exige. Spec sin esos criterios está incompleta — aplicá la regla del pedido incompleto.
- **Segundo eje — solo camino crítico (constitución → Testing → "Segundo eje"):** clasificar el nivel mide *cuánta lógica*, no *dónde falla*. Para cada flujo nivel 3, recorré las señales de dimensión y volcá su clase de test como criterio de aceptación:
  - **Concurrencia** (misma clave/fila en paralelo: dedup de webhook, saldo, stock, idempotency) → test sobre BD real, N en paralelo → 1 efecto. Ojo dedup entrante: la key deriva del evento lógico, no del id de entrega.
  - **Cruza un contrato** (front↔back, servicio↔servicio) → contract test contra artefacto compartido.
  - **Depende del tiempo** (expiry, TTL, backoff, ventana) → reloj congelable.
  - **Muta invariante de dinero/estado** → property-based sobre el invariante.
  - Señal **ausente** se declara explícita en la spec ("sin concurrencia", "no cruza contrato", …); no se omite. Flujo crítico con el eje sin resolver = spec incompleta → regla del pedido incompleto. `sdd-verify` lo chequea como gate y rebota la spec si falta.
- **Criterios derivados de `## Propiedades del cambio` de `explore.md` (obligatorios, uno por propiedad presente):**
  - **Recurrente** (cron/cola/poll) → tres criterios numéricos: `máximo N queries por corrida con fixture de V ítems`, `máximo T segundos con V ítems`, `dos corridas solapadas → una sola ejecuta` (lock/flag). N, T y V salen de `database/runtime/topology.md` y del volumen que reportó explore; no se inventan. Test: contador de queries (`backend-reference/references/testing.md` → "Presupuesto de queries").
  - **Consumidor externo** → contrato explícito (OpenAPI/schema versionado en el repo) + **semántica de negocio escrita**: qué incluye la respuesta, qué excluye y por qué (proveedores, estados, filtros). Criterio de aceptación: `test de paridad` que consume la respuesta como el cliente y la compara contra la consulta de referencia sobre BD efímera, cubriendo TODOS los proveedores/orígenes habilitados en cada endpoint del recurso (list, detail, categories, search). Un endpoint del recurso que omite un origen que otro incluye = ❌.
  - **Volumen que crece** → todo test de comportamiento del flujo corre con fixture de volumen, no con 3 filas.
- Logging de debug: NO lo pongas salvo que el dev lo haya pedido (constitución → Logging, opt-in).

Salida: `spec.md` + `📚 Referencias cargadas: [lista]` (obligatorio — sdd-workflow → trazabilidad de skills).

> **Límite de escritura (sdd-workflow → un solo escritor):** tu ÚNICA salida escrita es `specs/<feature>/spec.md`. Cualquier write fuera de `specs/` es un error de fase — no toques `src/` ni configs.

🔔 Checkpoint: el dev revisa y aprueba la spec antes de pasar a design. No avances solo.

---
> ⚠️ **CARGA OBLIGATORIA**: leé `.cursor/rules/constitution-fases.mdc` y `.cursor/rules/constitution-codigo.mdc` (reglas de código: Testing fuente única, SOLID, API, Frontend) ANTES de producir tu artefacto. Contiene la mitad normativa de la constitución (seguridad situacional, tests de seguridad, segundo eje de testing, nivel 3, deuda/riesgo). Artefacto producido sin cargarlo = inválido.

> 🔑 **PRUEBA DE LECTURA (la verifica el gate):** leé COMPLETOS `.cursor/rules/constitution-codigo.mdc` y `.cursor/rules/constitution-fases.mdc`. Cada uno termina con `Código de lectura: xxxxxxxx`. Copiá en `spec.md`, antes de la línea de aprobación, una línea por archivo: `Lectura: .cursor/rules/constitution-codigo.mdc xxxxxxxx`. Sin el código correcto el commit rebota. Estas líneas NO invalidan la aprobación del dev.
