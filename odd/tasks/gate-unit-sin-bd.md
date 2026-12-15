# gate-unit-sin-bd

Objetivo: `npm run test:unit` no depende de Docker/PG — las suites con BD real corren en `gatesSensibles` del recibo.
Branch: `chore/kit-odd` · Entrega: work-unit commits (ask-on-risk) · Runner: `node --test` / `npm run sdd:verify`.

Paths: scripts/pg-test-db.test.mjs, scripts/pg-test-db.integration.test.mjs, package.json, .cursor/sdd.receipt.json, .cursor/scripts/sdd/receipt-config.test.mjs
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-15 sha256:a93a8c7770f8 (sellado por agente; dev dijo: "OK — commitalo")

## Specs

- **S1** — Pedido textual del dev: "el gate 'unit' corre AC-PG-06, que necesita el Postgres de Docker. Mové los tests que necesitan BD real fuera de test:unit, a una suite que corra en 'gatesSensibles'. Así 'unit' no depende de Docker. Mostrame el diff y PARÁ antes de commitear."
- **S2** — `npm run test:unit` termina exit 0 **con Docker detenido** (sin ECONNREFUSED ni TEST_CLUSTER_REFUSED).
- **S3** — Las suites que exigen BD real (`test:pg-db-integration` — AC-PG-06 `ensure` idempotente —, `test:cuenta`, `test:email`, `test:theme`) corren como gates de `gatesSensibles` en `.cursor/sdd.receipt.json`, con preflight fail-closed (`--require`) donde corresponde; ninguna suite con BD queda dentro de la cadena `test:unit`.
- **S4** — Totales del recibo pineados en `receipt-config.test.mjs`: 5 gates rápidos + 20 sensibles = 25, con guardia de que ningún gate rápido corra BD/build/Docker.
- **S5** — Aprobación del dev sobre el diff mostrado (PALABRAS DEL DEV): "OK — commitalo".

## Tasks

- **T1** (S1–S4) — route: inline — separar AC-PG-06 en `scripts/pg-test-db.integration.test.mjs`, mover `cuenta/email/theme` fuera de `test:unit` (`package.json`), sumar los 4 gates a `gatesSensibles` (`.cursor/sdd.receipt.json`), actualizar pin (5+20=25). Estado: hecha — verificado sin Docker exit 0, con Docker exit 0, kit 53 pass, typecheck/lint OK. Commit: (este commit).

## Log

- **L1** — Pedido original verbatim (2026-12-15): "el gate 'unit' corre AC-PG-06, que necesita el Postgres de Docker. Mové los tests que necesitan BD real fuera de test:unit, a una suite que corra en 'gatesSensibles'. Así 'unit' no depende de Docker. Mostrame el diff y PARÁ antes de commitear."
- **L2** — Auditoría: la cadena `unit` tenía 4 dependencias de BD real, no solo AC-PG-06: `test:pg-db` (AC-PG-06), `test:cuenta` y `test:theme` (harness PG directo), `test:email` (por `tests/checkout/order-email-sentinel.test.ts`, que conecta vía `scripts/pg-test-harness.mjs`). Verificado con Docker detenido: 4 caminos de fallo.
- **L3** — Diff mostrado al dev (4 archivos, +17/−46) y verificación doble presentada: unit sin Docker exit 0, gates sensibles con Docker OK, kit 53 pass. El dev aprobó: "OK — commitalo".
- **L4** — Nota ambiental: `next build` (gate sensible) exige `NEXT_PUBLIC_APP_URL` no-loopback en producción; el `.env.local` local tiene `http://localhost:3000`, así que el recibo y los pre-commit se corren con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` (valor canónico de `.env.example`) en el entorno del comando. No se tocó la guardia (`assertPublicAppUrl`, main `5840730`) ni `.env.local`.
- **L5** — Verificación de cierre (skill `verificacion`): recibo `npm run sdd:verify` verde con árbol atado (pre-commit validó tree `c08a23f0…`, commits `3771e04`/`af1a9a0`/`d17598f` pasaron hooks); `test:unit` sin Docker exit 0 y con Docker exit 0; `cuenta`/`email`/`theme`/`pg-db-integration` con Docker OK; kit `node --test .cursor/scripts/sdd/*.test.mjs` → 53 pass / 0 fail; typecheck/lint OK. Scope: sin cambios no pedidos. Veredicto: S1–S5 ✅. Estado: cerrada. 📚 Referencias cargadas: [verificacion/SKILL.md].
