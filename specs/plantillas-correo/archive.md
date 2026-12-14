# Archive — Plantillas de correo editables por evento

| Campo | Valor |
|---|---|
| Feature | `plantillas-correo` |
| Repo / rama | PlayNexStore · `feat/plantillas-correo` |
| HEAD archivado | `3cad732` + el commit de cierre de este documento |
| Base de la feature | `1ce42ea` — `docs(specs): design y tasks de plantillas-correo (32 unidades, 9 PRs)` (spec sellada) |
| Commits de implementación | 34 sobre `1ce42ea` (35 con el commit de cierre) |
| Veredicto de verify | **APTO PARA ARCHIVAR** — 24 AC `CUMPLE`, 0 `PARCIAL`, 1 `MANUAL DEL DEV` (AC-EM-22) |
| ADR | `decisions/0003-email-templates-own-renderer-and-email-token.md` |
| Fecha de archivo | 2026-12-13 |

---

## 1. Qué se construyó

### 1.1 Lib puro de correo — `src/lib/email/**` (isomorfo)

El motor de plantillas es un módulo isomorfo (sin `server-only`, sin `pg`): la preview del Admin y el envío real usan **el mismo renderer**. No se agregó `@react-email/render` en runtime (ADR 0003).

| Archivo | Qué resuelve |
|---|---|
| `src/lib/email/types.ts` | `EMAIL_EVENT_IDS`, tipos de variables, bloque de sistema del pedido, códigos de error y resultado del render. |
| `src/lib/email/events.ts` | Registro exacto de los **7 eventos** y allowlist de variables por evento (`eventSpec`, `allowlistFor`). |
| `src/lib/email/validate.ts` | Escape HTML (`& < > " '`), validación de URLs solo `http(s)` sin userinfo, límites de asunto/cuerpo/valores, saneado de texto y una sola pasada. |
| `src/lib/email/render.ts` | `renderEmail`: asunto, HTML con shell de marca y bloque de sistema, texto plano; errores tipados (`UNKNOWN_VARIABLE`, `MISSING_VARIABLE`, `INVALID_URL`, `SUBJECT_INVALID`, etc.). |
| `src/lib/email/defaults.ts` | Defaults por evento (fuente del reset y de la preview). |
| `src/lib/email/samples.ts` | Valores de muestra sin secretos (`PRUEBA-NO-REAL`, BOB). |
| `src/lib/email/labels.ts` | Etiquetas de estado de ítem y tipo de entrega. |
| `src/lib/email/brand.ts` | Hex y ancho del correo (fuente única, separada de los tokens de UI oscura). |
| `src/lib/email/app-url.ts` | App URL canónica con guard de build/runtime; nunca `localhost` silencioso en producción. |

Tests: `tests/lib/email-events.test.ts`, `email-validate.test.ts`, `email-render.test.ts`, `email-defaults.test.ts`, `email-app-url.test.ts`. Mutation: `stryker.email.config.json` — **301 killed, 0 survived, 100.00%** (break 100).

### 1.2 Esquema — migración `0022`

`db/migrations/0022_email_templates.sql` (aditiva, sin backfill ni seed):

- `email_templates`: personalización activa por evento (`key = event_type`), subject 1–200 sin CR/LF, body 1–20.000, `body_html`, snapshot de allowlist, `is_active` y `version`.
- `email_template_versions`: historial **append-only** con `UNIQUE (template_key, version)`, `change_kind` (`publish`/`reset`), `restored_from_version` y trigger `forbid_mutation()`; grants de app sin `UPDATE`/`DELETE`.
- `order_access_tokens`: enlace de invitado; solo `sha256` (32 bytes), `purpose='email_delivery'`, `expires_at`, `revoked_at`, índices por pedido y expiración. FK a `orders` con `ON DELETE CASCADE`.

Tests: `tests/admin/email-templates-schema.test.ts` (constraints, trigger real, grants de `playnex_app_qa`) y ajuste de `tests/acceso/google-migration-0021.test.ts` para que `0022` sea la última migración.

### 1.3 SMTP / MIME — `src/features/cuenta/lib/**` + config

- `src/features/cuenta/lib/smtp-transport.ts`: `multipart/alternative` (`text/plain` + `text/html`, base64 a 76 columnas), `Subject` RFC 2047, `Date`, `Message-ID` del dominio, `From`/`Reply-To`, `EHLO` desde `SMTP_HELO` (nunca `localhost`), dot-stuffing y `MIME-Version`.
- `src/lib/email/smtp-config.ts`: lectura **solo de env** (`SMTP_*`, `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_HELO`, `SMTP_REPLY_TO`); expone únicamente `{ configured }`, nunca host/usuario/password.
- `src/features/cuenta/lib/email.ts`: composition root que inyecta el resolver de plantilla, el renderer y el transporte.

Tests: `tests/cuenta/smtp-mime.test.ts`, `smtp-transport.characterization.test.ts`, `fake.ts` y `tests/lib/email-smtp-config.test.ts`.

### 1.4 Puerto de correo, plantilla efectiva y adaptador

- `src/features/checkout/lib/email/transactional-email.ts`: el puerto pasa a los **7 eventos** y agrega `system: OrderEmailSystemBlock`; se retiran `subjectFor`/`renderText` hardcodeados.
- `src/lib/email/template-store.ts`: `readEffectiveTemplate` (fila activa o default), historial y `readTemplateVersion` (sin cache: publicar se ve en el envío siguiente).
- `src/features/checkout/lib/email/template-resolver.ts`: resolver inyectable respaldado por el pool.
- Tests: `tests/checkout/transactional-email-adapter.test.ts`, `tests/admin/email-templates-store.test.ts`.

### 1.5 Token de invitado, outbox y worker

- `src/features/checkout/lib/order-access.ts`: `issueEmailDeliveryToken`, `resolveEmailDeliveryToken`, `purgeExpiredOrderAccessTokens` (TTL 30 días, hash-only, comparación timing-safe). `getOrderByAccessToken`/`getOrderDeliveryView` aceptan el token de correo con el mismo 404 uniforme.
- `src/features/checkout/lib/email/order-email-data.ts`: lector acotado a `orders` + `order_items` + usuario/`guest_email` + `store_settings`; **no** toca `deliveries`, `content_enc`, `input_data` ni `failure_reason`.
- `src/features/entrega/data/email-jobs.ts`: cola `email`, payload **solo** `{ event, orderId }` y dedup `email:<evento>:<orderId>`.
- `src/features/entrega/application/maybe-enqueue-order-email.ts`: encola `pedido.manual_pendiente` si quedan ítems manuales y `pedido.automatico_listo` cuando **todos** los automáticos están `delivered` (un `failed` no lo dispara).
- Cableado en la misma TX de `consume-release.ts` y `complete-provider-delivery.ts`.
- `src/features/checkout/lib/email/order-email.ts`: worker que resuelve destinatario, emite el token en runtime, arma dinero/bloque y envía; `dead` para plantilla rota o tipo desconocido.
- `src/features/checkout/lib/email/email-tick.ts`: dispatcher por `type` (`pagos.refund_state`, `pedido.manual_pendiente`, `pedido.automatico_listo`) sobre el claim/lock compartido, ≤10 jobs/corrida; ruta `src/app/api/internal/jobs/email-tick/route.ts`.
- Registry y docs derivados: `src/lib/ops/tick-registry.ts`, `docs/ops/ticks.md`, `tests/ops/email-tick.dispatcher.test.ts`, `tests/ops/tick-registry.test.mjs`.

### 1.6 Admin — `/admin/plantillas-email`

- `src/features/admin/data/email-templates.ts`: publish/reset con `SELECT … FOR UPDATE`, `expectedVersion`, versión y audit en la misma TX; lectura de versión del historial.
- `src/features/admin/data/admin-mutation.ts`: se agrega `runAdminAction` (authz + rate limit + efecto fuera de TX + audit en TX corta) para el test-send.
- `src/features/admin/application/email-templates.ts`: schemas Zod `strictObject`, casos de uso `publishTemplate`, `resetTemplate`, `readTemplateVersion`, `restoreTemplateVersion`, `sendTestEmail` (destinatario server-side = `users.email` del admin, rate limit 5/h, `SMTP_NOT_CONFIGURED` antes del transporte).
- `src/features/admin/actions/email-templates.ts`: 5 server actions (`publish`, `reset`, `readVersion`, `restore`, `sendTest`), todas con authz previa y `revalidatePath` solo en éxito.
- `src/features/admin/components/admin-email-templates-view.tsx`: lista de 7 eventos, editor de asunto/cuerpo con allowlist y contador, preview isomorfa en `<iframe sandbox="">`, historial con “Restaurar esta versión” (confirmación inline), “Restablecer”, “Probar envío” y estados de error/éxito.
- `src/app/(admin)/admin/plantillas-email/page.tsx`: RSC con sesión/rol y carga inicial de los 7 eventos.
- Nav y Configuración: `admin-sidebar.tsx`, `admin-nav-icons.tsx`, `admin-config-view.tsx` y `application/config.ts` (solo `emailSmtpConfigured: boolean`).

Tests: `tests/admin/email-templates-{data,usecases,actions,store,schema,test-send,status,ui}.test.ts`, `tests/admin/admin-action.test.ts` y `tests/admin/authz-matrix.test.ts`.

### 1.7 Previews, documentación y cierre

- Previews React Email alineadas a los defaults: `emails/pedido-entrega-manual-pendiente.tsx`, nuevo `emails/pedido-entrega-automatica-listo.tsx`, shell y resumen sin credenciales, sin `TU_NUMERO`, sin `#`, BOB y año dinámico. `emails/credenciales-entrega-automatica.tsx` queda como alias de 7 líneas (deuda, §4).
- `next.config.ts` + `scripts/check-public-env.mjs`: guard de `NEXT_PUBLIC_APP_URL` en build/runtime.
- `.env.example`, `docs/ops/env-produccion.md` y `docs/email/deliverability.md` (SPF/DKIM/DMARC/PTR, alias, límites y checklist).
- `decisions/0003-*.md` (ADR aceptado), `package.json` (`test:email`, `mutation:email`) y `scripts/run-email-tests.mjs` / `run-email-mutation.mjs`.

---

## 2. Qué cambió para el usuario final

- **El cliente recibe correos reales, no previews.** Los dos eventos de pedido ahora se envían por SMTP: `pedido.manual_pendiente` (al liberar el pedido con ítems manuales) y `pedido.automatico_listo` (cuando se entrega el último ítem automático). Llegan con **HTML y texto alternativo**, asunto editable y remitente del dominio de la tienda.
- **Sin credenciales en el correo.** El correo de pedido lleva resumen (título, variante, cantidad, importe), total, estado y CTA; nunca códigos, contraseñas, PINs, giftcards ni el contenido cifrado. El reveal sigue ocurriendo en la página autenticada.
- **Enlace autenticado al pedido.** Invitado: `/pedido/<token>` con token opaco propio, TTL 30 días, revocable/expirado y solo hash en la DB. Registrado: `/cuenta/ordenes` con su sesión. Un token vencido, revocado o de otro pedido devuelve el mismo 404.
- **El Admin administra el correo sin deploy.** Puede editar asunto y cuerpo por evento con variables permitidas, ver la preview en vivo, publicar una versión, restaurar una versión del historial, volver al default y mandarse una prueba **solo a su propio email** (5/hora). El estado de SMTP se muestra como “Configurado/No configurado”, sin exponer host, usuario ni password.
- **Los correos de cuenta y reembolso** también pasan por el renderer y las plantillas editables, con HTML + texto y el mismo shell.
- **Operación:** `email-tick` despacha los tres tipos de correo con el lock/claim existente; el historial de plantillas es append-only y los cambios quedan en `audit_log` sin asunto, cuerpo ni token.

---

## 3. Cómo probarlo

### 3.1 Suites (sin y con Postgres local)

```bash
# 1) Suite pura de correo (sin BD)
npm run test:email

# 2) Suites con Postgres local (levantar el contenedor y exportar el DSN de test)
npm run pg:up
export DATABASE_URL_TEST='postgresql://playnex_test:***@127.0.0.1:5433/playnex_test?sslmode=disable'
npm run test:admin-suite
npm run test:ops
npm run test:entrega
npm run test:checkout

# 3) Opcionales de cierre
npm run test:migrations
npm run test:pg
npm run mutation:email
```

Resultados de referencia en `3cad732` (verify):

| Comando | Resultado |
|---|---|
| `npm run test:email` | 121 tests · 121 pass · 0 fail |
| `npm run test:admin-suite` | 170 tests · 170 pass · 0 fail |
| `npm run test:ops` | 129 tests · 127 pass · 0 fail · 2 skipped (`AC-SCR-1/2`) |
| `npm run test:entrega` | 82 tests · 82 pass · 0 fail |
| `npm run test:checkout` | 102 tests · 102 pass · 0 fail |
| `npm run mutation:email` | 301 killed · 0 survived · **100.00%** (break 100) |

Nota: `test:catalogo` puede fallar por datos preexistentes en `playnex_test` (H-02); en una base recién bootstrapped da 92/92. No es un fallo de esta feature.

### 3.2 Levantar la app y entrar al Admin

1. Aplicar migraciones en la base local: `npm run dbmate up` (ver `docs/dbmate-migrate.md`; el `0022` es aditivo).
2. En `.env.local`: `DATABASE_URL` al pool local, `NEXT_PUBLIC_APP_URL=http://localhost:3000` y, solo si vas a enviar correo real, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_HELO`, `SMTP_REPLY_TO` (nombres en `.env.example`; sin valores reales en el repo).
3. `npm run dev` y abrir `http://localhost:3000/admin/plantillas-email` con un usuario `admin` de la base local.
4. Recorrido manual:
   - Elegir un evento de la lista; editar asunto/cuerpo con `{{variables}}` de la allowlist y ver la preview actualizarse sin llamada al servidor (iframe `sandbox`).
   - **Publicar** → nueva versión y `source=custom`; probar dos pestañas con la misma `version` para ver `TEMPLATE_CONFLICT` (409).
   - **Historial** → abrir una versión y **Restaurar esta versión** (confirmación inline) → se publica como versión nueva con `restored_from_version`.
   - **Restablecer** → `is_active=false`, vuelve al default y queda la versión `reset` en el historial.
   - **Probar envío** → llega solo a `users.email` del admin, con asunto `[PRUEBA]`; sin SMTP devuelve `SMTP_NOT_CONFIGURED`; el 6.º en una hora devuelve `RATE_LIMITED`.
   - Configuración → debe mostrar “Correo transaccional: Configurado/No configurado” y el enlace a Plantillas, sin valores de `SMTP_*`.

### 3.3 Flujo de pedido: release → job `email` → `email-tick`

1. Crear/pagar un pedido local con al menos un ítem manual (`fulfillment_type='manual_chat'`).
2. Liberar el pedido: `POST /api/internal/jobs/fulfillment-tick` con `Authorization: Bearer $CRON_SECRET`. En la misma TX de `consumeRelease` debe quedar el job.
3. Verificar el outbox antes de enviar:
   ```bash
   docker exec -it playnex-pg-test psql -U playnex_test -d <base_del_worktree> -c \
     "select id, type, status, payload, dedup_key, attempts, last_error
        from jobs where queue='email' order by id desc limit 10;"
   ```
   Debe aparecer `pedido.manual_pendiente` con `payload = {"event":"pedido.manual_pendiente","orderId":"…"}` y dedup `email:pedido.manual_pendiente:<orderId>`. Un segundo release **no** duplica (mismo `dedup_key` vivo).
4. Disparar el tick:
   ```bash
   curl -sS -X POST -H "Authorization: Bearer $CRON_SECRET" \
     http://localhost:3000/api/internal/jobs/email-tick
   ```
   Respuesta `{ data: { claimed, sent, duplicated, retried, dead, recovered, correlationId } }`; un tick solapado responde `{ skipped: "locked" }`.
5. Revisar que el job pasó a `done` (o `dead` con `last_error` si la plantilla es inválida / no hay SMTP) y que el correo llegó a la casilla del destinatario.
6. Para el automático: un pedido con ítems automáticos recibe `pedido.automatico_listo` cuando el último queda `delivered` (own stock en `consumeRelease` o proveedor en `completeProviderDelivery`); un pedido mixto recibe **uno de cada uno**.

### 3.4 Qué mirar en la DB

```bash
# Base del worktree (el nombre puede variar por worktree)
npm run pg:db:list

docker exec -it playnex-pg-test psql -U playnex_test -d <base_del_worktree> -c \
  "select key, event_type, is_active, version, updated_at from email_templates order by event_type;"

docker exec -it playnex-pg-test psql -U playnex_test -d <base_del_worktree> -c \
  "select id, order_id, purpose, expires_at, revoked_at, encode(token_hash,'hex') as token_hash_hex
     from order_access_tokens order by created_at desc limit 5;"

docker exec -it playnex-pg-test psql -U playnex_test -d <base_del_worktree> -c \
  "select id, action, entity_type, entity_id, after, created_at
     from audit_log where entity_type='email_template' order by id desc limit 10;"

# AC-EM-15: ningún job puede llevar contenido sensible
docker exec -it playnex-pg-test psql -U playnex_test -d <base_del_worktree> -c \
  "select count(*) from jobs where payload::text like '%SENTINEL%';"
```

- `email_template_versions` debe tener una fila por publish/reset y **no** aceptar `UPDATE`/`DELETE` (trigger).
- `order_access_tokens` guarda **solo** el hash (64 hex); el token crudo no aparece en `jobs.payload`, logs ni `audit_log`.
- `audit_log` de plantillas registra actor, acción, evento/versión y resultado, sin asunto ni cuerpo.

---

## 4. Deuda técnica y riesgos (explícitos)

**H-01 quedó CERRADO** en `3cad732`: la restauración de una versión está cableada de extremo a extremo y republica el snapshot leído server-side dentro de la TX. No queda deuda de H-01.

### 4.1 Hallazgos de `sdd-verify`

| ID | Deuda / riesgo | Dueño | Disparador |
|---|---|---|---|
| **H-02** | `test:catalogo` no es hermético: `tests/catalogo/migration-0003.test.ts` falla con datos comprometidos en `playnex_test` (581 variantes, 537 inconsistentes en la corrida observada). Preexistente, archivo ajeno al diff; en base limpia da 92/92. | Dev / QA | La próxima corrida de `test:catalogo` en `playnex_test` o un CI flaky; se cierra con base efímera o seed/limpieza propio del test. |
| **H-03** | **CERRADO 2026-12-13.** `0022`/`0023` ya están en `db/schema.sql` y en el dump canónico (`.cursor/skills/database/schema/schema.sql`). Se regeneraron desde las migraciones reales `0001`–`0023` (sin `0012`) sobre BD local vacía `playnex_schema_test`, con `pg_dump` 18.7 (misma mayor que el servidor) vía `dbmate up` + `dbmate dump`. Dump idempotente `sha256:2664d053…`; incluye `email_templates`, `email_template_versions`, `order_access_tokens`, `default_currency` y `user_identities`. | Dev / Ops | — |
| **H-04** | `test:pg-grants` corre **GATED** localmente: `pass 1, skipped 2` sin la matriz de 5 roles/`playnex_grants_probe`. Los grants de esta feature sí se ejercitan con `playnex_app_qa` real (0 skips). | Dev / Ops | Antes de un deploy que toque roles/grants o de una auditoría de privilegios. |
| **H-05** | Warning de lint: `randomBytes` importado sin uso en `tests/checkout/order-email-sentinel.test.ts:10`. `lint` termina 0 errores, 7 warnings. | Dev | La próxima limpieza de lint; ruido, no deuda funcional. |
| **H-06** | Divergencia con `design.md §12`: el skeleton de carga del detalle no existe porque el RSC entrega todos los detalles precargados. No hay `loading.tsx` para la ruta (consistente con el resto del admin). | Dev / Diseño | La próxima revisión de `design.md §12`; no es visible para el usuario. |
| **H-07** | `h-[28rem]` literal en el iframe de la preview (`admin-email-templates-view.tsx:496`), fuera de tokens. El `bg-white` sí está justificado por diseño (lienzo del correo claro); el alto no. | Dev / UI | El próximo pase del gate de Lenguaje visual; pasar a un token de altura o documentar el literal en `design.md §12`. |
| **H-08** | `emails/credenciales-entrega-automatica.tsx` sobrevive como alias de 7 líneas de `pedido-entrega-automatica-listo.tsx`; los tests de `tests/admin` dejan usuarios sembrados que no se pueden limpiar en la misma TX por el trigger append-only/FK. | Dev | Decisión de borrar el alias y de limpieza por base efímera; hoy no bloquea. |
| **H-09** | `publishTemplateAction` sigue aceptando `restoredFromVersion` del cliente (`application/email-templates.ts:73-79`): un admin autenticado puede etiquetar una versión como “desde vN” sin verificar que `N` exista. La restauración nueva **no** usa ese camino. Impacto: integridad del metadato del historial, sin escalada ni datos de terceros. | Dev | Endurecimiento de Admin antes de la próxima feature: sacar el campo del schema de publish + test de campo extra ⇒ `VALIDATION_FAILED` + alinear `design.md`. |
| **H-10** | Flake del test de concurrencia del data layer (`tests/admin/email-templates-data.test.ts:190`): 1 fallo en 5 corridas completas; 4 corridas siguientes y 3/3 aisladas verdes. Archivo ajeno al diff. | Dev | El próximo flake de `test:admin-suite`; adjuntar el handler de `assert.rejects` del perdedor antes de esperar el `COMMIT` del ganador. |

### 4.2 Deuda de la spec / apply

| Tema | Deuda / riesgo | Dueño | Disparador |
|---|---|---|---|
| Cap de Gmail y rebotes/quejas sin webhook | No hay webhook de rebote/queja; el cupo y la reputación dependen de Google. | Dev / Ops | Volumen > 80% del cupo confirmado o primeras quejas. |
| Token de correo persistente (no one-time), TTL 30 días | El enlace del correo debe durar; la one-time quedó como endurecimiento posterior. | Dev (adenda ronda 2) | Incidente de acceso o auditoría de credenciales. |
| Rate limit en memoria | `src/lib/rate-limit/memory-rate-limit.ts` usa `Map`; con N réplicas el límite es por proceso. | Dev / Ops | Réplicas > 1 o abuso del test-send. |
| `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` en UI viva | Sigue en `data/support.ts` y lo consumen `order-actions.tsx` / `create-ticket-modal.tsx`; el correo ya no lo usa. Fuera de esta spec. | `specs/admin-soporte` (A-4) | Cleanup A-4 de esa spec. |
| `accessToken` en `idempotency_keys.response` | Deuda preexistente (`create-order.ts:438,460`). | `specs/checkout` | Auditoría de secretos / próximo ciclo de checkout. |
| Links legales reales | El footer omite links muertos; no hay rutas ni contenido de Términos/Privacidad. | Dev / Legal | Publicación de Términos y Privacidad. |
| Proveedor transaccional (Resend/SES) | Hoy Gmail/Workspace; migrar es decisión de infra/costo. | Dev / Ops | Problemas de reputación o volumen. |
| Previews React Email vs renderer | Dos representaciones alineadas por los defaults; pueden derivar. | Dev | Deriva visual entre preview y envío. |
| Sin log de envíos por evento | Solo logs de job (`email.job.sent/dead/retry`); no se persiste el cuerpo (PII). | Dev | Auditoría de entregas. |
| `db/schema.sql` desfasado de `0021` antes de esta feature | **CERRADO 2026-12-13 (H-03).** Se regeneró junto con el dump canónico desde `0001`–`0023`; ya refleja `0021`/`0022`/`0023`. | Dev / Ops | — |
| `emails/credenciales-entrega-automatica.tsx` como alias | Se conserva para no borrar el preview histórico; 7 líneas. | Dev | Cuando el dev decida limpiar previews. |

---

## 5. AC-EM-22 — pendiente de firma del dev

**Qué falta hacer (manual, fuera de CI):**

1. **DNS del dominio `playnexstore.com`:** publicar SPF (un solo TXT, `v=spf1 include:_spf.google.com ~all`), DKIM 2048-bit en `google._domainkey` y DMARC en `_dmarc` (`p=none` con `rua` real; luego `quarantine` → `reject`). Ver `docs/email/deliverability.md` §3–5.
2. **Alias verificado en Google:** `pedidos@playnexstore.com` como “Enviar como” de la cuenta que autentica (`SMTP_USER`); sin alias verificado el `From` del dominio es spoofing.
3. **HELO/PTR:** `mail.playnexstore.com` debe resolver y ser el `SMTP_HELO`; el PTR lo controla Google.
4. **Variables de producción:** `NEXT_PUBLIC_APP_URL` cargada antes del build, y `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_HELO`, `SMTP_REPLY_TO` en el entorno de deploy (nombres en `.env.example` y `docs/ops/env-produccion.md`).
5. **Verificación externa:** enviar el test-send del Admin a `check-auth@verifier.port25.com` y a mail-tester; exigir `SPF=pass`, `DKIM=pass`, `DMARC=pass` con dominio alineado y spam score bajo. Guardar captura/texto del resultado.

**Dónde firmar:** en el recibo de la feature — la fila **AC-EM-22** de `specs/plantillas-correo/verify.md` (hoy `MANUAL DEL DEV`) pasa a `CUMPLE` con fecha y referencia a la evidencia; el sello del ciclo lo emite el dev con `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/plantillas-correo` y el recibo determinista se regenera con `npm run sdd:verify` (`.sdd/receipt.json`, gitignored). La línea final de este `archive.md` queda `PENDIENTE` hasta esa firma.

---

## 6. Estado de la rama

- **Base:** `1ce42ea` (`docs(specs): design y tasks de plantillas-correo (32 unidades, 9 PRs)`, spec sellada).
- **Commits:** 34 de implementación + 1 de cierre de documentación (`verify.md` + este `archive.md`) = **35 sobre la base**.
- **HEAD previo al archivo:** `3cad732` (`feat(admin): restaurar una versión del historial de plantillas`), ya publicado en `origin/feat/plantillas-correo`.
- **Veredicto:** `sdd-verify` **APTO PARA ARCHIVAR**; sin BLOQUEANTES ni ALTOS; H-01 cerrado; AC-EM-22 manual pendiente.
- **PR:** la rama está lista para revisión; queda abrir/actualizar el PR con el commit de cierre (en este entorno no hay `gh` instalado, así que el PR no se creó desde acá). No hay artefactos generados (`reports/`, `.sdd/`, dumps) trackeados ni incluidos en el commit.

---

Lectura: .cursor/rules/constitution.mdc (regla siempre activa, sin código de lectura)
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/project.mdc (regla siempre activa, sin código de lectura)
Lectura: .cursor/rules/engram.mdc (regla siempre activa, sin código de lectura)

## Aprobado por dev: PENDIENTE
