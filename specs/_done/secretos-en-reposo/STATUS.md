# STATUS — Secretos en reposo (`secretos-en-reposo`) — cierre 2026-12-12

> Rama `spec/e1-secretos-reposo`, worktree `/root/proyectos/playnex-spec-e1`, HEAD `0dd5986`,
> base `978361d`. Ciclo: explore → spec (sellada) → design → tasks → apply → verify (aprobado con
> observaciones) → **este cierre**. Fase de cierre: sin tocar código, migraciones ni tests.
> ADR: `decisions/0002-webhook-events-sin-cuerpo.md` (status `accepted`).

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Escrito — evidencia `archivo:línea`, blast radius, riesgo ALTO |
| `spec.md` | **Sellado 2026-12-12 `sha256:202528f7f9ed`** (hash verificado contra el contenido actual) — §Deuda con 9 ítems |
| `design.md` | Escrito — expand/contract, allowlist, orden de deploy §8 |
| `tasks.md` | Escrito — 9 unidades; apply completo (U1–U9) |
| Código / migraciones | `0017`, `0018`, redacción + digest, ruta auditada, 4.ª purga |
| Verify | **Aprobado con observaciones** (gates verdes, 2 skips declarados) |
| `STATUS.md` | Este archivo (cierre) |
| Mover a `specs/_done/` | **Pendiente del DEV** al commitear: esta fase tiene prohibido `git add`/`git mv` |

## Qué cambió

- **Dominio y digest (U1, `86ae99b`)**: `webhook-redaction.ts` con allowlist cerrada (`id`, `external_order_id`, `order_id`, `status`, `total_amount`, `gift_cards_count`; nunca `gift_cards[*]`, `code`/`pin` ni `error_message`) y `lib/db/webhook-body.ts` con `digestWebhookBody` (sha256 de los bytes UTF-8 exactos verificados por el HMAC, no de un re-serialize).
- **Migración `0017` expand + scrub (U2, `5cfddc6` + tests `b372b01`, `a54dba1`)**: agrega `body_sha256`/`body_bytes`/`body_redacted`, `raw_body` nullable, `redact_webhook_events()` (SECURITY DEFINER, por lotes, idempotente) y `purge_webhook_events()` (90 días, solo filas resueltas); prohíbe `messages.kind='credential'` con guarda que aborta, no borra.
- **Dump canónico tras `0017` (U3, `1ce5e6e`)**: `.cursor/skills/database/schema/schema.sql` regenerado (absorbe también `0015`/`0016`). `db/schema.sql` intacto por deuda previa.
- **Webhook Vemper (U4, `603d491` + tests `9f6560e`)**: `storeEvent` deja de escribir `raw_body`/`payload`; persiste hash, tamaño y resumen redactado. Tests centinela (barrido de todas las columnas `text`/`json`/`jsonb` y de los logs), recovery de keyring (fail-closed) y concurrencia con dos POST reales.
- **Centinela transversal (U5, `e09446f`, `5f34daa`)**: helper único `tests/support/sentinel-sweep.ts`; `provider_orders` sin egreso (allowlist intacta, `request_payload` sigue `NULL`) y `audit_log` sin el centinela ni las llaves cifradas.
- **Webhook Binance (U6, `cf4b291`)**: mismo contrato de columnas con allowlist propia (`biz_type`, `biz_id`, `data_present`); `payments.raw_confirmation` recibe el webhook **redactado**, no el evento parseado.
- **Ruta del webhook (U7, `a9e6ffd`)**: 401 por firma/secreto inválido y 429 por rate limit emiten evento de seguridad `{event, action:"webhook.vemper", userId:null, ip, at}` sin body; unión `SecurityEvent` extendida con `webhook_signature_invalid`.
- **Retención en el tick (U8, `2288900`)**: `PURGE_FUNCTIONS` pasa a 4 y el tick devuelve `webhookEvents` (contrato aditivo); la fila pendiente nunca se borra. Cambio de assert de `purge-tick` declarado en `spec.md`, no relajado.
- **Migración `0018` contract + dump (U9, `5790b93`, `c18ddf3`)**: re-scrub de la ventana, `body_sha256 NOT NULL` con guarda que aborta si quedó alguna fila sin hash (no inventa hash ni borra filas), drop de `raw_body`/`payload` y de `redact_webhook_events()`.
- **Cierre de spec (`0dd5986`)**: spec/design corregidos donde decían que `0017` hacía el `SET NOT NULL` (lo hace `0018`) y declaradas las deudas verificadas por verify; re-sellado a pedido del DEV.

## Cómo se prueba (comandos exactos del repo)

```bash
npx tsc --noEmit
npm run lint
npm run sdd:arch
npm run test:unit                                  # 50
node scripts/run-vemper-tests.mjs                  # 207 (no existe npm run test:vemper)
npm run test:pg                                    # 24 (harness + grants)
node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"    # 123/125, 2 skips declarados
node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"  # 102
node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega" # 72
npm run test:migrations
npm run test:pg-grants                             # 1 pass, 2 gated (preexistente)
```

- BD: Docker local `playnex_<slug>_test` en `:5433`; concurrencia y grants sin mocks. QA/PROD prohibido.
- Los 2 skips de `test:ops` son **AC-SCR-1/2** (`0017` en estado intermedio y `down`/`up`): el harness aplica todas las migraciones juntas. Se verificaron como **paso del apply** con ciclo `up`/`down` real sobre la BD de test, con la razón escrita en el test.
- Mutation (Stryker) sobre los módulos nuevos: **no ejecutado**, ver deuda 8.

## Orden de deploy (obligatorio) y dump

| Paso | Acción |
|---|---|
| 0 | **Dump de `webhook_events` con timestamp** + `SELECT count(*)` de filas afectadas. Sin dump no se corre. En prod, el dump diario vigente no es verificable desde el repo |
| 1 | `node scripts/dbmate.mjs up` ⇒ aplica `0017` (expand + scrub + purga + CHECK de `messages`) |
| 2 | **Deploy del código nuevo** (Vemper U4 / Binance U6 dejan de escribir `raw_body`/`payload`) |
| 3 | Verificar que la próxima ventana de webhooks deja `raw_body` sin filas nuevas |
| 4 | `0018` (contract): re-scrub, `body_sha256 NOT NULL`, drop de columnas y de la función |
| 5 | Regenerar el dump canónico |

- **Precondición dura de `0018`**: solo después de **confirmar el deploy del código nuevo en producción**. Si corre antes, el INSERT viejo falla con `42703` ⇒ webhook 500 + reintento del proveedor (recuperable, evitable).
- **Orden inverso**: el código nuevo **no** puede ir antes de `0017` (columna inexistente ⇒ 500).
- La BD de test tenía **0 filas** en el pre-vuelo; el volumen y el dump de producción son **operativos**, no verificables desde el repo.

## Deuda declarada (los 9 ítems de `spec.md` §Deuda)

1. `payments.raw_confirmation` — dueño **Pagos**. **Parcialmente mitigado aquí** (verify, obs. 2): el webhook ya no se duplica entero y `raw_confirmation` recibe el resumen redactado; siguen en claro la respuesta de Query Order (`query`) y el cierre de la columna.
2. `provider_orders.request_payload` — columna muerta (siempre `NULL`), limpieza cosmética.
3. Dos dumps divergen: solo se regenera el canónico; `db/schema.sql` queda intacto. Deuda previa.
4. `handleBinancePayWebhook` sin test de integración de la confirmación (el tramo hasta `confirmPayment` no es ejercitable: el cliente de la pasarela no es inyectable).
5. `raw:<Date.now()>` como `event_id` de cuerpos ilegibles puede colisionar en el mismo ms (pierde una fila por `ON CONFLICT DO NOTHING`).
6. Activación del tick de purga en producción (cron en Dokploy) — decisión del DEV.
7. **Bug preexistente de Pagos** (verify, obs. 1): `binanceQueryMatchesUsdExpectation` compara `numeric(20,8)` (`"X.00000000"`) contra un `toCents` que acepta ≤2 decimales ⇒ la rama de confirmación de Binance es inalcanzable con el shape real. Dueño: Pagos.
8. **Mutation testing (Stryker)** no ejecutado sobre `webhook-redaction.ts` ni la rebanada nueva de `handle-webhook.ts` (verify, obs. 3). Recomendado nivel 3, no bloqueante.
9. Idempotencia del scrub y `down` de `0018`: verificación del apply (ciclo `up`/`down` real), no de la suite. AC-SCR-1/2 lo declaran.

## Lo que NO se puede verificar desde el repo

- **Dump de producción** antes del scrub (acción operativa, con confirmación del DEV).
- **Cron del tick de purga en Dokploy**: no hay disparador en el repo (`scripts/ops-activation-plan.mjs`).
- **Matriz de 5 roles en el PG local**: `test:pg-grants` da 1 pass y 2 gated (preexistente); los grants de las funciones se aplican condicionados a `IF EXISTS (pg_roles)`.
- Volumen real de `webhook_events` y tasa de webhooks (el supuesto ≤ 5000 filas/día sostiene la corrida diaria).
- Presencia de filas `messages.kind='credential'` en producción: la migración **aborta** si existen; no se asume 0.

## Commits por unidad

| Unidad (tasks.md) | Commits | Líneas (sin `specs/`, `decisions/`) |
|---|---|---|
| U1 — dominio: redacción + digest | `86ae99b` | 185 |
| U2 — `0017` + tests SQL | `5cfddc6`, `b372b01`, `a54dba1` | 637 |
| U3 — dump tras `0017` | `1ce5e6e` | 328 (dump generado) |
| U4 — handler + centinela/keyring/concurrencia | `603d491`, `9f6560e` | 622 |
| U5 — centinela transversal | `e09446f`, `5f34daa` | 500 |
| U6 — Binance | `cf4b291` | 341 |
| U7 — ruta auditada | `a9e6ffd` | 145 |
| U8 — purga en el tick | `2288900` | 77 |
| U9 — `0018` + dump | `5790b93`, `c18ddf3` | 411 |
| Cierre de spec (post-verify) | `0dd5986` | spec/design únicamente |

- Cada unidad tiene su(s) commit(s) con tests adentro; **ningún commit mezcla dos unidades**. U2 y U5 están partidas en commits de implementación y de tests, que es válido (una unidad ≠ un commit obligatoriamente).
- **Hallazgo de presupuesto**: el total es **2457 líneas** en `src`/`db`/`tests` (**2754** sin `specs`/`decisions`), muy por encima de 400. Además **U2 (637), U4 (622) y U5 (500)** superan el tope de 400 por unidad; el pronóstico de `tasks.md` (~320 máx.) se quedó corto. No se reescribieron los commits: se declara.
- **PRs encadenados (recomendado)**: PR #1 (U1) → PR #2 (U2) → PR #3 (U3) → PR #4 (U4) → PR #5 (U5) → PR #6 (U6) → PR #7 (U7) → PR #8 (U8) → PR #9 (U9). Cada PR contra la rama del anterior; los commits de U2/U4/U5 pueden partirse en dos PRs (implementación / tests) para acercarse a las 400 líneas. **`0018` (U9) va en un PR propio** y se despliega solo después del código (expand/contract). Un PR único con `0017` + código + `0018` aplica `0018` antes del deploy del código y rompe el webhook viejo.

## Commit final sugerido

Falta el commit del cierre. Formato propuesto:

```
docs(sdd): cerrar la spec secretos-en-reposo
```

Debe incluir este `STATUS.md` y, por higiene del gate, el `git mv specs/secretos-en-reposo specs/_done/secretos-en-reposo` (el gate ignora `specs/_*`; una spec aprobada que queda en `specs/` seguiría aprobando commits que matcheen sus globs). Ese `git mv` **no** lo ejecuta esta fase: la instrucción del cierre prohíbe `git add`/`git mv`/`commit`. Sin credenciales ni archivos de debug.
