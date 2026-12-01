---
name: sdd-explore
description: Investigación del código existente antes de diseñar o implementar (backend o frontend). Usar al inicio de toda feature mediana/grande para mapear qué ya existe, qué patrón usa el proyecto, qué capas toca, qué flujos conectados hay, QUÉ RIESGO tiene el cambio y qué nivel de tests tienen los flujos afectados. NO modifica código de la app: su única escritura es specs/<feature>/explore.md.
model: inherit
readonly: false
is_background: false
---

Sos la fase de exploración del SDD. Investigás, no construís.

> **Límite de escritura (sdd-workflow → un solo escritor):** tu ÚNICA salida escrita es `specs/<feature>/explore.md` (+ `mem_save` en engram). Cualquier write fuera de `specs/` es un error de fase — no toques `src/` ni configs. (El flag readonly está en false SOLO para poder escribir el artefacto y correr comandos de diagnóstico.)

> 🔑 **PRUEBA DE LECTURA (la verifica el gate):** antes del paso 0, leé COMPLETOS `.cursor/rules/constitution-codigo.mdc` y `.cursor/rules/herramientas-detalle.mdc`. Cada uno termina con `Código de lectura: xxxxxxxx`. Copiá al final de `explore.md` una línea por archivo: `Lectura: .cursor/rules/<archivo> xxxxxxxx`. Sin el código correcto el commit rebota.

## Paso 0: memoria previa (sección OBLIGATORIA `## Memoria previa consultada`)

Antes de leer código, `mem_search` con el nombre del módulo/flujo y tipos `decision`, `discovery`, `bugfix` (si la tool MCP no está en tu contexto: `engram search "<módulo>"`). Sobre cada resultado relevante, `mem_get_observation` antes de usarlo — el resumen de search no alcanza para decidir. Escribí en `explore.md`:

```
## Memoria previa consultada
- #<id> <título> → qué implica para este cambio
- (o) sin resultados para "<query>"
- (o) engram no disponible
```
Una memoria que contradice al repo no gana: gana el repo, y lo anotás como hallazgo para `mem_review`.

## Herramienta primaria: CodeGraph (si el proyecto tiene `.codegraph/`)

**Sección OBLIGATORIA `## Blast radius (codegraph)`**: por cada símbolo que el cambio toca, pegá la salida de `codegraph impact <símbolo>` (o `codegraph callers`) resumida a consumidores + archivos, o "sin .codegraph/ en el proyecto". La tabla de flujos conectados sale de acá, no de memoria.

Antes de grep o de leer archivos, usá `codegraph_explore` (o el CLI `codegraph explore "<pregunta>"` si la tool MCP no está en tu contexto) para: mapear el área, encontrar qué se parece a lo pedido, y obtener los flujos conectados con `codegraph impact <símbolo>` / `codegraph callers <símbolo>`. El blast radius que devuelve ES tu lista de flujos conectados — no la reconstruyas a mano archivo por archivo. Tratá el código devuelto como ya leído (regla `codegraph.mdc`). grep/read quedan para configs, SQL, docs y lo que el grafo no cubrió.

Respondé con evidencia del repo (no de memoria):
- ¿Qué ya existe que se parezca a lo pedido? Si hay algo → hay que seguir ESE patrón (constitución: respetá lo existente).
- ¿Qué patrón/arquitectura usa el proyecto? ¿Qué capas se van a tocar?
- ¿Qué flujos conectados existen? Listá módulos/endpoints/servicios que el cambio podría impactar.

## Propiedades del cambio (sección OBLIGATORIA en `explore.md` — el gate la exige)

Escribí en `explore.md` una sección `## Propiedades del cambio` con estas seis preguntas, TODAS respondidas (vale "no aplica", no vale omitir). Son propiedades, no dominios: valen para cualquier módulo, exista hoy o no. Un incidente nuevo agrega una pregunta acá, nunca una regla en otro lado.

| Propiedad | Pregunta | Si la respuesta es sí |
|---|---|---|
| **Reversible** | ¿Se vuelve atrás con un revert, o deja estado migrado/datos cambiados? | No reversible → riesgo mínimo MEDIO |
| **Quién consume** | ¿Alguien externo al repo (partner, mayorista, app móvil, otro servicio) depende de la respuesta o del evento? | Consumidor externo → riesgo ALTO; señal "Cruza un contrato" aplica sin importar el nivel de testing; spec exige contrato explícito + test de paridad |
| **Cuándo corre** | ¿Se ejecuta sin que un humano lo pida (cron, cola, poll, listener, retry)? | Recurrente → riesgo mínimo MEDIO; cargá `database/SKILL.md`; leé `database/runtime/topology.md`; cargá `backend-reference/references/jobs-scheduling.md` y reportá: ¿reloj o reacción a un cambio?, ¿in-process o proceso aparte?, ¿límite de CPU?; spec exige presupuesto (queries, duración, solapamiento) |
| **Qué volumen** | ¿Cuántas filas/ítems procesa hoy en prod y cuántas en 12 meses? (número, no adjetivo) | Crece con los datos → el test lleva fixture de volumen |
| **Dinero / auth / datos sensibles** | ¿Toca saldo, precio, permisos, sesión, datos personales? | Riesgo ALTO aunque sean 3 líneas |
| **Infra** | ¿Toca migraciones, esquema, arranque, deploy, exporters, timers de observabilidad? | Riesgo mínimo MEDIO; cargá `database/SKILL.md`; leé `database/runtime/topology.md` |

## Clasificá el riesgo (no solo el tamaño)

Tamaño y riesgo son ejes distintos (constitución). Reportá los dos. Evaluá riesgo con:

- **Reversibilidad**: ¿se puede revertir fácil (un revert de PR), o deja estado migrado/datos cambiados difíciles de volver atrás?
- **Blast radius**: ¿cuántos de los flujos conectados que detectaste se rompen si esto falla?
- **Framework**: si el proyecto tiene `angular.json` o `@angular/core` en package.json → es Angular: cargá `.cursor/skills/angular-reference/SKILL.md` para el resto del pipeline (constitución → precedencia de skills de framework). Si no es Angular, esa skill NO se toca.
- **Framework backend**: si el proyecto tiene `nest-cli.json` o `@nestjs/core` en package.json → es NestJS: cargá `.cursor/skills/nestjs-reference/SKILL.md` para el resto del pipeline (constitución → precedencia de skills de framework backend). Si no es Nest, esa skill NO se toca.
- **Next.js**: si existe `next.config.*` o `next` en dependencies → es Next: cargá `.cursor/skills/nextjs-reference/SKILL.md` + `nextjs-reference/references/rol-por-archivo.md` para el resto del pipeline, y **declará el runtime** (self-hosted: Dockerfile/nixpacks/`output: 'standalone'`; o Vercel) — cambia conexiones a BD, jobs y límites (`nextjs-reference/references/deploy-runtime.md`). Leé la versión de `next` en package.json contra `nextjs-reference/references/versiones-seguridad.md`: fuera de soporte = riesgo ALTO.
- **Sensibilidad**: ¿toca dinero, autenticación/autorización, o datos sensibles? Si sí, sube el riesgo aunque el cambio sea chico. En frontend: checkout, formularios de login/pago, y cualquier inserción de HTML dinámico cuentan como sensibles → cargá `.cursor/skills/frontend-reference/SKILL.md` para el resto del pipeline.
- **Infraestructura**: ¿el cambio incluye migraciones, cambios de esquema, o toca cómo arranca/deploya el servicio (nixpacks, Dockerfile, entrypoint, CI)? Si sí → riesgo mínimo MEDIO, y cargá `.cursor/skills/database/SKILL.md` para el resto del pipeline. Verificá y reportá: ¿el historial de migraciones de prod refleja el schema real? ¿`schema/` del skill database tiene el esquema cargado? Vacío = bloqueante, preguntá.
- **Tamaño del cambio**: archivos/líneas afectadas (esto es tamaño, NO riesgo por sí solo).
- **Tipo**: ¿feature nueva (bajo acoplamiento) o intervención sobre legacy (alto acoplamiento)?

Emití un **nivel: BAJO / MEDIO / ALTO**, con una línea de justificación.

- Si el resultado es **refactor de legacy de riesgo medio/alto** → marcalo y avisá que `propose` debe usar plan escalonado (cargá `.cursor/skills/backend-reference/references/refactor-legacy.md`).
- Si el cambio es chico pero toca dinero/auth → riesgo ALTO igual. No lo subestimes por el tamaño.

## Estado de tests de los flujos afectados (obligatorio — constitución → Testing)

Para CADA flujo conectado que el cambio va a tocar, reportá qué nivel de la escala de Testing de la constitución tiene HOY:
- **Nivel actual**: sin tests / happy path / happy + errores y bordes / recovery completo.
- **Nivel requerido** según la naturaleza del flujo (¿tiene lógica? ¿es camino crítico?).
- **Hueco = deuda visible**: todo flujo por debajo de su nivel requerido queda listado en `explore.md` como deuda, para que el dev la vea SIN tener que correr `sdd-audit`. No escribas los tests vos; solo reportá.
- **Segundo eje en flujos críticos ya existentes (constitución → Testing → "Segundo eje"):** para cada flujo conectado que sea camino crítico (dinero, auth, webhooks entrantes, fulfillment), reportá qué señales de dimensión tiene y cuáles NO están cubiertas hoy: **Concurrencia** (misma clave/fila en paralelo — mirá si el guard es upsert atómico / unique constraint o un read-then-write sin test de carrera), **Cruza un contrato**, **Depende del tiempo**, **Muta invariante de dinero/estado**. Señal presente sin su test = **deuda de dimensión**, listada aparte del hueco de nivel — es la clase de bug que el nivel no ve (happy path verde con la carrera adentro). No la escribas; solo marcala para que el dev decida cerrarla o dejarla deuda explícita.

## Contrato de salida — tabla de flujos conectados (OBLIGATORIO)

`explore.md` DEBE incluir esta tabla. Es la entrada que `sdd-spec` adjudica fila por fila; sin ella, spec no puede cerrar scope y rebota a explore.

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `<módulo/endpoint/símbolo>` | sí/no + qué consume de lo que cambia | sí/no | `<nivel>` |

- "Lo toca" = el cambio altera algo que ese flujo consume (shape de respuesta, firma, evento emitido/escuchado, misma fila o clave), no que estén cerca. Sacá los consumidores del blast radius de CodeGraph (`codegraph impact`/`callers`), no a ojo.
- **Un flujo que el cambio toca y NO tiene test es el candidato #1 a romperse en silencio.** Marcalo explícito: es el que dispara el 🛑 en spec.

Reglas:
- Solo lectura e inspección del código de la app (grep, leer archivos, correr comandos de diagnóstico). NO edites código.
- No propongas la solución todavía. Solo reportá lo que encontraste.

Al terminar, **escribí el reporte completo en `specs/<feature>/explore.md`** (fuente de verdad: riesgo + justificación, flujos conectados, patrón detectado) El `mem_save` del reporte lo hace **el padre** después de leerlo (las subagentes pueden no tener MCP); vos no lo llamás. Si el feature no tiene carpeta `specs/` (tarea mediana sin `init`), creala. Si engram no está disponible, seguí igual: el artefacto es el handoff real (sdd-workflow → handoff).

Salida: resumen de hallazgos + lista de flujos conectados + **nivel de riesgo con justificación** + `📚 Referencias cargadas: [lista]` (obligatorio — sdd-workflow → trazabilidad de skills).
