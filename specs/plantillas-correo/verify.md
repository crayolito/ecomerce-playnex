# Verify — `plantillas-correo`

| Campo | Valor |
|---|---|
| Verificador | `sdd-verify` (independiente) |
| Fecha | 2026-12-13 |
| Rama / HEAD | `feat/plantillas-correo` @ `69e0d50` (33 commits sobre `1ce42ea`) |
| Base de comparación | `1ce42ea..HEAD` |
| Entorno BD | `DATABASE_URL_TEST='postgresql://playnex_test:***@127.0.0.1:5433/playnex_test?sslmode=disable'` (Docker local `playnex-pg-test`, `cluster_name=playnex-local-test`) |
| Escritura | Solo este archivo. No se modificó código de producto. |

## Veredicto

**NO APTO** — con **0 hallazgos BLOQUEANTES** y **0 ALTOS**. Todo el motor, la seguridad y el outbox están verdes; el único AC que no se cumple completo es **AC-EM-08 (PARCIAL): la restauración de una versión del historial no está expuesta en el Admin** (ver H-01). AC-EM-22 queda **documentado y pendiente de firma del dev**, como manda el pedido.

Para pasar a `APTO PARA ARCHIVAR` alcanza con una de estas dos salidas, decidida por el dev:

1. Cablear “Restaurar” (precargar el snapshot en el editor y publicar con `restoredFromVersion`), o
2. Enmendar AC-EM-08 dejando la restauración fuera de v1 (el server ya persiste `restored_from_version`; falta el camino de UI/action).

---

## (a) AC → estado → evidencia

Convención: `SENTINEL-*` = valor único; nivel 3 = Postgres real. Todos los tests citados se ejecutaron en esta verificación.

| AC | Estado | Evidencia |
|---|---|---|
| **AC-EM-01** Registro y allowlist | **CUMPLE** | `tests/lib/email-events.test.ts` (“registro exacto de 7 IDs”, “allowlist completa”); `tests/lib/email-render.test.ts` “AC-EM-01: token fuera de la allowlist → `UNKNOWN_VARIABLE` sin HTML ni texto” y “`{{orderUrl}}` en evento de cuenta → `UNKNOWN_VARIABLE`”. |
| **AC-EM-02** Vacío y límites | **CUMPLE** | `tests/lib/email-validate.test.ts`; `tests/admin/email-templates-usecases.test.ts` “`VALIDATION_FAILED` con field: subject vacío/201 y body vacío/20001”; `tests/lib/email-render.test.ts` “AC-EM-02: asunto 200 OK y 201 rechazado”. CHECKs de DB en `tests/admin/email-templates-schema.test.ts:179-207`. |
| **AC-EM-03** Variable faltante / requerida | **CUMPLE** | `tests/lib/email-render.test.ts` “`MISSING_VARIABLE`”, “`MISSING_REQUIRED_IN_BODY`”, “pedido sin `{{orderUrl}}` en el cuerpo es válido”. |
| **AC-EM-04** HTML hostil y escape | **CUMPLE** | `tests/lib/email-render.test.ts:221,233` (hostil escapado en HTML y literal en texto); `tests/lib/email-validate.test.ts` (`& < > " '`); `tests/admin/email-templates-ui.test.ts:57-71` (`sandbox=""`, sin `allow-scripts`, sin `__html`). |
| **AC-EM-05** URLs | **CUMPLE** | `tests/lib/email-render.test.ts:246,266,367,379` (`javascript:`, `data:`, userinfo, host vacío → `INVALID_URL`; `http://localhost:3000` OK; `<a rel="noopener noreferrer">`). Implementación: `src/lib/email/validate.ts:28-41`. |
| **AC-EM-06** Una sola pasada | **CUMPLE** | `tests/lib/email-render.test.ts` “AC-EM-06: una sola pasada — un valor no se re-expande”; `src/lib/email/validate.ts:66-77`. |
| **AC-EM-07** HTML + texto + asunto + bloque | **CUMPLE** | `tests/lib/email-defaults.test.ts`; `tests/checkout/transactional-email-adapter.test.ts` “los 7 eventos renderizan y llegan al transporte con texto y HTML” y “el correo de pedido lleva el bloque de sistema y links absolutos”; `tests/lib/email-render.test.ts` (doctype, `lang`, logo `alt`, footer sin `#`). |
| **AC-EM-08** Defaults, override, reset y **restaurar** | **PARCIAL** | Defaults/override/reset/historial/`readVersion`: `tests/admin/email-templates-store.test.ts`, `tests/admin/email-templates-data.test.ts:100-160`, `tests/admin/email-templates-usecases.test.ts`. **Falta el camino de restauración**: el snapshot se lee, pero ninguna action/UI lo republica con `restored_from_version` (H-01). El único test que cubre el campo es de data layer (`tests/admin/email-templates-data.test.ts:111-127`). |
| **AC-EM-09** Versión y concurrencia | **CUMPLE** | `tests/admin/email-templates-data.test.ts` “dos publishes con el mismo `expectedVersion` ⇒ uno gana y el perdedor no escribe”; `tests/admin/email-templates-actions.test.ts` “`TEMPLATE_CONFLICT`”; `src/features/admin/data/email-templates.ts:49-62` (`FOR UPDATE` + versión). |
| **AC-EM-10** Auditoría append-only | **CUMPLE** (con observación) | `tests/admin/email-templates-schema.test.ts:247-272` (trigger real bloquea UPDATE/DELETE; 0 skip) y `:327-358` (grants de `playnex_app_qa`: versiones INSERT sí, UPDATE/DELETE no; 0 skip en `test:admin-suite`). `tests/admin/email-templates-data.test.ts` (1 versión por cambio), `tests/admin/email-templates-actions.test.ts` y `email-templates-test-send.test.ts` (audit sin cuerpo). Observación: `test:pg-grants` está GATED localmente (H-04). |
| **AC-EM-11** Authz | **CUMPLE** | `tests/admin/email-templates-actions.test.ts:112-135` (actions reales: sin sesión 401, customer 403, sin revalidar); `tests/admin/email-templates-test-send.test.ts:147-165` (401/403, transporte intacto, cero audit); `tests/admin/email-templates-ui.test.ts` (redirect por rol en servidor). Implementación: `src/features/admin/data/admin-mutation.ts:77-88`. |
| **AC-EM-12** Preview | **CUMPLE** | `tests/admin/email-templates-ui.test.ts:49-140` (mismo renderer, sin fetch, 7 eventos, iframe `sandbox=""`, error inline sin HTML, samples `PRUEBA-NO-REAL`). |
| **AC-EM-13** Test-send | **CUMPLE** | `tests/admin/email-templates-test-send.test.ts`: `to` inyectado → `VALIDATION_FAILED` y cero envíos; sin SMTP → `SMTP_NOT_CONFIGURED` antes del transporte; 6.º envío → `RATE_LIMITED` con `retryAfterSec`; feliz a `users.email` con `[PRUEBA]`; audit failed. Implementación: `src/features/admin/application/email-templates.ts:339-416`. |
| **AC-EM-14** Status SMTP sin valores | **CUMPLE** | `tests/lib/email-smtp-config.test.ts`; `tests/admin/email-templates-status.test.ts` (siembra host/user/pass y verifica que no aparecen en DTO/DOM); `src/lib/email/smtp-config.ts:121-123` (solo `{configured}`); `src/features/admin/application/config.ts:74`. |
| **AC-EM-15** Cero credenciales en correo/cola | **CUMPLE** | `tests/checkout/order-email-sentinel.test.ts:2` (sentinel en `deliveries.content_enc`/`order_items.input_data`; e2e: HTML/texto sin sentinel y `jobs.payload` sin token); `src/features/checkout/lib/email/order-email-data.ts:55-66` (sin `deliveries`/`content_enc`/`input_data`/`failure_reason`); `src/features/entrega/data/email-jobs.ts:25-39` (payload solo `{event, orderId}`). |
| **AC-EM-16** Manual pendiente | **CUMPLE** | `tests/entrega/order-email-events.test.ts`: job en la misma TX, segundo release no duplica, rollback no deja job, dos releases concurrentes → 1 job, propio stock no genera manual. Cableado: `src/features/entrega/application/consume-release.ts:170-173`. |
| **AC-EM-17** Automático listo | **CUMPLE** | `tests/entrega/order-email-events.test.ts`: own stock, `failed` no dispara, pedido mixto 1+1, `completeProviderDelivery` una sola vez. Cableado: `src/features/entrega/application/complete-provider-delivery.ts:104`. |
| **AC-EM-18** Token del invitado | **CUMPLE** | `tests/checkout/order-email-token.test.ts` (6 tests AC-EM-18: hash-only, purpose, TTL, expirado/revocado, concurrencia); `tests/checkout/order-email-worker.test.ts` (token en runtime, `/pedido`, hash-only en DB; registrado sin token); `tests/checkout/order-access.test.ts` (extensión: token de correo abre pedido y vista de entrega, vencido → 404 uniforme). Implementación: `src/features/checkout/lib/order-access.ts:82-132,227-252`. |
| **AC-EM-19** Datos del pedido | **CUMPLE** | `tests/checkout/order-email-sentinel.test.ts` (ítems, total, sin datos internos ni de otro usuario); `tests/checkout/order-email-worker.test.ts`; `tests/lib/email-defaults.test.ts:80,155`; previews BOB en `tests/lib/email-previews.characterization.test.ts`. Soporte desde `store_settings` en `order-email-data.ts:103-125`. |
| **AC-EM-20** MIME y headers | **CUMPLE** | `tests/cuenta/smtp-mime.test.ts` (multipart/alternative, base64 a 76 columnas, orden de headers, Subject RFC 2047, From con display name, EHLO de `SMTP_HELO` en ambas fases, nunca localhost); `tests/checkout/transactional-email-adapter.test.ts` (`providerMessageId` = Message-ID). Implementación: `src/features/cuenta/lib/smtp-transport.ts:156-273`. |
| **AC-EM-21** Dispatcher del tick | **CUMPLE** | `tests/ops/email-tick.dispatcher.test.ts` (refund + 2 pedidos, tipo desconocido → dead con razón, tope ≤10 compartido); `tests/ops/email-tick.lock.test.ts` / contrato (lock de otra sesión → `skipped:"locked"`); `tests/ops/tick-registry.test.mjs` extendido sin relajar. `tests/ops/email-tick.contract.test.ts` verde. Implementación: `src/features/checkout/lib/email/email-tick.ts:32-36,145-215`. |
| **AC-EM-22** Entregabilidad | **MANUAL DEL DEV** | `docs/email/deliverability.md` existe con remitente, alias, SPF, DKIM, DMARC, PTR/HELO, límites y checklist; `NEXT_PUBLIC_APP_URL`/`SMTP_*` en `.env.example` y `docs/ops/env-produccion.md`. **No hay evidencia de DNS ni de mail-tester**: documentado y pendiente de firma en el recibo, no se cuenta como cumplido. |
| **AC-EM-23** App URL | **CUMPLE** | `tests/lib/email-app-url.test.ts` (12 tests: build/runtime sin var en producción fallan con mensaje accionable, dev fallback, loopback rechazado, links de Cuenta, `check-public-env` sale 1/0); guard real en `next.config.ts:8`; `src/lib/email/app-url.ts:52-82`. |
| **AC-EM-24** No regresión y calidad | **CUMPLE** (con observaciones) | Suites verdes (sección c); `tsc`, `lint`, `build`, `sdd:arch`, `read-proof` OK; diffs de tests ajenos justificados y sin relajar (sección d). Observaciones: H-02 (fixture de `test:catalogo` en `playnex_test` sucio, no hermético, pre-existente), H-03 (`db/schema.sql` canónico sin regenerar), H-04 (`test:pg-grants` GATED). |
| **AC-EM-25** Mutation | **CUMPLE** | `npm run mutation:email` re-ejecutado en HEAD: **301 killed, 0 survived, 0 timeout, 0 no-coverage → 100.00%** (break 100). Config: `stryker.email.config.json`; 131 mutantes `Ignored` por `excludedMutations` (String/Template/Object/Array literals), no cuentan al score. |

**Conteo:** 23 `CUMPLE` · 1 `PARCIAL` (AC-EM-08) · 1 `MANUAL DEL DEV` (AC-EM-22) · 0 `NO CUMPLE`.

---

## (b) Hallazgos por severidad

### BLOQUEANTE

Ninguno.

### ALTO

Ninguno.

### MEDIO

**H-01 — AC-EM-08 PARCIAL: la restauración de una versión no está expuesta.**
- Qué: `publishTemplateAction` acepta `restoredFromVersion` y la fila persiste `restored_from_version`, pero **ninguna action ni la UI republica el snapshot de una versión**. El historial solo permite “Ver versión” (solo lectura) y “Cerrar”.
- Evidencia: `src/features/admin/application/email-templates.ts:73-79` (schema acepta el campo) y `:218` (lo pasa al data layer); `src/features/admin/actions/email-templates.ts:31-56` (no hay action de restauración); `src/features/admin/components/admin-email-templates-view.tsx:551-606` (historial read-only, sin “Restaurar”); `src/features/admin/components/admin-email-templates-view.tsx:568-569` (solo muestra “desde vN”); `tests/admin/email-templates-data.test.ts:111-127` (el campo solo se prueba en data layer).
- Reproducción: `rg -n "restoredFromVersion|Restaurar" src/features/admin` → solo apariciones de schema/data/display; ninguna asigna `restoredFromVersion` desde una action.
- Impacto: el requisito Must #5 (“historial y restauración”) y AC-EM-08 quedan incompletos; el Admin no puede volver a una versión anterior, solo al default (`reset`).
- Cierre: botón “Restaurar” que cargue el snapshot en el editor y publique con `expectedVersion` actual + `restoredFromVersion`, con test nivel 3 de que crea una versión nueva `publish`/`restored_from_version=N` y audit; o enmienda explícita del AC por el dev.

**H-02 — `test:catalogo` no es hermético contra `playnex_test` (pre-existente, no del diff).**
- Qué: `tests/catalogo/migration-0003.test.ts:113-118` exige que **todas** las `product_variants` tengan los slots backfilleados; con datos ya comprometidos por corridas previas, falla. No es causado por esta feature: el archivo no está en el diff.
- Reproducción: `npm run test:catalogo` con `DATABASE_URL_TEST` a `playnex_test` → `fail 1` en `AC-M0 apply/assert/rollback gated playnex_test`; la DB tenía **581 variantes, 537 inconsistentes** (`select count(*) … where price_client_bob_amount is distinct from list_price …`).
- Contraprueba: la misma suite en una base limpia (`playnex_verify3_test`, bootstrapped con `scripts/pg-test-bootstrap.mjs`) → `tests 92, pass 92, fail 0`. `migration-0003` también pasa aislada en esa base.
- Impacto: reproducibilidad del harness local, no del producto. Suggest: que el test haga su propio seed/limpieza o corra sobre base efímera.

**H-03 — Dump canónico desfasado (deuda aceptada): `0022` no está en ningún `schema.sql`.**
- Qué: `db/schema.sql` y `.cursor/skills/database/schema/schema.sql` no contienen `email_templates`, `email_template_versions` ni `order_access_tokens` (`grep -c` → `0` en ambos).
- Causa: `pg_dump` no está instalado en el entorno (`which pg_dump` → ausente); `db/schema.sql` no es el dump de dbmate (ver design §Checkpoint).
- Impacto: un bootstrap por dump no recrea `0022`; las migraciones sí (`dbmate up` verificado). Deuda ya declarada en `design.md`; no bloquea runtime.

### BAJO

**H-04 — `test:pg-grants` GATED localmente (2 skips).**
- `scripts/pg-grants.test.mjs:128,176` se saltan sin la matriz de 5 roles/`playnex_grants_probe`; salida literal: `pass 1, skipped 2`. Los grants específicos de esta feature sí se ejercitan en `tests/admin/email-templates-schema.test.ts:327-358` con `playnex_app_qa` real (0 skips). El requisito de `audit_log` no se re-afirma en esta feature (trigger pre-existente en `0001_baseline.sql:696`).

**H-05 — Warning de lint nuevo.**
- `tests/checkout/order-email-sentinel.test.ts:10` importa `randomBytes` sin usarlo. `lint` termina 0 errores; es ruido, no deuda funcional.

**H-06 — Divergencia menor con el estado de carga de `design.md §12`.**
- `design.md:834` preveía `skeleton animate-pulse` “mientras carga el detalle”; la implementación entrega **todos** los detalles en el RSC y cambia de evento en memoria, por lo que ese estado no existe. No hay `loading.tsx` para la ruta (consistente con el resto del admin). No es visible para el usuario; se documenta para que el diseño no quede con un estado fantasma.

**H-07 — Literal de spacing en el iframe de la preview.**
- `admin-email-templates-view.tsx:496` usa `h-[28rem]` (valor arbitrario fuera de tokens). `design-language.md` exige “cero literales de spacing/radius/color”. El `bg-white` del mismo className sí está justificado por `design.md:835` (lienzo del correo claro); el alto no. Impacto cosmético y contenido; se puede pasar a un token de altura o a `h-[28rem]` documentado en design §12.

**H-08 — Deuda de apply confirmada (no es hallazgo de código).**
- `emails/credenciales-entrega-automatica.tsx` sobrevive como alias de 7 líneas; los tests de `tests/admin` dejan usuarios sembrados (el trigger append-only y las FK impiden limpiarlos en la misma TX). Ambas ya estaban previstas.

---

## (c) Comandos ejecutados — resultado literal

| Comando | Resultado literal |
|---|---|
| `npx tsc --noEmit` | `TSC_EXIT=0` (sin errores) |
| `npm run test:email` | `tests 121 · pass 121 · fail 0 · skipped 0` · `EMAIL_EXIT=0` |
| `npm run test:admin-suite` | `tests 164 · pass 164 · fail 0 · skipped 0` · `ADMIN_EXIT=0` |
| `npm run test:ops` | `tests 129 · pass 127 · fail 0 · skipped 2` (los 2 skips son `AC-SCR-1/2`, verificación de apply) · `OPS_EXIT=0` |
| `npm run test:checkout` | `tests 102 · pass 102 · fail 0 · skipped 0` · `CHECKOUT_EXIT=0` |
| `npm run test:entrega` | `tests 82 · pass 82 · fail 0 · skipped 0` · `ENTREGA_EXIT=0` |
| `npm run test:cuenta` | `tests 65 · pass 65 · fail 0 · skipped 0` · `CUENTA_EXIT=0` |
| `npm run test:acceso` | `tests 124 · pass 124 · fail 0 · skipped 0` · `ACCESO_EXIT=0` |
| `npm run test:storefront` | `tests 99 · pass 99 · fail 0 · skipped 0` · `STOREFRONT_EXIT=0` |
| `npm run test:pagos` | `tests 134 · pass 134 · fail 0 · skipped 0` · `PAGOS_EXIT=0` |
| `npm run test:antifraud` | `tests 106 · pass 106 · fail 0 · skipped 0` · `ANTIFRAUD_EXIT=0` |
| `npm run test:catalogo` (playnex_test) | `fail 1` (`migration-0003`, H-02) · `CATALOGO_EXIT=1` |
| `npm run test:catalogo` (base limpia `playnex_verify3_test`) | `tests 92 · pass 92 · fail 0 · skipped 0` · `CATALOGO_FRESH_EXIT=0` |
| `npm run test:migrations` | `OK: 0001 ⊂ schema.sql` · `OK: boot/Dockerfile sin migrate` · `OK: fail-propagation` · `AC-T5 completo` · `MIGRATIONS_EXIT=0` |
| `npm run test:pg` | pg-harness verde; `test:pg-grants`: `tests 3 · pass 1 · fail 0 · skipped 2` (GATED, H-04) · `PG_EXIT=0` |
| `npm run lint` | `✖ 7 problems (0 errors, 7 warnings)` · `LINT_EXIT=0` |
| `npm run build` | `✓ Compiled successfully`; todas las rutas generadas, incluida `/api/internal/jobs/email-tick`; `BUILD_EXIT=0` |
| `npm run sdd:arch` | `✓ arch: 675 módulos, 2672 dependencias, 0 errores, 196 warnings` · `ARCH_EXIT=0` |
| `node .cursor/scripts/sdd/read-proof.mjs check` | `✓ códigos de lectura al día` · `READPROOF_EXIT=0` |
| `node .cursor/scripts/sdd/sdd-gate.mjs pre-commit` | `✅ SDD gate (pre-commit): sin señales spec-required en el diff` · `GATE_EXIT=0` |
| `npm run mutation:email` | `All tests ✓ All tests (killed 301)`; `All files 100.00%` (301 killed, 0 survived, 0 timeout, 0 no-cov) · `break 100` · `MUT_EXIT=0` |
| `dbmate down` + `up` de `0022` (base `playnex_verify3_test`) | `Rolled back: 0022_email_templates.sql` → `tablas tras down: (ninguna)`; `Applied: 0022_email_templates.sql` → `tablas tras up: email_template_versions,email_templates,order_access_tokens` |

Mutation fresco en HEAD: reporte `reports/mutation/email.json` (19:02:22) posterior al commit `69e0d50` (18:54:48). Conteo del JSON: `{ Killed: 301, Ignored: 131 }`; score Stryker = 301/301 = **100.00%** (los `Ignored` están excluidos por config).

---

## (d) Seguridad y anti-tapar-síntomas — evidencia puntual

- **Cero credenciales en el correo/cola:** `SENTINEL-*` en `deliveries.content_enc`/`order_items.input_data` no aparece en HTML, texto ni `jobs.payload` (`tests/checkout/order-email-sentinel.test.ts:2`); `loadOrderEmailData` usa allowlist de columnas y no toca `deliveries`/`content_enc`/`input_data`/`failure_reason` (`order-email-data.ts:55-66`); payload del job es `{event, orderId}` (`email-jobs.ts:25-39`).
- **Token:** solo `sha256` de 32 bytes en `order_access_tokens` (`order-access.ts:82-100`), comparación timing-safe (`:108-132`), aceptado por `getOrderByAccessToken` y `getOrderDeliveryView` (`:227-252`, `get-order-delivery-view.ts:92-100`); nunca en logs (`order-email.ts:245-280` solo ids/códigos) ni en audit (audit de publish/reset/test-send sin asunto/cuerpo/token: `admin-mutation.ts:191-205`, `data/email-templates.ts:203-222`).
- **Sin `any`/casts para callar el typecheck:** `rg` sobre el diff `src/**` no encuentra `any`, `as any`, `@ts-ignore` ni `@ts-expect-error`. Hay un único narrowing `payload as Record<string, unknown>` tras `typeof payload === "object"` (`order-email.ts:49-53`), que es narrowing de `unknown`, no silenciamiento.
- **Queries parametrizadas:** todo el data layer nuevo usa placeholders `$n` (`data/email-templates.ts`, `template-store.ts`, `order-access.ts`, `order-email.ts`, `email-tick.ts`, `maybe-enqueue-order-email.ts`).
- **Authz server-side:** las 4 actions pasan por `publishTemplate`/`resetTemplate`/`readTemplateVersion`/`sendTestEmail`, todas con `runAdminMutation`/`runAdminRead`/`runAdminAction` → `requireAdmin` antes de validar (`admin-mutation.ts:77-88,179-181,266-268`); tests reales 401/403 en `email-templates-actions.test.ts:112-135` y `email-templates-test-send.test.ts:147-165`; la página revalida sesión/rol (`page.tsx:40-44`).
- **Rate limit test-send:** 5/hora por admin, clave por `session.userId`, `Retry-After` en el error, audit del intento (`application/email-templates.ts:285-352,405-416`; test del 6.º envío).
- **SMTP sin valores:** `readSmtpStatus` devuelve solo `{configured}` (`smtp-config.ts:121-123`); el DTO de Configuración y el DOM no llevan host/user/pass (test que siembra valores y falla si aparecen: `email-templates-status.test.ts:15-70`); el password nunca se lee de la DB.
- **Catch que devuelven default / carreras:** no se encontró ninguno que oculte el error principal. Los `catch` de `runAdminMutation`/`runAdminAction` hacen rollback y re-lanzan o devuelven un código explícito (`admin-mutation.ts:208-217,301-318`); `purgeExpiredTokens` loguea `email.token.purge_failed` y continúa (limpieza auxiliar, no enmascara el envío). No hay `setTimeout`/retry para esquivar carreras: la concurrencia se resuelve con `FOR UPDATE` + `UNIQUE` + `SKIP LOCKED` y se prueba en paralelo (`email-templates-data.test.ts`, `order-email-events.test.ts`).
- **Tests ajenos tocados:**
  - `tests/acceso/google-migration-0021.test.ts`: espera `0022` como última migración y hace `down` de `0022` antes del `down` de `0021`; el assert de rollback abortado sigue igual de estricto.
  - `tests/acceso/google-routes.contract.test.ts`: mueve el assert del copy de `emailPort` al default editable, con las mismas tres afirmaciones (`subject`, `{{createPasswordUrl}}`, `expira en {{expiresInMinutes}} minutos`). No afloja.
  - `tests/ops/tick-registry.test.mjs`: **extiende** la tabla con los dos tipos nuevos y `queryBudget`; no borra ni relaja asserts.
  - `tests/admin/authz-matrix.test.ts`: agrega las 4 actions a la lista de cobertura; el test exige que **toda** action exportada esté en la matriz, así que sumar nombres es obligatorio, no una excepción.
  - `tests/checkout/order-access.test.ts` y `tests/checkout/refund-state-email.test.ts`: diffs aditivos (token de correo y `resolveTemplate`/`renderEmail`), sin quitar asserts.

---

## Lenguaje visual

**Modo:** conformidad elevada (design §12); superficie de **producto** (Admin), no de marca.

- **Tokens:** la vista usa `ADMIN_PAGE_CLASS`, `ADMIN_CTA_CLASS`, `ADMIN_SECONDARY_CTA_CLASS`, `ADMIN_INPUT_CLASS`, `ADMIN_LINK_CLASS` (`src/features/admin/lib/admin-ui.ts`) y `ConfigCard`/`ConfigField`/`ConfigAlert`; colores/espaciado salen de `bg-surface`, `bg-bg`, `text-text`, `text-muted`, `border-surface`, `bg-action`, `outline-action`, `danger`/`warning`. Único literal de color: `bg-white` en el iframe de la preview (`admin-email-templates-view.tsx:496`), **explícitamente especificado en `design.md:835`** como lienzo del correo claro (separado de los tokens de UI oscura). No es un default introducido por el agente.
- **Tipografía y jerarquía:** `h1` `text-2xl font-semibold tracking-tight sm:text-3xl` idéntico a las otras vistas admin (`admin-dashboard-view.tsx:182`, `admin-inventory-view.tsx:195`); `h2` desde `ConfigCard` (`text-lg`); cuerpo `text-sm`/`text-xs` y `text-muted` para secundario; contador con `tabular-nums`.
- **Estados:** vacío (“Sin plantillas”, “Sin versiones publicadas todavía”), error (`ConfigAlert tone="error"` + `role="alert"` + `correlationId`), éxito (`toast`), disabled (SMTP no configurado / sin cambios / `source=default` / `pending`), loading de acción (“Publicando…”, “Enviando…”, `aria-busy`). El skeleton de carga de detalle de `design.md:834` no aplica porque el detalle llega precargado en el RSC (H-06); la navegación inicial no tiene `loading.tsx`, igual que el resto del admin.
- **Accesibilidad AA (revisión estática):** `label htmlFor` real vía `ConfigField`; `aria-describedby`/`aria-invalid` en asunto y cuerpo; `role="alert"` en errores; `aria-live="polite"` en el resultado de la prueba; `aria-pressed` en el selector de evento; `aria-label` en “Copiar”; `focus-visible:outline` en todos los controles; `min-h-11` (44 px) en CTAs, inputs y botones de copiar/historial. No se ejecutó navegador: contraste y touch real quedan inferidos de tokens/clases, no medidos.
- **Iconos:** ninguno en la pantalla; el ítem de nav usa el set SVG existente. Cero emoji/glifo como icono.
- **Motion:** transiciones de 150 ms `ease-out` sobre `filter`/`background-color`/`color`; `elevate-interactive` compartido; `prefers-reduced-motion` global en `src/app/globals.css:63`.
- **Desviaciones:** H-06 (skeleton de detalle inexistente por precarga), H-07 (`h-[28rem]` literal de altura; `bg-white` está justificado por design §12) y la limitación de no haber medido contraste/scrollbar en navegador. El easing sigue el existente del sistema (`150 ms ease-out`, `globals.css:111` + `elevate-interactive`), no un default nuevo. Sin desviaciones de tokens de color/tipografía/iconos ni estados de interacción (hover/active/disabled/loading/focus definidos en `admin-ui.ts:4-19`).

---

## Deuda consolidada

De `spec.md` (sigue siendo cierta, verificada en código):

| Tema | Estado en HEAD |
|---|---|
| Cap de Gmail y rebotes/quejas sin webhook | Abierto; documentado en `docs/email/deliverability.md` §6–7. |
| Token de correo persistente (no one-time), TTL 30 días | Abierto; `EMAIL_DELIVERY_TOKEN_TTL_DAYS = 30` (`order-access.ts:68`). |
| Sin log de envíos por evento | Abierto; solo logs de job (`email.job.sent/dead/retry`), sin persistir cuerpo (PII). |
| Rate limit en memoria | Abierto; `src/lib/rate-limit/memory-rate-limit.ts` usa `Map`, se debilita multi-réplica. |
| `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` en UI viva | Abierto y fuera de scope; sigue en `data/support.ts:7` y lo consumen `order-actions.tsx` / `create-ticket-modal.tsx`. El correo ya no lo usa. |
| `accessToken` en `idempotency_keys.response` | Abierto, pre-existente (`create-order.ts:438,460`). Fuera de scope. |
| Links legales reales | Abierto; el footer omite links muertos. |
| Proveedor transaccional (Resend/SES) | Abierto; Gmail/Workspace. |
| Previews React Email vs renderer | Abierto; dos representaciones alineadas por defaults. |

Deuda nueva/confirmada en apply:

1. **`db/schema.sql` y el dump canónico sin `0022`** (H-03): falta `pg_dump` en el entorno; el canónico es `.cursor/skills/database/schema/schema.sql` y no se regeneró. `db/schema.sql` sigue desfasado (pre-existente).
2. **`emails/credenciales-entrega-automatica.tsx`** quedó como alias de `pedido-entrega-automatica-listo.tsx` (7 líneas) para no borrar el preview histórico; decisión del dev.
3. **Tests de `tests/admin` dejan usuarios sembrados**: se crean con `getPool()` fuera de la TX del test y no se pueden limpiar en la misma TX por el trigger append-only/FK; la limpieza es por base efímera, no por teardown del archivo.
4. **`playnex_test` acumula datos comprometidos** que rompen `tests/catalogo/migration-0003.test.ts` (H-02). No es de esta feature; conviene que el test sea autónomo o corra sobre base recién bootstrapped.
5. **`test:pg-grants` GATED local** (H-04): la matriz de 5 roles y `playnex_grants_probe` solo existen en el fixture completo/VPS.
6. **Warning de lint** `randomBytes` sin uso en `order-email-sentinel.test.ts:10` (H-05).

---

## Veredicto final

**NO APTO para archivar**, con alcance acotado:

- **No hay BLOQUEANTES ni ALTOS.** Seguridad (credenciales, token, authz, rate limit, SMTP sin valores), migración `0022` (up/down real, trigger, constraints, grants de versiones), outbox/worker, MIME, dispatcher y mutation están verificados y verdes.
- **Falta cerrar AC-EM-08 (PARCIAL):** cablear la restauración de una versión del historial (snapshot → publicar con `restoredFromVersion`) o enmendar el AC con aprobación del dev.
- **AC-EM-22** queda documentado y **pendiente de firma del dev** (DNS/mail-tester): no es un defecto de código, pero no se cuenta como cumplido.

Cuando H-01 se cierre (o se enmiende el AC), el veredicto pasa a **APTO PARA ARCHIVAR**: las 23 ACs `CUMPLE` restantes están verdes, AC-EM-22 queda documentado y las suites/gates reproducen los resultados de la sección (c).

---

## Prueba de lectura

Lectura: .cursor/rules/constitution.mdc (regla siempre activa, sin código de lectura)
Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/project.mdc (regla siempre activa, sin código de lectura)
Lectura: .cursor/rules/sdd-workflow.mdc (regla siempre activa, sin código de lectura)
Lectura: .cursor/rules/codegraph.mdc (regla siempre activa, sin código de lectura)
Lectura: .cursor/rules/engram.mdc (regla siempre activa, sin código de lectura)
Lectura: .cursor/rules/explore-first.mdc (regla siempre activa, sin código de lectura)
Lectura: .cursor/skills/anti-slop/SKILL.md (skill, sin código de lectura)
Lectura: .cursor/skills/frontend-reference/references/design-language.md (skill, sin código de lectura)

📚 Referencias cargadas: `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `project.mdc`, `sdd-workflow.mdc`, `codegraph.mdc`, `engram.mdc`, `explore-first.mdc`; skills `mutation-testing` (config/reporte), `database` (esquema/migraciones), `error-contract` (códigos), `frontend-reference` (+ `design-language.md`), `backend-reference` (testing/seguridad), `nextjs-reference`, `anti-slop`, `test-infra`.

## Aprobado por dev: PENDIENTE
