---
name: test-infra
description: Infraestructura efímera para tests que tocan HTTP + BD (integración/E2E) y higiene de procesos. Cargar SIEMPRE que haya que correr o escribir tests de integración contra una base de datos, levantar Docker para tests, escribir scripts que arranquen contenedores/túneles/procesos, o cuando algo "quedó levantado" y choca con otro proyecto (puerto ocupado, contenedor huérfano). Define también la política de BD QA (se trata como PROD: solo migraciones). NO cargar para tests unitarios puros sin BD.
---

# Infraestructura de tests — BD efímera, QA intocable, cero huérfanos

## Regla 1 — Los tests HTTP+BD corren contra una BD efímera LOCAL, jamás contra QA

- Toda suite de integración (endpoint real + query real) apunta a un contenedor Docker **local, del proyecto, descartable**. Mismo motor y **misma versión mayor que prod** (`postgres:16-alpine` si prod es PG16 — la versión sale de la infra real, no del default de Docker Hub).
- El esquema se construye con las **migraciones reales** (`prisma migrate deploy` / `typeorm migration:run` / `dotnet ef database update`), **nunca** `db push`/`synchronize`. Si las migraciones no reconstruyen el esquema desde cero, eso es un bug de migraciones y el test lo acaba de encontrar — no lo tapes con push.
- **QA se trata como PROD**: recibe solo migraciones por el mismo pipeline que prod, cero seeds de test, cero suites apuntándole, cero `db push`. QA es para validación manual/smoke cuando el dev lo pida explícitamente — y aún ahí, solo lectura salvo orden contraria. Un `DATABASE_URL` de QA en un `.env.test` = ❌ bloqueante.

## Regla 2 — Nombres y puertos POR PROYECTO: dos proyectos nunca chocan

- **Testcontainers primero** si el stack lo permite (Node: `@testcontainers/postgresql`; .NET: `Testcontainers.PostgreSql`): asigna puerto efímero solo, nombra solo, y su reaper (ryuk) destruye el contenedor aunque el proceso muera. Elimina de raíz la clase entera de "quedó algo vivo".
- Si es docker compose: **siempre `-p <proyecto>`** (`docker compose -p virtumall-test ...`). Sin `-p`, compose deriva el nombre de la carpeta y dos repos con carpeta `api/` comparten red/volúmenes → el choque clásico.
- Contenedor/volumen/red con prefijo del proyecto: `virtumall-test-db`, no `postgres` ni `db`.
- **Puertos: no hardcodear 5432 al host.** Opciones en orden: (a) puerto efímero — `ports: ["127.0.0.1::5432"]` y leer el asignado con `docker compose -p <proyecto> port db 5432` (testcontainers lo hace solo); (b) si el proyecto necesita puerto fijo, uno propio documentado en el README (p.ej. 54321) y **bind a 127.0.0.1**, nunca `0.0.0.0`.
- Antes de levantar: si el puerto fijo está ocupado → **fallar con mensaje claro** ("puerto 54321 ocupado — ¿quedó otro proyecto levantado? `docker ps`"). PROHIBIDO matar procesos ajenos o elegir otro puerto en silencio.

## Regla 3 — Ciclo de vida: sin huérfanos; limpio entre corridas

### Virtumall — BD local persistente de tests (`virtumall-test`)

Único contenedor local para HTTP+BD: `docker-compose.local.yml`, proyecto `-p virtumall-test`, contenedor `virtumall-test-postgres`, puerto `127.0.0.1:15437`, `restart: unless-stopped` (al abrir Docker Desktop vuelve a subir).

- Harness: `scripts/pg-test-harness.ts` + `scripts/test-pg.ts` / `test-pg-manual-inventory.ts`.
- Al inicio: `ensurePgTestUp` (si está apagado lo levanta; si ya está healthy es casi no-op) → **reset de schema** (`DROP SCHEMA public CASCADE`) → `prisma migrate deploy`.
- Al final: **NO** hace `down -v` por defecto (así no perdés el tiempo de cold start). Teardown solo con `VIRTUMALL_PG_TEARDOWN=1` (CI).
- Prohibido un segundo compose “por carpeta” (`virtumallshop`, etc.) para la misma BD de tests.

### Otros scripts / túneles / procesos one-shot

Un script que arranca un contenedor **efímero**, túnel o proceso en background y termina sin bajarlo es un bug. Patrón:

```bash
#!/usr/bin/env bash
set -euo pipefail
PROJECT=virtumall-test

cleanup() { docker compose -p "$PROJECT" down -v --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM

docker compose -p "$PROJECT" up -d --wait db
# … trabajo …
```

- Túneles SSH / `kubectl port-forward` / procesos background: jamás sueltos; PID + kill en trap.
- Readiness por **healthcheck** (`pg_isready`), no `sleep N`.
- Los scripts viven en `scripts/` y son **idempotentes**.

## Checklist de higiene (sdd-verify lo ejecuta cuando la tarea tocó tests de integración o scripts de infra)

1. Tras la suite: el único compose de tests permitido es `virtumall-test` (healthy o ausente). Otros nombres (`virtumallshop`, `virtumall-seller-approval-test`, etc.) = ❌ huérfano → borrar.
2. Harness Virtumall: `ensure` + **reset schema** al inicio; `down -v` solo si `VIRTUMALL_PG_TEARDOWN=1`. Otros scripts one-shot: trap/finally que baje lo que levantaron. Sin eso = ❌.
3. `grep` de la config de tests: ninguna URL/host de QA o prod en `.env.test`, `jest.setup`, compose de test. Encontrada = ❌ bloqueante.
4. Compose de test usa `-p virtumall-test` y puerto `127.0.0.1:15437` (fijo documentado). `0.0.0.0`/5432 pelado = ❌.
5. Migraciones reales construyen el esquema (`migrate deploy` en el setup). `db push`/`synchronize: true` en tests = ❌.
6. Túneles/port-forwards con PID registrado y kill en teardown. Túnel suelto = ❌.

Salida obligatoria al usar esta skill: `📚 Referencias cargadas: [test-infra]`.
