---
name: nestjs-reference
description: "Trigger: nest-cli.json, @nestjs/core, *.module.ts, controllers, guards, pipes, interceptors, exception filters, DI. SOLO si el proyecto es NestJS (no Express, Fastify ni Next): delta de Nest y qué referencia leer."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Referencias de NestJS (divulgación progresiva)

Este skill NO define proceso (eso está en `odd-kit.mdc`) ni política (eso está en `constitution.mdc`).
Guarda el criterio específico de NestJS. Cargá SOLO la referencia que la tarea necesita — nunca todas.

> **Precedencia (constitución → backend/framework):** constitución > esta skill > `backend-reference` genérico.
> Esta skill manda en lo ESPECÍFICO del framework (el contenedor de DI, guards/pipes/interceptors/filters, estructura de módulos, ecosistema oficial, CÓMO se testea en Nest).
> La constitución manda en POLÍTICA (QUÉ se testea, seguridad OWASP, atomicidad/Unit of Work, api-design, gates del recibo) — eso NO cambia por framework.
> Si el proyecto ya tiene un ejemplo del mismo patrón, seguí ESE, no el de la referencia.

## Principio rector de esta skill — el MENÚ, no el checklist

NestJS ya te entrega una arquitectura; el trabajo no es apilarle otra encima, es decidir CUÁNTA de la tuya necesitás. Cada mecanismo de acá se adopta cuando podés **nombrar el dolor concreto y actual** que resuelve (constitución → anti-sobreingeniería). Adoptar todo el menú en un CRUD no es criterio senior: es ceremonia sin beneficio. El eje **riesgo ≠ tamaño** y **complejidad de dominio ≠ tamaño de tarea** de la constitución mandan también acá: la capa entra por dolor, no por simetría.

## Estatus de cada referencia — respetá la simetría con la constitución

- **Siempre activas (NO opt-in):** los "no negociables día 1" de `estructura-modulos.md` (ValidationPipe global, DTO≠Entity, config validada al boot, exception filter global, pipeline de seguridad) son el piso mínimo — misma categoría que la sección Seguridad de la constitución.
- **Por defecto al escribir Nest:** `di-ciclo-request.md`, `estructura-modulos.md`.
- **Cuando la tarea lo dispara:** `escalado-capas.md` (decisión de capas/patrones), `ecosistema.md` (paquete oficial), `produccion.md` (deploy/operación).
- **Obligatoria en implementación nueva (constitución → Testing):** `testing-nest.md` es el CÓMO; el QUÉ (happy path + recovery en camino crítico) lo define la constitución y no se negocia por framework.

| Archivo | Cargar cuando la tarea involucra... |
|---|---|
| `references/estructura-modulos.md` | Estructura de carpetas (módulos por feature), encapsulación de `@Module()`, y los no-negociables día 1 (ValidationPipe, DTO≠Entity, config al boot, exception filter, pipeline de seguridad, controllers anoréxicos) |
| `references/di-ciclo-request.md` | Inyección de dependencias (tokens, providers, scopes), y el ciclo del request como cadena: guards → pipes → interceptors → exception filters. Incluye el mapa "regla de la constitución → mecanismo Nest" |
| `references/escalado-capas.md` | Decidir CUÁNTA arquitectura: service directo vs repositorio vs clean/hexagonal, según dolor real. CQRS/Event Sourcing/microservicios. Señales de sobreingeniería. **El gating de complejidad lo evalúa la exploración (paso 2 de ODD), no el tamaño** |
| `references/ecosistema.md` | Elegir un paquete oficial (`@nestjs/config`, `swagger`, `throttler`, `schedule`, `bullmq`, `cache-manager`, Terminus), módulos dinámicos (`forRoot/forFeature`), multi-transporte (GraphQL/gRPC/WS), Fastify adapter |
| `references/produccion.md` | Operar en prod: logging estructurado, health checks, migraciones versionadas (nunca `synchronize: true`), graceful shutdown, versionado de API |
| `references/testing-nest.md` | CÓMO se testea EN Nest (`Test.createTestingModule`, `overrideProvider`, supertest e2e, Vitest). El QUÉ es obligatorio lo define la constitución → Testing |

Fronteras con otras skills y decisiones de versión: `references/fronteras-version.md`.
