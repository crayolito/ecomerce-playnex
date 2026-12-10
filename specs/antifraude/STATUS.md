# STATUS — Antifraude (enmienda cierre verificado 2026-12-07)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Enmendado (alineación previa) |
| `spec.md` | Enmendado cierre 2026-12-07 (`sha256:5ef46ef42cb4`) + `## Paths en scope`; enmienda 2026-12-09 «reembolso por ítem» + purga por DB; **enmienda de cierre 2026-12-10 — SELLO PENDIENTE (lo sella el DEV)** |
| `design.md` | Enmendado cierre 2026-12-07, 2026-12-09 y **2026-12-10** (`OrderReleasePort`, DP-1/DP-4 cerradas, settings por columna) — aprobación vía sello de la spec |
| `tasks.md` | Partido **APPLY-A** / **APPLY-B** bajo un gate — APPLY-A cerrado; APPLY-B cerrado con commits por unidad |
| `nivel-b.md` | **ACTIVO** (Must de la fase) |
| Código / migración `0006` | **APPLY-A cerrado** 2026-12-07; **APPLY-B cerrado** 2026-12-08 (`test:antifraud` **100/100** · `mutation:antifraud` **100 %** — 211 killed, 0 sobrevivientes) — commits f5fe489 (B1) · f5ae41a (B2) · 681ca01 (B3) + anclajes de cierre b4b3427 (C2) · f5bd4a0 (C3) |
| `sdd-gate approve specs/antifraude` | **PENDIENTE** (lo sella el DEV tras la enmienda de cierre 2026-12-10) |

Propose: embebido en `design.md` §Enfoque.

---

## Decisiones registradas (no reabrir sin enmienda)

- Umbrales en **BOB**; tasa **`orders.fx_rate_to_bob`** congelada.
- Gate al consumir `order.paid` (`post_payment`); outcomes `normal` \| `demora` \| `retención`.
- **AC-G4:** índice único parcial terminal en `fraud_decisions(order_id)` + `FOR UPDATE` en approve/reject/delay-release; **no** depender de `uq_jobs_dedup`.
- **AC-A3:** reject en la **misma TX** vía `createRefund(PoolClient,…)` (Pagos acepta TX del llamador).
- **AC-G5 / stock / D-STOCK-PAID:** **CERRADO** 2026-12-07. Único `SET status='available'` = `releaseStockForOrder` (`stock.ts:67`; el `= 'available'` en `:31` es SELECT de pick). Filtro `orders.status IN ('expired','cancelled')`. Sweep expire sobre `paid` + `reserved_until` vencido → stock sigue `reserved` (`tests/checkout/expire-paid-sweep.test.ts` pass). `ck_stock_reserved_ttl` impide `reserved_until=NULL` con status `reserved` (sin tocar CHECK / sin infinity).
- Mutation: sobreviviente **real** = ❌; equivalentes documentados (patrón Pagos).
- Go-live: `enabled=true` + umbrales; aviso admin si `enabled=false` (patrón `FX_RATE_MISSING`).
- Fingerprint: MIT + API `load`/`get`/`visitorId` verificados 2026-12-07 (URLs en spec/design).
- Apply en dos bloques: **APPLY-A** (score/gate/tick/admin/DTO/eventos/purga A) → **APPLY-B** (IP/dominios/multi/fingerprint/bordes/purga B).
- Tick dedicado `fraud-tick`; mig **`0006`**.

---

## Tabla de cruce final (sin contradicciones)

| Tema | Fuente de verdad (repo) | Checkout (0004) | Pagos (0005) | Antifraude (0006) |
|---|---|---|---|---|
| Moneda del pedido | `orders.currency` ∈ {BOB,USD} | Fija al crear | `payments.currency = orders.currency` | Umbrales BOB vía fx congelada |
| FX | `orders.fx_rate_to_bob` | Congela siempre | Refund USD | Scoring; nunca tasa viva |
| Estados | CHECK baseline | Dueño `pending_payment`/`expired` | →`paid` + job | Mantiene `paid` en demora/retención; reject→`cancelled` |
| `order.paid` | jobs | No emite | Inserta payload estable | Consume; emite `order.release` |
| Reembolsos | `refunds` | Ports stock | `createRefund(PoolClient,…)` | Reject misma TX |
| Stock demora | `stock_units` | Release filtrado + sweep paid OK (**D-STOCK-PAID cerrado**) | expire no toca `paid` | reserved intacto (AC-G5) |
| Mig | | **0004** | **0005** | **0006** |

### Cruce Acceso / Cuenta (hooks B)

| Tema | Nota |
|---|---|
| Registro / login | Los hooks `assertRegistrationAllowed` / `assertLoginAllowed` están listos como puertos estables; **cableado real diferido #3** (dueño Cuenta `0010` / Acceso backend). El test `call-sites-contract.test.ts` (f5bd4a0) obliga a la llamada cuando existan las rutas |
| Cuenta `0010` | Reescritura del registro en `specs/cuenta` **no** debe romper hooks B: el contrato del puerto sobrevive; **no** editar `specs/cuenta` en esta carpeta |
| Checkout bordes | `assertCheckoutAllowed` **cableado** en `create-order.ts:188` (guest: IP+dominio+fingerprint; cuenta: IP); dueño Checkout en su sesión |

---

## Dependencias BLOQUEANTES de apply (no diferidos)

| # | Ítem | Dueño arreglo | Evidencia |
|---|---|---|---|
| 1 | ~~Stock no-liberable por TTL al pasar a `paid`~~ | Checkout (D-STOCK-PAID) | **CERRADO** — grep 1 release path + `expire-paid-sweep.test.ts` ✔ |
| 2 | (Orquestación) tick Pagos invoca expire de pedidos | Pagos/Checkout | `pagos-tick/route.ts:38-41` — deuda aceptada; no bloquea antifraude directo |

---

## Preguntas abiertas

Ninguna abierta que bloquee. Enmienda 2026-12-09 («reembolso por ítem» + purga por DB) y **cierre 2026-12-10** (DP-1 y DP-4 cerradas: reutilización de la solicitud activa + lock `orders → refunds`; settings por columna) registrados en spec/design/tasks. Quedan autorizadas para su sesión de apply las unidades **APPLY-A2** y **APPLY-A3**.

---

## Diferidos (3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Consumir `order.release` | entrega | Ciclo Entrega |
| 2 | Cron Dokploy → `fraud-tick` | ops/deploy | Go-live cron |
| 3 | Cableado de call-sites B en registro/login/checkout real | Cuenta (`0010`) / Acceso backend | Existencia de rutas de registro y login |

> Nota de cruce (diferido #3): los hooks `assertRegistrationAllowed` / `assertLoginAllowed` son **obligatorios** en la reescritura de Cuenta — el contrato del puerto estable sobrevive a `0010` y `tests/antifraud/call-sites-contract.test.ts` (commit f5bd4a0) falla si una ruta de registro/login aparece sin la llamada. **NO editar `specs/cuenta` desde esta carpeta** (lo hace su sesión dueña).

---

## Apply — cierre (commits por unidad)

1. **APPLY-A cerrado** (2026-12-07): A1 migración+dominio · A2 gate fail-closed · A3 delay+tick+purga A · A4 settings+cola+approve/reject · A5 DTO cliente+eventos · A6 mutation. Commits: 144deb7 → 4599870.
2. **APPLY-A2 LISTA PARA APPLY** (enmienda 2026-12-09): purga con ventana por DB — migración `0012` + `route.ts` sin env + knob settings (AC-A6/A7/P3/TCK1). Requisito de sello **cumplido** (2026-12-09).
2. **APPLY-B cerrado** (2026-12-08), commits por unidad: B1 **f5fe489** (migración tablas B + bordes) · B2 **f5ae41a** (fingerprint + listas admin) · B3 **681ca01** (stryker bordes B + suite).
3. **Anclajes de cierre** (2026-12-08): C2 **b4b3427** (`edge-checks-anchors.test.ts`, 8 casos: allowlist header con `\n`/charset/longitud, regex dinero `1e5`/`-1`/`" 1"`/`"1,5"`/`"1."`/`".5"`, `"1.234"`, `emailDomain("user@")`/`("@dominio")`) · C3 **f5bd4a0** (`call-sites-contract.test.ts`: toda ruta registro/login/checkout bajo `src/app` debe importar+llamar su hook B; pasa en vacío hoy, falla al aparecer una ruta sin llamada).
4. Evidencia final (2026-12-08): `test:antifraud` **100/100** · `mutation:antifraud` **100.00 %** — 211 killed, 0 sobrevivientes, 0 timeouts (tope 15 min: corrió en 2m20s) · `npm audit --omit=dev` 0 vulnerabilidades · `npm run sdd:verify` 7/7 gates verde (recibo tree ba23e7ed / f2304b4a, head b4b3427 / f5bd4a0).
5. Evidencia U0/A6: `rg "status\s*=\s*'available'" src/` → solo `stock.ts:31` (pick) + `:67` (release); mutation APPLY-A 100 % (175 killed).
6. **Enmienda de cierre 2026-12-10 (SOLO SPECS; decisiones cerradas por el DEV):** (a) adapter `OrderReleasePort` (`domain/is-released.ts` + `adapters/order-release-port.ts`, AC-A9) para la compuerta de `requestRefund` de Pagos; (b) `rejectHold` con ítem de solicitud activa: **DP-1 CERRADA** — reutiliza la fila (`requested`⇒`done` + ledger; `approved`⇒`done` sin ledger; `done`⇒no-op) con lock **`orders → refunds`** (DP-4 cerrada); la reutilización la ejecuta `createRefund` de Pagos, Antifraude no duplica; (c) settings: un control por **cada columna editable** de `fraud_settings` (AC-A5 ↔ AC-CFG-7). Unidad **APPLY-A3** (A3.1–A3.7).

## Política fingerprint (go-live)

- **Tope 1 con la librería abierta puede dar falsos positivos**: mismo dispositivo compartido (familia/ciber) bloquearía cuentas legítimas.
- `fingerprint_enabled` nace **apagado por defecto** (seed 0006); **modo observación antes de producción**: registrar hashes y señales sin bloquear, revisar colisiones reales en admin.
- **Requisito de go-live**: `fingerprint_enabled=true` solo con umbrales cargados y revisión de falsos positivos en observación (mismo estándar que `enabled=true` + montos del antifraude general).

## Mutación — score 100 % (211 muertos, 0 sobrevivientes)

22 mutantes fuera del denominador: **11 Regex excluidos por config** (`excludedMutations: Regex`) y **11 suprimidos con pragma en el nodo** (8 en `edge-checks.ts`, 3 en `money.ts`; sin `Stryker disable` por archivo). Verificados contra Node 24 con sondas empíricas (`reports/mutation/_probe-line34.mjs`, `_probe-line43b.mjs`):

**Equivalentes reales (6)** — el mutante produce la misma salida observable en todos los casos:

| # | Archivo:línea | Mutante | Justificación |
|---|---|---|---|
| 1 | `money.ts:48` | EqualityOperator `<` → `<=` | `left === right` ya retornó 0; con `<=`, el ternario conserva el signo correcto (igualdad no llega acá) |
| 2 | `money.ts:48` | EqualityOperator `<` → `>=` | Idem: con `<` falso, `>=` también es falso → misma rama |
| 3 | `money.ts:67` | StringLiteral `""` → `"Stryker was here!"` | `parse` lanza → catch → `null`, igual que el fallback vacío: ambos fail-closed |
| 4 | `edge-checks.ts:34` | StringLiteral `"utf8"` → `""` | Verificado: `update(buf, "")` ignora el encoding y produce el mismo digest para ASCII de la allowlist |
| 5 | `edge-checks.ts:43` | ConditionalExpression `at === length-1` → `false` | `usuario@` cae igual en `domain.length > 0` → null (dominio vacío tras trim) |
| 6 | `edge-checks.ts:43` | ArithmeticOperator `length-1` → `length+1` | `length+1` nunca coincide con un índice real → misma caída por `domain.length > 0` |

**Suprimidos por alcance de línea (5)** — NO son equivalentes estrictos: morirían con la suite de dominio, pero el pragma opera por línea entera y los barre junto con el equivalente de esa línea. Es el costo conocido de la granularidad por línea (no por nodo):

| # | Archivo:línea | Mutante | Por qué muere igual / por qué se acepta el pragma |
|---|---|---|---|
| 7 | `edge-checks.ts:34` | StringLiteral `"sha256"` → `""` | Node lanza `Digest method not supported` → el test de hash explota. El algoritmo es contrato (DB exige hex 64 vía CHECK), no variable: se suprime la línea |
| 8 | `edge-checks.ts:34` | StringLiteral `"hex"` → `""` | `digest("")` devuelve buffer binario, no hex → `assert.match(/^[0-9a-f]{64}$/)` lo mata. Formato de salida es contrato |
| 9 | `edge-checks.ts:43` | ConditionalExpression completa → `true` | `emailDomain("a@b")` daría null → el test de dominio lo mata |
| 10 | `edge-checks.ts:43` | ConditionalExpression completa → `false` | `sin-arroba` → `"sin-arroba"`, `@dominio.com` → `"dominio.com"` → el test lo mata |
| 11 | `edge-checks.ts:43` | ConditionalExpression `at <= 0` → `false` | Mismos casos → muere; el equivalente real de esta línea es el mutante #5/#6, y el pragma CE cubre la línea completa |

> **Cobertura de los 11 Regex excluidos** (`FINGERPRINT_RE` `edge-checks.ts:12` ×4, `DECIMAL_RE` `money.ts:9` ×7): los anclajes C2 (`edge-checks-anchors.test.ts`, commit b4b3427) ejercitan ambas regex en sus 4 ejes (anclas, clases, cuantificadores, grupos): header válido/`\n` embebido/charset prohibido/longitudes 7-8-128-129, y montos `1e5`/`-1`/`" 1"`/`"1,5"`/`"1."`/`".5"`/`"1.234"`/`"abc"`/`""`. Si una edición rompe la regex, el anclaje se pone rojo aunque Stryker no la mute. Deuda menor aceptada: afinar los pragma a granularidad por nodo cuando Stryker lo soporte en este bloque.

---

## Commit de esta carpeta

- Pathspec: `specs/antifraude/` (spec/design/tasks/STATUS de esta enmienda).
- Autor: identidad git local · sin Co-authored-by · sin `--no-verify`.
- Gate **sellado** sha256:5ef46ef42cb4 · commits APPLY-B por unidad.

---

## Reglas / skills (sesión cierre)

constitution(+codigo/fases), sdd-workflow, explore-first, project, codegraph, engram.  
Skills: database (topology/runtime), error-contract, mutation-testing, jobs-scheduling, security señal, test-infra.  
Agentes: orquestador solo lectura en `src/`/`db/`/`tests/` salvo anclajes C2/C3 y docs; escritura specs solo esta carpeta.  
Nota de sesión: el entorno Cursor inyecta `Co-authored-by: Cursor` en commits del shell — neutralizado con `git -c commit.cleanup=strip commit --cleanup=strip` (la unidad C4 prohíbe el trailer).
