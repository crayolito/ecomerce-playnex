# pg-test-shm-size — el Postgres de test nace con `--shm-size=1g`

Objetivo: que el contenedor `playnex-pg-test` se cree siempre con `--shm-size=1g` (hoy Docker aplica su default de 64 MB y se llena con segmentos huérfanos, haciendo fallar suites de BD con `could not resize shared memory segment`). Branch: `feat/pg-test-shm-size` · Entrega: work-unit commit · Runner: `node --test scripts/pg-test-up.test.mjs` + `npm run sdd:verify`.

Paths: odd/tasks/pg-test-shm-size.md, scripts/pg-test-up.mjs, scripts/pg-test-up.test.mjs, docs/pg-test-local.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-17 sha256:41cf4e7cda87 (sellado por agente; dev dijo: "Arreglar de forma permanente el shm-size=1g en scripts/pg-test-up.mjs (hoy no lo fija)")

## Specs

- **S1** — `buildDockerRunArgs(password)` en `scripts/pg-test-up.mjs` incluye `--shm-size=1g` en el `docker run` canónico, de modo que todo contenedor `playnex-pg-test` creado por `npm run pg:up` tenga 1 GB de `/dev/shm`. Pedido textual del dev: "Arreglar de forma permanente el shm-size=1g en scripts/pg-test-up.mjs (hoy no lo fija)."
- **S2** — El test puro `scripts/pg-test-up.test.mjs` (AC-PG-12) afirma que `buildDockerRunArgs` incluye `--shm-size=1g`, para que nadie quite el flag sin que el test quede rojo. El test no ejecuta Docker.
- **S3** — La doc `docs/pg-test-local.md` (fuente del `docker run` canónico) refleja `--shm-size=1g` en el comando de ejemplo, sin cambiar el resto del contrato (nombre, puerto, cluster_name, imagen).
- **S4** — Verificación: `node --test scripts/pg-test-up.test.mjs` verde y `npm run sdd:verify` con recibo verde antes del commit. `Risk: item 5 (delivery/environment: comando de infraestructura de tests; cubierto por test puro del argv)`.

## Tasks

- [x] **T1** (S1, S2, S3, S4) — Agregar `--shm-size=1g` a `buildDockerRunArgs`, actualizar el test AC-PG-12 y el comando canónico en `docs/pg-test-local.md`; correr test focal + `sdd:verify`; commit de unidad. Route: inline.

## Log

- **L1** — Pedido del dev (2026-12-17, verbatim): "Arreglar de forma permanente el shm-size=1g en scripts/pg-test-up.mjs (hoy no lo fija). ... y te aviso ya pude hacer lo que te dije ya puede shace rpush deberias ya".
- **L2** — Implementado y verificado (2026-12-17): `buildDockerRunArgs` agrega `--shm-size=1g`; `scripts/pg-test-up.test.mjs` 5/5; `env -u NODE_ENV -u CLOUDINARY_* NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` 27/27 gates, `sensible: true`, `tree 73f76c76a18b`. Commit de unidad `df45887` en `feat/pg-test-shm-size` (4 archivos, +28).
