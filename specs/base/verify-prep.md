# BANNER SDD (base): destino de tests = Docker local 127.0.0.1:5433 (cluster_name=playnex-local-test). :15437 = legacy (PLAYNEX_ALLOW_LEGACY_TEST_PORT=1). Fuente: docs/pg-test-local.md + scripts/pg-test-harness.mjs. No reintroducir :15437 como canónico en specs/docs/reglas.

# Verify prep — Base (Unidad 14)

> Artefacto de cierre apply (tareas 51–53). **No** es el veredicto de `sdd-verify`.  
> Fecha original: 2026-12-01. **Refresco docs:** 2026-12-02.  
> HEAD al refrescar: tip `main` post-higiene (`chore: versionar mcp local y spec de catalogo sellada`).  
> Commits Base repo: `903244f` … `23ea395` (Unidades 2–6, 10, 12, 13 + ADR) + posteriores: tooling `f9ab2db`, zod `36213bc`, runbooks U7–U8 `e6b2024`, U9/U11 `f2c6be2`, grants gated `9420f35`.

---

## 51 — Checklist Must → AC (evidencia real)

Leyenda de estado:

| Estado | Significado |
|---|---|
| ✅ REPO | Cumplido en tree + commit citado |
| 🟡 PARCIAL | Artefacto/repo OK; falta OPS, ejecución PG, o checklist humano |
| ❌ PENDIENTE | No hecho; bloquea verify completo / go-live según criterio |

| Must | AC | Estado | Evidencia / nota honesta |
|---|---|---|---|
| **1** Plan 0–8 + OK Dokploy | AC-A6 | 🟡 PARCIAL | Plan y rollbacks documentados en `tasks.md` / ADR / docs. **Ninguna** unidad OPS (7–9) ejecutada → no hay OK DEV registrado ni create/migrate host. Condición “por paso” vigente en papel; **sin** ejecución Dokploy. |
| **2** Paso 0 swap | AC-A1 | ❌ PENDIENTE | Unidad 1 **[HUMANO/DEV]** no cerrada. No hay evidencia en repo de `free -m` ni `docker stats` post-swap. Código bloqueo esperado: `OPS_BLOCKED_NO_SWAP_EVIDENCE` antes de create. |
| **3** Params `pg-prod` | AC-A2 | 🟡 PARCIAL | Params escritos en ADR `decisions/0001-…` (`bffcf18`) y `notes.md`. **`topology.md` sin fila `pg-prod`** (Should / Unidad 9 post-create). Instancia **no** creada. |
| **4–5** Bases + roles + CONNECT | AC-A3 | ❌ PENDIENTE | Unidad 8 OPS no hecha. Roles/DB solo documentados (notes, ADR, `.env.example`). Sin grants reales en host. |
| **6** Listen + túnel | AC-A4 | ✅ REPO (docs) | `docs/postgres-tunnel.md` (`903244f`): comando exacto `-L 15437:127.0.0.1:5432` → `187.127.17.128`; listen contrato `127.0.0.1:5432`. Smoke real gated a create PG. |
| **7** dbmate `0001` | AC-B1, B3, B5; AC-T5 parcial | 🟡 PARCIAL | **B1** `db/migrations/0001_baseline.sql` = schema canónico (`5680454`). **B3** Dockerfile/`start`/`dev` sin migrate (`npm run test:migrations` OK estructural). **B5** `.cursor/sdd.paths.json` incluye `db/migrations/**`, `.dbmate.yml`, `scripts/dbmate.mjs`. **B2 / AC-T5 apply PG:** `VERIFY_MIGRATIONS_GATED` sin `DATABASE_URL` — falta Unidades 7–9 + túnel. |
| **8** Keyring plantilla | AC-C1–C3, AC-T4 | ✅ REPO | `.env.example` `PLAYNEX_DATA_KEYRING=` vacío + shape blob; DSN roles comentados (`9817c9a`). `npm run test:keyring` → **8/8 pass** (2026-12-01). Cero passwords/keyring reales en commits Base. |
| **9** Harness | AC-D1, D3–D5, AC-T2–T3; AC-D2 gated | 🟡 PARCIAL | `scripts/pg-test-harness*` (`e29ecba`). `npm run test:pg-harness` → **11 pass, 1 skip** (AC-D2 happy path GATED sin `playnex_test`). Refuse + pool≤5 + excepción Virtumall verdes sin PG. |
| **10** Invariantes docs | AC-E1–E3 | ✅ REPO | `notes.md` soft/hard, allowlist, Cloudinary fuera TX futuro, veda Must #14, recuperar-pedido documentado sin HTTP (`9c9aedb`). Alineado a comentario schema (Unidad 4). Grants host aún no existen → alineación notes↔grants queda **OPS**. |
| **11** Backups | AC-A5 | 🟡 PARCIAL | `docs/backups-go-live.md` + notes (`23ea395`): gate `GO_LIVE_DATA_BLOCKED`; destino = DEV; llaves fuera del agente. Checklist DEV **sin marcar** → go-live datos **bloqueado**. No bloquea approve/spec. |
| **12** Dokploy por paso | AC-A6 | ✅ PROCESO / ❌ EXEC | Sin big-bang en commits (solo REPO). Acciones Dokploy **no** corridas — cumplimiento operativo pendiente Unidades 7–9. |
| **13** Propose omitido | AC-A6 | ✅ REPO | Confirmado en `tasks.md` / design; cada OPS exige verificación + rollback + OK DEV. |
| **14** Veda imágenes | AC-E2 | ✅ REPO | Documentado en notes; `rg` en `src/` sin `product_images` / Cloudinary delete / UI eliminar imagen en diff Base. Job = deuda Catálogo. **Unidad 11** aún debe automatizar assert grants DELETE (AC-T1). |

### Mapa unidad → commit (hecho)

| Unidad | Ámbito | Commit / estado |
|---|---|---|
| 1 Paso 0 | HUMANO | ❌ pendiente |
| 2 Túnel | REPO | `903244f` |
| 3 ADR | REPO | `bffcf18` |
| 4 Schema/notes roles | REPO | `1b53ae0` |
| 5 dbmate `0001` | REPO | `5680454` (+ `SDD_SIZE_EXCEPTION` en ese commit) |
| 6 Keyring | REPO | `9817c9a` |
| 7 Create PG | OPS | ❌ pendiente (runbook `docs/runbook-u7-pg-prod.md`) |
| 8 Bases/roles/grants | OPS | ❌ pendiente (runbook + script local no versionado) |
| 9 Migrate host + topology | OPS+REPO | ❌ pendiente (`topology.md` sin `pg-prod`) |
| 10 Harness refuse | REPO | `e29ecba` |
| 11 CONNECT + allowlist tests | REPO+PG | 🟡 PARCIAL — suites en repo (`9420f35`) **GATED** sin `playnex_test`; runbook U11 listo |
| 12 Invariantes | REPO | `9c9aedb` |
| 13 Backups gate | REPO+DEV | `23ea395` (destino DEV ❌) |
| 14 Verify prep | REPO docs | este archivo (refresco 2026-12-02) |

---

## 52 — Anti-scope final

Diff Base (`903244f^..23ea395`) — archivos tocados:

```
.cursor/sdd.paths.json
.cursor/skills/database/schema/notes.md
.cursor/skills/database/schema/schema.sql
.dbmate.yml
.env.example
db/migrations/0001_baseline.sql
decisions/0001-playnex-pg-single-instance-dokploy.md
docs/backups-go-live.md
docs/dbmate-migrate.md
docs/postgres-tunnel.md
package-lock.json
package.json
scripts/dbmate.mjs
scripts/keyring-blob.mjs
scripts/keyring-blob.test.mjs
scripts/pg-test-harness.mjs
scripts/pg-test-harness.test.mjs
scripts/verify-migrations.mjs
```

| Prohibición | Resultado |
|---|---|
| Sin negocio catálogo/checkout/pagos en diff Base | ✅ Ningún archivo bajo `src/features/{catalog,checkout,payment*}` en el rango |
| Sin migrate-on-boot | ✅ `test:migrations` aserta Dockerfile CMD `node server.js` sin dbmate/migrate; scripts `start`/`dev` limpios |
| Sin secretos commiteados | ✅ `.env.example` solo placeholders vacíos; sin passwords/keyring reales en diff |
| Sin Cloudinary job | ✅ Solo docs de deuda/contrato futuro; sin job runtime |
| Sin big-bang ops | ✅ Cero commits create PG + migrate + env; Unidades 7–9 no ejecutadas |
| Worktree ajeno (no Base) | ✅ Higiene 2026-12-02: `mcp.json` + `specs/catalogo/` versionados. Local exclude: `api-vemper.md`, `u8-apply-remote.sh`, `specs/acceso/` (sin sello / otra sesión). **No** stagear Acceso desde Base |

---

## 53 — Prep `sdd-verify` (lista para la fase verify)

### Tests que corren **sin** PG (correr en verify como piso)

| Comando | Resultado apply 2026-12-01 | Cubre |
|---|---|---|
| `npm run test:keyring` | **8 pass / 0 fail** | AC-T4, AC-C1–C2 (contrato env) |
| `npm run test:pg-harness` | **11 pass / 1 skip / 0 fail** | AC-T2, T3, D1, D3–D5; AC-D2 **skipped** |
| `npm run test:migrations` | exit 0 estructural + `VERIFY_MIGRATIONS_GATED` | AC-B1, B3; AC-T5 fail-propagation; **sin** apply PG |

### Queda **gated** (requiere OPS + túnel + `playnex_test`)

| Ítem | Gate |
|---|---|
| AC-B2 / AC-T5 happy `dbmate up` | Unidades 7–9 + `DATABASE_URL`/`DBMATE_DATABASE_URL` a `*_test` |
| AC-D2 schema 1× + TX rollback | Mismo + `DATABASE_URL_TEST` válido |
| AC-T1 CONNECT + allowlist DELETE | **Unidad 11** (tras grants reales Unidad 8) |
| AC-A1–A3 ejecución host | Unidades 1, 7, 8 |
| Topology fila `pg-prod` | Unidad 9 |
| Destino backup marcado | Checklist en `docs/backups-go-live.md` (DEV) → si vacío: `GO_LIVE_DATA_BLOCKED` |

### Excepción test-infra (Virtumall)

- Documentada en `notes.md` + harness (`VIRTUMALL_EXCEPTION` / AC-D5).
- Verify **no** debe exigir compose `virtumall-test`.
- Puerto `15437` = túnel PlayNex Dokploy, no el contenedor Virtumall.

### Deuda de tooling (honesta — afecta recibo formal)

| Pieza | Estado |
|---|---|
| `npm run sdd:verify` | ✅ Cableado (`f9ab2db`): `node .cursor/scripts/sdd/verify-receipt.mjs` + `.cursor/sdd.receipt.json` |
| `npm run sdd:arch` / dependency-cruiser | ✅ `arch-guard.mjs` en gates del recibo (warnings de features→features preexistentes; exit 0) |
| `npm run lint` | ✅ Exit 0 en corrida 2026-12-02 (warnings TanStack Table; 0 errors) |
| Recibo `=== RECIBO SDD ===` | Generable: requiere worktree = index (sin `??` ni cambios unstaged) |

**Implicación para `sdd-verify`:** el recibo formal ya corre. Lo que bloquea verify/archive **completo** de Base sigue siendo paso 0 + OPS 7–9 + happy path PG de Unidad 11, no la ausencia de tooling.

### Antes de un verify “completo” (criterios Base cerrados)

1. **Paso 0** (Unidad 1): evidencia swap + `free -m` + `docker stats`.
2. **OPS 7–9**: OK DEV por paso → create `pg-prod` → bases/roles/grants → migrate `playnex_test` + actualizar `topology.md`.
3. **Unidad 11**: suites CONNECT + allowlist DELETE en PG.
4. Re-correr gated: `test:migrations` (con URL), `test:pg-harness` (AC-D2 unskipped).
5. Destino backup: o marcado por DEV, o verify reporta `GO_LIVE_DATA_BLOCKED` (aceptable para archive sin go-live datos).

### Veredicto apply Unidad 14

- Checklist Must→AC + anti-scope + prep verify: **hechos** (este archivo).
- Feature Base **no** lista para sello verify completo mientras falten paso 0, OPS 7–9 y Unidad 11.
- **PARAR** — no lanzar `sdd-verify` desde apply.

---

📚 Referencias (apply U14): constitution-codigo.mdc (Testing), specs/base/tasks.md, specs/base/spec.md, docs/{postgres-tunnel,dbmate-migrate,backups-go-live}.md, decisions/0001-…, notes.md, package.json scripts
