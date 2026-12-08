# STATUS — Antifraude (enmienda cierre verificado 2026-12-07)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Enmendado (alineación previa) |
| `spec.md` | Enmendado cierre 2026-12-07 — **aprobado** (`Aprobado por dev: 2026-12-07 sha256:5ef46ef42cb4`) + `## Paths en scope` |
| `design.md` | Enmendado cierre 2026-12-07 — aprobado vía gate (misma sesión APPLY-A, “todo vos”) |
| `tasks.md` | Partido **APPLY-A** / **APPLY-B** bajo un gate — APPLY-A cerrado; APPLY-B implementado en disco |
| `nivel-b.md` | **ACTIVO** (Must de la fase) |
| Código / migración `0006` | **APPLY-A cerrado** 2026-12-07; **APPLY-B evidencia verde** 2026-12-08 (`test:antifraud` 90/90 · `mutation:antifraud` 100% / 211) — commits por unidad en curso |
| `sdd-gate approve specs/antifraude` | **sellado** 2026-12-07 sha256:5ef46ef42cb4 |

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
| Registro / login | APPLY-B cablea `assertRegistrationAllowed` / `assertLoginAllowed` vía **puerto estable** |
| Cuenta `0010` | Reescritura del registro en `specs/cuenta` **no** debe romper hooks B: el contrato del puerto sobrevive; **no** editar `specs/cuenta` en esta carpeta |
| Checkout bordes | `assertCheckoutAllowed` documentado; dueño Checkout en su sesión |

---

## Dependencias BLOQUEANTES de apply (no diferidos)

| # | Ítem | Dueño arreglo | Evidencia |
|---|---|---|---|
| 1 | ~~Stock no-liberable por TTL al pasar a `paid`~~ | Checkout (D-STOCK-PAID) | **CERRADO** — grep 1 release path + `expire-paid-sweep.test.ts` ✔ |
| 2 | (Orquestación) tick Pagos invoca expire de pedidos | Pagos/Checkout | `pagos-tick/route.ts:38-41` — deuda aceptada; no bloquea antifraude directo |

---

## Preguntas abiertas

Ninguna de producto. Aprobación DEV + sello gate pendientes.

---

## Diferidos (2)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Consumir `order.release` | entrega | Ciclo Entrega |
| 2 | Cron Dokploy → `fraud-tick` | ops/deploy | Go-live cron |

---

## Apply en curso

1. **APPLY-A cerrado** (2026-12-07): A1 migración+dominio · A2 gate fail-closed · A3 delay+tick+purga A · A4 settings+cola+approve/reject · A5 DTO cliente+eventos · A6 mutation.
2. Evidencia U0: `rg "status\s*=\s*'available'" src/` → solo `stock.ts:31` (pick) + `:67` (release); test sweep paid ✔.
3. Evidencia A6: `mutation:antifraud` 100.00 % (175/175, break 100) · `test:antifraud` 71/71. Equivalentes documentados con pragma en el nodo (sin disable por archivo).
4. **APPLY-B implementado en disco** (sin commit): migración `0006` ya incluye tablas B (`antifraud_blocked_ips`, `antifraud_blocked_domains`, `registration_ip_observations`, `user_device_fingerprints`, `checkout_device_context`) · `domain/edge-checks.ts` + `application/assert-{registration,login,checkout}-allowed.ts` + `edge-deny.ts` · listas admin (IP/dominios) en `admin/commands.ts` + `data/blocked-lists.ts` · `stryker.antifraud.config.json` ya muta `edge-checks.ts`.
5. **Evidencia APPLY-B (2026-12-08):** `npm install @fingerprintjs/fingerprintjs@5.3.0` ✔ · `npm run test:antifraud` → **90/90** · `npm run mutation:antifraud` → **100.00 %** (211 killed, 0 sobrevivientes, break 100). Equivalentes documentados con pragma en `edge-checks.ts` (encoding utf8 bajo allowlist ASCII; `@` final → null por dominio vacío). `sdd:verify` previo a stage falló por worktree≠index (esperado).
6. **Fingerprint (B2 #28):** instalado **5.3.0** + helper `browser/device-fingerprint.ts` (`monitoring: false`). Checkout UI sigue mock; Acceso backend aún no existe → puertos listos, call-sites reales diferidos.

---

## Commit de esta carpeta

- Pathspec: `specs/antifraude/` (spec/design/tasks/STATUS de esta enmienda).
- Autor: identidad git local · sin Co-authored-by · sin `--no-verify`.
- Gate **sellado** sha256:5ef46ef42cb4 · commits APPLY-B por unidad.

---

## Reglas / skills (sesión cierre)

constitution(+codigo/fases), sdd-workflow, explore-first, project, codegraph, engram.  
Skills: database (topology/runtime), error-contract, mutation-testing, jobs-scheduling, security señal, test-infra.  
Agentes: orquestador solo lectura en `src/`/`db/`/`tests/`; escritura solo specs.
