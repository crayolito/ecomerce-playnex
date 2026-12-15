# NestJS — Inyección de dependencias y ciclo del request

> Precedencia: constitución > esta skill > `backend-reference`. Si el proyecto ya usa un patrón (ej. un guard de auth propio), seguí ESE.

Usar NestJS solo para carpetas de controllers y services = pagar el costo del framework sin cobrar el beneficio. El diferencial real vive en el contenedor de DI y en el ciclo del request como cadena de responsabilidades. Esto es donde Nest deja de ser "Express con clases".

## 1. Inyección de dependencias — el corazón

**Aprovecharla de verdad:** tokens de inyección con interfaces para intercambiar implementaciones (repo Postgres vs. in-memory en tests, sin tocar el service); providers dinámicos (`useFactory`, `useClass`, `useValue`) según entorno; entender scopes.

- ✅ **Siempre.** Es la base de todo lo demás, no es opcional. Es cómo Nest materializa la "inversión de dependencias" de la constitución: el service depende de un token/interfaz, no de la clase concreta de infra.
- ⚠️ **Scope REQUEST:** solo cuando de verdad necesitás estado por request. Recrea el árbol de dependencias en CADA request → costo real de performance. Default = singleton. Scope REQUEST sin necesidad = hallazgo de sobreingeniería.
- ❌ **Anti-patrón:** `new MiServicio()` dentro de otro service. Mata DI y testabilidad de un golpe — y viola la constitución ("código imposible de testear sin levantar BD/servidor" es hallazgo de `auditor`).

Cómo conecta con la testabilidad (constitución → Testing): si inyectás por token/interfaz, `overrideProvider()` reemplaza la infra por un doble en memoria y testeás la lógica sin mocks pesados (ver `testing-nest.md`). Si necesitás 15 mocks, el problema es el diseño, no el test.

## 2. El request lifecycle — cada pieza tiene UN rol

El diferencial más grande vs. Express (donde todo es middleware indiferenciado): en Nest cada transversalidad tiene su lugar. Meter todo en el controller o en middleware genérico es "escribir Express dentro de NestJS".

| Pieza | Su único trabajo | Cuándo SÍ | Cuándo NO |
|-------|------------------|-----------|-----------|
| **Guards** | AuthN/AuthZ (JWT, roles, permisos, propiedad del recurso) | Siempre que haya auth | Auth con `if` en el controller |
| **Pipes** | Validar y transformar entrada | Siempre (ValidationPipe global) | Validación manual en el handler |
| **Interceptors** | Transversal: logging, timing, caching, timeouts, serialización (`ClassSerializerInterceptor` para que jamás escape un `passwordHash`) | Cuando la lógica se repite en 3+ endpoints | Un interceptor para lógica de UN solo endpoint |
| **Exception filters** | Error de dominio → HTTP centralizado | Siempre (uno global) | try/catch copiado en cada controller |

**Síntoma de mal aprovechamiento:** try/catch en cada controller, logging duplicado, checks de rol inline. Eso es Express disfrazado.

## 3. Decorators custom + metadata

`@CurrentUser()`, `@Roles('admin')`, `@Public()` combinando `SetMetadata` + `Reflector` en guards.

- ✅ Cuando el patrón se repite (leer el usuario del request, marcar roles, marcar rutas públicas): la firma del controller se vuelve autodocumentada.
- ❌ Decorator custom para algo usado UNA vez. Abstracción sin repetición = costo sin beneficio (Rule of Three, constitución).

## 4. Mapa: regla de la constitución → mecanismo Nest que la cumple

> Esto NO reemplaza la política de seguridad (esa manda desde la constitución + `backend-reference/references/security.md`). Es el DELTA: dónde poner cada control en un proyecto Nest. la verificación (skill `verificacion`)/`auditor` chequean la REGLA; acá está el CÓMO.

| Regla de la constitución | Mecanismo Nest (dónde vive) |
|---|---|
| **Autorización a nivel de objeto / IDOR** (A01) — este usuario puede tocar ESTE recurso | Guard verifica AuthN + rol grueso; **la propiedad del recurso concreto se verifica en el service/use-case** (el guard no siempre tiene el objeto todavía). No alcanza con un `@Roles`. |
| **Autorización a nivel de función / BFLA** (A01/API5) — endpoint privilegiado chequea ROL | `@Roles('admin')` + `RolesGuard` centralizado con `Reflector`. Nunca un `if (user.role===...)` suelto en el handler. |
| **Allowlist de escritura / mass assignment** (API3) | `ValidationPipe({ whitelist:true, forbidNonWhitelisted:true })` + DTO que NO incluye `role`/`price`/`isAdmin`. El body entero jamás va al ORM. |
| **Allowlist de lectura** (API3) — no filtrar `passwordHash`/flags | DTO de salida o `ClassSerializerInterceptor` + `@Exclude()` en la entity. Nunca devolver la entity cruda. |
| **Valores críticos del servidor** (API3) — precio/saldo/rol | El service calcula; el DTO de entrada solo trae IDs e intenciones. El cliente manda "quiero comprar el producto X", no el precio. |
| **Cliente no ve internos** (A10) | Exception filter global traduce a RFC 9457 (`application/problem+json`, con `code` + `correlationId` — ver `.cursor/skills/error-contract/SKILL.md`); el stack va al log, no a la respuesta. |
| **Logging de eventos de seguridad** (A09, NO opt-in) | Login fallido / authz denegada / cambio de rol se loguean (IP, timestamp, userId; nunca el secreto). Un interceptor o el guard emiten el evento. |
| **Atomicidad / Unit of Work** | El límite de transacción lo define el **use-case/service**, no el repository ni el controller (constitución). Nest no impone transacciones: las abrís explícitas en la capa de aplicación (`QueryRunner`/`prisma.$transaction`/etc.). |
| **Rate limiting** (situacional: API pública/auth) | `@nestjs/throttler` global o por ruta. Ver `ecosistema.md`. |

## Anti-patrones que la verificación (skill `verificacion`) debería marcar en un proyecto Nest

- try/catch repetido por controller en vez de exception filter global.
- Check de rol inline en el handler en vez de guard + `@Roles`.
- Entity del ORM devuelta directamente (fuga de campos internos).
- `new Servicio()` en vez de inyección.
- Scope REQUEST sin estado por request real.
- Lógica de negocio en el guard o en el interceptor (esos son transversales, no dominio).
