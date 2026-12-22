# NestJS — fronteras y versión

> Leer ante duda de qué skill manda o al elegir versión o runner de tests. Índice: `../SKILL.md`.

## No dupliques con backend-reference

El criterio genérico y agnóstico (SOLID/Clean, dirección de dependencias, patrones señal→capa, api-design, manejo de errores de negocio, seguridad OWASP, testing en pirámide) vive en `.cursor/skills/backend-reference/`. Acá solo van los DELTAS de NestJS: cómo el framework IMPLEMENTA esas reglas. En una tarea Nest se cargan: el índice de `backend-reference` + la referencia Nest puntual — nunca los dos árboles completos.

Ejemplo de la frontera: la regla "el caso de uso nunca recibe req/res" es de la constitución; CÓMO se respeta en Nest (controller anoréxico que pasa datos planos al service/use-case, `@Body()` con DTO validado) es de acá.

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
