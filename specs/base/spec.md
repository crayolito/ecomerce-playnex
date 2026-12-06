# BANNER SDD (base): destino de tests = Docker local 127.0.0.1:5433 (cluster_name=playnex-local-test). :15437 = legacy (PLAYNEX_ALLOW_LEGACY_TEST_PORT=1). Fuente: docs/pg-test-local.md + scripts/pg-test-harness.mjs. No reintroducir :15437 como canónico en specs/docs/reglas.

# Spec — base (infra datos + secretos)

> Contrato de la feature. Riesgo **ALTO** (explore). `sdd-propose` **omitido y confirmado por el DEV** (2026-12-01): mitigación = plan escalonado + verificación + rollback por paso + **OK explícito del DEV antes de cada acción en Dokploy**. Sellar con `sdd-gate.mjs approve`.

---

## ⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)

- Schema canónico skill: tocado (comentario roles + fuente `0001`), sin test → **se cubre** con verificación: `0001` aplica limpio en PG 18 / `playnex_test` (AC de migraciones).
- Pipeline migraciones dbmate: nace sin tests → **se cubre** con gate happy path + fallo visible en paso de deploy (no boot).
- Provisioning PG VPS (roles/DBs/listen): sin test automatizado de host → **se cubre** con checklist ops verificable + tests de grants/allowlist DELETE donde el harness pueda consultar catálogo; lo que solo vive en el host queda como evidencia de checklist (no deuda silenciosa).
- Env / secretos (`PLAYNEX_DATA_KEYRING`, DSN): sin test → **se cubre** con paridad plantilla `.env.example` ↔ contrato documentado + test formato keyring (nivel 3).
- Túnel SSH `:15437`: n/a automatizado → smoke manual documentado (AC).
- Harness `playnex_test`: sin tests → **se cubre** con happy path + rechazo DB/rol incorrectos (nivel 3 refuse).
- Job Cloudinary delete: **Won't de Base** → **deuda explícita para fase Catálogo**. Hasta entonces: el código **no** borra `product_images` y el admin **no** ofrece eliminar imagen.
- Backups dump diario: requisito constitucional (7–14d). Destino lo define el DEV (Dokploy / bucket S3-compatible); **llaves no pasan por el agente**. Bloquea **go-live con datos reales**, **no** la aprobación de esta spec.
- Skill `test-infra` (Virtumall): excepción documentada; no se reescribe el skill del kit en este ciclo → deuda de kit vs proyecto **aceptada y visible** (Must: excepción en notes/spec/harness).

⚠️ FLUJOS SIN COBERTURA de negocio runtime (Auth/Checkout/wallet cableados): **ninguno en este ciclo** — quedan fuera de scope con evidencia.

---

## Paths en scope

- `.cursor/skills/database/schema/**`
- `.cursor/skills/database/runtime/topology.md`
- `.cursor/sdd.paths.json`
- `db/migrations/**`
- `scripts/dbmate.mjs`
- `scripts/keyring-blob.mjs`
- `scripts/keyring-blob.test.mjs`
- `scripts/pg-test-harness.mjs`
- `scripts/pg-test-harness.test.mjs`
- `scripts/verify-migrations.mjs`
- `scripts/pg-grants.test.mjs`
- `docs/postgres-tunnel.md`
- `docs/dbmate-migrate.md`
- `docs/backups-go-live.md`
- `docs/runbook-u7-pg-prod.md`
- `docs/runbook-u8-roles-grants.md`
- `docs/runbook-u9-migrate-topology.md`
- `docs/runbook-u11-grants-tests.md`

## Notas de paths

> Gate: cada glob necesita ≥2 segmentos literales (sin comodines). Por eso no se usan `scripts/**`, `dbmate*` ni `docs/**/runbook*`.
> `./.env.example` = plantilla en raíz (dos segmentos literales para el gate).
> **NO** en scope: features de catálogo/checkout/pagos, `Dockerfile*`, mutaciones Dokploy vía MCP en esta fase de escritura de artefacto (apply post-aprobación: Environment solo tras pasos del plan; **no** crear PG/claves en design).

---

## Problema

PlayNexStore tiene DDL canónico v1.1 en `.cursor/skills/database/schema/schema.sql` (PG 18, ~769 líneas) y deploy Dokploy standalone **sin** PostgreSQL, sin migraciones versionadas, sin roles, sin keyring, sin harness de tests ni backups. El comentario final del schema aún habla de `app_rw` (líneas ~765–768) desalineado con los roles aprobados. El gate `sdd.paths.json` señala `prisma/migrations/**` y **no** `db/migrations/**`.

Sin este ciclo no hay piso seguro para auth/checkout/wallet futuros: cualquier `DATABASE_URL` prematuro o test sin guards puede apuntar a QA/prod o a schema vacío.

Fuente de decisiones ya cristalizadas: `explore.md` + `.cursor/skills/database/schema/notes.md` (excepciones de borrado, runtime de bases, excepción test-infra, túnel, migraciones). **No reescribir `notes.md` en apply** salvo alinear drift; Must de apply: verificar que notes ↔ spec ↔ artefactos quedan alineados.

---

## Scope (MoSCoW)

### Must

1. **Plan escalonado con rollback por paso** (propose omitido **confirmado**). Cada paso Dokploy exige: evidencia de verificación del paso previo + rollback documentado + **OK explícito del DEV** antes de ejecutar. Orden obligatorio:

| Paso | Acción | Prerrequisito | Rollback |
|---|---|---|---|
| 0 | DEV aplica **+2 GB swap**; corre y guarda evidencia de `free -m` y `docker stats` en el VPS | — | N/A (ops host; no lo hace el agente) |
| 1 | Documentar túnel + contrato listen `127.0.0.1:5432` | Paso 0 hecho + OK DEV | Solo docs → revert PR |
| 2 | Crear instancia PG 18 `pg-prod` con límites de memoria de Must #3 + bind localhost; alerta al **75%** de RAM del contenedor | Paso 0 (swap + `free -m` + `docker stats`) + OK DEV | Destruir instancia vacía (sin datos de negocio) |
| 3 | Crear 3 bases + 5 roles + `REVOKE CONNECT FROM PUBLIC` + grants | Paso 2 + OK DEV | Drop roles/DBs creados (aún sin datos) |
| 4 | Introducir dbmate + `db/migrations/0001` = `schema.sql`; migrate **aparte del boot**; regenerar schema tras migraciones futuras; actualizar comentario roles; agregar `db/migrations/**` (y dbmate si aplica) a `.cursor/sdd.paths.json` | Paso 3 + OK DEV (para migrate en host) | Revert archivos; `dbmate down` / drop schema en DBs vacías |
| 5 | Plantilla `.env.example`: `PLAYNEX_DATA_KEYRING` **sin valor**; DSN/roles documentados; **no generar** la clave | — (puede ir en paralelo con 4 en repo) | Revert plantilla |
| 6 | Harness tests → `playnex_test` vía túnel; guards `_test` + rol `playnex_test`; schema una vez; TX+rollback; pool ≤ 5; excepción consciente a test-infra | Pasos 3–4 + OK DEV | Revert scripts; no tocar prod/qa |
| 7 | Documentar invariantes (soft/hard-delete; `product_images` hard-delete + Cloudinary fuera de TX **cuando exista job**; recuperar pedido) y la **veda temporal** de borrar imágenes hasta Catálogo | — | Revert docs |
| 8 | Backups: requisito dump diario + retención 7–14d; destino lo configura el DEV (Dokploy / S3-compatible); **llaves no pasan por el agente**; **no** go-live de datos reales sin destino | Destino configurado por DEV (fuera del agente) | Sin destino = no go-live de datos |

2. **Prerrequisito DEV (paso 0):** +2 GB swap en VPS **ANTES** de crear `pg-prod`, más evidencia de `free -m` y `docker stats`. Apply no crea PG sin esa confirmación.

3. **Una instancia** PostgreSQL **18** `pg-prod` con estos valores **iniciales** (validar después con `docker stats`; ajustar solo con OK del DEV):

| Parámetro | Valor |
|---|---|
| Límite de memoria del contenedor | **1536 MB** |
| Reserva de memoria | **512 MB** |
| `shared_buffers` | **384 MB** |
| `effective_cache_size` | **1 GB** |
| `work_mem` | **4 MB** |
| `max_connections` | **60** |
| Alerta | **75%** de la RAM del contenedor |

4. **3 bases:** `playnexstore`, `playnexstore_qa`, `playnex_test`.

5. **5 roles:** `playnex_app_prod`, `playnex_migrator_prod`, `playnex_app_qa`, `playnex_migrator_qa`, `playnex_test`. Por base: `REVOKE CONNECT FROM PUBLIC`; `GRANT CONNECT` solo a sus roles. Migrador dueño de objetos; `ALTER DEFAULT PRIVILEGES` para app. App **sin** `DELETE`/`TRUNCATE` salvo `product_images`, `jobs`, `provider_requests`. Contraseñas **distintas** por rol, solo en env Dokploy correspondiente (agente **no** genera claves).

6. **Postgres solo `127.0.0.1`.** Túnel documentado:
   ```bash
   ssh -N -L 15437:127.0.0.1:5432 <user>@187.127.17.128
   ```
   Clientes locales → `127.0.0.1:15437`.

7. **dbmate** + `db/migrations`; `0001` = contenido actual de `schema.sql`; deploy migrate **aparte** (Dockerfile/boot **no** corre migrate); regenerar `schema.sql` tras migraciones; actualizar comentario `app_rw` → roles reales; agregar `db/migrations/**` (y dbmate si aplica) a `.cursor/sdd.paths.json`.

8. **`PLAYNEX_DATA_KEYRING`:** AES-256-GCM; blob = 1 byte versión + 12 nonce + ciphertext + 16 tag. Plantilla en `.env.example` **SIN valor**. No generar la clave. Valor distinto por despliegue, fuera de BD.

9. **Harness tests:** `playnex_test` en la misma instancia Dokploy vía túnel; guards (nombre DB termina en `_test` **y** rol = `playnex_test`); schema una vez por corrida; aislamiento TX+rollback; pool ≤ 5. Excepción consciente a `test-infra` (Virtumall). Nunca suites contra `playnexstore` / `playnexstore_qa`.

10. **Documentar** (notes ya tiene gran parte — apply verifica alineación): soft/hard-delete; invariante `product_images` (hard-delete BD + Cloudinary fuera de TX **cuando** exista el job); invariante recuperar pedido (sin tabla tokens).

11. **Backups:** dump diario + retención **7–14 días** REQUERIDO. Destino lo define y configura el **DEV** (Dokploy y/o bucket S3-compatible). **Las llaves/credenciales de backup no pasan por el agente.** Sin destino configurado por el DEV → **go-live con datos reales bloqueado**. Esto **no** bloquea la aprobación de esta spec.

12. **Dokploy:** no mutar hasta spec aprobada. En apply: cada acción Dokploy espera OK del DEV; no big-bang Environment; no generar claves; actualizar `topology.md` tras create con los límites de Must #3.

13. **Propose omitido: confirmado.** Condición vigente: verificación + rollback por paso + OK del DEV antes de cada acción Dokploy.

14. **Veda de imágenes hasta Catálogo:** mientras el job Cloudinary no exista, el código de Base (y el admin) **no** borra filas de `product_images` ni ofrece UI de eliminar imagen.

### Should

- Checklist ops imprimible (CONNECT revoke, grants allowlist, listen address, `free -m` / `docker stats` del paso 0, alerta 75% RAM) versionada junto al harness o en docs.
- Actualizar `topology.md` con fila de servicio `pg-prod` (1536/512 MB, shared_buffers, listen, alerta 75%).
- Smoke de túnel documentado (comando + criterio de éxito `pg_isready` / `\conninfo`).
- Tras create: validar uso real con `docker stats` frente a los valores iniciales de Must #3.

### Could

- Scripts de verificación de migraciones tipo `verify-migrations` en CI.

### Won't (este ciclo)

- Código de negocio: catálogo, checkout, pagos, wallet, auth real, DAL/ORM cableado a la app.
- Endpoint **recuperar pedido** (implementación HTTP) — solo invariante documentada (Must #10). Criterio futuro: feature propia con rate limit + respuesta genérica + rotación hash.
- **Job Cloudinary delete** e implementación de hard-delete de `product_images` en runtime/admin → **deuda registrada para fase Catálogo**. Hasta entonces: veda Must #14.
- Reescribir skill kit `test-infra` (Virtumall) — excepción local al proyecto, no fork del kit aquí.
- Generar `PLAYNEX_DATA_KEYRING`, passwords de roles, ni llaves de backup/S3.
- Inventar o configurar el destino de backup (lo hace el DEV fuera del agente).
- Mutar Dockerfile para correr migrate al boot.
- Provisionar PG / editar Environment Dokploy **antes** de aprobación de esta spec; después, solo con OK por paso.

---

## 🛑 Deuda / bloqueos explícitos (cerrados en checkpoint)

```
🛑 Deuda aceptada / bloqueos que NO impiden aprobar la spec:
1. Destino de backups: lo configura el DEV (Dokploy / S3-compatible). Llaves fuera del agente.
   Bloquea: go-live con datos reales. No bloquea: approve de esta spec.
2. Job Cloudinary + hard-delete runtime de product_images: Won't de Base → deuda fase Catálogo.
   Hasta entonces: código no borra product_images; admin no ofrece eliminar imagen.
3. propose omitido: CONFIRMADO con verificación, rollback por paso y OK DEV antes de cada acción Dokploy.
4. Valores de memoria pg-prod: DECLARADOS (1536/512/shared_buffers 384MB / effective_cache_size 1GB /
   work_mem 4MB / max_connections 60 / alerta 75%). Iniciales a validar con docker stats.
```

---

## Disposición de flujos conectados

| Flujo (explore) | Disposición | Evidencia / plan |
|---|---|---|
| Schema canónico skill | **EN SCOPE** | Comentario roles; fuente `0001`; alineación soft/hard vs notes. Test: `0001` aplica limpio. |
| Pipeline migraciones dbmate | **EN SCOPE** | Nace `db/migrations`, migrate ≠ boot, señal en `sdd.paths.json`. Tests nivel 2+. |
| Provisioning PG VPS | **EN SCOPE** | Instancia/DBs/roles/listen post-aprobación. Checklist + tests grants allowlist. |
| Env / secretos app | **EN SCOPE** | `.env.example` + contrato keyring/DSN. Paridad plantilla; no tocar Dokploy pre-approve. |
| Túnel SSH `:15437` | **EN SCOPE** | Documentación + smoke manual. No cambia código app. |
| Harness tests `playnex_test` | **EN SCOPE** | Scripts + guards + TX isolation. Tests nivel 2/3. |
| Deploy Next standalone / Dockerfile | **FUERA DE SCOPE / no afectado** | No se muta imagen ni `CMD`; migrate sigue fuera del boot (evidencia: Dockerfile actual sin migrate; Must lo mantiene). |
| App UI fixtures (`/data`, shop) | **FUERA DE SCOPE / no afectado** | Sin cablear ORM/DAL; codegraph: cero consumidores BD. |
| Auth real / sesión | **FUERA DE SCOPE / no afectado** | Sin código auth; solo DDL `users` como verdad futura intacta. |
| Checkout / pagos / wallet (runtime) | **FUERA DE SCOPE / no afectado** | Sin endpoints ni mutaciones de negocio; DDL invariante no se ALTER en este ciclo salvo comentario roles. |
| Jobs retención / Cloudinary delete | **EN SCOPE** (contrato/invariante + veda) / **Won't** implementación job | Documentar fuera de TX + allowlist; job = deuda Catálogo; Base no borra imágenes. |
| Backups dump diario | **EN SCOPE** (requisito + gate go-live) | Retención 7–14d; destino/llaves = DEV; no bloquea approve de spec. |
| ElayBet / otros servicios VPS | **FUERA DE SCOPE / no afectado** | Instancia/roles PlayNex aislados; no se tocan servicios ajenos. |
| Skill `test-infra` (Virtumall) | **EN SCOPE** (excepción documentada) | No reescritura del skill; harness PlayNex + notes. |

---

## Criterios de aceptación

### A. Plan e infra (ops)

- **AC-A1.** Paso 0: evidencia de **swap +2 GB** + salidas de `free -m` y `docker stats` del VPS; apply **no** crea `pg-prod` sin esa confirmación del DEV.
- **AC-A2.** Create de `pg-prod` usa exactamente Must #3 (límite **1536 MB**, reserva **512 MB**, `shared_buffers` **384 MB**, `effective_cache_size` **1 GB**, `work_mem` **4 MB**, `max_connections` **60**) escritos en topology/checklist; alerta documentada al **75%** de RAM; valores tratados como iniciales a validar con `docker stats`.
- **AC-A3.** Tras create: PG escucha solo `127.0.0.1`; tres bases y cinco roles existen con `CONNECT` restringido como Must #4–5.
- **AC-A4.** Túnel documentado exactamente con `-L 15437:127.0.0.1:5432` hacia `187.127.17.128`.
- **AC-A5.** Go-live de **datos reales** bloqueado en verify/archive si el DEV no configuró destino de backup (Dokploy / S3-compatible). La ausencia de destino **no** impide `sdd-gate approve` de esta spec. El agente **no** recibe ni escribe llaves de backup.
- **AC-A6.** Pasos del plan escalonado se ejecutan en orden; cada paso Dokploy tiene rollback documentado + **OK del DEV** antes de ejecutar; no hay “crear todo + migrate + env” en un solo commit ops.

### B. Migraciones / schema / gate

- **AC-B1.** Existe `db/migrations/` con baseline `0001` equivalente al `schema.sql` canónico (PG 18).
- **AC-B2.** `dbmate up` (o equivalente documentado) aplica limpio sobre DB vacía / `playnex_test`.
- **AC-B3.** Arranque Next / Dockerfile **no** ejecuta migrate (grep/recibo: sin migrate en boot).
- **AC-B4.** Comentario de roles en `schema.sql` usa nombres `playnex_app_*` / allowlist DELETE real (ya no `app_rw`).
- **AC-B5.** `.cursor/sdd.paths.json` incluye `db/migrations/**` (y entrada dbmate si hay archivo de config en repo).

### C. Secretos / env

- **AC-C1.** `.env.example` declara `PLAYNEX_DATA_KEYRING` **sin** valor real; documenta semántica AES-256-GCM + byte de versión del blob.
- **AC-C2.** Ningún secreto de rol/keyring commiteado; plantilla distingue app vs migrador vs test donde aplique.
- **AC-C3.** Apply **no** genera ni pega la clave keyring ni passwords.

### D. Harness / excepción test-infra

- **AC-D1.** Runner falla en seco si DB name no termina en `_test` **o** rol ≠ `playnex_test` (test nivel 3).
- **AC-D2.** Happy path: schema cargado una vez; test corre en TX y rollback deja DB limpia.
- **AC-D3.** Pool del harness ≤ 5.
- **AC-D4.** Config de tests no contiene URL de `playnexstore` ni `playnexstore_qa`.
- **AC-D5.** Excepción a `test-infra` (Virtumall) está escrita en notes + esta spec; verify no exige compose `virtumall-test` para PlayNex.

### E. Invariantes documentadas (sin endpoint)

- **AC-E1.** Soft/hard-delete y allowlist DELETE alineados entre notes ↔ comentario schema ↔ grants.
- **AC-E2.** Invariante `product_images`: hard-delete BD + Cloudinary **fuera de TX** documentada como contrato futuro; job = **Won't Base / deuda Catálogo**. En Base: **ningún** código borra `product_images` y el admin **no** ofrece eliminar imagen (Must #14); deuda visible en archive.
- **AC-E3.** Invariante recuperar pedido documentada (rotar `access_token_hash` de últimos 10 pedidos del correo; respuesta genérica; rate limit) — **sin** implementar el endpoint en Base.

### F. Testing — escala y segundo eje

#### Clasificación

| Flujo / pieza | Nivel | Tests exigidos |
|---|---|---|
| Checklist provisioning / docs túnel | 1–2 (ops) | Verificación checklist + smoke documentado |
| Roles CONNECT + grants app (allowlist DELETE) | **2** (+ asserts catalog) | Happy + error (rol sin CONNECT / DELETE fuera de allowlist falla) |
| Runner refuse wrong DB/rol | **3** | Happy + refuse + recovery (no deja conexión abierta a DB incorrecta) |
| Formato `PLAYNEX_DATA_KEYRING` (parse/blob versión) | **3** | Happy + error (blob corto/tag inválido) + segundo eje abajo |
| Allowlist DELETE (`product_images`, `jobs`, `provider_requests`) | **3** | App role: DELETE allowlist OK; DELETE otra tabla → fail; TRUNCATE fuera de allowlist → fail |
| dbmate `0001` apply | **2** | Happy + fallo visible si SQL roto (no silenciar) |
| Job Cloudinary (si no implementado) | n/a este ciclo | Deuda; cuando nazca: nivel ≥2 + presupuesto recurrente |

#### Segundo eje — caminos nivel 3

| Flujo nivel 3 | Concurrencia | Cruza contrato | Depende del tiempo | Muta invariante dinero/estado |
|---|---|---|---|---|
| Runner refuse wrong DB/rol | **Ausente** (provisioning/guard de sesión de test, no TOCTOU de fila) | **Sí** — contrato env/DSN del harness: test contra la misma regla documentada (nombre DB + rol), no mock que acepte cualquier URL | **Ausente** | **Ausente** (no toca ledger) |
| Formato keyring AES-GCM | **Ausente** | **Sí** — shape del blob (versión+nonce+ct+tag) como contrato de env; test de paridad encode/decode | **Ausente** (rotación de clave = feature futura) | **Ausente** en este ciclo (cifrado de campos de negocio no cableado) |
| Grants DELETE allowlist | **Ausente** (DDL/privilegios estáticos) | **Sí** — privilegios = contrato app↔BD; test consulta/attempt real en `playnex_test` | **Ausente** | **Ausente** aquí (wallet forbid U/D sigue solo en DDL; deuda futura cuando haya runtime) |

> Señal **ausente** declarada explícitamente — no omitida. Concurrencia N/A para provisioning/guards de este ciclo.

#### Criterios de test numerados (verify)

- **AC-T1.** Suite de grants: rol app puede `DELETE` solo en `product_images`, `jobs`, `provider_requests`; intento en otra tabla → error de privilegio.
- **AC-T2.** Runner con `DATABASE_URL` apuntando a nombre que no termina en `_test` → aborta con error claro; exit ≠ 0.
- **AC-T3.** Runner con rol ≠ `playnex_test` → aborta igual.
- **AC-T4.** Helper/keyring: blob bien formado round-trip; blob sin byte de versión / truncado → error tipado (sin tragar).
- **AC-T5.** `0001` aplica en entorno de test documentado; fallo de migración no se reporta como éxito.
- **AC-T6.** (Caracterización) Antes de tocar privilegios/comentario, si ya existiera estado en `playnex_test`, fijar comportamiento actual con test de caracterización — greenfield: baseline = schema vacío + `0001`.

### G. Propiedades del cambio (explore) → criterios

- **Recurrente:** job Cloudinary = deuda Catálogo → cuando entre, presupuestos default de topology: ≤ **20** queries/corrida, ≤ **30 s** con **500** ítems, dos corridas solapadas → una sola ejecuta. Hoy: documentar + veda Must #14.
- **Consumidor externo:** **no** hay partners hoy → no aplica test de paridad HTTP; sí contrato de entorno (DSN/roles/keyring) con AC-C/T.
- **Volumen que crece:** hoy **0 filas**; tests de privilegios/migración no dependen de volumen inventado.

### H. Seguridad situacional (este ciclo)

- Secretos solo en env Dokploy / `.env.local` (no repo).
- PG no expuesto a red pública.
- Rate limit del endpoint recuperar pedido: **Won't** de implementación; queda en invariante futura (señal API pública cuando nazca el endpoint).
- Logging de debug: **no** pedido → no agregar.

---

## Testing — resumen para verify

- Provisioning/roles/guards del runner ≥ **nivel 2**; refuse wrong DB + keyring format + DELETE allowlist = **nivel 3** con segundo eje resuelto arriba.
- Mutation testing: no bloqueante si Stryker no está; verify puede ofrecer setup una vez (constitución-fases).
- Excepción test-infra: verify **no** exige `virtumall-test`; sí exige guards PlayNex.

---

## Alineación con `notes.md` (Must de apply)

Verificar (sin reescribir de más) que `.cursor/skills/database/schema/notes.md` sigue cubriendo: excepciones de borrado, runtime de bases, excepción test-infra, túnel, migraciones dbmate. Si apply introduce drift (nombres, allowlist, puerto), **actualizar notes** en el mismo paso. No inventar política nueva.

---

## Fuera de esta spec

- Implementar recuperar-pedido HTTP, Cloudinary worker (fase Catálogo), cableado DAL, auth/checkout.
- Configurar destino/llaves de backup (solo el DEV).
- Medir vCPU/RAM del host si el DEV no los aporta (quedan `?` en topology; tras create, actualizar con Must #3).

---

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314


📚 Referencias cargadas: [database/SKILL.md, database/schema/notes.md, database/runtime/topology.md, test-infra/SKILL.md, nextjs-reference/references/deploy-runtime.md, backend-reference/references/data-safety.md, backend-reference/references/jobs-scheduling.md, constitution-codigo.mdc, constitution-fases.mdc, specs/base/explore.md]

Aprobado por dev: 2026-12-02 sha256:004c56d606e9
