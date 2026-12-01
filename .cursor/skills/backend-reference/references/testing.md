# Referencia: Testing

> Ejemplos agnósticos. Traducí al framework de testing del proyecto.

## Test de caso de uso (el más valioso)

```
# Testear comportamiento, no implementación.
# Mockear el repository por su interfaz, no la BD real.

describe("CancelOrder"):

    test("cancela una orden pendiente"):
        # Arrange
        repository = mockRepository()
        repository.find returns Order(id: 1, status: "pending")
        useCase = new CancelOrder(repository)

        # Act
        useCase.execute(1)

        # Assert
        expect(repository.saved.status).toBe("cancelled")

    test("no cancela una orden ya entregada"):
        repository = mockRepository()
        repository.find returns Order(id: 1, status: "delivered")
        useCase = new CancelOrder(repository)

        # Assert: el error de negocio esperado ocurre
        expect(() => useCase.execute(1)).toThrow(CannotCancelDeliveredOrder)
```

## Principio base

```
# MAL — el test depende de la implementación
test("guarda en la tabla users con INSERT"):
    # se rompe si cambiás de ORM o de BD, aunque el comportamiento sea igual

# BIEN — el test prueba el comportamiento
test("un usuario registrado puede recuperarse después"):
    # sobrevive a cambios de ORM, BD, o framework
```

## Reglas clave
- Tests de casos de uso primero: mockear repository, probar flujo feliz + cada error de negocio.
- No levantar BD ni servidor en tests unitarios.
- Un test prueba una sola cosa.
- El nombre del test describe comportamiento esperado, no código.
- Sin lógica compleja dentro del test (si el test necesita lógica, algo está mal).

## Verificación
- [ ] Los tests no dependen de implementaciones concretas
- [ ] Cada test prueba un solo comportamiento
- [ ] Los nombres describen qué debería pasar, no cómo
- [ ] Flujo feliz + errores de negocio cubiertos

## Tier de integración — contra BD real (donde vive la concurrencia)

> Disparo: señal **Concurrencia** del segundo eje (constitución → Testing). NO para todo flujo — solo camino crítico con paralelismo real sobre la misma clave/fila.

Los tests de arriba mockean el repository: perfectos para lógica, **ciegos a la infra que da la garantía** (unique constraint, upsert atómico, `SELECT ... FOR UPDATE`, aislamiento de la transacción). Un flujo con señal de concurrencia necesita correr contra una BD real efímera (Testcontainers / Postgres descartable), no un doble en memoria. Si mockeás la BD, volvés al test secuencial que no ve la carrera.

```
# Patrón: N ejecuciones en paralelo del mismo efecto → asertar 1.

test("dedup bajo concurrencia — mismo evento lógico en paralelo"):
    db = realPostgres()                          # Testcontainers, NO mock
    handler = new WebhookHandler(realRepo(db))   # repo real, no in-memory
    event = { eventId: "evt_123" }               # clave = evento lógico, no id de entrega

    await Promise.all([                          # carrera real, no secuencial
        handler({ ...event, deliveryId: "msg_A" }),
        handler({ ...event, deliveryId: "msg_B" }),   # re-entrega con id distinto
        handler({ ...event, deliveryId: "msg_A" }),   # duplicado exacto
    ])

    expect(await sideEffects(db)).toHaveLength(1) # un solo cobro/entrega
    # Si el guard es read-then-write en vez de upsert atómico / unique constraint → falla ACÁ, no en prod.
    # Si la key derivó del deliveryId en vez del eventId → msg_B se cuela → falla ACÁ.
```

- **Qué NO mockear en este tier:** la BD. Ese es el punto entero.
- **Marcá estos tests aparte** (`@integration` / suite separada): son más lentos, no corren en cada save. El unit sigue siendo la masa.
- **Anti-sobreingeniería:** no conviertas unit en integración por costumbre. Solo flujos con la señal.

## Contract test — lado proveedor (donde cruza un contrato)

> Disparo: señal **Cruza un contrato** del segundo eje. El contrato `{ data } / { error: { code } }` ya está definido en `error-contract`; esto lo **fija con un test**, no lo redefine.

Hoy el back testea con mock-repo y el front con MSW: dos mocks independientes del mismo contrato. Cambiás la forma de un `error.code` y los dos suites quedan verdes mientras prod se rompe. El fix es un **único artefacto de contrato** que ambos lados testean.

- **Consumer-driven (Pact):** el consumer publica el contrato que espera; el provider corre la verificación de que sus respuestas reales lo cumplen. Falla el build del provider si rompe al consumer.
- **Alternativa liviana:** esquema compartido (OpenAPI / JSON Schema / tipos generados) que ambos importan; el provider testea sus respuestas contra el esquema, el consumer deriva sus fixtures del mismo.
- Lo innegociable: **un solo origen del shape, dos lados que lo verifican.** Dos mocks a mano no es contract testing.

## Reloj y property-based (señales tiempo / invariante)

- **Tiempo:** inyectá un port `Clock` por interfaz (no `new Date()` dentro del use-case). El test congela/adelanta el reloj para ejercitar expiry, TTL de idempotency key y backoff. Sin esto la rama de expiración no se prueba y el suite es flaky.
- **Property-based** (`fast-check` o equivalente): solo en use-cases de dinero/estado (Wallet, pricing, Fraud). Declarás el invariante y la lib busca el contraejemplo que la enumeración no ve. Complementa mutation testing, no lo reemplaza.

## Mutation testing (solo camino crítico — constitución → Testing nivel 3)

- **Qué es**: Stryker muta el código (invierte condiciones, cambia operadores, borra líneas); si los tests siguen verdes, los asserts no verifican nada real.
- **Por qué acá**: en el SDD el mismo agente escribe código y tests; mutation es el control externo de que los tests afirman algo (el agente no se autocalifica).
- **Alcance**: SOLO módulos de camino crítico (dinero, fulfillment, webhooks, auth). Repo entero = CI lentísimo y sobreingeniería.
- **Herramienta (stack TS/Nest)**: `@stryker-mutator/core` + runner del proyecto (Jest/Vitest). Config: `mutate: ["src/payments/**/*.ts"]` — solo el módulo crítico.
- **Gate sugerido**: mutation score ≥ 80% en el módulo crítico, o justificación de cada mutante superviviente en lógica de dinero/auth.
- Cobertura % NO es gate (constitución: perseguir coverage es sobreingeniería) — mutation score en crítico sí: mide calidad del assert, no cantidad de líneas.

## Presupuesto de queries (flujo recurrente) — el test que ve el N+1

Fixture de volumen (V ítems, no 3) + contador de queries del ORM. Prisma: `new PrismaClient({ log: [{ emit: 'event', level: 'query' }] })` y `prisma.$on('query', () => count++)`. TypeORM: logger custom. Assert: `count <= N` y `duration <= T`, con N/T/V tomados de la spec (que los tomó de `database/runtime/topology.md`). Segundo test: lanzar dos corridas en paralelo → exactamente una ejecuta (lock/flag/unique). Corre en `test:pg` (BD efímera); un mock del repo no cuenta las queries.

## Paridad (consumidor externo) — el test que consume como el cliente

Sobre BD efímera con seed de TODOS los orígenes/proveedores habilitados: llamar el endpoint como lo haría el consumidor externo (HTTP real, sin mocks) y comparar contra la consulta de referencia derivada de la semántica escrita en la spec. Un test por endpoint del recurso (list, detail, categories, search) con el MISMO seed: si categories omite un proveedor que list incluye, falla. Validar además la respuesta contra el contrato del repo (OpenAPI/schema). No es un test de SQL: es el contrato visto desde afuera.
