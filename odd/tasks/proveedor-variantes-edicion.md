# proveedor-variantes-edicion — provider variant editing and Cloudinary images

Repository file: `odd/tasks/proveedor-variantes-edicion.md`

Objective: safely edit imported provider variants and manage Vemper images in Cloudinary. Branch: `feat/proveedor-variantes-edicion`. Delivery: `ask-on-risk`. Runner: `npm run test:admin-suite`, `npm run test:catalogo`, `node scripts/run-vemper-tests.mjs`, `npm run test:migrations`, `npm run typecheck`, `npm run lint`, `npm run sdd:arch`.

Paths: src/features/admin/components/admin-product-variants.tsx, src/features/admin/components/admin-product-drawer.tsx, src/features/admin/lib/admin-product-draft.ts, src/features/admin/actions/variant-actions.ts, src/features/admin/actions/product-actions.ts, src/features/admin/data/catalog-admin-ops.ts, src/features/admin/data/catalog-admin-commands.ts, src/features/admin/data/catalog-schemas.ts, src/features/vemper/**, src/app/api/internal/jobs/provider-sync/route.ts, src/lib/cloudinary/**, src/lib/net/**, db/migrations/**, db/schema.sql, .cursor/skills/database/schema/**, .cursor/scripts/sdd/hooks.test.mjs, tests/admin/**, tests/vemper/**, tests/paginas/sign-upload.test.ts, tests/catalogo/admin-catalog.test.ts, tests/catalogo/admin-variant-fields-ui.test.ts, tests/theme/adoption.test.ts
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-19 sha256:1d5dda981a54 (sellado por agente; dev dijo: "Sí, actualizar S3 y la prueba (Recomendado)")

## Specs

- **S1 — Provider variant editing (ODD risk: item 1; server-side controls).** Approved-plan wording: “En [admin-product-variants.tsx](src/features/admin/components/admin-product-variants.tsx): quitar el badge "Proveedor" duplicado y el enlace/botón "Ver en Proveedores". Permitir editar variantes de proveedor: nombre, orden (`position`), habilitada (`isEnabled`), los 4 slots de precio/margen y `inputSchema` editable en Vemper (en ZonaMovie el input schema debe seguir vacío por validación del proveedor). Costo, moneda y stock del proveedor NO se editan (campos derivados del espejo).” The action must validate a strict allowlist with Zod and preserve existing audit and authorization. Verify with admin tests and typecheck.
- **S2 — Sync/import field ownership (ODD risk: item 1).** Approved-plan wording: “Backend: relajar en [catalog-admin-ops.ts](src/features/admin/data/catalog-admin-ops.ts) `updateVariant` la restricción de proveedor para permitir exactamente esos campos (allowlist estricta; seguir rechazando `costAmount/costCurrency/stockQuantity` y campos de sistema) y validar con Zod (reusar `inputSchemaV1`). Confirmar que [sync-catalog.ts](src/features/vemper/application/sync-catalog.ts), [provider-import.ts](src/features/vemper/data/provider-import.ts) e import masivo NO pisan `position`, `name`, `is_enabled` ni `input_schema`; agregar test de regresión que lo pinche. Aplica igual para Vemper y ZonaMovie.” Cost, currency, and stock continue to be synchronized from the provider. Verify persisted behavior with sync/import tests.
- **S3 — Provider images and cover (ODD risks: items 1 and 2: migration/persisted state and external URLs).** Approved-plan wording: “Imágenes de proveedor: Vemper envía `images.square|rectangular|smallSquare` (1711 ítems en el espejo, hoy `image_public_id` vacío). En sync/import, descargar las imágenes https y subirlas a Cloudinary (dedupe por `image_hash`/`public_id` existentes en `provider_variants`), asociarlas a `product_images` (marcando origen proveedor si la migración lo requiere) sin pisar la portada elegida por el admin; el admin elige cuál es la portada o sube/reemplaza una propia. ZonaMovie sin imágenes del proveedor: solo portada manual. Definir backfill para los ítems ya espejados (proceso/script idempotente; no tocar QA sin confirmación).” Persist all three keys (`square`, `rectangular`, `smallSquare`) at product/provider level; ingest runs after the mirror commit, with HTTP/Cloudinary outside the transaction and within the existing tick time/query limits. The download timeout is one shared budget starting before DNS resolution; the HTTPS connection receives only the remaining time. Approved decision: the 1,711 existing variants are processed progressively by the regular sync, with no separate backfill and no QA operation. Persisted image-source state must let processing skip completed assets and resume progress; provider updates must never replace an admin-selected cover. Verify idempotence, safe-fetch/SSRF controls, persistence, tick bounds, and migrations.
- **S4 — Scope limits.** Discounts are excluded; do not add discount editing or logic. Preserve compatibility for ZonaMovie and manual products outside the behaviors above. Verify with admin and sync regressions.
- **S5 — Existing theme assertion superseded by S1.** `tests/theme/adoption.test.ts` currently requires the `"Proveedor"` badge on `admin-product-variants.tsx` (test D3/AC-TEMA-7, current assertion around line 57). This expected UI must change because S1 explicitly removes that duplicate badge; replace only that expectation with an absence assertion and retain the other token checks in the test. This is the documented reason to change the existing assertion.
- **S6 — SDD self-test fixture reliability.** The developer selected: “Sí, autoriza el arreglo acotado del harness (Recomendado)”. In `.cursor/scripts/sdd/hooks.test.mjs`, make the simulated failing gate flush all 300 output lines before exiting nonzero. Preserve the existing assertion that the captured tail contains `detalle 299`; do not weaken or remove it. Verify the focused test and the full SDD self-test suite.

## Tasks

- **T0 — S6; inline; done; commit: `eb71d80`; Risk: item 5 (verification harness).** Make the simulated failing gate flush output before exiting; preserve the `detalle 299` assertion. Rollback: revert T0's commit; no product runtime behavior changes.
- **T1 — S1-S2; inline; done; commits: `882b3b3`, `d6ebfcc`; Risk: item 1 (provider-owned persisted data).** Editable provider fields and protection from sync/import overwrites. Rollback: revert both T1 commits; no migration.
- **T2 — S3; inline; done; commits: `6a5760e`, `385a48f`; Risk: items 1 and 2 (persisted image state and external URL ingestion).** Additive image-source migration, incremental ingestion, and idempotent association with `product_images`. Rollback: revert T2's commits; migration only adds columns/indexes and does not delete data.
- **T3 — S3-S4; inline; done; commit: `5fbc2e1`; Risk: items 1 and 2 (persisted cover state and admin image URLs).** Provider image cover selector and manual replacement; preserve existing covers and one-cover-per-product invariant. Rollback: revert T3's commit.

## Log

- **L1 — Original request:** “Implement the plan as specified, it is attached for your reference. Do NOT edit the plan file itself.” The plan is the developer-provided attachment; do not modify it.
- **L2 — Backfill decision:** the developer confirmed that the 1,711 existing variants will be processed gradually by the regular sync, with no separate backfill. Do not run QA operations.
- **L3 — Evidence-based design:** the mirror and catalog are linked through `provider_variants` → `product_variants.provider_variant_id` → `products`; storefront reads use `product_images` by product. The sync holds a transaction around the mirror commit. The `provider-sync` tick has a 25 s budget, a 30 s maximum, ≤20 queries per run, and runs every 15 minutes. Persistence must represent all three keys, preserve the `product_images` shape consumed by the storefront, and keep network I/O outside the transaction. Sources: `.cursor/skills/database/runtime/topology.md`, `.cursor/skills/database/schema/tablas/{provider_variants,product_images,product_variants}.sql`, `sync-catalog.ts`, `provider-import.ts`, `product-queries.ts`.
- **L4 — Verification:** because each task names high-risk items, T1, T2, and T3 each require their own commit, self-tests, and independent verification before accepting the commit. No check is reported as passed until observed.
- **L5 — T1 started:** implementation route is inline. First test RED must cover the requested provider editing behavior and preserve the sync/import behavior that shares modified code.
- **L6 — UI mode:** this is an existing admin product-management screen; use elevated-conformance mode on the existing product UI, preserving current tokens and interaction patterns. No new visual identity or tokens.
- **L7 — Superseded update assertions:** the existing A3 and AC-PRECIOS-1 catalog tests encoded the old read-only provider policy. S1 explicitly authorizes name/position edits; update those assertions while preserving the rejection of provider-owned cost, currency, and stock.
- **L8 — Vemper runner:** `package.json` has no `test:vemper` script; the existing suite runner is `scripts/run-vemper-tests.mjs`, which is the command used for verification.
- **L9 — T1 self-verification:** `npm run test:admin-suite` passed (345/345); `npm run test:catalogo` passed (108/108); `node scripts/run-vemper-tests.mjs` passed (298/298); `npm run test:theme` passed (57, 10 skipped); `npm run typecheck` passed; `npm run lint` passed with 29 warnings and 0 errors; `npm run sdd:arch` exited 0 with 0 errors and 254 warnings. The first admin run exposed a test expectation using `6.00`/`4.00` where the existing API returns four decimal places; the assertion now matches that representation. T1 awaits receipt and independent high-risk verification (item 1).
- **L10 — Receipt environment:** the first `npm run sdd:verify` completed every gate except `build`, which exited 1 because `.env.local` sets `NEXT_PUBLIC_APP_URL=http://localhost:3000` and the production build guard correctly rejects loopback. `NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run build` then exited 0 using the example explicitly documented in `src/lib/email/app-url.ts`; this was a build-only environment override with no environment-file or deployment change. The receipt is being rerun with the same temporary override.
- **L11 — Kit self-test retry:** the receipt with the temporary URL override passed every gate except `sdd-self-test`; `hooks.test.mjs` failed its simulated noisy-gate tail assertion (`detalle 299`). The complete command `node --test .cursor/scripts/sdd/*.test.mjs` then passed (111/111). No `.cursor` file is part of T1's diff; no assertion was changed. One receipt retry is pending to distinguish a transient harness result from a persistent blocker.
- **L12 — Receipt remains blocked:** the receipt retry passed all gates except `sdd-self-test`, which again failed in `hooks.test.mjs:357`: expected captured noisy-gate output through `detalle 299`, but this run captured only through `detalle 170`. No `.cursor` file is changed by F5, and the assertion was not edited. The previously failing `test:entrega` passed on isolated rerun (107/107); the chat files are unchanged from F5's base. T1 cannot be committed until the required receipt is green; fixing the SDD harness is outside the approved F5 scope.
- **L13 (2026-12-19) — Scope update:** the developer selected “Sí, autoriza el arreglo acotado del harness (Recomendado)”. Add S6/T0 to fix only the test fixture's output flushing, preserving its existing tail assertion. Approval refreshed to hash `b255465c5447` before the code edit.
- **L14 — T0 complete:** commit `eb71d80` contains the fixture change and feature record. Focused test passed 1/1; `node --test .cursor/scripts/sdd/*.test.mjs` passed 111/111. Independent verification passed the focused test and full suite (111/111) in baseline and candidate scratch copies; parent spot-check passed 111/111. The `detalle 299` assertion remains unchanged.

```text
=== RECIBO SDD ===
tree cba9fa5d4a788ff5d92a1ed2971994e953ede6ad
head 9cf0f70caf10b009451521d690278a9fcda8a869
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
escrito /root/proyectos/ecommerce.wt/proveedor-variantes-edicion/.sdd/receipt.json
==================
```
- **L15 — T1 verification finding:** independent review found no provider-specific integration assertion for `inputSchema`: valid Vemper schema persistence and ZonaMovie rejection while preserving `[]`. The implementation already enforces this policy; the correction adds the missing DB-backed regression test only, without changing runtime behavior.
- **L16 — T1 correction self-check:** `node .cursor/scripts/sdd/wt.mjs exec -- "node scripts/pg-test-preflight.mjs --require --run 'node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1 --test-name-pattern=\"provider variant inputSchema\" tests/catalogo/admin-catalog.test.ts'"` passed (1/1, exit 0) on local slot `playnex_s1_test`; `node .cursor/scripts/sdd/wt.mjs exec -- npm run test:catalogo` passed 109/109. `ReadLints` found no errors in `tests/catalogo/admin-catalog.test.ts`. The correction receipt passed all 6 gates; independent recheck was pending.

- **L17 — T1 implementation receipt:** the full receipt passed 27/27 gates on tree `50b2b9eb3e85b4fb4eb06227ea221191f4f067ad`, head `eb71d8083480a88cbf6d989e19d7dbfa76ba8b3`.

```text
=== RECIBO SDD ===
tree 50b2b9eb3e85b4fb4eb06227ea221191f4f067ad
head eb71d8083480a88cbf6d989e19d7dbfa76ba8b3
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
build: exit 0 · npm run build
test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
test:cuenta: exit 0 · npm run test:cuenta
test:email: exit 0 · npm run test:email
test:theme: exit 0 · npm run test:theme
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
test:observabilidad-db: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:observabilidad-db"
escrito /root/proyectos/ecommerce.wt/proveedor-variantes-edicion/.sdd/receipt.json
==================
```

- **L18 — T1 correction receipt:** tree `cb603ad83b2060ccc434d7bb06270271fbd821fa`, head `882b3b30abdf2e91740b0eaec9d03e491d843595`; all 6 gates passed.

```text
=== RECIBO SDD ===
tree cb603ad83b2060ccc434d7bb06270271fbd821fa
head 882b3b30abdf2e91740b0eaec9d03e491d843595
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
escrito /root/proyectos/ecommerce.wt/proveedor-variantes-edicion/.sdd/receipt.json
==================
```

- **L19 — T1 independent verification complete:** initial review found the missing provider-specific `inputSchema` persistence probe; after correction, the independent recheck ran it against `playnex_s1_test` (1/1, exit 0) and confirmed the diff adds test coverage only. Parent spot-check also passed 1/1. S1/S2/S5 are verified for T1; S3 remains assigned to T2/T3, and S6 was verified in T0.
- **L20 — T2 started:** inline implementation of S3. Process the 1,711 existing Vemper variants through regular sync, with network and Cloudinary work outside the mirror transaction; no separate backfill or QA operation.
- **L21 — Migration baseline confirmation (2026-12-19):** the developer selected “Sí, está sincronizado” for whether production migration history matches the real schema through `0039`. No production connection or operation was performed.
- **L22 — Query-budget source correction (2026-12-19):** earlier L3 incorrectly recorded a fixed `≤20`-query cap for `provider-sync`. The current registry sets `queryBudget: "bounded-by-batch"` (`src/lib/ops/tick-registry.ts:266-269`), and `docs/ops/ticks.md:21-23` limits the fixed 20-query budget to other drain ticks. T2 adds at most six set-based database queries per ingest batch (two images maximum), none per product; it is bounded independently of catalog size and does not alter the sync's per-product query profile. The 25s remaining-time budget and 30s route timeout remain unchanged.
- **L23 — Sensitive path gate correction (2026-12-19):** pre-commit correctly rejected T2 because `src/app/api/internal/jobs/provider-sync/route.ts` was missing from this feature's `Paths:` list. Added the exact route path; no Specs changed, so the existing approval remains valid. The rejected commit did not alter Git state.
- **L24 — T2 work-unit size rationale (2026-12-19):** commit `6a5760e` exceeds the advisory 400-line heuristic because this cohesive behavior needs the additive migration and generated schema/index, three-key source persistence, Cloudinary signing/upload, bounded post-commit ingestion, sync and both import-path wiring, plus DB-backed idempotence/cover and contract regression tests. Splitting these layers would leave the feature unusable or the migration unverified; generated schema churn is included in the gate's line count.
- **L25 — T2 verification correction (2026-12-19):** independent verification reproduced that a pending DNS lookup outlived `timeoutMs` in both baseline and T2, blocking acceptance of S3's tick-budget requirement. Added a DNS deadline and made the HTTPS connection use the remaining part of that same budget; regression tests cover a never-resolving lookup and shared DNS/connection time. Verification of this correction and its receipt remain pending.
- **L26 — T2 correction self-check:** `node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test tests/admin/product-cover-import.test.ts` passed 11/11 (exit 0); `node scripts/run-vemper-tests.mjs` passed 184, skipped 117 for unavailable DB cases, failed 0 (exit 0); `npm run typecheck` passed (exit 0); `npm run lint` passed with 0 errors and 29 warnings (exit 0); `ReadLints` found no errors in either changed code file. An initial run exposed that elapsed DNS time can reduce the existing exact timeout assertion by more than fractional rounding alone accounts for; independent recheck reproduced this as a test failure. L27 documents the approved clarification and assertion update; the revised check and receipt are pending.
- **L27 — User-approved S3 clarification (2026-12-19):** “Sí, actualizar S3 y la prueba (Recomendado)”. Clarify that DNS resolution and HTTPS share one download timeout budget; update the existing timeout assertion to verify the remaining budget instead of requiring a fresh full timeout after DNS. Reapproval is required because S3 changed.
- **L28 — T2 independent recheck correction (2026-12-19):** the verifier confirmed the DNS timeout now returns `IMAGE_DOWNLOAD_FAILED` in about 5 ms (baseline reached the test guard at about 250 ms), but found the old exact-1234-ms assertion fails because the shared budget correctly leaves 1233 ms after DNS. Following L27, replaced that assertion with a positive remaining-time bound no greater than the configured timeout; the separate delayed-DNS test still proves that the connection receives less than the original budget. Focused recheck command `node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-name-pattern='resolución DNS pendiente|DNS y conexión|S4 descarga' tests/admin/product-cover-import.test.ts` passed 5/5 (exit 0). Full receipt and independent recheck are pending.
- **L29 — T2 complete (2026-12-19):** final receipt passed all 27/27 gates on tree `1587c1391f2e9fbbab6bbe8b56e24cc7768d86cd`, HEAD `6a5760e078caafb1ae06fad62071cea3d9ab4024`; exact receipt follows. Independent recheck: candidate focused command passed 5/5 (exit 0); baseline DNS test reached its 250 ms guard and failed to return `IMAGE_DOWNLOAD_FAILED` (exit 1), while the fixed candidate returned the error promptly. The existing public-image timeout test passed on baseline and candidate; no direct regression found. Commit `385a48f` (`fix(vemper): bound provider image DNS timeout`) passed the pre-commit SDD gate using the receipt for tree `1587c1391f2e`. T2/S3 incremental ingestion is complete; T3 cover selection/manual replacement remains pending, so overall S3 is not yet complete.
- **L30 — T3 started (2026-12-19):** inline implementation of the already-approved provider-image selector and manual cover replacement. Preserve admin cover choice and the one-cover-per-product invariant; UI uses elevated conformity to the existing admin product drawer. T3 remains high-risk (persisted image state and external image URL), so it requires its own tests, receipt, commit, and independent verification.
- **L31 — T3 implementation and self-check:** the drawer now lists provider images in server-paged results and selects an existing product-owned row as cover; URL sources are not exposed to the client. The mutation locks the product, rejects cross-product image IDs, updates rather than duplicates the image row, and preserves the single-cover invariant. Existing Cloudinary upload/URL import remains intact; selection is disabled while a manual cover upload is staged. Added DB-backed ownership, allowlist, authz, preservation, and concurrent-selection tests plus the UI/authz-matrix assertions. `node .cursor/scripts/sdd/wt.mjs exec -- "npm run test:catalogo"` passed 111/111; `node .cursor/scripts/sdd/wt.mjs exec -- "node scripts/pg-test-preflight.mjs --require --run 'node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1 --test-name-pattern=\"T3 concurrent provider cover\" tests/catalogo/admin-catalog.test.ts'"` passed 1/1; `node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test tests/admin/authz-matrix.test.ts tests/admin/product-cover-import.test.ts` passed 16/16; `npm run typecheck` passed; focused ESLint exited 0 with one existing unused-`raw` warning in `catalog-admin-commands.ts:66`; `ReadLints` found no diagnostics. Full SDD receipt and independent verification are pending.
- **L32 — T3 initial receipt:** `node .cursor/scripts/sdd/wt.mjs exec -- "env NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify"` passed 27/27 gates on tree `80020c4101bcb9dd402dcae16c5d7f951cc14d33`, HEAD `385a48f49aa443c07fe7bd5ae437cb28c08bd652`. The temporary public URL override was build-only; no environment file or deployment was changed. The receipt is rerunning after this log update.
- **L33 — T3 receipt rerun:** the same SDD command passed 27/27 gates on tree `f12145e26b973759e34d0729b286f65febdc55b6`, HEAD `385a48f49aa443c07fe7bd5ae437cb28c08bd652`. This receipt covered the staged L32 record; a final receipt will bind the next staged log update before commit. Independent verification remains pending.
- **L34 — T3 independent verification complete (2026-12-19):** verifier inspection found no functional defect in ownership checks, admin authorization, strict input allowlist, product lock, update-in-place behavior, or the one-cover index. Scratch-only PostgreSQL checks were initially unavailable; the follow-up used the isolated local slot confirmed as `127.0.0.1:5433/playnex_s1_test`: ownership/selection/preserve-one-cover passed 1/1 and concurrent selection passed 1/1. Parent spot-check repeated the concurrency test, 1/1. `node .cursor/scripts/sdd/wt.mjs exec -- "npm run test:catalogo"` passed 111/111; verifier candidate/baseline authz and cover tests passed 16/16, `npm run typecheck` passed, and `npm run test:theme` passed 57 with 10 skipped. T3/S3-S4 verified; the standalone scratch `sdd:verify` attempt was unavailable because scratch copies intentionally lacked `.git`; the actual T3 receipt passed 27/27 on tree `7c6677c3775d4ba9fda3e7d393e13ae7df10354b`, HEAD `5fbc2e1d3994b9980db10629862b8cd5d53dd31b`.
- **L35 — T3 work-unit size rationale:** commit `5fbc2e1` is 533 changed lines, above the advisory 400-line heuristic, because the selector, server-side ownership/locking/cover invariant, UI integration, and DB-backed security/concurrency regressions are one inseparable behavior; splitting them would leave the cover flow incomplete or unverified.
- **L36 — F5 implementation complete (2026-12-19):** T0-T3 are done and independently verified, and the final documentation receipt passed. Keep the feature open until the approved merge is committed; no QA or production operation was performed.
- **L37 — F5 closed in main (2026-12-19):** merge `350df39` is verified by the SDD receipt for tree `0b8cd261018724fe464cce8d7731b9cb44d6fdbf`; the F5 worktree, merged branch, and isolated test database `playnex_s1_test` were closed after the local dump was created. The user chose to preserve both unrelated ZIP files; neither was modified. No QA or production operation was performed.

```text
=== RECIBO SDD ===
tree 80020c4101bcb9dd402dcae16c5d7f951cc14d33
head 385a48f49aa443c07fe7bd5ae437cb28c08bd652
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
build: exit 0 · npm run build
test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
test:cuenta: exit 0 · npm run test:cuenta
test:email: exit 0 · npm run test:email
test:theme: exit 0 · npm run test:theme
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
test:observabilidad-db: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:observabilidad-db"
escrito /root/proyectos/ecommerce.wt/proveedor-variantes-edicion/.sdd/receipt.json
==================
```

```text
=== RECIBO SDD ===
tree 1587c1391f2e9fbbab6bbe8b56e24cc7768d86cd
head 6a5760e078caafb1ae06fad62071cea3d9ab4024
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
build: exit 0 · npm run build
test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
test:cuenta: exit 0 · npm run test:cuenta
test:email: exit 0 · npm run test:email
test:theme: exit 0 · npm run test:theme
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
test:observabilidad-db: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:observabilidad-db"
escrito /root/proyectos/ecommerce.wt/proveedor-variantes-edicion/.sdd/receipt.json
==================
```
