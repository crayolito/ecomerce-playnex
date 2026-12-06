# Mutation testing — checkout (dinero)

Política: Postgres de test solo local (`127.0.0.1:5433`, cluster `playnex-local-test`). Nunca VPS.

## Mutate set (puro, sin I/O de orquestación)

- `method-matrix.ts`, `idempotency.ts`, `stock.ts`
- `create-order-money.ts`, `create-order-party.ts`, `fx-freeze.ts`, `stock-reserve-plan.ts`
- `create-order.ts` **fuera** del set: orquestación PG cubierta por `npm run test:checkout` (nivel 3)

## Suite Stryker

Solo units (`idempotency-stock`, `create-order-pure`, `order-access-token`) — milisegundos, sin BD.

Si un run futuro reintroduce tests PG: **concurrency 1** (BD compartida `:5433`) o una BD por worker.

## Guardas

| Control | Valor |
|---|---|
| `timeoutMS` | 30000 |
| `concurrency` | 4 (units sin PG) |
| Pared | 15 min — `scripts/run-checkout-mutation.mjs` mata con SIGKILL y escribe `reports/mutation/checkout-wall.log` sin buffer |
| `thresholds.break` | 100 |

## Corrida (tarea 21)

| Métrica | Valor |
|---|---|
| Score | **100.00** (97 killed / 0 survived) |
| Duración | ~188 s |
| Reporte | `reports/mutation/checkout.json` |

Sobrevivientes: ninguno tras tests unitarios que matan null asimétricos, lookup idempotency, reserve exact-qty y cost BOB/USD.
