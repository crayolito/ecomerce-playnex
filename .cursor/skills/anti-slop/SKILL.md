---
name: anti-slop
description: Criterio para detectar código especulativo, sobre-ingeniería y defectos típicos del código generado por IA (YAGNI y familia, code smells de "algo que existe sin que nada lo use", defensive overreach, bugs enmascarados, helpers duplicados). Cargar SOLO en auditor, en la verificación al revisar un diff generado por agente, o cuando el dev pida review/limpieza de código IA. NO cargar al escribir código normal: el piso ya vive en la constitución y aplica siempre sin esta skill.
---

# Anti-slop — lo que la IA agrega y nadie pidió

> El PISO ya es constitución (siempre activo, no se repite acá): no hacer más de lo pedido, anti-invención (sin `any`/casts, sin APIs no verificadas), respetar el patrón existente, límites de confianza, no debilitar tests, anti-sobreingeniería. Esta skill es el criterio de REVISIÓN: cómo reconocerlo en un diff y qué severidad darle.

## 1. La regla de fondo

Tratar el output del agente como el PR de un junior: mismo review línea por línea, mismos gates, mismo estándar. "Pasaron los tests" no es review — los tests los pudo haber escrito o ajustado el mismo agente.

## 2. YAGNI y familia — qué pregunta responde cada una

| Regla | Origen | Pregunta en el review |
|---|---|---|
| YAGNI | XP (Beck, Jeffries) | ¿Hay un caso real HOY, o es para "cuando crezca"? |
| DTSTTCPW | XP | ¿Es lo más simple que resuelve el caso de hoy? |
| 4 reglas de Simple Design | Kent Beck | ¿Pasa tests → revela intención → sin duplicación → mínimo de elementos? (en ese orden de prioridad) |
| Rule of Three | Don Roberts, vía Fowler (*Refactoring*) | ¿Esta abstracción tiene 3 usos reales o 1-2? |
| AHA | Kent C. Dodds | ¿Esta abstracción es correcta, o es peor que duplicar? |
| Premature optimization | Knuth, 1974 | ¿Hay medición que justifique la optimización? |

Límite de YAGNI: decisiones caras de revertir (esquema de tabla grande, contrato público, protocolo con terceros) sí merecen diseño anticipado — eso es el diseño (en el documento ODD) + ADR, no especulación. YAGNI se templa ahí, no se ignora.

## 3. Smells que son síntoma directo de no haber aplicado YAGNI

Del catálogo de *Refactoring* (Fowler/Beck; la agrupación en "Dispensables/Couplers" es de refactoring.guru, no del libro, y la 2ª edición cambió la lista):

| Smell | Cómo se ve en código de IA | Severidad |
|---|---|---|
| Speculative Generality | Interfaz con una sola implementación, parámetro opcional que nadie pasa, factory/strategy para un solo caso | 🟡 |
| Middle Man / pass-through | Wrapper que solo delega (`getUser = (id) => repo.getUser(id)`), capa "service" que no agrega nada | 🟡 |
| Lazy Class | Clase/módulo creado "por estructura" con una línea de lógica | 🟡 |
| Dead Code | Ramas imposibles, exports sin consumidor, flags nunca activados | 🟡 |
| Duplicate Code | Helper nuevo equivalente a uno existente (ver 4.e) | 🟡 / 🟠 si es regla de negocio duplicada |

## 4. Defectos típicos del código generado — dónde los caza el kit

| Defecto | Cómo reconocerlo | Dónde se hace cumplir | Severidad |
|---|---|---|---|
| a. Defensive overreach | Null-check sobre un valor ya validado/tipado, try/catch que loguea y re-lanza, validación repetida en capas internas | Constitución → Seguridad (validar en la FRONTERA, confiar adentro) | 🟡 |
| b. Sobre-ingeniería cargo-cult | Retry, circuit breaker, cache o patrón sin el problema que lo justifica | Constitución → anti-sobreingeniería; `auditor` §5 | 🟡 |
| c. Convention drift | Naming, manejo de errores o logging distinto al del repo | Constitución → Código existente; `patterns-by-layer.mdc` | 🟡 |
| d. Bug enmascarado | `setTimeout`/sleep para tapar una carrera; cast/`any` para callar tsc; catch que devuelve default; **test/assert modificado para que pase** | Constitución → Anti-invención; gate `typecheck`; verify → Testing | 🔴 si es test debilitado sin declarar; 🟠 el resto |
| e. Helper duplicado | Función nueva que hace lo mismo que una existente con otro nombre | `codegraph.mdc` (buscar antes de crear); opcional `jscpd` | 🟡 |
| f. Comentario obvio / "tell" | Comentario que repite el código, emojis, secciones decorativas | `code-comments/SKILL.md` | 🟢 |

## 5. Cómo revisar un diff de agente (auditor / la verificación)

1. `git diff` de tests: ¿algún `expect`/assert existente cambió de valor, se relajó (`toBeTruthy` donde había valor exacto) o se borró? Si sí y `## Specs` del documento ODD no lo declara con motivo → 🔴.
2. Por cada función/archivo NUEVO: `codegraph_explore` "¿existe algo que ya haga esto?". Si existe → 🟡 duplicado.
3. Por cada abstracción nueva (interfaz, clase base, factory, wrapper): contar usos reales. < 3 sin razón escrita → 🟡.
4. Por cada try/catch y null-check nuevo: ¿está en una frontera de confianza? Si no → 🟡.
5. Por cada `setTimeout`, retry, `as`, `!`, `@ts-expect-error` nuevo: ¿resuelve la causa o la tapa? Tapa → 🟠.

## 6. Herramientas opcionales (NO son gate por defecto)

- `jscpd` — detección de duplicación, madura. Candidata a gate del recibo si el equipo la adopta.
- `slop-scan` — heurísticas de código generado (catch que loguea y sigue, wrappers pass-through, firmas duplicadas); su modo `delta` falla solo por hallazgos NUEVOS respecto de la rama base, que es lo único útil en un repo existente. Proyecto joven (2026): evaluarlo antes de hacerlo gate.
- `deslop` (CLI sobre el diff, salida JSON) — muy joven (repo de un commit al verificar, 2026-09-22). No usar como gate.

Adoptar cualquiera es dependencia nueva → pedirlo al dev (constitución → Anti-invención). Ninguna reemplaza el paso 1 de la sección 5.
