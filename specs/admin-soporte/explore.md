# Explore — `admin-soporte` (Parte B: soporte + chat de invitado + errores de Cuenta)

> Fase: **sdd-explore** · Proyecto: PlayNexStore `ecommerce` · Fecha: 2026-12-12
> Base: `origin/spec/admin-real` @ `92c432f` (ancestro `origin/main` @ `57e3abd`). Worktree aislado: `/root/proyectos/playnex-spec-admincore`.
> Origen: **split de `specs/admin-real`** (decisión del dev §15.4). Este explore cubre **solo la Parte B**; la Parte A vive en `specs/admin-core`.
> **Esta fase no modifica código de la app.** Única escritura: este archivo. No se corrieron seeds ni escrituras en la BD.
> Fuentes: `specs/admin-real/{explore,spec}.md`, `specs/entrega-chat`, `specs/cuenta`, `specs/acceso`, y verificación directa en `src/**`.

---

## Memoria previa consultada

- **Engram (proyecto `playnexstore`):** `mem_context` (sesión 2026-12-09, 166 observaciones) y `mem_search "admin-core clientes moderacion FX revendedor"` (sin coincidencias directas). Memoria relevante: “Split admin-real en admin-core y admin-soporte” (decisión §15.4).
- **Repo:** `specs/admin-soporte` depende de `maskEmail` extraído en Parte A (`src/lib/pii/mask-email.ts`) y de la moderación de clientes; la fuente de verdad es el código + `spec.md`, no la memoria.

---

## 0. Hallazgos que cambian el scope (leer primero)

1. **Soporte no necesita tablas nuevas.** No existe tabla `tickets`. El soporte real son **solicitudes tipadas** en `conversations` (+ `refunds`). `/admin/conversaciones` ya es real (`src/app/(admin)/admin/conversaciones/page.tsx:31-55`); `/admin/soporte` es mock y `/admin/tickets` redirige al mock. Dar UI a Soporte = **retirar el mock, apuntar el sidebar a la bandeja real y agregar filtros/cierre**, no crear backend.
2. **“Chat” es acción tipada, no hilo.** `specs/entrega-chat` fija `conversations.topic ∈ {manual_request, order_issue, general}` + nota ≤280; el flujo cliente **no escribe `messages`**. La vista del invitado es **crear + listar** solicitudes `order_issue`.
3. **El token de conversación no se recupera.** `create-request.ts` solo entrega `accessToken` al crear; `listRequests` no lo devuelve. Por eso el invitado **no** puede cerrar/reembolsar una solicitud previa tras recargar. Queda v1.1 con contrato nuevo (D7 heredada).
4. **`/pedido/[token]` no pinta soporte.** El RSC ya recibe `view.support` (`get-order-delivery-view.ts`), pero no lo muestra; no hay formulario ni lista de solicitudes. El backend de invitado ya existe (`listRequests` con `viewer.kind==="guest"`, `POST /api/chat/conversations` con `orderToken`).
5. **A-4: el lector real existe; el placeholder vive en código muerto.** `getSupportContact` lee `store_settings`; `/soporte` ya lo usa, pero sigue mapeando `supportMocks.channels` e incluye el canal mock “Chat en vivo — próximamente”. `data/support.ts` conserva `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` y `SUPPORT_EMAIL` de ejemplo en componentes sin ruta.
6. **C-4: 3 sitios con `detail`.** `password-form.tsx:45`, `password-reset-form.tsx:41` y `:137`. `TurnstileSlot` compara el **mensaje** con `"CAPTCHA_FAILED"` (`showError={errorMessage === "CAPTCHA_FAILED"}`), lo que se rompe al dejar de mostrar `detail`.
7. **Login de suspendido: uniforme en el mensaje, con dos huecos.** `src/lib/auth/login.ts` ya devuelve `INVALID_CREDENTIALS` para `status !== 'active'`/`deleted_at`, y la UI mapea por `code` (`authActionMessage`), así que **no revela el estado en el copy**. Pero: (a) retorna **antes** de verificar la contraseña, lo que deja una **diferencia de tiempo** frente a “contraseña incorrecta” de una cuenta activa; (b) el evento `login_failed` va solo a `console.info`, **no** a `audit_log` durable. `specs/acceso` AC-S5.2 exige el mismo `code`; no exige explícitamente tiempo ni auditoría durable → esta Parte B los cierra.
8. **Migración de conversaciones.** No existe índice que cubra `ORDER BY created_at DESC, id`; `ix_conversations_inbox (last_message_at DESC) WHERE status='open'` no sirve (las solicitudes tipadas no escriben `last_message_at`). Migración aditiva: siguiente libre (`0016` es la última; E-1 reserva `0017`/`0018` en su rama).
9. **`maskEmail` se extrae en Parte A.** Esta parte lo consume para enmascarar emails en la bandeja y en los DTOs; no lo reimplementa.

---

## Propiedades del cambio

| Propiedad | Pregunta | Respuesta (evidencia) |
|---|---|---|
| **Reversible** | ¿Se vuelve atrás con un revert? | **Sí.** Migración aditiva con `down`; sin backfill. |
| **Quién consume** | ¿Dependencia externa? | **No.** Panel admin + comprador invitado + `/soporte`; APIs internas. |
| **Cuándo corre** | ¿Sin humano? | **No.** Render y acciones; sin cron/polling. |
| **Volumen** | Filas hoy / 12 meses | `conversations` 20k sintéticas (benchmark); 100k pedidos declarados. |
| **Dinero / auth / PII** | ¿Toca? | **Sí**: token de invitado (acceso), emails/PII, reembolsos (solo lectura), login (auth). |
| **Infra** | ¿Migración/deploy? | **Sí**: un índice aditivo; sin cambio de arranque. |

**Nivel de riesgo: ALTO.** Token de acceso del invitado, PII, autenticación y datos de pedidos.

---

## Blast radius (codegraph)

- **`createRequest`** (`src/features/chat/application/create-request.ts`) → `POST /api/chat/conversations`; tests `tests/chat/*`. Consumidor de UI: **ninguno** hoy.
- **`listRequests`** (`list-requests.ts`) → `/cuenta/soporte-garantias`, `GET /api/chat/conversations`, tests; la vista invitada lo consumirá.
- **`closeRequest`** (`close-request.ts`) → `POST /api/chat/conversations/[id]/close`.
- **`listAdminRequests`/`listForAdmin`** (`conversations.ts`) → `/admin/conversaciones`; se extiende con filtros/total.
- **`getSupportContact`** (`src/features/entrega/data/settings.ts`) → `/pedido/[token]`, `/soporte`, API de pedido; ya está en la cadena, falta pintarlo.
- **`login`** (`src/lib/auth/login.ts`) → `runLoginAction` (`auth-core.ts`), `login-form.tsx`; tests de acceso.
- **`defaultTitleForCode`** (`src/lib/errors/codes.ts`) → 167 símbolos; **usarlo desde Cuenta es aditivo**, no modificarlo.
- **`maskEmail`** (extraído en A a `src/lib/pii/mask-email.ts`) → admin y chat.

---

## A) Rutas y superficies (Parte B)

| Ruta | Hoy | Evidencia | Estado |
|---|---|---|---|
| `/admin/conversaciones` | Bandeja real `listAdminRequests` (offset), **fuera del sidebar** | `src/app/(admin)/admin/conversaciones/page.tsx:31-55` | **REAL**, sin filtros/índice |
| `/admin/soporte` | `AdminSoporteView` mock de tickets inventados | `admin-soporte-view.tsx:69,106` | **MOCK** |
| `/admin/tickets` | Redirect a `/admin/soporte` | `src/app/(admin)/admin/tickets/page.tsx` | Alias legacy al mock |
| Sidebar | “Tickets de soporte” → `/admin/soporte` | `admin-sidebar.tsx:74-77` | **Mal apuntado** |
| `/pedido/[token]` | Entrega; sin contacto ni solicitudes | `src/app/(shop)/pedido/[token]/page.tsx:59-84` | **Falta** |
| `/soporte` | Canales desde settings + canales mock | `src/app/(shop)/soporte/page.tsx:24-48` | **Parcial** (mock “Chat en vivo”) |
| `/cuenta` forms | 3 sitios con `detail` | `password-form.tsx:45`, `password-reset-form.tsx:41,137` | **C-4 abierto** |
| Login | `INVALID_CREDENTIALS` uniforme para suspendido | `src/lib/auth/login.ts:74-79`; `authActionMessage` | **Parcial** (tiempo + audit durable) |

---

## B) Datos reales disponibles

### B.1 Soporte
- `conversations` (topic/status/note/closed_by_type/access_token_hash) + `refunds`. `messages` existe pero el flujo cliente no la escribe.
- `listForAdmin` ordena `created_at DESC` sin desempate y pagina por `offset` (limit 20); sin filtros ni total.
- `ChatAdminRequestDTO` ya trae `clientEmail`, `orderCode`, `closedByType/Email`, refund; falta masking de anonimizados y flag `clientAnonymized`/`closedByAnonymized`.
- Cierre: `POST /api/chat/conversations/[id]/close` (admin viewer) ya existe, idempotente y auditado.

### B.2 Invitado
- `listRequests(db,{viewer:{kind:"guest",token}})` valida el token del pedido y lista por `order_id`.
- `POST /api/chat/conversations` acepta `{topic:"order_issue", note, orderToken}`; crea con `ON CONFLICT DO NOTHING` (idempotente si ya hay `open`); rate limit 10/min.
- `getOrderDeliveryView` ya incluye `view.support` (`SupportContact`); el RSC de `/pedido/[token]` lo recibe.
- No hay componente de UI; no hay recuperación de `accessToken`; no hay cierre/reembolso de invitado en v1.

### B.3 A-4
- `getSupportContact(db)` → `{email, whatsapp}` desde `store_settings`; `NULL` = ocultar.
- `/soporte` arma `wa.me/<dígitos>` y `mailto:` pero parte de `supportMocks.channels`; el canal “Chat en vivo” es mock.
- Placeholders en `data/support.ts` y componentes muertos (`account-support.tsx`, `create-ticket-modal.tsx`, `order-actions.tsx`, `order-confirmation-view.tsx`) sin ruta/consumidor.
- El admin ya edita `support_email`/`support_whatsapp` en `/admin/configuracion` (AC-CFG-6); **no se re-especifica**.

### B.4 C-4 / errores de Cuenta
- `AccesoError` incluye `code`, `title?`, `detail?`, `correlationId`, `fields?`.
- `DEFAULT_TITLES` + `defaultTitleForCode` existen, pero son copy de admin; Cuenta necesita un mapa propio de producto.
- Los 3 formularios renderizan `problem.detail`; `TurnstileSlot` compara el mensaje con un código.

### B.5 Login suspendido
- `login()` busca el usuario; si `!user || deleted_at || status !== 'active' || !isSessionRole(role)` → `logSecurityEvent` + `INVALID_CREDENTIALS` (uniforme).
- `logSecurityEvent` local escribe `console.info(JSON)`; no hay `audit_log`.
- La UI (`login-form.tsx:284`) usa `authActionMessage(error.code)`; **no** renderiza `detail`. El copy uniforme ya es correcto.
- `specs/acceso` AC-S5.2 fija el mismo `code` para suspended/soft-deleted; AC-S5.1 (enmienda) menciona “mismo perfil de tiempo” para `password_hash NULL`, pero **no** para suspendidos.

---

## C) Filtros, paginación y EXPLAIN

| Lista | Shape | Índice | Medición (benchmark `admin-real` §9.3) |
|---|---|---|---|
| Conversaciones admin | offset, `status`/`topic`/`q` exacto, `ORDER BY created_at DESC, id DESC`, 20/pág, total | **Falta** `ix_conversations_admin_keyset (created_at DESC, id DESC)` | p1 con índice: 0,04 ms; offset 10k: 1,75 ms; filtro: 0,02 ms; count 20k: 1,8 ms |
| Solicitudes de un pedido | `WHERE order_id=$1 ORDER BY created_at DESC` | `ix_conversations_order` (existe) | 0,03 ms |
| Búsqueda exacta soporte | `public_code`/email | claves + filtro | con match 0,19 ms; sin match 20k: 16 ms |

**Migración:** aditiva, siguiente libre. `0016` es la última; E-1 reserva `0017`/`0018` en su rama. Nombre definitivo: `ix_conversations_admin_keyset`. `down` la elimina.

---

## D) Riesgo y tests actuales

| Flujo | Nivel actual | Requerido |
|---|---|---|
| `createRequest`/`listRequests`/`closeRequest` | **3** (`tests/chat/*`, PG real) | 3 |
| `listAdminRequests` | **3** (backend) | 3 (filtros/total/DTO) |
| UI soporte | **0** | 3 en cierre, 2 en listado |
| Vista invitado (UI) | **0** | 2-3 (data path + IDOR) |
| `getSupportContact` | **3** | 2 (página sin test) |
| C-4 copy | **0** | 2 (unit del mapa) |
| Login | **3** (`tests/acceso/*`) | 3 + AC suspendido (tiempo/audit) |

**Deuda principal:** UI sin tests; se cubre con build + revisión + recorrido manual (D15 heredada), declarado.

---

## E) Patrón del proyecto a respetar

- RSC con authz + isla cliente; acciones admin por `runAdminMutation`/`runAdminRead`; cierre por Route Handler existente con cookie admin.
- `numeric` como string; fechas ISO; DTOs con allowlist; `note` como texto (sin `dangerouslySetInnerHTML`).
- `force-dynamic` en páginas con token/sesión; `no-store` en APIs con token.
- Errores: `code` + `correlationId`; **nunca** `detail` al usuario.
- `src/lib/**` no importa `src/features/**`.

---

## Flujos conectados (contrato de salida)

| Flujo | ¿Se toca? | Test hoy | Nivel |
|---|---|---|---|
| `POST /api/chat/conversations` | **Sí** (UI invitado) | Sí | 3 / 3 |
| `GET /api/chat/conversations` | **Sí** (lista invitado) | Sí | 3 / 3 |
| `POST /api/chat/conversations/[id]/close` | **Sí** (cierre admin) | Sí | 3 / 3 |
| `listAdminRequests` | **Sí** (filtros/total) | Sí | 3 / 3 |
| `getSupportContact` | **Sí** (pintar en `/pedido` y `/soporte`) | Sí | 3 / 2 |
| `login` | **Sí** (uniformidad + audit) | Sí | 3 / 3 |
| `defaultTitleForCode` | **Sí** (se consume; no se modifica) | Sí | 2 / 2 |
| `maskEmail` | **Sí** (consumo) | No (unit en A) | 2 / 2 |

> **Candidato #1 a romperse en silencio:** la vista del invitado si asume que el `accessToken` “está” para cerrar/reembolsar; el contrato no lo recupera. Se limita a crear + listar. Le sigue el cierre de soporte: si la isla llama sin cookie admin, el 403 debe verse, no romper la página.

---

## Deuda visible (para que el dev decida, no se escribe acá)

1. UI sin tests de soporte/invitado (nivel 0).
2. Cierre/reembolso del invitado: requiere token recuperable o contrato nuevo (v1.1).
3. Rate limit en memoria (C-3) afecta create/close/refund en multi-instancia.
4. Búsqueda de soporte exacta; parcial/trigram = v1.1.
5. `messages.kind='credential'` sin emisor/lector; v1.1.
6. Placeholder de soporte en `data/support.ts` y componentes muertos.
7. Auditoría durable del login suspendido no existe hoy (solo consola).
8. `ix_orders_admin_keyset` fuera (dueño `specs/admin` G-5).

---

## NO VERIFICADO

- Volumen real de `conversations` (benchmark 20k sintético).
- Si “chat invitado” debe incluir mensajes/respuestas (hoy no; requiere backend nuevo).
- Si el dev quiere que el cierre de soporte sea por Server Action en vez del Route Handler existente (hoy se reutiliza el endpoint).
- Si el `audit_log` de `auth.login_blocked` debe escribir en la misma conexión que el login o en un job; se decide en design/apply con el owner de Acceso.
- Si E-1 ya está en `main` al momento del apply (define `0017` vs `0019`).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
