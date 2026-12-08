# BANNER SDD (base): destino de tests = Docker local 127.0.0.1:5433 (cluster_name=playnex-local-test). :15437 = legacy (PLAYNEX_ALLOW_LEGACY_TEST_PORT=1). Fuente: docs/pg-test-local.md + scripts/pg-test-harness.mjs. No reintroducir :15437 como canónico en specs/docs/reglas.

# STATUS — Base (2026-12-02)

## HEAD

- Branch: `main`, **ahead 21** de `origin/main`.
- Commits de esta sesión, en orden:
  1. `750910d` `chore: versionar mcp local y spec de catalogo sellada` — `.cursor/mcp.json` + `specs/catalogo/` (4 md).
  2. `b86179d` `docs: alinear notes, verify-prep y preflight Zod` — título de `notes.md`, `verify-prep.md`, P3 de `specs/catalogo/tasks.md`.
  3. `3f73161` `chore(mcp): restaurar servidor engram` — 4 líneas en `.cursor/mcp.json`.
  4. `0be147f` `feat(acceso): DAL, sesion, roles y login server con tests` — unidad Acceso (S1–S6) verificada con recibo.
  5. `0b24656` `fix(account): prerender de /cuenta/ordenes sin unstable value de new Date()` — bloqueante de build; `use(io())` + `<Suspense>` con skeleton.
  6. `edfdeb1` `docs(acceso): archivar ciclo S1-S6 con deudas y contrato para Catalogo` — `archive.md` + `tasks.md`.
- Todos con autor `CrayolitoBC`, sin `Co-authored-by` ni atribución a IA (revisado con `git log -1 --format=%B`).

## Specs

| Feature | Sello gate | Nota |
|---|---|---|
| `base` | Sí (`004c56d606e9`) | OPS 7–9 + paso 0 pendientes |
| `catalogo` | Sí (`948e2a43cafc`) | Versionado; P3 Zod **VERDE**; apply parado por P2 (Acceso) |
| `acceso` | Sí (`c5a63831e3ad`) | Versionado en `0be147f`. Sello emitido tras limpiar la sección `## Paths en scope` |

`specs/catalogo/tasks.md` no es `spec.md`: editarlo **no** invalida el sello `948e2a43cafc`.

## Verificación

- `npm run sdd:verify` sobre el árbol de Acceso: **7/7 gates exit 0** (`index`, `typecheck`, `lint`, `arch`, `unit`, `test:pg`, `sdd-self-test`). Recibos: `tree c3a9ab7` (head `f7bed23`, fix account) y `tree 5695659` (head `0b24656`, docs acceso).
- `npm run build`: **exit 0**. `/cuenta/ordenes` prerenderiza con el skeleton de la barra de renovación y resuelve al hidratar (antes fallaba con `unstable value new Date()`).
- Tests unit: **50 pass / 0 fail / 5 skipped**. `test:acceso`: 55 tests (50 pass / 5 gated P3).
- `test:pg` gated: CONNECT + allowlist DELETE esperan `playnex_test` (OPS 7–9).
- Presupuesto: 1919 líneas sin `specs/` > 400 → `SDD_SIZE_EXCEPTION` declarada por el DEV en el mensaje del commit `0be147f`.
- Nota de recibo: los commits `750910d`, `b86179d` y `3f73161` usaron `git commit-tree` sobre índice temporal con el gate `pre-commit` corrido en verde, porque el árbol de Acceso estaba en curso. No se usó `--no-verify` ni se escribió en `specs/_bypass.log`.

## Worktree / exclude local (`.git/info/exclude`, no versionado)

| Path | Acción |
|---|---|
| `api-vemper.md` | Excluido — no versionar hasta decisión DEV |
| `.cursor/scripts/u8-apply-remote.sh` | Excluido — **no** commiteado; revisión DEV pendiente (destructivo: `DROP DATABASE` / `DROP ROLE`) |

`specs/acceso/` ya no está excluido: se versionó en `0be147f`.

## U7 (`pg-prod`) — bloqueado

- Runbook: `docs/runbook-u7-pg-prod.md`.
- Evidencia paso 0 (`free -m` / `docker stats`): **vacía** → `OPS_BLOCKED_NO_SWAP_EVIDENCE`.
- OK DEV de create: **no emitido** → `OPS_BLOCKED_NO_DEV_OK`.
- **No ejecutado** nada contra Dokploy ni Postgres desde el agente.

## U8 remoto

- Script local `u8-apply-remote.sh` **no** versionado; no forma parte del OK de U7.

## Siguiente paso

1. DEV pega `free -m` y `docker stats --no-stream` → se anotan en el runbook U7.
2. Revisión + OK DEV de U7 → create `pg-prod` en el panel (panel, no API).
3. Luego U8 con otro OK explícito.
