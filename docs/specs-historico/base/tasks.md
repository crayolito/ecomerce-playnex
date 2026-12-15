# BANNER SDD (base): destino de tests = Docker local 127.0.0.1:5433 (cluster_name=playnex-local-test). :15437 = legacy (PLAYNEX_ALLOW_LEGACY_TEST_PORT=1). Fuente: docs/pg-test-local.md + scripts/pg-test-harness.mjs. No reintroducir :15437 como canónico en specs/docs/reglas.

# Tasks — base (infra datos + secretos)

> Spec: `specs/base/spec.md` (Aprobado por dev 2026-12-02 sha256:5a5429fc5321).  
> Design: `specs/base/design.md` (aprobado por DEV con "ok").  
> Explore: `specs/base/explore.md` (riesgo **ALTO**; plan escalonado 0–8).  
> Propose: **omitido y confirmado** — cada acción Dokploy/ops exige evidencia del paso previo + rollback documentado + **OK DEV explícito** antes de ejecutar. Sin big-bang.
>
> **Orden = pasos 0–8 del design/spec.** Repo y ops VPS van **separados** en las tareas.  
> **Prohibido en apply sin OK:** create PG, roles/DBs, migrate en host, Environment Dokploy, generar claves/keyring/passwords/llaves backup.  
> **Veda Must #14:** ningún código/admin borra `product_images` ni ofrece UI de eliminar imagen (deuda Catálogo).  
> **Tests:** nivel 2/3 según design (refuse runner, keyring, allowlist DELETE, CONNECT/grants, `0001`). Greenfield: caracterización = schema vacío + baseline `0001` (AC-T6).

---

## Leyenda de ámbitos

| Marca | Significado |
|---|---|
| **[REPO]** | Solo archivos del tree (apply puede escribir tras OK de esta lista) |
| **[OPS VPS]** | Panel/SSH/Dokploy/host — **bloqueada hasta OK DEV explícito** |
| **[HUMANO/DEV]** | Lo ejecuta el DEV; apply **no** auto-aplica |
| Verificación / Rollback | Obligatorios en toda tarea **[OPS VPS]** |

---

## Unidad 1 — Paso 0: evidencia swap + métricas host **[HUMANO/DEV]**

**Paso plan:** 0.  
**Flujos:** Provisioning PG VPS (`EN SCOPE`, sin test host) — explore.  
**Criterios:** AC-A1, Must #2.  
**Pronóstico líneas:** 0 (evidencia fuera del recibo de código).

1. **(HUMANO/DEV) Aplicar +2 GB swap en el VPS** — El DEV aplica swap **antes** de cualquier create `pg-prod`. Apply **no** ejecuta este paso. Código bloqueo: `OPS_BLOCKED_NO_SWAP_EVIDENCE`.
2. **(HUMANO/DEV) Capturar evidencia `free -m`** — Pegar o guardar path acordado de la salida `free -m` post-swap (runbook/checklist bajo `docs/` o recibo apply). Assert: swap +2 GB visible.
3. **(HUMANO/DEV) Capturar evidencia `docker stats`** — Misma evidencia para contenedores actuales del VPS. Assert: salida presente antes de Unidad 6 (create PG).
4. **Gate apply paso 0** — Antes de cualquier tarea **[OPS VPS]** de create: confirmar OK DEV de que el paso 0 **ya está** con las tres evidencias. Sin confirmación → **parar** (no create).

**Verificación unidad:** AC-A1 (evidencia swap + `free -m` + `docker stats`).  
**Rollback:** N/A (ops host; no lo hace el agente).  
**Commit sugerido:** ninguno (sin diff de app).

---

## Unidad 2 — Paso 1: contrato túnel + listen **[REPO]**

**Paso plan:** 1.  
**Flujos:** Túnel SSH `:15437` (`EN SCOPE`) — explore.  
**Criterios:** AC-A4; Should smoke.  
**Pronóstico líneas:** ~40–80.

5. **Documentar túnel SSH** — Crear `docs/` (p.ej. `docs/postgres-tunnel.md` o `docs/tunnel-postgres.md`) con el comando **exacto**:
   ```bash
   ssh -N -L 15437:127.0.0.1:5432 <user>@187.127.17.128
   ```
   Clientes locales → `127.0.0.1:15437`. Contrato listen PG: **`127.0.0.1:5432`** (nunca público).
6. **Smoke documentado** — En el mismo doc: criterio de éxito `pg_isready` y/o `\conninfo` vía `:15437`. (Ejecución real del smoke queda tras create — Unidad 6+.)

**Verificación unidad:** AC-A4; markdown con puerto **15437** y host **187.127.17.128**.  
**Rollback:** revert PR docs.  
**Commit sugerido:** `docs(base): documentar túnel SSH :15437 y listen loopback`

---

## Unidad 3 — Materializar ADR 0001 **[REPO]**

**Paso plan:** transversal (design → decisions).  
**Flujos:** Provisioning PG (decisión de runtime) — explore.  
**Criterios:** design ADR; Must #3–6 (contexto normativo).  
**Pronóstico líneas:** ~40–70.

7. **Crear `decisions/0001-playnex-pg-single-instance-dokploy.md`** — Copiar el cuerpo ADR del design **sin cambiar el contenido normativo**; `status: accepted` (DEV ya dijo "ok" al checkpoint de design). Fecha/decision-makers según template. Assert: opción A (una instancia `pg-prod`, 3 bases, 5 roles, listen `127.0.0.1`, túnel `:15437`).

**Verificación unidad:** archivo presente; status accepted; params/memoria alineados a Must #3.  
**Rollback:** revert archivo ADR.  
**Commit sugerido:** `docs(adr): accept 0001 pg-prod single instance Dokploy`

---

## Unidad 4 — Alinear schema/notes (comentario roles) **[REPO]**

**Paso plan:** 4 (parcial repo) + 7 (alineación).  
**Flujos:** Schema canónico skill (`EN SCOPE`, sin test hoy) — explore.  
**Criterios:** AC-B4, AC-E1; AC-T6 (caracterización greenfield).  
**Pronóstico líneas:** ~20–60.

8. **Caracterización pre-cambio (schema)** — Assert documental greenfield (AC-T6): no hay `db/migrations/`; comentario final aún menciona `app_rw`; baseline futuro = DB vacía + `0001`. Pegar evidencia breve en recibo. *Antes* de editar privilegios/comentario.
9. **Actualizar comentario roles en `schema.sql`** — En `.cursor/skills/database/schema/schema.sql`: reemplazar `app_rw` por `playnex_app_prod` / `playnex_app_qa` y allowlist DELETE real (`product_images`, `jobs`, `provider_requests`). **No** ALTER de tablas de negocio. Assert AC-B4.
10. **Alinear `notes.md` solo si hay drift** — Verificar notes ↔ spec ↔ allowlist/túnel/migrate/excepción test-infra. Actualizar **solo** drift de nombres/puerto/allowlist; **no** inventar política nueva (Must apply).

**Verificación unidad:** AC-B4, AC-E1 (comentario); notes sin inventar.  
**Rollback:** revert diff schema/notes.  
**Commit sugerido:** `docs(database): alinear comentario roles playnex_app_*`

---

## Unidad 5 — Baseline dbmate `0001` + señal gate **[REPO]**

**Paso plan:** 4 (artefactos repo; **migrate en host = otra unidad**).  
**Flujos:** Pipeline migraciones dbmate (`EN SCOPE`, sin tests) — explore.  
**Criterios:** AC-B1, AC-B3, AC-B5, AC-T5.  
**Pronóstico líneas:** ~780–900 → **supera 400** (baseline = copia íntegra `schema.sql` ~769 líneas; no se puede partir sin baseline a medias).

🔔 **Checkpoint presupuesto:** esta unidad requiere **excepción explícita del DEV** (`SDD_SIZE_EXCEPTION=1`) en el commit, o PR encadenado solo-migración con la misma excepción. El resto de unidades queda bajo 400.

11. **Caracterización pre-dbmate** — Assert: no existe `db/migrations/`; Dockerfile/`CMD` **sin** migrate (baseline AC-B3). Grep boot/instrumentation sin migrate.
12. **Crear `db/migrations/0001_*.sql`** — Contenido **equivalente** al `schema.sql` canónico actual (post-Unidad 4). Naming dbmate convencional (`YYYYMMDDHHMMSS_*.sql` o `0001_baseline.sql` según wrapper documentado). Assert AC-B1.
13. **Config/wrapper dbmate** — Agregar `.dbmate.yml` y/o script documentado (`dbmate*` en paths) para `up`/`down` / URL migrador. **No** cablear al boot Next. Documentar: migrate = paso de deploy **aparte**.
14. **Señal `.cursor/sdd.paths.json`** — Agregar `db/migrations/**` y entrada dbmate si hay archivo de config. Assert AC-B5. (Puede retirar o dejar `prisma/migrations/**` según existencia real — no inventar Prisma.)
15. **Test nivel 2 — apply `0001` (AC-T5)** — Script/suite (p.ej. bajo `scripts/` o verify-migrations): happy path aplica limpio sobre DB vacía / `playnex_test`; SQL roto → fallo **visible** (exit ≠ 0, no reportar éxito). *Ejecución verde* queda gated a que existan pasos 2–3 + túnel (Unidades 6–8); el artefacto de test nace **en esta unidad** junto al baseline.

**Verificación unidad:** AC-B1, AC-B3, AC-B5; test AC-T5 presente; grep boot sin migrate.  
**Rollback:** revert archivos; en DBs vacías `dbmate down` / drop schema (**solo** tras OK y sin datos de negocio).  
**Commit sugerido:** `feat(db): baseline dbmate 0001 from canonical schema`

---

## Unidad 6 — Paso 5: plantilla env + keyring (tests nivel 3) **[REPO]**

**Paso plan:** 5 (paralelo repo con 4).  
**Flujos:** Env / secretos app (`EN SCOPE`) — explore.  
**Criterios:** AC-C1, AC-C2, AC-C3, AC-T4.  
**Pronóstico líneas:** ~120–220.

16. **`.env.example` — `PLAYNEX_DATA_KEYRING` sin valor** — Declarar la var **vacía**/sin valor real; documentar AES-256-GCM + shape blob (1 byte versión + 12 nonce + ciphertext + 16 tag). Assert AC-C1.
17. **`.env.example` — DSN/roles documentados** — Comentar tipología: app `playnex_app_*` → bases; migrador `playnex_migrator_*`; test `playnex_test` → `playnex_test` vía `127.0.0.1:15437`. Distinguir app vs migrador vs test. **Cero** passwords/keyring reales (AC-C2, AC-C3).
18. **Helper parse/encode keyring** — Módulo/script utilitario (scripts o `src/lib` mínimo de test): round-trip; rechaza blob corto / sin versión / tag inválido con error tipado (`KEYRING_BLOB_INVALID` o equivalente). **No** generar ni pegar clave real.
19. **Tests nivel 3 — keyring (AC-T4)** — Happy round-trip; blob truncado/sin versión/tag inválido → error tipado (no tragar). Segundo eje: cruza contrato shape blob = env.

**Verificación unidad:** AC-C1–C3, AC-T4; diff sin secretos.  
**Rollback:** revert plantilla + helper/tests.  
**Commit sugerido:** `feat(env): documentar keyring y DSN roles en .env.example`

---

## Unidad 7 — Paso 2: create `pg-prod` **[OPS VPS]** — **bloqueada hasta OK DEV explícito**

**Paso plan:** 2.  
**Flujos:** Provisioning PG VPS (`EN SCOPE`) — explore.  
**Criterios:** AC-A2, AC-A3 (listen), AC-A6.  
**Pronóstico líneas:** 0 código app; topology ~20–40 en unidad siguiente o aquí si se actualiza post-create.

**Prerrequisito:** Unidad 1 completa + **OK DEV explícito** para create.

20. **OK DEV gate create** — Registrar OK explícito del DEV. Sin OK → `OPS_BLOCKED_NO_DEV_OK`; apply **para**.
21. **Create PostgreSQL 18 `pg-prod`** — Params **exactos** (Must #3 / design):
    | Parámetro | Valor |
    |---|---|
    | Límite memoria contenedor | **1536 MB** |
    | Reserva memoria | **512 MB** |
    | `shared_buffers` | **384 MB** |
    | `effective_cache_size` | **1 GB** |
    | `work_mem` | **4 MB** |
    | `max_connections` | **60** |
    | Alerta | **75%** RAM del contenedor |
    | Listen | **`127.0.0.1:5432`** (nunca público) |
22. **Verificación paso 2** — Contenedor up; listen solo loopback; params en checklist; `docker stats` post-create (valores iniciales a validar).  
23. **Rollback paso 2** — Destruir instancia **vacía** (sin datos de negocio). Documentar en checklist.

**Verificación unidad:** AC-A2, listen loopback; AC-A6 (orden + OK).  
**Commit sugerido:** ninguno de app (ops). Topology en Unidad 8/9.

---

## Unidad 8 — Paso 3: 3 bases + 5 roles + grants **[OPS VPS]** — **bloqueada hasta OK DEV explícito**

**Paso plan:** 3.  
**Flujos:** Provisioning PG VPS; Grants allowlist (`EN SCOPE`) — explore.  
**Criterios:** AC-A3, Must #4–5; prep AC-T1.  
**Pronóstico líneas:** 0 app; scripts de checklist/grants si nacen ~80–150 (preferir Unidad 10 para tests automatizados).

**Prerrequisito:** Unidad 7 OK + **OK DEV explícito**.

24. **OK DEV gate roles/DBs** — Sin OK → `OPS_BLOCKED_NO_DEV_OK`.
25. **Crear 3 bases** — `playnexstore`, `playnexstore_qa`, `playnex_test`.
26. **Crear 5 roles** — `playnex_app_prod`, `playnex_migrator_prod`, `playnex_app_qa`, `playnex_migrator_qa`, `playnex_test`. Contraseñas **distintas** por rol; solo en env Dokploy / local humano; **agente no genera**.
27. **CONNECT least-privilege** — Por base: `REVOKE CONNECT FROM PUBLIC`; `GRANT CONNECT` solo a la pareja (o dueño) de esa base.
28. **Privileges objetos** — Migrador = dueño; `ALTER DEFAULT PRIVILEGES` → app. App **sin** `DELETE`/`TRUNCATE` salvo allowlist: `product_images`, `jobs`, `provider_requests`.
29. **Verificación paso 3** — Checklist CONNECT (happy + rol sin CONNECT falla); roles listados; grants allowlist documentados.
30. **Rollback paso 3** — Drop roles/DBs creados (**aún sin datos de negocio**).

**Verificación unidad:** AC-A3; Must #4–5.  
**Commit sugerido:** ninguno de app (ops).

---

## Unidad 9 — Paso 4 ops: migrate host + topology **[OPS VPS]** + **[REPO]** topology

**Paso plan:** 4 (migrate host) + Should topology.  
**Flujos:** Pipeline migraciones; Provisioning — explore.  
**Criterios:** AC-B2, AC-T5 (ejecución), AC-A2 (topology).  
**Pronóstico líneas:** ~30–80 (`topology.md`).

**Prerrequisito:** Unidades 5 + 8 + **OK DEV explícito** para migrate en host.

31. **OK DEV gate migrate host** — Sin OK → no `dbmate up` en prod/qa/test remotos.
32. **Migrate `0001` en `playnex_test` (vía túnel)** — `dbmate up` (o wrapper) sobre `playnex_test`; assert AC-B2 / AC-T5 happy. Fallo = exit ≠ 0 visible.
33. **Migrate prod/qa (opcional mismo ciclo, no big-bang con create)** — Solo con OK DEV separado si se hace ahora; preferible **después** de verde en test. Migrate **aparte del boot** Next.
34. **Actualizar `topology.md`** — Fila `pg-prod`: 1536/512, `shared_buffers` 384MB, `effective_cache_size` 1GB, `work_mem` 4MB, `max_connections` 60, listen `127.0.0.1`, alerta **75%**. Sin credenciales.
35. **Verificación / Rollback** — Verify: `\conninfo` / `pg_isready` vía `:15437`. Rollback: `dbmate down` / drop schema **solo** en DBs vacías sin datos de negocio + OK DEV.

**Verificación unidad:** AC-B2, AC-T5 ejecutado en test; topology Must #3.  
**Commit sugerido:** `docs(database): registrar pg-prod en topology tras create`

---

## Unidad 10 — Paso 6: harness + refuse refuse (nivel 3) **[REPO]**

**Paso plan:** 6.  
**Flujos:** Harness tests `playnex_test`; excepción test-infra (`EN SCOPE`) — explore.  
**Criterios:** AC-D1…D5, AC-T2, AC-T3.  
**Pronóstico líneas:** ~180–320.

**Prerrequisito:** Pasos 3–4 (Unidades 8–9) + **OK DEV** si se toca DSN test en panel.

36. **Caracterización pre-harness** — Assert: no hay `scripts/` harness PlayNex; no hay Vitest/Jest BD. Greenfield runner.
37. **Runner/harness `playnex_test`** — Scripts (p.ej. `scripts/pg-test-harness*`): conecta solo vía túnel a `playnex_test`; schema **una vez** por corrida (migraciones reales / `0001`); cada test **UNA** TX + rollback; pool ≤ **5**.
38. **Guards refuse** — Abort exit ≠ 0 si: nombre DB **no** termina en `_test` (`TEST_DB_REFUSED`) **o** rol ≠ `playnex_test` (`TEST_ROLE_REFUSED`); **sin** dejar conexión abierta a DB incorrecta. Prohibido URLs de `playnexstore` / `playnexstore_qa` (`TEST_DSN_FORBIDDEN`).
39. **Tests nivel 3 — refuse (AC-T2, AC-T3, AC-D1)** — Happy path + refuse wrong DB + refuse wrong rol + recovery (no deja conn a DB mala). Segundo eje: misma regla env/DSN documentada (no mock que acepte cualquier URL).
40. **Asserts AC-D2…D5** — Schema 1× + TX limpia; pool ≤ 5; config tests sin DSN prod/qa; excepción Virtumall/`virtumall-test` escrita en notes + harness (verify **no** exige compose Virtumall).

**Verificación unidad:** AC-D1–D5, AC-T2, AC-T3.  
**Rollback:** revert scripts; **no** tocar prod/qa.  
**Commit sugerido:** `feat(test): harness playnex_test con guards refuse`

---

## Unidad 11 — Grants CONNECT + allowlist DELETE (tests nivel 2/3) **[REPO]** (+ PG test)

**Paso plan:** 3/6 (cobertura de tests sobre estado ops).  
**Flujos:** Roles CONNECT + grants allowlist (`EN SCOPE`) — explore.  
**Criterios:** AC-T1; design nivel 2 CONNECT + nivel 3 DELETE.  
**Pronóstico líneas:** ~100–200.

**Prerrequisito:** Unidades 8–10 (grants reales en `playnex_test` / setup equivalente).

41. **Suite CONNECT (nivel 2)** — Happy CONNECT con roles correctos; sin CONNECT → falla. Asserts catálogo donde aplique.
42. **Suite allowlist DELETE (nivel 3, AC-T1)** — Con rol app (o simulación de grants app en `playnex_test`): `DELETE` OK solo en `product_images`, `jobs`, `provider_requests`; `DELETE` otra tabla → `insufficient_privilege`; `TRUNCATE` fuera de allowlist → fail. **Attempt real en PG**, no mock permisivo.
43. **Veda runtime Base** — Assert negativo en diff/recibo: **ningún** código de Base borra `product_images` ni expone UI admin de eliminar imagen (Must #14). Allowlist PG ≠ permiso de ejercitar delete en app.

**Verificación unidad:** AC-T1; CONNECT checklist automatizado donde sea posible.  
**Rollback:** revert tests; no cambiar grants prod sin OK.  
**Commit sugerido:** `test(db): grants CONNECT y allowlist DELETE en playnex_test`

---

## Unidad 12 — Paso 7: invariantes + veda Cloudinary / Catálogo **[REPO]**

**Paso plan:** 7.  
**Flujos:** Jobs retención / Cloudinary (`EN SCOPE` contrato + Won't job) — explore.  
**Criterios:** AC-E1, AC-E2, AC-E3; Must #10, #14.  
**Pronóstico líneas:** ~40–100.

44. **Documentar invariantes soft/hard** — notes/docs: soft-delete tablas; hard-delete allowlist; `orders`/`payments`/`wallet_ledger`/`audit_log` nunca se borran. Alineación notes ↔ schema ↔ grants (AC-E1).
45. **Invariante `product_images` + Cloudinary fuera de TX (futuro)** — Documentar: cuando exista job Catálogo, DELETE fila en TX BD y Cloudinary **fuera** de esa TX; lock solapamiento; presupuestos futuros ≤20 q / ≤30 s / 500 ítems. **Won't Base.**
46. **Veda Must #14 + deuda Catálogo visible** — Anotar en notes/docs (y para archive): Base **no** borra `product_images`; admin **no** ofrece eliminar imagen; job = deuda fase Catálogo (no silenciosa).
47. **Invariante recuperar pedido** — Documentar sin implementar HTTP: rotar `access_token_hash` de últimos 10 pedidos del correo; respuesta genérica; rate limit futuro (AC-E3).

**Verificación unidad:** AC-E1–E3; deuda Cloudinary visible.  
**Rollback:** revert docs.  
**Commit sugerido:** `docs(database): invariantes soft/hard y veda product_images`

---

## Unidad 13 — Paso 8: gate backups go-live **[REPO]** docs + **[HUMANO/DEV]** destino

**Paso plan:** 8.  
**Flujos:** Backups dump diario (`EN SCOPE` requisito + gate) — explore.  
**Criterios:** AC-A5; Must #11.  
**Pronóstico líneas:** ~20–50 (checklist/docs).

48. **Documentar requisito backups** — Dump diario + retención **7–14 días**; destino = **DEV** (Dokploy y/o S3-compatible); **llaves no pasan por el agente**.
49. **Gate go-live (verify/archive)** — Checklist: sin destino configurado por DEV → `GO_LIVE_DATA_BLOCKED` (bloquea go-live con datos reales). **No** bloquea `sdd-gate approve` de spec/design ni el avance de apply de unidades repo.
50. **(HUMANO/DEV) Configurar destino** — Fuera del agente; apply solo verifica presencia declarada por DEV en checklist, **nunca** recibe/escribe llaves.

**Verificación unidad:** AC-A5 documentado; gate explícito.  
**Rollback:** N/A (sin destino = no go-live).  
**Commit sugerido:** `docs(ops): gate go-live backups 7-14d destino DEV`

---

## Unidad 14 — Checklist de aceptación + prep verify

**Paso plan:** cierre 0–8.  
**Flujos:** todos `EN SCOPE`.  
**Criterios:** Must #1–14 → AC-A…AC-T.  
**Pronóstico líneas:** 0–30 (ajustes mínimos documentales).

51. **Checklist trazable Must → AC** — Recorrer y evidenciar:

| Must | Criterios | Evidencia esperada |
|---|---|---|
| 1 Plan 0–8 + OK Dokploy | AC-A6 | Unidades ops con OK + rollback |
| 2 Paso 0 swap | AC-A1 | `free -m` + `docker stats` |
| 3 Params `pg-prod` | AC-A2 | 1536/512/384MB/1GB/4MB/60/alerta 75% |
| 4–5 Bases + roles | AC-A3 | 3 DB, 5 roles, CONNECT |
| 6 Listen + túnel | AC-A4 | `127.0.0.1` + `:15437` |
| 7 dbmate `0001` | AC-B1–B5, AC-T5 | migrations + gate + no boot |
| 8 Keyring plantilla | AC-C1–C3, AC-T4 | `.env.example` + tests |
| 9 Harness | AC-D1–D5, AC-T2–T3 | refuse + pool ≤5 |
| 10 Invariantes docs | AC-E1–E3 | notes alineados |
| 11 Backups | AC-A5 | gate go-live; destino DEV |
| 12 Dokploy por paso | AC-A6 | sin big-bang |
| 13 Propose omitido | AC-A6 | verificación+rollback+OK |
| 14 Veda imágenes | AC-E2 | sin delete UI/código Base |

52. **Anti-scope final** — Diff: sin negocio catálogo/checkout/pagos; sin mutate Dockerfile migrate-on-boot; sin secretos commiteados; sin Cloudinary job; sin provisionar en un solo commit ops.
53. **Prep `sdd-verify`** — Lista lista para verify: tests nivel 2/3 corridos donde PG/túnel existan; ops checklist pegada; excepción test-infra respetada.

**Verificación unidad:** lista para `sdd-verify` / `npm run sdd:verify`.  
**Commit sugerido:** ninguno (o ajuste documental mínimo).

---

## Mapa tarea → criterio / flujo

| Tareas | Paso | Ámbito | Criterio(s) | Flujo (explore) |
|---|---|---|---|---|
| 1–4 | 0 | HUMANO/DEV | AC-A1 | Provisioning PG VPS |
| 5–6 | 1 | REPO | AC-A4 | Túnel SSH `:15437` |
| 7 | ADR | REPO | design ADR | Provisioning (decisión) |
| 8–10 | 4/7 | REPO | AC-B4, AC-E1, AC-T6 | Schema canónico |
| 11–15 | 4 | REPO | AC-B1/B3/B5, AC-T5 | Pipeline dbmate |
| 16–19 | 5 | REPO | AC-C*, AC-T4 | Env / secretos |
| 20–23 | 2 | OPS VPS | AC-A2, AC-A6 | Provisioning PG |
| 24–30 | 3 | OPS VPS | AC-A3 | Provisioning roles/DBs |
| 31–35 | 4 | OPS+REPO | AC-B2, AC-T5, topology | Migraciones + topology |
| 36–40 | 6 | REPO | AC-D*, AC-T2–T3 | Harness `playnex_test` |
| 41–43 | 3/6 | REPO | AC-T1, veda | Grants allowlist |
| 44–47 | 7 | REPO | AC-E* | Cloudinary invariante + veda |
| 48–50 | 8 | REPO+DEV | AC-A5 | Backups go-live |
| 51–53 | cierre | — | Must→AC | Verify prep |

## Fuera de scope (no crear tareas)

- Código de negocio (catálogo/checkout/pagos/wallet/auth real/DAL).
- Job Cloudinary delete / UI eliminar imagen (deuda Catálogo).
- Endpoint recuperar-pedido HTTP.
- Generar `PLAYNEX_DATA_KEYRING`, passwords de roles, llaves backup/S3.
- Inventar/configurar destino backup (solo DEV).
- Mutar Dockerfile para migrate-on-boot.
- Big-bang Dokploy (create + migrate + env en un solo paso).
- Reescribir skill kit `test-infra` Virtumall.
- Provisionar sin OK DEV / sin evidencia paso 0.

---

## Pronóstico de presupuesto de revisión (400 líneas)

| Unidad | Pronóstico (add+del, excl. lock/specs/snapshots) | ¿>400? |
|---|---|---|
| 1 — Paso 0 evidencia | 0 | No |
| 2 — Docs túnel | ~40–80 | No |
| 3 — ADR 0001 | ~40–70 | No |
| 4 — Comentario schema/notes | ~20–60 | No |
| 5 — dbmate `0001` + paths + test | ~780–900 | **Sí** |
| 6 — `.env.example` + keyring tests | ~120–220 | No |
| 7 — Create `pg-prod` | 0 app | No |
| 8 — Bases/roles/grants | 0 app | No |
| 9 — Migrate host + topology | ~30–80 | No |
| 10 — Harness + refuse | ~180–320 | No |
| 11 — Tests grants/allowlist | ~100–200 | No |
| 12 — Invariantes + veda | ~40–100 | No |
| 13 — Gate backups | ~20–50 | No |
| 14 — Checklist verify | ~0–30 | No |

```
Riesgo de presupuesto 400 líneas: Alto
Unidades que lo superan: [Unidad 5 — Baseline dbmate 0001]
¿Partir en PRs encadenados?: Sí
```

> Unidad 5 no se puede partir sin baseline a medias → **excepción `SDD_SIZE_EXCEPTION=1`** en ese commit/PR, o PR encadenado solo-migración con la misma excepción aceptada por el DEV.

---

## 🔔 Checkpoint — qué debe aprobar el DEV antes de `sdd-apply`

1. **Esta lista `tasks.md`** (orden 0–8, separación REPO vs OPS, tests pegados).
2. **OK obligatorio por cada unidad OPS** (7, 8, 9) en el momento de ejecutar — no un OK global único.
3. **Paso 0** como prerrequisito humano (swap + `free -m` + `docker stats`) antes de create.
4. **Excepción de tamaño Unidad 5** (`SDD_SIZE_EXCEPTION=1` / PR encadenado) para el baseline `0001`.
5. **ADR 0001** materializado como `accepted` (ya “ok” en design; confirmar al apply).
6. **Backups:** destino/llaves = DEV; gate go-live datos (no bloquea approve de esta lista).
7. **Veda Cloudinary / `product_images`** + deuda Catálogo visible.
8. Confirmación: apply **no** provisiona ni genera claves hasta los OK por paso.

**Parar aquí.** No avanzar a `sdd-apply` hasta OK explícito del DEV sobre esta lista.

---

📚 Referencias cargadas: [constitution-codigo.mdc (Testing), constitution-fases.mdc, database/SKILL.md, database/schema/notes.md, database/runtime/topology.md, test-infra/SKILL.md, backend-reference/references/data-safety.md, .cursor/templates/adr.md, specs/base/spec.md, specs/base/design.md, specs/base/explore.md, specs/_done/dokploy-first-deploy/tasks.md (formato)]
