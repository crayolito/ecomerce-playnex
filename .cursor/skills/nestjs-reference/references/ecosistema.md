# NestJS — Ecosistema oficial y módulos dinámicos

> Precedencia: constitución > esta skill > `backend-reference`. Cada paquete se adopta cuando podés nombrar el dolor que resuelve HOY (constitución → anti-sobreingeniería). Ninguno "por si acaso".

## Paquetes oficiales — cada uno con su cuándo

| Paquete | Resuelve | Cuándo SÍ |
|---------|----------|-----------|
| `@nestjs/config` | Config validada al boot | Día 1, siempre (es no-negociable, ver `estructura-modulos.md`) |
| `@nestjs/swagger` | OpenAPI generado desde los DTOs (docs que no se desactualizan porque SON el código) | Apenas haya un segundo consumidor de tu API |
| `@nestjs/throttler` | Rate limiting | Día 1 en APIs públicas / endpoints de auth (control situacional de la constitución) |
| `@nestjs/schedule` | Cron jobs | Solo trabajo de reloj liviano. Antes: `backend-reference/references/jobs-scheduling.md` (¿es reacción a un cambio? ¿in-process o proceso aparte? ¿límite de CPU?) |
| `@nestjs/bullmq` | Colas / background jobs | Cuando algo tarde >1–2 s o deba sobrevivir a un crash: emails, reportes, webhooks salientes. Conecta con "operaciones lentas van asíncronas" (constitución) |
| `@nestjs/cache-manager` | Caching | Cuando MEDISTE un endpoint caliente, no preventivamente |
| `@nestjs/terminus` | Health checks (liveness/readiness) | Apenas haya orquestador (K8s/ECS) o load balancer. Ver `produccion.md` |

**Regla transversal:** si el proyecto ya eligió un paquete para un rol (ej. un rate-limiter propio), seguí ESE; no lo reemplaces por el oficial "de paso".

## Módulos dinámicos — `forRoot() / forRootAsync() / forFeature()`

Es el patrón que en Express serían una semana de trabajo por pieza. Pero:

- ✅ Escribir TU PROPIO módulo dinámico: cuando tenés lógica configurable **reutilizada entre proyectos/apps** (una integración interna, un cliente de un servicio propio usado en varios repos).
- ❌ Módulo dinámico con `forRoot()` para algo usado en UN solo lugar con UNA sola config. Eso es ceremonia: un provider normal alcanza. (Señal de sobreingeniería en `escalado-capas.md`.)

## Agnóstico de transporte — el dominio no cambia, el bootstrap sí

La misma lógica de negocio se expone por REST, GraphQL, WebSockets, gRPC o mensajería (Kafka/RabbitMQ/Redis) cambiando el bootstrap, no el dominio. Un bootstrap por entrypoint.

- ✅ **Standalone apps** (`NestFactory.createApplicationContext`): contenedor DI sin servidor HTTP → workers de colas y CLIs que **reusan tus services**. Cuando necesitás un worker que comparte dominio: standalone app, NO un segundo proyecto copiado.
- ✅ Cuando un cliente pide GraphQL sobre tu dominio existente: agregás el transporte, no reescribís el negocio.
- ❌ Montar GraphQL + REST + gRPC "para tener opciones" con un solo consumidor. Cada transporte es superficie de mantenimiento. (Señal de sobreingeniería.)

> Si la tarea agrega un transporte que EXPONE lógica sensible (auth, pagos), sube el riesgo (constitución → sensibilidad): la política de seguridad se aplica igual sobre el nuevo transporte — un endpoint GraphQL no está exento del check de IDOR.

## Fastify adapter

Cambiar Express por Fastify = una línea en `main.ts`, ganancia real de throughput, controllers intactos.

- ✅ APIs de alto tráfico donde el throughput **importa y está medido**.
- ⚠️ Verificá compatibilidad de middlewares Express-específicos que uses (helmet, multer, etc. tienen equivalentes Fastify).
- ❌ Migrar "porque es más rápido" en una API interna de 50 req/min. Optimización sin problema medido = sobreingeniería (constitución: "primero medí").
