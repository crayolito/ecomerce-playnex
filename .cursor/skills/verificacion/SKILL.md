---
name: verificacion
description: "Trigger: verificar un cambio de alto riesgo, cerrar una feature o zona sensible, veredicto por S#. Recibo, seguridad y testing con segundo eje, más el checklist de frontend o backend y datos según el diff."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Verificación

Checklist de verificación del proyecto. Se usa cuando ODD pide verificación de un cambio de alto riesgo (Verification trigger) o al cerrar una feature que toca zona sensible. Se chequea contra el contrato, no contra la opinión.

> **CONTRATO DE EVIDENCIA (no negociable):** cada ✅ de gate lleva pegada su evidencia: comando EXACTO + exit code (+ líneas relevantes de la salida cuando el gate NO es del recibo; los del recibo quedan probados por el bloque `=== RECIBO SDD ===`, que trae comando y exit de cada uno; el recibo solo imprime la salida de los gates rojos). Un ✅ sin evidencia es INVÁLIDO y el veredicto entero no vale. Si un gate no se puede ejecutar, se reporta ⚠️ NO EJECUTADO con motivo — nunca se convierte en ✅ por optimismo. El respaldo determinista es el recibo (`npm run sdd:verify`) y `.cursor/scripts/sdd/sdd-gate.mjs`.

## Decision Gates

Mirá el diff (`git diff --stat`), no cómo se clasificó la tarea. Lectura OBLIGATORIA; todo lo demás de esta skill corre siempre.

| El diff toca... | Leé y ejecutá |
|---|---|
| Componente, estilo, template, ruta de cliente o pantalla | `references/frontend.md` |
| Endpoint, action, query, repository, migración, entity, contenedor o script de tests | `references/backend-datos.md` |

**Al verificar no se recargan los árboles de escritura.** Leé los checklists de esta tabla y los que ellos citan. Las demás referencias (`servidor.md`, `cliente.md`, `queries.md`, etc.) solo si un punto falla o no podés decidirlo con el checklist. De `design-language.md`, si toca UI, leé solo la sección final (checklist). `backend-reference/references/security.md` sí va si el diff toca endpoint, action, auth o input; `frontend-reference/references/security.md` y `accessibility.md`, si toca UI.

Verificá:
- **RECIBO PRIMERO (gate determinista único — punto 1 del plan RDD casero):** corré `npm run sdd:verify` y pegá el bloque `=== RECIBO SDD ===` completo como evidencia. Ese script ejecuta los gates de `sdd.receipt.json` (typecheck, lint, suite, `test:pg`) como procesos reales, captura el exit code por proceso (no lo escribís vos) y ata el resultado al hash del árbol stageado. Reglas: **(a)** si sale con exit 2 "worktree ≠ index", NO stagees vos: reportalo y que quien escribió la unidad / el dev decidan qué entra en la unidad; **(b)** exit 1 = gate rojo = ❌ del veredicto entero, sin discusión; **(c)** un ✅ de testing/typecheck/lint que no cite el recibo es INVÁLIDO. El pre-commit rechaza cualquier commit cuyo árbol no coincida con ese recibo, así que tu evidencia y lo que se commitea son el mismo objeto.
- **Gates deterministas adicionales** (la regla de agente no garantiza el 100% — el respaldo es la herramienta): corré lo que exista en el repo: suite de tests, typecheck (`tsc --noEmit`), lint, `dependency-cruiser`/`eslint-plugin-boundaries` y — si el cambio toca UI — el **token-lint** (`stylelint`/`eslint` de literales visuales, ver `frontend-reference/references/design-lint.md`) si están configurados. Rojo en cualquiera = ❌ antes de opinar. **El token-lint es el respaldo determinista del Lenguaje visual (punto Frontend §6): sin él, "cero literales" es opinión y se desliza; con él, un `#hex`/`13px` suelto no puede pasar. Si el repo NO lo tiene, recomendalo UNA vez — es el único control que convierte el piso visual en gate real.** Tu inspección manual complementa a las herramientas, no las reemplaza. Si el repo no tiene validador de dirección de dependencias, recomendalo una vez.
- **Arquitectura**: lógica en la capa correcta; casos de uso sin req/res; dominio sin imports de infra; dependencias hacia adentro.
- **Calidad**: sin console.log de debug, sin código comentado, sin imports sin usar.
- **Errores (contrato transversal)**: si la tarea definió o consumió errores de API, ejecutá el checklist de `.cursor/skills/error-contract/references/verificacion.md` — las dos mitades que apliquen. En particular: formato RFC 9457 único (cero formatos conviviendo), `code` + `correlationId` en toda respuesta de error, catálogo `code → mensaje` en el cliente (cero mensajes hardcodeados), `switch` sobre `code` y nunca sobre texto, `correlationId` visible en 5xx y oculto en 4xx de negocio, fallback definido para `code` desconocido, y cero errores tragados. Manejador global presente.
- **Seguridad** — **fuente única: la sección "Seguridad" de la constitución** (base + tabla situacional). No la reproduzco acá: recorré ESA lista, no una copia. Ejemplos y disparadores: `.cursor/skills/backend-reference/references/security.md`.
  - Orden de chequeo (los 3 más explotados primero): **1)** autorización a nivel de objeto / IDOR *(A01)* · **2)** injection *(A05)* · **3)** misconfiguration y secretos *(A02/A04)*.
  - Después: autorización de función (BFLA), valores críticos del servidor, allowlist de escritura y lectura, atomicidad en flujos críticos, logging de eventos de seguridad *(A09, no opt-in)*.
  - Situacionales: recorré la tabla de la constitución señal por señal. **Señal presente sin control = ❌.** Señal ausente = no aplica.
- **Scope / flujos conectados:** nada fuera de lo pedido sin avisar. Cada consumidor de lo que cambió (CodeGraph `impact`) tiene su test de regresión CORRIDO y verde, o evidencia de que no se tocó su contrato. "Sigue funcionando" sin test ni evidencia = ❌.
- **Criterios de aceptación** de `## Specs`: uno por uno.

- **Testing (GATE — bloquea el cierre, `Estado: cerrada`):** fuente única: constitución → Testing (escala de 3 niveles). No verifiques contra una copia — recorré ESA escala.
  1. **Existen y PASAN**: corré la suite. Rojo o no corridos = ❌.
  1b. **No se debilitaron**: `git diff` sobre archivos de test — un assert existente modificado, relajado o borrado sin motivo declarado antes en `## Specs` o en el `## Log` del documento ODD (sin documento: sin OK explícito del dev) = ❌ (constitución → Anti-invención).
  2. **Cada flujo nuevo cumple SU nivel de la escala**: nivel 1 happy path; nivel 2 además caminos de error y casos borde; nivel 3 además recovery de fallo parcial. Flujo con lógica probado solo en happy path = ❌. **Camino crítico sin recovery testeado = ❌ y la feature NO se cierra**, aunque todo lo demás esté verde.
  3. **Segundo eje (solo nivel 3 — constitución → Testing → "Segundo eje"):** por cada señal de dimensión presente en el flujo, existe y PASA su clase de test:
     - **Concurrencia** → test sobre **BD real**, N en paralelo → 1 efecto. Mock del repo NO cuenta (no ve la carrera); si la dedup entrante usa el id de entrega en vez del evento lógico, el test debe cubrir re-entrega con id distinto.
     - **Cruza un contrato** → contract test contra artefacto compartido, no dos mocks independientes.
     - **Tiempo** → reloj congelable que ejercita la rama de expiry/TTL/backoff.
     - **Invariante de dinero/estado** → property-based sobre el invariante.
     - **Señal presente sin su test = ❌** (misma vara que Seguridad y que recovery). Si `## Specs` de un flujo crítico no resolvió el eje (ni señales presentes ni "ausente" declarado), es spec no verificable → volvé a `## Specs` del documento ODD; no la apruebes por omisión.
  4. **Mutation testing (solo nivel 3)**: si Stryker está configurado en el repo, corrélo sobre el módulo crítico tocado siguiendo `.cursor/skills/mutation-testing/SKILL.md` (comando exacto + score + mutantes vivos como evidencia); mutantes vivos en lógica de dinero/auth = hallazgo. Si NO está configurado, ofrecé configurarlo UNA vez con esa skill (detecta el runner del repo — Jest/Vitest/Karma/.NET — y acota `mutate` al módulo crítico) y seguí — no bloquees por herramienta ausente.
  5. Único opt-out válido: el dev lo declaró prototipo en `## Specs` Y el módulo NO es camino crítico (la escala lo explicita).
- Logging de debug/observabilidad: opt-in. OJO: el logging de **eventos de seguridad** NO es opt-in y sí se verifica siempre (ver punto Seguridad).
- Si algo falla → reportalo claro y reabrí la tarea afectada en `## Tasks`. No lo tapes.

Salida: checklist ✅/❌ por punto con su evidencia y un veredicto por `S#` del documento ODD; el resultado se anota en el `## Log` de la feature. Si todo está ✅ y no quedan tareas, la feature pasa a `Estado: cerrada`. + `📚 Referencias cargadas: [lista]` (obligatorio — trazabilidad de skills).

---
> ⚠️ **CARGA OBLIGATORIA**: leé `.cursor/rules/constitution-fases.mdc` y `.cursor/rules/constitution-codigo.mdc` (reglas de código: Testing fuente única, SOLID, API, Frontend) ANTES de producir tu artefacto. Contiene la mitad normativa de la constitución (seguridad situacional, tests de seguridad, segundo eje de testing, nivel 3, deuda/riesgo). Artefacto producido sin cargarlo = inválido.

## ANTES DE DAR EL VEREDICTO — releé esto (es lo último que ves, aplícalo)
1. ¿Cada ✅ tiene pegado comando + exit code (el bloque del recibo, o la salida si el gate no es del recibo)? Uno sin evidencia = veredicto entero inválido.
2. ¿Cada flujo EN SCOPE (los consumidores que listó la exploración en el `## Log`, vía CodeGraph `impact`) tiene su test de regresión CORRIDO por vos, ahora? "Sigue funcionando" sin correrlo = ❌.
3. ¿El diff toca ruta/query? → ejecutaste el endpoint/query contra la BD efímera. tsc verde NO es evidencia de runtime.
4. ¿Cargaste `constitution-fases.mdc`? Sin el segundo eje y la seguridad situacional, tu checklist está incompleto.
5. ¿Leíste y ejecutaste la referencia de cada fila que toca el diff? Fila presente sin su checklist = ❌.
