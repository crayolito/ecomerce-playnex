# BANNER SDD (base): destino de tests = Docker local 127.0.0.1:5433 (cluster_name=playnex-local-test). :15437 = legacy (PLAYNEX_ALLOW_LEGACY_TEST_PORT=1). Fuente: docs/pg-test-local.md + scripts/pg-test-harness.mjs. No reintroducir :15437 como canónico en specs/docs/reglas.

# Design — base (infra datos + secretos)

**Fecha:** 2026-12-02  
**Upstream:** `spec.md` (Aprobado por dev: 2026-12-02 sha256:5a5429fc5321) · `explore.md` (riesgo **ALTO**) · `notes.md`  
**Propose:** **omitido y confirmado** — este design **refuerza** el plan escalonado (pasos 0–8) con verificación, rollback y **OK DEV antes de cada acción Dokploy**. Sin big-bang.  
**Alcance de escritura de esta fase:** solo este archivo. **NO** tocar Dokploy, **NO** crear PG, **NO** generar claves, **NO** escribir código de app.

---

## Resumen técnico

Operacionalizar el DDL canónico v1.1 (skill `database/schema`) sobre una instancia PostgreSQL **18** en el VPS Dokploy (`pg-prod`), con 3 bases, 5 roles, listen localhost, túnel `:15437`, pipeline **dbmate** (migrate ≠ boot), plantilla de secretos (`PLAYNEX_DATA_KEYRING` + DSN), harness de tests contra `playnex_test`, y gate constitucional de backups. Sin cablear negocio/ORM; Cloudinary delete = **Won't** → deuda Catálogo + veda Must #14.

**Peso arquitectónico:** infra + contratos de entorno. **No** Clean Architecture / DDD de app (no hay casos de uso HTTP). Patrones: baseline migrate, least-privilege roles, guards de harness, data-safety (dump diario).

---

## Capas / piezas tocadas (repo vs ops VPS)

| Capa | Ámbito | ¿Se toca? | Qué | Dependencias |
|---|---|---|---|---|
| Schema skill | **Repo** | Sí | Comentario roles `app_rw` → `playnex_app_*`; alineación soft/hard vs notes | Fuente → `0001`; no importa Next |
| Migraciones dbmate | **Repo** | Sí | `db/migrations/0001` = `schema.sql`; config/wrapper si hace falta | Deploy step → DBs; **no** boot Next |
| Gate SDD | **Repo** | Sí | `.cursor/sdd.paths.json` + `db/migrations/**` (+ dbmate si hay archivo) | Gate commit → spec |
| Env plantilla | **Repo** | Sí | `.env.example`: keyring sin valor + DSN/roles documentados | Plantilla → ops humano |
| Harness tests | **Repo** | Sí | `scripts/**` (runner + guards + TX) | Solo `playnex_test` vía túnel |
| Docs túnel / checklist | **Repo** | Sí | `docs/**` o junto a harness; smoke `:15437` | Ops local → PG loopback |
| Topology | **Repo** | Sí (tras create) | Fila `pg-prod` con params Must #3 | Espejo de runtime real |
| Notes skill | **Repo** | Solo si drift | Alinear nombres/allowlist/puerto; **no** inventar política | Spec ↔ notes |
| Instancia PG / DBs / roles | **Ops VPS** | Sí (apply, post-OK) | `pg-prod`, 3 bases, 5 roles, listen, grants | Host → contenedor PG |
| Environment Dokploy app | **Ops VPS** | Diferido / no big-bang | DSNs cuando existan; **no** en este design | Secrets fuera del agente |
| Backups destino | **Ops DEV** | Fuera del agente | Destino Dokploy/S3 + llaves = **DEV** | Bloquea go-live datos |
| Dockerfile / boot Next | **Repo** | **No** mutar | Mantener migrate fuera de `CMD` | Contrato deploy vigente |
| Dominio / UI / DAL | **App** | **No** | Won't; veda imágenes = restricción negativa | — |

Dirección: ops y scripts **hacia** el motor; el dominio de negocio **no** nace aquí. El contenedor Next **no** conoce Dokploy MCP ni genera migraciones al arrancar.

---

## Dónde vive cada pieza

| Pieza | Ubicación canónica | Responsabilidad | Qué NO vive ahí |
|---|---|---|---|
| DDL verdad | `.cursor/skills/database/schema/schema.sql` | Esquema v1.1; regenerar tras migraciones futuras | Contraseñas, keyring |
| Políticas / excepciones | `.cursor/skills/database/schema/notes.md` | Soft/hard, runtime bases, test-infra excepción, túnel, migrate | Valores de secretos |
| Topology runtime | `.cursor/skills/database/runtime/topology.md` | Host, `pg-prod` (1536/512/…), alerta 75% | Credenciales |
| Baseline migrate | `db/migrations/0001_*.sql` (= contenido actual `schema.sql`) | Aplicar schema en DB vacía | Lógica app |
| dbmate config / wrapper | raíz o `dbmate*` / script documentado | `up`/`down` / URL migrador | Boot Next |
| Señal gate | `.cursor/sdd.paths.json` | Exigir spec al tocar migraciones | — |
| Plantilla env | `.env.example` (sección A runtime) | `PLAYNEX_DATA_KEYRING` vacío; DSN roles documentados | Valores reales |
| Harness | `scripts/` (p.ej. `pg-test-harness`, runners) | Guards `_test` + rol; schema 1×; TX+rollback; pool ≤ 5 | URLs prod/qa |
| Tests nivel 2/3 | junto a harness / suite del repo (cuando nazca runner) | Refuse, allowlist DELETE, keyring parse, `0001` apply | Suites contra QA/prod |
| Docs túnel / checklist ops | `docs/**/tunnel*.md` / `postgres*.md` o checklist junto a scripts | Comando SSH, `pg_isready`, CONNECT/grants | Claves |
| Provisioning | Dokploy panel/API (apply) | Create PG, roles, DBs | Código app |
| Secretos reales | Dokploy Environment / `.env.local` (humano) | Passwords roles, keyring, backup keys | Repo |

**Capas Clean (si se habla en futuro DAL):** negocio→dominio, orquestación→caso de uso, HTTP→controller, datos→repository. En Base **no** hay controller ni caso de uso HTTP: la “orquestación” es el plan escalonado ops + scripts de harness.

---

## Contratos / interfaces

### 1. DSN y roles (contrato de entorno)

| Base | Roles con `CONNECT` | Uso |
|---|---|---|
| `playnexstore` | `playnex_app_prod`, `playnex_migrator_prod` | Prod app / migrate |
| `playnexstore_qa` | `playnex_app_qa`, `playnex_migrator_qa` | QA app / migrate |
| `playnex_test` | `playnex_test` (dueño) | Suites vía túnel |

Reglas por base:

1. `REVOKE CONNECT FROM PUBLIC`
2. `GRANT CONNECT` solo a la pareja (o dueño) de esa base
3. Migrador = dueño de objetos; `ALTER DEFAULT PRIVILEGES` → privilegios app
4. App **sin** `DELETE`/`TRUNCATE` salvo allowlist: `product_images`, `jobs`, `provider_requests`
5. Contraseñas **distintas** por rol; solo en env Dokploy / local; **agente no genera**

DSN documentados en `.env.example` (comentados), tipología:

- App prod/qa: usuario `playnex_app_*` → base correspondiente  
- Migrador: usuario `playnex_migrator_*` (solo paso migrate)  
- Test: usuario `playnex_test` → `playnex_test` vía `127.0.0.1:15437` (túnel)

**Versión de contrato HTTP:** n/a — no hay endpoint. Contrato de entorno = **nuevo** (greenfield); no bump de API.

### 2. `PLAYNEX_DATA_KEYRING` (blob AES-256-GCM)

| Campo | Contrato |
|---|---|
| Algoritmo | AES-256-GCM |
| Shape blob | `1 byte versión` + `12 bytes nonce` + `ciphertext` + `16 bytes tag` |
| Plantilla | `.env.example` declara la var **sin valor** |
| Alcance | Valor distinto por despliegue; **fuera** de BD |
| Apply | **No** generar ni pegar la clave |

Helper de parse/encode (cuando nazca en scripts o módulo utilitario de test): rechaza blob corto / sin versión / tag inválido con error tipado (no tragar).

### 3. Harness guards (contrato runner)

| Guard | Condición | Fallo |
|---|---|---|
| Nombre DB | termina en `_test` | Abort exit ≠ 0; mensaje claro; **sin** dejar conexión a DB incorrecta |
| Rol | = `playnex_test` | Idem |
| Schema | cargar **una vez** por corrida (migraciones reales / `0001`) | — |
| Aislamiento | TX + rollback por test | DB limpia al final |
| Pool | ≤ **5** | Config fija |
| Prohibido | URLs/`DATABASE_URL` de `playnexstore` o `playnexstore_qa` en config de tests | Verify ❌ |

Excepción consciente a `test-infra` (Virtumall/`virtumall-test`): documentada en notes + spec; verify **no** exige compose Virtumall.

### 4. Grants allowlist DELETE

| Rol app | `DELETE` / `TRUNCATE` permitido | Resto |
|---|---|---|
| `playnex_app_prod` / `playnex_app_qa` | Solo `product_images`, `jobs`, `provider_requests` | Error de privilegio |
| `playnex_test` | Dueño de su base (tests de privilegios simulan grants app donde aplique) | — |

Tests consultan catálogo / intentan DELETE real en `playnex_test` (o setup equivalente con rol app de prueba) — no mock que “acepte cualquier URL”.

### 5. Red y túnel

| Pieza | Valor exacto |
|---|---|
| Listen PG | `127.0.0.1:5432` (nunca público) |
| Túnel DEV | `ssh -N -L 15437:127.0.0.1:5432 <user>@187.127.17.128` |
| Cliente local | `127.0.0.1:15437` |
| Smoke | `pg_isready` / `\conninfo` documentado |

### 6. `pg-prod` — params exactos (spec Must #3)

| Parámetro | Valor |
|---|---|
| Límite memoria contenedor | **1536 MB** |
| Reserva memoria | **512 MB** |
| `shared_buffers` | **384 MB** |
| `effective_cache_size` | **1 GB** |
| `work_mem` | **4 MB** |
| `max_connections` | **60** |
| Alerta | **75%** RAM del contenedor |

Valores **iniciales**; post-create validar con `docker stats`; ajustar solo con OK DEV. Escribirlos en `topology.md` + checklist.

### 7. Migraciones ≠ boot

- `dbmate up` (o equivalente) = paso de deploy **aparte**
- Dockerfile / `CMD ["node","server.js"]` / instrumentation: **sin** migrate
- Fallo de migrate = deploy visible rojo; servicio previo sigue sirviendo
- Regenerar `schema.sql` tras migraciones posteriores a `0001`

---

## Límites de transacción / atomicidad

| Operación | Límite | Notas |
|---|---|---|
| `dbmate up` / `0001` | **Fuera del boot** de Next; una corrida migrate por entorno (prod/qa/test) | No Unit of Work de app; fallo → no marcar éxito |
| Suite harness | Cada test: **UNA** TX + rollback | Schema una vez fuera de la TX de cada test |
| Grants / roles DDL | Ops one-shot; no mezclar con migrate de negocio en el mismo “botón” big-bang | Paso 3 antes de paso 4 |
| Hard-delete `product_images` + Cloudinary | **Cuando exista job (Catálogo):** DELETE fila en TX BD; borrado Cloudinary **fuera** de esa TX | **Base: veda — no borrar** |
| Job Cloudinary | **Won't Base** | Deuda Catálogo; presupuestos futuros ≤20 q / ≤30 s / 500 ítems; solapamiento → una sola ejecuta |
| Dump backup | Job ops diario (DEV); retención 7–14d | No lo implementa el agente; sin destino = no go-live datos |

No hay caso de uso multi-repository de negocio en este ciclo → no hay Unit of Work de dominio.

---

## Flujo feliz + errores de negocio / ops

### Flujo feliz (resumen)

1. DEV completa paso 0 (swap + evidencia) → OK.  
2. Docs túnel + contrato listen.  
3. Create `pg-prod` con params exactos + bind localhost + alerta 75%.  
4. 3 bases + 5 roles + REVOKE/GRANT + allowlist.  
5. Repo: dbmate + `0001` + comentario roles + `sdd.paths`; migrate en host con OK.  
6. `.env.example` keyring/DSN (sin valores).  
7. Harness apunta a `playnex_test` vía túnel; guards verdes; pool ≤ 5.  
8. Docs invariantes + veda imágenes.  
9. DEV configura destino backup (fuera del agente) antes de datos reales.

### Errores esperados (códigos / semántica)

| Situación | Código / señal | Comportamiento |
|---|---|---|
| Runner DB name no `*_test` | `TEST_DB_REFUSED` (o equivalente tipado en runner) | Exit ≠ 0; no deja conexión abierta a DB incorrecta |
| Runner rol ≠ `playnex_test` | `TEST_ROLE_REFUSED` | Idem |
| Config tests con URL prod/qa | `TEST_DSN_FORBIDDEN` / verify gate | ❌ bloqueante en verify |
| Blob keyring truncado / sin versión / tag inválido | `KEYRING_BLOB_INVALID` | Error tipado; no tragar |
| Blob keyring OK | — | Round-trip encode/decode |
| App DELETE fuera de allowlist | error privilegio PG (`insufficient_privilege`) | Test espera fallo |
| App DELETE en allowlist | OK | Solo las 3 tablas |
| `TRUNCATE` fuera de allowlist | error privilegio | Test espera fallo |
| `0001` SQL roto | fallo dbmate visible | **No** reportar éxito; exit ≠ 0 |
| `0001` limpio en PG 18 / `playnex_test` | OK | Happy path nivel 2 |
| Paso Dokploy sin OK DEV | `OPS_BLOCKED_NO_DEV_OK` (runbook) | Apply **para** |
| Paso 0 sin evidencia swap/`free -m`/`docker stats` | `OPS_BLOCKED_NO_SWAP_EVIDENCE` | No create `pg-prod` |
| Destino backup ausente | `GO_LIVE_DATA_BLOCKED` | Bloquea go-live datos reales; **no** bloquea approve design/spec |
| Intento borrar `product_images` en Base | veda Must #14 | Código/admin **no** ofrecen el camino |

No hay Problem Details HTTP en este ciclo (sin endpoints).

---

## Plan escalonado (pasos 0–8) — verificación, rollback, OK DEV

> Propose omitido **confirmado**. Cada paso Dokploy: evidencia del previo + rollback documentado + **OK explícito del DEV antes de ejecutar**. Prohibido “crear todo + migrate + env” en un solo commit ops.

| Paso | Acción | Prerrequisito | Verificación | Rollback | OK DEV |
|---|---|---|---|---|---|
| **0** | DEV aplica **+2 GB swap**; guarda `free -m` + `docker stats` | — | Evidencia en runbook/checklist (salida pegada o path acordado) | N/A (ops host; no lo hace el agente) | Confirmación de que el paso 0 **ya está** |
| **1** | Documentar túnel + listen `127.0.0.1:5432` | Paso 0 + OK | Markdown con comando exacto `:15437` → `187.127.17.128` | Revert PR docs | Antes de merge docs si se pide; sin Dokploy |
| **2** | Create PG 18 `pg-prod`: **1536 MB** / reserva **512 MB** / `shared_buffers` **384MB** / `effective_cache_size` **1GB** / `work_mem` **4MB** / `max_connections` **60** / bind localhost / alerta **75%** | Paso 0 (swap + `free -m` + `docker stats`) + **OK DEV** | Contenedor up; listen solo loopback; params en topology/checklist | Destruir instancia **vacía** (sin datos de negocio) | **Obligatorio antes de create** |
| **3** | 3 bases + 5 roles + `REVOKE CONNECT FROM PUBLIC` + grants + allowlist DELETE | Paso 2 + **OK DEV** | Checklist CONNECT; roles listados; grants | Drop roles/DBs creados (aún sin datos) | **Obligatorio** |
| **4** | dbmate + `db/migrations/0001` = `schema.sql`; migrate **aparte del boot**; comentario roles; `sdd.paths.json` | Paso 3 + **OK DEV** (para migrate en host) | `0001` limpio en `playnex_test`; grep boot sin migrate; paths actualizados | Revert archivos; `dbmate down` / drop schema en DBs vacías | **Obligatorio** para migrate host |
| **5** | `.env.example`: `PLAYNEX_DATA_KEYRING` **sin valor**; DSN/roles | Puede ir en paralelo repo con 4 | Paridad plantilla ↔ contrato | Revert plantilla | No Dokploy; no generar clave |
| **6** | Harness → `playnex_test` vía túnel; guards; schema 1×; TX; pool ≤ 5; excepción test-infra | Pasos 3–4 + **OK DEV** | AC-D / AC-T refuse + happy | Revert scripts; no tocar prod/qa | **Obligatorio** si toca env/DSN test en panel |
| **7** | Documentar invariantes soft/hard, `product_images`+Cloudinary fuera de TX (futuro), recuperar pedido; **veda** hasta Catálogo | — | notes ↔ schema ↔ grants alineados | Revert docs | — |
| **8** | Backups: requisito dump diario + retención **7–14d**; destino = **DEV**; llaves **no** al agente | Destino configurado por DEV | Checklist go-live: destino presente | Sin destino = **no** go-live datos | DEV configura fuera del agente |

**Paso 0 detalle:** evidencia mínima = swap +2 GB aplicado + salidas de `free -m` y `docker stats` del VPS. Apply **no** crea `pg-prod` sin esa confirmación.

---

## Backups

| Ítem | Diseño |
|---|---|
| Requisito | Dump diario automático + retención **7–14 días** (constitución / data-safety) |
| Destino | Lo define y configura el **DEV** (Dokploy y/o S3-compatible) — **no inventar** en design/apply |
| Llaves | **No pasan por el agente** |
| Gate | Sin destino → **bloquea go-live con datos reales**; **no** bloquea approve de design/spec |
| Relación con rollback de pasos | Rollback de esquema ≠ revive datos borrados; el dump es la red de seguridad |

---

## Testing — qué nace dónde (nivel 2/3)

| Pieza | Nivel | Dónde nace | Qué prueba |
|---|---|---|---|
| Checklist provisioning / túnel | 1–2 ops | docs/checklist | Smoke `pg_isready` / `\conninfo`; CONNECT revoke |
| Roles CONNECT + grants app | **2** | harness / suite grants en `playnex_test` | Happy CONNECT; sin CONNECT falla; asserts catálogo |
| Runner refuse wrong DB/rol | **3** | tests del runner (`scripts/`) | Happy + refuse + recovery (cierra/no deja conn a DB mala) |
| Formato keyring blob | **3** | helper + tests unitarios | Round-trip; blob corto/tag inválido → error tipado |
| Allowlist DELETE | **3** | suite grants real en PG | DELETE allowlist OK; otra tabla fail; TRUNCATE fail |
| dbmate `0001` | **2** | CI/script verify-migrations o runner | Apply limpio; SQL roto → fallo visible |
| Job Cloudinary | n/a Base | — | Deuda Catálogo (≥2 + presupuesto) |

### Segundo eje (nivel 3) — declarado

| Flujo | Concurrencia | Cruza contrato | Tiempo | Dinero/estado |
|---|---|---|---|---|
| Runner refuse | Ausente | **Sí** — misma regla env/DSN documentada | Ausente | Ausente |
| Keyring AES-GCM | Ausente | **Sí** — shape blob = contrato env | Ausente (rotación futura) | Ausente este ciclo |
| Grants DELETE | Ausente | **Sí** — privilegios app↔BD | Ausente | Ausente (wallet forbid solo DDL) |

Mutation testing: no bloqueante si Stryker ausente; verify puede ofrecer setup una vez.

Excepción test-infra: verify **no** exige `virtumall-test`; **sí** exige guards PlayNex.

**AC de test (verify):** AC-T1…T6 de la spec — este design no los altera.

---

## Deuda Cloudinary → Catálogo + veda Must #14

| Ítem | Estado en Base | Qué queda para Catálogo |
|---|---|---|
| Job delete Cloudinary | **Won't** | Implementar job fuera de TX; lock solapamiento; presupuestos topology |
| Hard-delete runtime `product_images` | **Veda** | Código + admin pueden borrar solo con job cableado |
| Admin UI “eliminar imagen” | **No ofrecer** | Feature Catálogo |
| Allowlist DELETE en PG | **Sí** (grants) | Runtime respeta allowlist; Base no ejercita el delete |
| Archive | Deuda **visible** | No silenciosa |

Invariante documentada (sin implementar): hard-delete fila BD + Cloudinary **fuera** de TX cuando el job exista.

---

## UI / lenguaje visual

**No aplica (modo N/A).** Base no crea ni modifica pantallas de tienda. La veda Must #14 es restricción **negativa** (no introducir UI de borrar imagen). Cualquier UI de Catálogo se diseña en su propio ciclo con conformidad al sistema visual existente.

---

## ADR

> Explore: reversibilidad **parcial** (estado en VPS/PG); se agrega **componente de runtime** (`pg-prod`). Consumidor externo HTTP: no. → ADR obligatorio.  
> Límite de fase design: **única escritura** = este archivo. El texto siguiente es el ADR `proposed`; al aceptar el checkpoint, `tasks`/`apply` lo materializan en `decisions/0001-playnex-pg-single-instance-dokploy.md` sin cambiar el contenido normativo.

```markdown
---
status: proposed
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

## Confirmación
Checklist ops + topology actualizado post-create; tests refuse DB/rol; `0001` apply;
grep boot sin migrate; go-live datos bloqueado sin destino backup; reseña manual si `docker stats`
muestra presión de RAM.
```

**Checkpoint:** el DEV debe **aceptar** este ADR (pasar `status: accepted` al materializar el archivo) o pedir cambio de opción antes de tasks/apply.

---

## Seguridad situacional (este ciclo)

| Señal | Control en Base |
|---|---|
| Secretos | Solo Dokploy / `.env.local`; plantilla sin valores; agente no genera |
| Superficie red | PG solo `127.0.0.1`; túnel SSH |
| API pública recuperar-pedido | Won't implementación; invariante futura (+ rate limit cuando nazca) |
| Logging debug | No pedido → no agregar |
| Migraciones | Paso aparte; fallo visible |

---

## Alineación notes / topology / sdd.paths (Must apply)

1. Verificar `notes.md` ↔ spec ↔ grants (sin reescribir de más; solo drift).  
2. Tras create: actualizar `topology.md` con fila `pg-prod` (params Must #3, listen, alerta 75%).  
3. Agregar `db/migrations/**` (y dbmate si hay config en repo) a `.cursor/sdd.paths.json`.  
4. No mutar Dockerfile para migrate-on-boot.

---

## Checkpoint — qué debe aprobar el DEV

Antes de `sdd-tasks` / apply:

1. **Este `design.md`** como plan técnico (capas, contratos, límites TX, testing).  
2. **ADR 0001** (opción A: una instancia PG) → accepted o rechazo con alternativa.  
3. **Plan escalonado 0–8** con OK DEV obligatorio en cada acción Dokploy (sin big-bang).  
4. **Params `pg-prod`** exactos (1536/512/384MB/1GB/4MB/60/alerta 75%) como iniciales.  
5. **Paso 0** como prerrequisito humano (swap + `free -m` + `docker stats`) antes de create.  
6. **Backups:** destino/llaves = DEV; bloqueo go-live datos sin destino (aceptado).  
7. **Deuda Cloudinary + veda Must #14** visible hacia Catálogo.  
8. Confirmación: design **no** provisiona ni genera claves (solo plan).

🔔 **Parar aquí.** No avanzar a tasks hasta OK explícito del DEV.

---

Lectura: `.cursor/rules/constitution-codigo.mdc` **2c261a0a**  
Lectura: `.cursor/rules/constitution-fases.mdc` **e3160314**

📚 Referencias cargadas: [constitution-fases.mdc, constitution-codigo.mdc, database/SKILL.md, database/schema/notes.md, database/runtime/topology.md, test-infra/SKILL.md, nextjs-reference/references/deploy-runtime.md, backend-reference/references/data-safety.md, backend-reference/references/jobs-scheduling.md, specs/base/spec.md, specs/base/explore.md, .cursor/templates/adr.md]
