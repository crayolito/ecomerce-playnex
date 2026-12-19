---
name: nestjs-reference
description: Referencias técnicas específicas de NestJS (v11+, DI container, guards/pipes/interceptors/filters, módulos por feature, ecosistema oficial, testing con Test.createTestingModule) para crear proyectos nuevos o intervenir existentes. Cargar SOLO si el proyecto ES NestJS — señales: existe nest-cli.json, @nestjs/core en package.json, archivos *.module.ts / *.controller.ts con decoradores Nest, o el dev menciona Nest explícitamente. NO cargar en proyectos Express puro, Fastify puro, Hono, Koa ni de otro stack (ahí aplica solo backend-reference genérico). No es un workflow.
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

## No dupliques con backend-reference

El criterio genérico y agnóstico (SOLID/Clean, dirección de dependencias, patrones señal→capa, api-design, manejo de errores de negocio, seguridad OWASP, testing en pirámide) vive en `.cursor/skills/backend-reference/`. Acá solo van los DELTAS de NestJS: cómo el framework IMPLEMENTA esas reglas. En una tarea Nest se cargan: el índice de `backend-reference` + la referencia Nest puntual — nunca los dos árboles completos.

Ejemplo de la frontera: la regla "el caso de uso nunca recibe req/res" es de la constitución; CÓMO se respeta en Nest (controller anoréxico que pasa datos planos al service/use-case, `@Body()` con DTO validado) es de acá.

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

## Fronteras con otras piezas del stack — no dupliques criterio

- **Base de datos** (migraciones, esquema, TypeORM/Prisma/Drizzle, `synchronize`, N+1): vive en `.cursor/skills/database/SKILL.md`. Esta skill solo apunta ahí; no re-escribe reglas de migración.
- **Seguridad**: la política OWASP es de la constitución + `backend-reference/references/security.md`. Acá solo el DELTA de CÓMO Nest la implementa (Guards para authz, `ClassSerializerInterceptor` para allowlist de lectura, `whitelist:true` del ValidationPipe para mass-assignment).
- **Patrones señal→capa** (Repository, DI, Decorator, Observer): tabla en `backend-reference/references/patterns.md`. Acá solo cómo se materializan con el contenedor de Nest.
- **Contrato de errores** (formato RFC 9457, `code`, `correlationId`, qué ve el usuario): `.cursor/skills/error-contract/SKILL.md` — transversal. Acá solo el DELTA de cómo se implementa en Nest (exception filter global, `HttpException` propias, `ClassSerializerInterceptor`).
- **Frontend Angular**: `.cursor/skills/angular-reference/`. Nest y Angular comparten filosofía (DI, decorators, módulos) pero son stacks distintos — no cruces las referencias. En un monorepo full-stack Nest+Angular se cargan ambos índices, nunca los dos árboles completos.

## Decisiones de versión (chequear contra el package.json real del proyecto)

- **v11 es la baseline estable** (SWC como transpilador por defecto, ESM, Node 24+). Standalone apps (AppModule opcional) para workers/CLIs que reusan el dominio.
- **v12 en camino** (migración total a ESM, Vitest reemplaza a Jest como runner por defecto, Standard Schema en validación, Rspack en el CLI). Si el proyecto está en `@next`, ajustá tooling; el criterio arquitectónico de estas referencias no cambia.
- **Runner de tests:** Vitest es la dirección oficial (y coincide con la decisión de `angular-reference`). En proyectos v11 con Jest legacy, seguí Jest (constitución: respetá lo existente); no migres el runner "de paso".
