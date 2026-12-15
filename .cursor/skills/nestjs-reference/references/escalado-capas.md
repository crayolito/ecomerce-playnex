# NestJS — Cuánta arquitectura: escalado por dolor real

> Precedencia: constitución > esta skill > `backend-reference`. La **complejidad de dominio la evalúa la exploración (ODD)**, no el tamaño de la tarea (constitución: son ejes distintos). Esta referencia traduce ese criterio al mundo Nest.

## La regla de oro (constitución → anti-sobreingeniería, aplicada a Nest)

La arquitectura se **gana con dolor real**, no se instala por defecto. Antes de agregar una capa, patrón o abstracción, respondé:

1. ¿Qué problema concreto y ACTUAL resuelve? (nombrarlo, no intuirlo)
2. ¿Qué costo de mantenimiento agrega? (cada capa es código que alguien lee, testea y navega)
3. ¿Puedo revertirlo barato si me equivoco?

Si no podés responder la 1 con precisión, no lo agregues. Esto es lo mismo que la constitución exige en "Escalabilidad y anti-sobreingeniería" — acá con nombre Nest.

## Escalado por tamaño de proyecto (el criterio DÓNDE vive la lógica)

### Chico (1–3 devs, CRUD + algo de lógica)

**Usá:** módulos por feature → controller → service → ORM directo (Prisma/TypeORM/Drizzle). Punto.

**NO uses:** capa de repositorio, use-cases, interfaces "por si acaso", carpetas `domain/application/infrastructure`. Un service que llama al ORM directo es **correcto** a esta escala. Puertos y adaptadores acá = teatro arquitectónico. Coincide con la constitución: "NO metas Clean Architecture en un CRUD".

### Mediano (lógica de negocio real, varios devs)

**Introducí separación cuando DUELA, no antes.** Señales concretas de dolor (las mismas que la constitución usa como gatillo de refactor — el COSTO, no la fealdad):

- Services de +300 líneas.
- Necesitás testear lógica de negocio sin levantar la DB.
- La misma regla duplicada en dos módulos.

**Entonces sí:** repositorios como abstracción del ORM **solo en los módulos donde aporta** (no en todos por simetría), services de dominio puros testeables sin mocks pesados. Mezclar pragmáticamente es válido y deseable: hexagonal en el módulo complejo, service simple en el CRUD del mismo proyecto. Un proyecto coherente con capas desparejas-pero-justificadas > uno uniforme por estética.

### Grande (múltiples equipos, dominio complejo)

**Acá paga clean/hexagonal completo** — y recién acá se evalúa DDD táctico (`backend-reference/references/ddd.md`, opt-in):

- `domain/` — lógica pura. **Cero** imports de `@nestjs/*`, ORM, SDKs. Define lo que necesita (puertos/interfaces).
- `application/` (use-cases) — orquestador; depende solo de `domain`. Define el límite de transacción (Unit of Work).
- `infrastructure/` — implementaciones (repos del ORM, APIs externas, colas). Depende de todo; no contiene negocio. Se enchufa por DI con tokens.

> **Advertencia crítica (la trampa #1 de copiar hexagonal):** copiar la FORMA (carpetas hexagonales) sin el FONDO (desacoplamiento real) es el peor de los dos mundos — pagás la ceremonia y no cobrás el beneficio. Si tu `domain/` importa `@nestjs/common` o el cliente de Prisma, no tenés hexagonal: tenés carpetas caras. Es el espejo Nest de la advertencia de la constitución sobre "forma sin fondo". la verificación (skill `verificacion`) debe chequear: ¿`domain/` tiene imports de framework/ORM? Si sí → ❌, no es hexagonal.

## Última fila — casi nunca (constitución → "solo con dolor nombrado")

| Patrón | Solo si… | Nunca porque… |
|--------|----------|---------------|
| **CQRS** (`@nestjs/cqrs`) | Asimetría real y **medida** entre lecturas y escrituras | "Se ve profesional" |
| **Event Sourcing** | Auditoría/replay es requisito de negocio EXPLÍCITO | Querés "estar preparado" |
| **Microservicios** (`@nestjs/microservices`) | Dolor **organizacional**: equipos pisándose el deploy | Dolor técnico imaginado. Un monolito modular bien encapsulado escala más lejos de lo que la gente admite |

Estos, si el dev los pide sin dolor nombrado, disparan la conversación de costo ANTES de implementar (constitución: "el agente NUNCA inicia migración total de arquitectura por iniciativa; si el dev la pide, primero discute costo").

## Señales de sobreingeniería — también son hallazgo (constitución → `auditor`)

Cada una de estas es ceremonia sin beneficio. Severidad máxima 🟡 (complejidad de más no es un exploit), igual que en la constitución:

- [ ] Interfaces con una sola implementación "por si acaso".
- [ ] Cinco capas para un CRUD de 4 tablas.
- [ ] Carpetas `domain/application/infrastructure` en un proyecto de 2 semanas.
- [ ] Repositorio-espejo: abstracción del ORM que solo re-expone los métodos del ORM.
- [ ] CQRS sin asimetría medida de lectura/escritura.
- [ ] Microservicios con un solo equipo.
- [ ] Módulo dinámico `forRoot()` usado en un solo lugar con una sola config.
- [ ] Decorator/interceptor custom usado una sola vez.
- [ ] GraphQL + gRPC + REST con un solo consumidor.
- [ ] `domain/` que importa NestJS o el cliente del ORM (forma sin fondo).
- [ ] Scope REQUEST sin necesidad real de estado por request.
- [ ] Cache "preventivo" sin haber medido el endpoint.

## Tabla resumen — qué mecanismo por escala

| Mecanismo | Chico | Mediano | Grande |
|-----------|:-----:|:-------:|:------:|
| Módulos por feature + encapsulación | ✅ | ✅ | ✅ |
| No negociables día 1 (`estructura-modulos.md`) | ✅ | ✅ | ✅ |
| DI + guards/pipes/interceptors/filters | ✅ | ✅ | ✅ |
| Ecosistema oficial (config, swagger, throttler) | ✅ | ✅ | ✅ |
| Decorators custom | según repetición | ✅ | ✅ |
| Repositorios / services de dominio | ❌ | donde duela | ✅ |
| Clean/hexagonal completo | ❌ | módulos complejos | ✅ |
| Colas (BullMQ), standalone workers | si hay jobs | ✅ | ✅ |
| Multi-transporte (GraphQL/gRPC/WS) | ❌ | si hay consumidor | según consumidores |
| CQRS / Event Sourcing / Microservicios | ❌ | ❌ | solo con dolor nombrado |
