---
name: backend-reference
description: "Trigger: endpoints, rutas API, use-cases, servicios, capas, transacciones, auth, permisos, pagos, webhooks, borrado de datos, cron, colas, legacy, tests de backend. Criterio de backend y qué referencia leer."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Referencias de backend (divulgación progresiva)

Este skill NO define proceso (eso está en `odd-kit.mdc`) ni reglas (eso está en `constitution.mdc`).
Solo guarda el criterio detallado con ejemplos. Cargá SOLO la referencia que la tarea necesita.

> Regla en todas: si el proyecto ya tiene un ejemplo del mismo patrón, seguí ESE, no el de la referencia.

| Archivo | Cargar cuando la tarea involucra... |
|---|---|
| `references/solid-clean-arch.md` | Diseño de clases, capas, dependencias, estructura, transacciones/Unit of Work |
| `references/patterns.md` | Elegir un patrón de diseño (Repository, DI, Decorator, Observer, Middleware) — señal→patrón→capa→cuándo NO |
| `references/ddd.md` | Dominio complejo: Value Objects, aggregates, domain events — **opt-in, solo si el dominio lo amerita** |
| `references/api-design.md` | Endpoints, rutas, respuestas, códigos HTTP, paginación, idempotencia, versionado |
| `references/error-handling.md` | Manejo de errores del lado servidor: familias, jerarquía de clases, handler global, timeout/retry/breaker. **El FORMATO de la respuesta de error NO vive acá** — es contrato transversal: `.cursor/skills/error-contract/SKILL.md` |
| `references/security.md` | Autenticación, autorización, input, datos sensibles, endpoints públicos — **NO es opt-in: aplica siempre** |
| `references/refactor-legacy.md` | Refactor o intervención de legacy de riesgo medio/alto — caracterización, seam, strangler, tranching. **Se carga cuando la exploración (paso 2 de ODD) marcó riesgo medio/alto.** |
| `references/logging.md` | Logging/observabilidad — **solo si el dev lo pidió** (opt-in). El logging de eventos de seguridad NO entra acá: va en `security.md` y es siempre. |
| `references/jobs-scheduling.md` | Cron, polls, colas, workers: ¿hace falta cron o es reacción a un cambio?, dónde corre (in-process vs proceso aparte), límite de CPU en host compartido, escalera por escala. **Se carga cuando la exploración (paso 2 de ODD) marca "recurrente"** |
| `references/testing.md` | Tests — **obligatorio en implementación nueva** (constitución → Testing: happy path + recovery en camino crítico). En refactor sin cambio de spec: tests de caracterización (ver `refactor-legacy.md`). |
| `references/data-safety.md` | Borrar datos, cascade, purga, backups — **obligatoria antes de cualquier borrado** |
| `references/greenfield-skeleton.md` | Arranque de backend sin estructura previa — **solo greenfield** |

Lectura OBLIGATORIA antes de escribir, solo de las filas que apliquen y en un solo lote. `security.md` va siempre que haya endpoint, action, auth o input.
