# Orden de apply — `admin-soporte` (Parte B)

> Secuencia para `sdd-apply`. Cada tarea es chica, verificable y deja el árbol verde.
> **Regla de oro:** no se reimplementa el chat (acciones tipadas, sin mensajes), no se toca `/cuenta/soporte-garantias`, no se toca el flujo base de `specs/acceso`.
> **No sellar** al terminar: `sdd-gate approve` es del dev.

## Precondiciones (gate de arranque)

- [ ] **P0.1** `specs/admin-soporte/spec.md` aprobada por el dev (checkpoint). Sin aprobación no se codea.
- [ ] **P0.2** Parte A aplicada al menos hasta **T1 (`maskEmail`)** y **T6 (moderación)**: B consume el helper y necesita que la suspensión exista para su AC de login.
- [ ] **P0.3** Confirmar el **siguiente número libre** de migración (`0016` es la última; E-1 reserva `0017`/`0018` en su rama). No fijar número en el artefacto.
- [ ] **P0.4** Confirmar que `login()` de `specs/acceso` es el vigente y que `audit_log` acepta el evento `auth.login_blocked` (esquema existente; sin migración).

---

## T1 — Soporte: capa de datos

- **Archivos:** `src/features/chat/` (data de conversaciones), `src/features/admin/application/list-admin-requests.ts` (o equivalente), DTO.
- **Qué:** extender `listForAdmin`/`listAdminRequests` con filtros opcionales `status`/`topic`/`q` exacto; `listAdminRequestsPage` ⇒ `{items,total}`; `countForAdmin` con los mismos filtros; `ORDER BY created_at DESC, id DESC`; `ChatAdminRequestDTO` con `clientAnonymized`/`closedByAnonymized` y masking vía `maskEmail`.
- **Tests (nivel 3):** filtros combinados, `q` exacto (código/email registrado/email invitado), total, orden con desempate, DTO sin hashes/tokens/IDs internos, masking.
- **Criterio de done:** `listAdminRequests` sigue devolviendo `items` (compatibilidad); tests verdes.

## T2 — Soporte: UI y navegación

- **Archivos:** `src/features/admin/components/admin-sidebar.tsx`, `src/app/(admin)/admin/conversaciones/page.tsx`, `admin-conversations-list.tsx`, `src/app/(admin)/admin/soporte/page.tsx`, `src/app/(admin)/admin/tickets/page.tsx`, `admin-soporte-view.tsx`, `data/admin.ts`/types.
- **Qué:** sidebar “Soporte” → `/admin/conversaciones`; `/admin/soporte` y `/admin/tickets` ⇒ `redirect`; eliminar `AdminSoporteView` y `adminMocks.supportTickets`; isla con filtros, total, paginación offset y “Cerrar solicitud” (endpoint existente).
- **Chequeos:** `rg "adminMocks" admin-soporte-view` ⇒ 0/archivo eliminado; `rg "Chat en vivo"` ⇒ 0; build + typecheck + lint.
- **Manual:** sidebar; filtros; cerrar solicitud; fila cerrada sin acción; estado vacío/error.

## T3 — Migración del índice + EXPLAIN

- **Archivos:** `db/migrations/<siguiente_libre>_entrega_chat_inbox_index.sql`; test de `pg_indexes`.
- **Qué:** `CREATE INDEX IF NOT EXISTS ix_conversations_admin_keyset ON conversations (created_at DESC, id DESC)` + `DROP INDEX` en down. Sin backfill.
- **Tests:** `pg_indexes` contiene el índice; `down` lo elimina; `EXPLAIN` p1 y `open+order_issue` usan el índice (sin Sort de 20k). Eliminar el índice manual `spec_ix_conversations_created` antes de verificar.
- **Criterio de done:** AC-SOP-07/AC-PERF-SOP-01 verdes.

## T4 — Vista del invitado

- **Archivos:** `src/app/(shop)/pedido/[token]/page.tsx`, `src/features/entrega/components/*` (bloque soporte), `src/features/chat/components/guest-support-panel.tsx` (nuevo).
- **Qué:** bloque “Soporte” con `delivery.support` (NULL oculta); con sesión, link a `/cuenta/soporte-garantias`; sin sesión, `GuestSupportPanel` con lista RSC (`listRequests` guest) y formulario `order_issue` que lee el token con `useParams()` y hace `POST /api/chat/conversations`; sin persistir el token; sin cierre/reembolso/mensajes.
- **Tests:** data path con token válido/ajeno/inválido, duplicado open, rate limit; IDOR (`CHAT_ORDER_ACCESS_DENIED`/`CHAT_NOT_PARTICIPANT`); `dynamic = "force-dynamic"` y `no-store`.
- **Manual:** incógnito en `/pedido/<token>`; abrir solicitud; recargar y verla; sesión iniciada ⇒ link a Cuenta; móvil/teclado.

## T5 — A-4 (contacto real)

- **Archivos:** `src/features/support/lib/support-channels.ts` (nuevo), `src/app/(shop)/soporte/page.tsx`, `src/features/support/components/*`, `data/support.ts`, componentes muertos (`account-support.tsx`, `create-ticket-modal.tsx`, `order-actions.tsx`, `order-confirmation-view.tsx`, `chat-coming-soon-modal.tsx`).
- **Qué:** `buildSupportChannels(contact)` puro; `/soporte` y `/pedido` construyen canales solo desde `getSupportContact`; `NULL` oculta; sin “Chat en vivo”; borrar placeholders y componentes muertos tras `rg` de consumidores; `/admin/configuracion` no se toca.
- **Tests:** unit `buildSupportChannels`; `rg` de placeholders ⇒ 0.
- **Criterio de done:** AC-A4-01..03 y AC-CHAT-01 verdes.

## T6 — C-4 (copy de errores de Cuenta)

- **Archivos:** `src/features/cuenta/lib/account-error-copy.ts` (nuevo), `src/features/cuenta/components/password-form.tsx`, `password-reset-form.tsx`.
- **Qué:** `accountErrorCopy(code)` con el mapa de §5.4; reemplazar los 3 `problem.detail`; guardar `errorCode` y pasar `showError={errorCode === "CAPTCHA_FAILED"}`; nunca `detail`.
- **Tests:** unit del mapa (cada código; desconocido ⇒ genérico); `rg "problem\\.detail"` ⇒ 0 en los 3 sitios.
- **Criterio de done:** AC-ERR-01..03 verdes.

## T7 — Login de cuenta suspendida (uniforme + tiempo + auditoría)

- **Archivos:** `src/lib/auth/login.ts`, helper de auditoría (`audit_log`), tests de acceso (`tests/acceso/*`), copy de `auth-pages` (sin cambios de mensaje).
- **Qué:**
  - Mantener `INVALID_CREDENTIALS` uniforme para suspendido/eliminado/inexistente/password incorrecta.
  - **Uniformidad temporal:** ejecutar verificación de password (o trabajo equivalente) también en el camino bloqueado; sin `setTimeout` cosmético.
  - **Auditoría durable:** insertar `audit_log(action='auth.login_blocked', actor_type='user', actor_user_id, entity_type='user', entity_id, ip)` **solo** para usuario conocido suspendido/eliminado, después del rate limit; sin PII; fallo de audit no cambia la respuesta (va al sink).
  - No agregar `ACCOUNT_SUSPENDED`/`USER_SUSPENDED`.
- **Tests:** suspended vs bad password vs unknown ⇒ respuesta pública idéntica; spy demuestra que el camino bloqueado invoca `verifyPassword`; fila de audit presente una vez y sin PII; rate limit antes; fallo de audit no altera la respuesta.
- **Coordinación:** si `specs/acceso` reclama el cambio, se registra como enmienda allí; esta spec no duplica el flujo. No se sella `specs/acceso` acá.
- **Criterio de done:** AC-ACC-01..04 verdes; `rg "ACCOUNT_SUSPENDED|USER_SUSPENDED"` ⇒ 0.

## T8 — Evidencia EXPLAIN

- **Qué:** re-medir conversaciones p1/offset/filtro, solicitudes por pedido y búsqueda exacta con los volúmenes declarados; registrar planes/tiempos en el recibo de verify. **No** crear índices extra; `ix_orders_admin_keyset` sigue fuera.
- **Criterio de done:** AC-PERF-SOP-01..03 con evidencia.

## T9 — Gates y cierre

- [ ] `npm run build` + typecheck + lint.
- [ ] Tests nivel 3 de chat/soporte/acceso verdes.
- [ ] Chequeos estáticos de §9 del spec en 0.
- [ ] `git status` sin cambios fuera de lo planificado; migración con `down`.
- [ ] **No** correr `sdd-gate approve`; **no** escribir “Aprobado por dev”.

---

## Dependencias y orden

```
P0 → T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 → T9
                         └─ T4/T5 necesitan T1 (lectura) y A-T1 (maskEmail)
                         └─ T7 necesita A-T6 (suspensión) y specs/acceso vigente
```

- **T3 no bloquea T2** (la UI puede listar sin el índice; el índice se mide y se agrega en T3).
- **T5 antes de T4** en lo que respecta al helper `buildSupportChannels`; si se hace al revés, `/pedido` puede duplicar la construcción de canales (prohibido).
- **T7 es el único que toca `src/lib/auth/**`**: revisar con el owner de Acceso y no sellar esa spec por este cambio.
