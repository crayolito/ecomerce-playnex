---
status: accepted
date: 2026-12-02
decision-makers: dev
---
# 0001 — Una instancia PG 18 en Dokploy (pg-prod) con 3 bases y roles least-privilege

## Contexto y problema
PlayNexStore necesita piso de datos para auth/checkout/wallet futuros sin cablear negocio aún.
Explore (`specs/base/explore.md`) marcó riesgo ALTO: provisioning en VPS no se revierte solo con git;
el host ya corre Dokploy + ElayBet + Next. Hay que fijar dónde vive Postgres y cómo se aíslan prod/qa/test.

## Opciones consideradas
- A: Una instancia `pg-prod` (PG 18) en el mismo VPS, 3 bases, 5 roles, listen 127.0.0.1, túnel :15437
- B: Tres instancias PG separadas (prod/qa/test)
- C: Postgres gestionado externo (Neon/etc.)
- D: No provisionar aún / seguir solo fixtures

## Decisión
Opción **"A"**: una instancia, tres bases, roles least-privilege, migrate con dbmate aparte del boot,
tests en `playnex_test` vía túnel (excepción documentada a test-infra Virtumall),
memoria inicial 1536/512 MB y params de spec, backups 7–14d con destino definido por el DEV.

## Consecuencias
- Bien: menor superficie ops; aislamiento por DB+rol; migrate fallible sin tumbar Next; guards anti QA/prod en tests.
- Mal: contención de recursos en VPS compartido (mitiga swap paso 0 + límites + alerta 75%);
  destruir instancia con datos reales exige dump (data-safety); excepción test-infra es deuda de kit.

## Nota (2026-05) — destino de tests
El túnel `:15437` de la opción A quedó **retirado para suites**. El destino canónico de test es Docker local `127.0.0.1:5433` con `cluster_name=playnex-local-test` (`docs/pg-test-local.md`, `scripts/pg-test-harness.mjs`). `:15437` solo con `PLAYNEX_ALLOW_LEGACY_TEST_PORT=1`.

## Confirmación
Checklist ops + topology actualizado post-create; tests refuse DB/rol; `0001` apply;
grep boot sin migrate; go-live datos bloqueado sin destino backup; reseña manual si `docker stats`
muestra presión de RAM.
