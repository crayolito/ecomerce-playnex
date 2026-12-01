# NestJS — Estructura de módulos y no-negociables día 1

> Precedencia: constitución > esta skill > `backend-reference`. Si el proyecto ya tiene una estructura, seguí ESA (constitución: respetá lo existente); no reorganices carpetas "de paso".

## Módulos por feature, NUNCA por capa técnica

```
src/
  users/
    users.module.ts
    users.controller.ts
    users.service.ts
    dto/
    entities/
    users.service.spec.ts
  orders/
  shared/          # solo lo genuinamente transversal
  main.ts
```

- Cada feature contiene todo lo suyo: controller, service, DTOs, entities, tests. Mover o borrar una feature = operar UNA carpeta.
- **Anti-patrón:** carpetas globales `controllers/`, `services/`, `dtos/` separadas por tipo. Se pudre a partir de 5–10 endpoints. Es el espejo Nest del hallazgo de `sdd-audit` "`services/` y `usecases/` conviviendo": la inconsistencia es el problema, no el estilo.

## Encapsulación de `@Module()` — la regla que casi nadie respeta

- Cada módulo **exporta solo lo que otros necesitan**; el resto queda privado.
- Cada módulo es **dueño de sus providers**. Nunca declares en un módulo un provider que pertenece a otro.
- Si necesitás algo de otro módulo: importá el módulo y usá lo que **expone**, no lo que esconde.
- `shared/` no es un basurero: si algo lo usan solo dos módulos, evaluá si uno debe exportarlo antes de "promoverlo" a shared.

Esto materializa "dependencias hacia adentro / interfaces chicas" de la constitución a nivel de módulo: el grafo de imports entre `@Module()` ES la dirección de dependencias del proyecto.

## No negociables desde el día 1 — piso mínimo, NO opt-in

> Misma categoría que la sección Seguridad de la constitución: no se saltan por tiempo ni por tamaño de proyecto. Aplican igual en un side-project que en enterprise. La ausencia de cualquiera dispara la **regla del pedido incompleto** (constitución) — se surfacea, no se rellena en silencio.

| # | Práctica | Detalle Nest | Regla de la constitución que cumple |
|---|----------|--------------|-------------------------------------|
| 1 | **ValidationPipe global estricto** | `app.useGlobalPipes(new ValidationPipe({ transform:true, whitelist:true, forbidNonWhitelisted:true }))`. Un DTO por endpoint con class-validator. | "Validá y sanitizá todo input" (A05) + allowlist de campos en escritura / mass assignment (API3). `whitelist:true` ES la allowlist de escritura. |
| 2 | **DTO ≠ Entity** | Nunca expongas la entity del ORM como contrato HTTP. Contrato de entrada = DTO; contrato de salida = DTO/serializado. | Allowlist de lectura (API3): la entity puede tener `passwordHash`/flags internos; el DTO de salida no. Y "cambios de contrato" de api-design: desacoplar API de esquema DB. |
| 3 | **Config validada al boot** | `@nestjs/config` + schema (Joi/Zod). Variable crítica faltante → la app muere al arrancar, no a las 3 AM. Cero `process.env.X` regado. | "Credenciales en variables de entorno + verificar al iniciar que existen" (A02/A04). |
| 4 | **Exception filter global** | Errores de dominio → HTTP en un solo lugar. Sin stack traces al cliente; log interno con el error real + contexto. | "Manejo de errores": manejador global, cliente no ve internos (A10). Detalle del criterio de errores: `backend-reference/references/error-handling.md`. |
| 5 | **Pipeline de seguridad** | Helmet + CORS con allowlist + límites de body + `@nestjs/throttler`. <50 líneas en `main.ts`/módulo raíz. | CORS/headers (A02) + rate limiting cuando la señal está (API pública/auth). Los controles SITUACIONALES de la constitución siguen siendo del agente detectarlos. |
| 6 | **Controllers anoréxicos** | Solo traducen HTTP ↔ dominio: `@Body()` DTO → service/use-case con datos planos → respuesta. Un `if` de negocio en el controller = ya perdiste. | "El controller nunca tiene lógica de negocio; el caso de uso nunca recibe req/res" (constitución + `patterns-by-layer.mdc`). |
| 7 | **Orden mental del request** | CORS/headers → body limits → validación DTO → guards → rate limit → controller → service. Rechazá lo malo temprano; input sorpresivo jamás toca la lógica. | Refuerza "el frontend nunca es frontera de confianza; el backend decide": lo peligroso se corta antes del handler. |

## Anti-sobreingeniería en la estructura

- No crees `shared/` gigante ni `common/` cajón de sastre para justificar acoplamiento. Rule of Three antes de promover algo a compartido.
- No partas en más módulos de los que el dominio pide. Un módulo por concepto de negocio real, no por tabla.
- La estructura de capas DENTRO de un módulo (¿service directo o repo + use-case?) NO se decide acá — se decide por dolor, en `escalado-capas.md`.
