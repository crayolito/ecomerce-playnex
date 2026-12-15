# NestJS — Testing (el CÓMO)

> **Precedencia dura:** la constitución define el QUÉ y NO se negocia por framework. Esta referencia es solo el CÓMO de Nest.
> - QUÉ es obligatorio (constitución → Testing): toda implementación nueva lleva **happy path ejecutado**; **camino crítico** (muta saldo/dinero, fulfillment, webhooks, auth) lleva además **recovery de fallo parcial** (rollback del Unit of Work / idempotencia en retry / timeout de tercero). la implementación los corre; la verificación (skill `verificacion`) los vuelve a correr como GATE de archive.
> - Modelo: **pirámide clásica** en backend (constitución). No la cambies por Testing Trophy (eso es frontend).

## Las herramientas que hacen a Nest testeable

`Test.createTestingModule()` + `overrideProvider()`: levantás el módulo real y reemplazás SOLO lo que toca (la infra), dejando la lógica real bajo test.

```
const moduleRef = await Test.createTestingModule({
  imports: [OrdersModule],
})
  .overrideProvider(ORDER_REPO)      // token, no clase concreta
  .useValue(inMemoryOrderRepo)       // doble en memoria, sin DB
  .compile();
```

- ✅ **Unit** para lógica de negocio (services/use-cases). Con dominio bien desacoplado por DI → **sin mocks pesados**: pasás objetos en memoria por el token.
- ✅ **e2e** con `supertest` para flujos críticos: levantás la app y pegás HTTP real. Acá viven los tests de seguridad de la constitución (IDOR→403, BFLA→403/401, mass assignment ignorado).
- ✅ CI que bloquea merges si fallan (respalda el "gate determinista" de la verificación (skill `verificacion`)).

## Señales de diseño roto (no de "test difícil")

- ❌ Si necesitás **15 mocks** para testear un service → el problema es el service (dependencias mal puestas), no el test. Refactor de dependencias antes que más mocks.
- ❌ Perseguir 90% de coverage en CRUDs triviales mientras el flujo de pago crítico NO tiene e2e. La constitución es explícita: probar que la plata no se pierde es la definición de "hecho"; el coverage no lo es.
- ❌ Mockear hasta lo trivial (getters, el ORM entero para un test de dominio puro). Sobreingeniería de testing.

## Runner — alineado con el resto del stack

- **Vitest** es la dirección oficial de Nest (v11 lo soporta; v12 lo trae por defecto reemplazando Jest) y coincide con `angular-reference`. En proyectos nuevos, Vitest.
- En un proyecto v11 con **Jest legacy**, seguí Jest (constitución: respetá lo existente). No migres el runner "de paso" — es un cambio transversal que no aporta a la feature.
- Angular Testing Library es del lado frontend; en Nest el foco es el módulo de testing + supertest.

## Segundo eje en Nest — el CÓMO (constitución → Testing)

El QUÉ (qué señal exige qué test) sale de la constitución. Acá, cómo se escribe en Nest:

- **Integración contra BD real (señal Concurrencia).** `Testcontainers` (`@testcontainers/postgresql`) levanta un Postgres descartable. Clave: acá **NO** hacés `overrideProvider` del repo — usás el repo real contra la BD real; `overrideProvider` queda solo para gateways de terceros. El `inMemoryOrderRepo` es para unit, no para este tier — no ve el unique constraint.

```
const pg = await new PostgreSqlContainer().start();
const moduleRef = await Test.createTestingModule({ imports: [WebhookModule] })
  .overrideProvider(PAYMENT_GATEWAY).useValue(fakeGateway)   // solo lo externo
  .compile();                                                // el repo real corre contra pg
// N handlers en Promise.all → asertar 1 efecto en la BD.
```

- **Contract provider (señal Cruza un contrato).** `@pact-foundation/pact` para verificar el provider contra el pact publicado por el consumer; o un test que valide las respuestas contra el JSON Schema / tipos del contrato compartido. Va junto a los e2e de supertest.
- **Reloj (señal Tiempo).** Un `ClockPort` inyectado por DI (token), reemplazado en el test por un reloj fijo — no `vi.useFakeTimers()` global si el tiempo entra por un puerto (más limpio y sin parches de módulo). `new Date()` dentro de un service es la señal de diseño roto acá.
- **Property-based (señal Invariante).** `fast-check` sobre el use-case de dinero, con el repo en memoria (es lógica, no infra). Solo Wallet/pricing/Fraud.
- **Marcá integración y contract con una tag** (`test:integration`) y corrélos en un job de CI separado del unit — más lentos, no bloquean el loop de dev.

## Dónde se decide qué probar (no acá)

- El QUÉ (happy path, recovery de camino crítico, tests de seguridad) sale de la **spec** (`## Specs` del documento ODD lo pone como criterio de aceptación) y lo verifica la verificación (skill `verificacion`). Esta referencia no define alcance de testing: solo cómo escribirlo en Nest.
- Tests de caracterización en refactor de legacy: `.cursor/skills/backend-reference/references/refactor-legacy.md`.
