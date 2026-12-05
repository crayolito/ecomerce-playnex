# Mutation testing — catálogo (precios)

Política: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

Postgres de test **solo local** (loopback, BD/rol `playnex_test`). Nunca VPS. Ver `docs/pg-test-local.md`.

## Levantar

```bash
node reports/mutation/_setup-local-pg-tuned.mjs
node reports/mutation/_dbmate-local-up.mjs
```

## Cómo correr

| Uso | Comando |
|-----|---------|
| Diario | `npm run mutation:catalogo` |
| Gate | `npm run mutation:catalogo:gate` |
| 2phase | `npm run mutation:catalogo:2phase` |

Scripts npm: host loopback; exit **75** si `INFRA_FAIL`. `npx stryker run` directo no protegido.
