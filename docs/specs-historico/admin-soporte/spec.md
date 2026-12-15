# Spec — `admin-soporte` (Parte B: soporte + chat de invitado + errores de Cuenta)

> Feature: `admin-soporte` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-12
> Base: `origin/spec/admin-real` @ `92c432f` (ancestro `origin/main` @ `57e3abd`). Worktree: `/root/proyectos/playnex-spec-admincore`.
> **Origen:** split de `specs/admin-real` por decisión del dev **§15.4** (partir en dos). Esta es la **Parte B**; la **Parte A** (productos, clientes, FX) vive en `specs/admin-core`.
> Evidencia del repo: `specs/admin-soporte/explore.md`.
> **Estado: PENDIENTE DE APROBACIÓN DEL DEV. NO sellada.** Esta sesión no toca `src/**`, no corre `sdd-gate approve` ni escribe “Aprobado por dev”.
> **Depende de Parte A** para `maskEmail` (`src/lib/pii/mask-email.ts`) y para que exista la suspensión de clientes (AC de login suspendido).

---

## Paths en scope

- `src/features/admin/**`
- `src/features/support/**`
- `src/features/chat/**`
- `src/features/entrega/**`
- `src/features/auth-pages/**`
- `src/features/cuenta/**`
- `src/lib/pii/**`
- `src/app/(admin)/admin/**`
- `src/app/(shop)/soporte/**`
- `src/app/(shop)/pedido/**`
- `src/app/api/chat/**`
- `data/admin.ts`
- `data/admin.types.ts`
- `data/support.ts`
- `data/support.types.ts`
- `db/migrations/**`
- `tests/admin/**`
- `tests/acceso/**`
- `tests/cuenta/**`
- `specs/admin-soporte/**`

## 0. Regla de lectura: “chat” en este repo NO es un hilo de mensajes

`specs/entrega-chat` define **solicitudes tipadas** (`conversations.topic ∈ {manual_request, order_issue, general}` + `note ≤ 280`). El flujo de cliente **no escribe `messages`**; no hay composer libre, respuestas ni polling. En esta spec, “vista de chat del invitado” significa:

- **crear** una solicitud `order_issue` desde `/pedido/[token]`;
- **listar** las solicitudes de ese pedido con estado y reembolso asociado;
- **no** hay cierre, reembolso, mensajes ni “chat en vivo” para el invitado en v1.

El contacto real (WhatsApp/email de `store_settings`) es el canal; la solicitud registra el caso. La distinción es vinculante para UI y copy.

---

## 1. Problema y evidencia (Parte B)

### 1.1 Soporte es una maqueta; la bandeja real está escondida
`/admin/soporte` muestra “tickets” inventados (`admin-soporte-view.tsx:69,106`); `/admin/tickets` redirige a ese mock. **No existe tabla `tickets`**: el soporte real son `conversations`. `/admin/conversaciones` ya es real (`admin/conversaciones/page.tsx:31-55`) pero **no está en el sidebar** (el ítem “Tickets de soporte” apunta al mock).

### 1.2 El invitado no ve soporte ni solicitudes
`/pedido/[token]` resuelve pedido y entrega, pero **no** muestra contacto ni solicitudes (`page.tsx:59-84`). El backend ya soporta al invitado (`listRequests` con viewer `guest`; `POST /api/chat/conversations` con `orderToken`). No hay UI. El token de conversación solo se entrega al crear y no se recupera: **no hay cierre/reembolso del invitado**.

### 1.3 A-4: contacto real en `/soporte`, ausente en `/pedido`, placeholder en código muerto
`getSupportContact` lee `store_settings`; `/soporte` ya lo usa pero parte de `supportMocks.channels` e incluye “Chat en vivo — próximamente”. `/pedido` ya recibe `view.support` pero no lo pinta. `data/support.ts` conserva `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` y `SUPPORT_EMAIL` de ejemplo en componentes sin ruta.

### 1.4 C-4: `detail` crudo en Cuenta
Tres sitios renderizan `problem.detail`: `password-form.tsx:45`, `password-reset-form.tsx:41` y `:137`. `TurnstileSlot` compara el **mensaje** con `"CAPTCHA_FAILED"`, comparación que se rompe al dejar de mostrar `detail`.

### 1.5 Login de cuenta suspendida: mensaje uniforme, pero sin auditoría durable ni uniformidad temporal
`login()` ya responde `INVALID_CREDENTIALS` para `status !== 'active'`/`deleted_at`, y la UI mapea por `code` (no muestra el estado). Pero:
- retorna **antes** de verificar la contraseña ⇒ diferencia de tiempo frente a “contraseña incorrecta” de una cuenta activa;
- el evento `login_failed` va solo a `console.info`, **no** a `audit_log`.

`specs/acceso` AC-S5.2 exige el mismo `code`; esta spec agrega **uniformidad temporal** y **auditoría durable** sin re-especificar el login.

---

## 2. Objetivos / No objetivos

### Objetivos
1. Convertir “Soporte” en la bandeja real de `conversations`: sidebar, redirects, filtros server-side, total y cierre.
2. Retirar el mock de tickets y su alias legacy; una sola fuente de verdad.
3. Dar al invitado contacto real y panel de **crear + listar** solicitudes en `/pedido/[token]`.
4. Cerrar A-4: canales reales en `/soporte` y `/pedido`, sin `TU_NUMERO` ni “chat en vivo” falso; retirar código muerto.
5. Cerrar C-4: los formularios de Cuenta mapean `code` a copy; nunca `detail`; Turnstile por código.
6. Cerrar el login de cuenta suspendida: **mensaje uniforme** que no revela el estado, **mismo perfil de tiempo** y **auditoría durable**.
7. Medir con `EXPLAIN` la bandeja y agregar **solo** el índice demostrado.

### No objetivos
- Productos, clientes y FX: **Parte A** (`specs/admin-core`).
- Mensajes/respuestas, adjuntos, notificaciones, emails.
- Cierre/reembolso del invitado (requiere token recuperable o contrato nuevo; v1.1).
- Reimplementar login/sesión: se consume `specs/acceso`.
- Reembolsos/pedidos/dashboard/proveedores/antifraude.

---

## 3. Decisiones (D)

| ID | Decisión | Por qué |
|---|---|---|
| **D1** | Soporte real = `conversations` + `refunds`. **No** se crea tabla `tickets` ni se resucita el mock. | No existe `tickets`; Entrega-Chat ya cubre el caso. |
| **D2** | `/admin/soporte` y `/admin/tickets` redirigen a `/admin/conversaciones`; el sidebar dice “Soporte” y apunta a la bandeja real. Se elimina `AdminSoporteView` y su data mock. | Una sola fuente de verdad; evitar dos pantallas de soporte. |
| **D3** | La vista del invitado es **crear + listar** solicitudes `order_issue`. **No** incluye cierre ni reembolso. | El token de conversación solo se entrega al crear y no se recupera; mensajes no existen. v1.1. |
| **D4** | Si hay sesión en `/pedido/[token]`, no se muestra el formulario de invitado: se enlaza a `/cuenta/soporte-garantias`. | Evita crear una solicitud con viewer `user` sin `orderId`; respeta la superficie de Cuenta. |
| **D5** | El token del pedido se lee en el cliente con `useParams()` al enviar; **no** se pasa como prop, no se renderiza, no se guarda en `sessionStorage`/`localStorage`. | El token ya está en la URL; no ampliar su exposición ni persistirlo. |
| **D6** | A-4 usa `store_settings` como única fuente; `NULL` = canal oculto. Se elimina el canal mock “Chat en vivo” y los placeholders. | Ya implementado en `/soporte`; el placeholder es el único dato falso. |
| **D7** | C-4 usa un mapa local `code → copy` en `src/features/cuenta/lib/account-error-copy.ts`; código conocido → copy específico; resto (incluido `INTERNAL_ERROR`) → genérico. Nunca `detail` ni `defaultTitleForCode` (copy de admin). | `detail` es de negocio, no para el usuario; el copy de Cuenta es de producto. |
| **D8** | Bandeja de conversaciones por **offset** (20/pág) con `ORDER BY created_at DESC, id DESC`; filtros `status`/`topic`/`q` exacto; total visible. | Medido: 0,04 ms p1 con índice; offset 10k 1,75 ms. No se agrega keyset no demostrado. |
| **D9** | Migración aditiva **solo** `ix_conversations_admin_keyset (created_at DESC, id DESC)` con `down`. **No se fija número:** siguiente libre al apply (E-1 reserva 0017/0018 en su rama). | La numeración es recurso compartido; fijar `0017` colisiona con E-1. |
| **D10** | `maskEmail` se consume de `src/lib/pii/mask-email.ts` (extraído en Parte A). | `features/chat` no puede importar `features/admin`. |
| **D11** | Verificación de UI por build + datos/acciones nivel 3 + chequeos estáticos + recorrido manual; **no** RTL/Playwright. | No hay infra de tests de componentes; deuda declarada. |
| **D12** | Cierre de soporte reutiliza `POST /api/chat/conversations/[id]/close` (cookie admin); no se crea endpoint nuevo. | Ya existe, es idempotente y audita. |
| **D13** | **Login suspendido:** la respuesta es `INVALID_CREDENTIALS` **uniforme** (mismo code/shape/copy que contraseña incorrecta y email inexistente), con **mismo perfil de tiempo** (verificación de password equivalente aun cuando el estado bloquea), y emite **auditoría durable** `auth.login_blocked`. No se agrega un código que nombre el estado. | Regla del dev: el mensaje no revela el estado, con auditoría. Un código nuevo (“suspendido”) sería una fuga. |
| **D14** | La auditoría durable de `auth.login_blocked` se escribe **solo** cuando el email resuelve a un usuario suspendido/soft-deleted (no para email inexistente), después del rate limit, con `actor_user_id`, `ip`, `action`, `entity_type='user'`, `entity_id`; sin email/nombre/password/token. Si la escritura falla, la respuesta **no cambia** y el fallo va al sink de seguridad. | Evita flooding/noise y no convierte la auditoría en un oráculo ni en un apagón de login. |
| **D15** | Los errores de soporte/invitado reutilizan `CHAT_*` existentes; no se agregan códigos nuevos. | El contrato ya distingue acceso, tema, rate limit, cerrada y no-participante. |
| **D16** | Las mutaciones nuevas de admin (cierre por endpoint) y las de lectura usan el patrón existente; no se agregan Server Actions para cierre. | Menor superficie; el endpoint ya valida admin. |

---

## 4. Alcance MoSCoW

### Must
- **Soporte**: sidebar y redirects a `/admin/conversaciones`; bandeja real con filtros `status`/`topic`/`q` exacto, paginación offset, total y cierre de solicitud abierta; sin tickets inventados.
- **Invitado**: contacto real y panel de solicitudes (listar + crear `order_issue`) en `/pedido/[token]`.
- **A-4**: `/soporte` y `/pedido` con canales reales; eliminar `TU_NUMERO`, `SUPPORT_EMAIL` de ejemplo y el canal “Chat en vivo”; componentes muertos.
- **C-4**: los 3 sitios de Cuenta sin `detail`; `CAPTCHA_FAILED` por código.
- **Acceso**: login de suspendido uniforme (mensaje + tiempo) con auditoría durable.
- **Performance**: índice de conversaciones; evidencia EXPLAIN.

### Should
- Email del cliente enmascarado y badge “Anonimizado” en la bandeja; `closedByEmail` enmascarado si corresponde.

### Could (v1.1)
- Cierre de solicitud por invitado (token recuperable o cierre por token de pedido).
- Reembolso por ítem desde el invitado.
- Búsqueda parcial de soporte (`pg_trgm`).
- Mensajes/respuestas en la solicitud.

### Out
Ver §11.

---

## 5. Superficies y comportamiento

### 5.1 `/admin/conversaciones` (RSC + isla)

- **Sidebar:** ítem `soporte` con label “Soporte” y `href="/admin/conversaciones"` (mismo icono).
- `/admin/soporte/page.tsx` ⇒ `redirect("/admin/conversaciones")`; `/admin/tickets/page.tsx` ⇒ idem.
- Se elimina `AdminSoporteView` y `adminMocks.supportTickets`; tras borrar las 3 vistas, `rg "data/admin"` y, si no queda consumidor, se elimina el archivo/types; si queda, se retira solo lo muerto (`supportTickets` y helpers).
- Página `force-dynamic`; `searchParams`: `status`, `topic`, `q`, `offset`.
- `listAdminRequestsPage` (nueva) devuelve `{items,total}`; `listAdminRequests` sigue devolviendo `items` para compatibilidad de tests.
- Filtros: `status` (`open|closed`), `topic` (`manual_request|order_issue|general`), `q` **exacto** (código de pedido o email). Hint: “Código o email exacto”.
- Orden `created_at DESC, id DESC`; 20/página; “Anterior/Siguiente” preservando filtros; total visible.
- Tarjeta: tema, estado, email del cliente (enmascarado si anonimizado), código de pedido, nota (texto plano), reembolso asociado (estado, monto BOB, destino), abierta el, quién/cuándo cerró. Sin IDs internos ni hashes.
- “Cerrar solicitud” en filas `open`: confirmación; `POST /api/chat/conversations/[id]/close` (cookie admin); al éxito toast + refresh. Filas cerradas: solo lectura, sin reabrir.
- No hay “responder”, adjuntos ni composer.

### 5.2 `/pedido/[token]` (invitado)

- `export const dynamic = "force-dynamic"`.
- Después de `OrderDeliverySection`, bloque **“Soporte”**: email y/o WhatsApp desde `delivery.support`; `NULL` oculta. Si ambos `NULL`: “El canal de soporte no está configurado todavía.”
- Si hay sesión: no se muestra el formulario; link “Ver mis solicitudes” a `/cuenta/soporte-garantias`.
- Sin sesión: `GuestSupportPanel` (isla cliente):
  - Título “Solicitudes de este pedido”.
  - Lista inicial server-side (`listRequests` con token) con estado, fecha, nota y reembolso si existe; máximo 20; sin “cargar más” en v1.
  - Vacío: “Todavía no abriste una solicitud.”
  - Formulario: textarea (1..280), botón “Abrir solicitud”; `topic` fijo `order_issue`; al enviar lee el token con `useParams()` y hace `POST /api/chat/conversations`.
  - `201`: reset, toast, `router.refresh()`; si la respuesta trae una solicitud abierta existente (`accessToken:null`), se muestra sin duplicar.
  - Sin cierre, reembolso, mensajes ni adjuntos.
- La lista se obtiene en el RSC; si falla, bloque de error suave (“No pudimos cargar tus solicitudes”) sin tumbar la entrega.
- El panel no recibe el token por props ni lo escribe en el DOM.

### 5.3 A-4 — contacto de soporte

- `/soporte`: construir canales **solo** desde `getSupportContact`; WhatsApp `https://wa.me/<dígitos>` si existe, email `mailto:` si existe. Sin tarjeta “Chat en vivo”. Si no hay ninguno: “Todavía no hay canales configurados.”
- Extraer `buildSupportChannels(contact)` a `src/features/support/lib/support-channels.ts` (puro): `{whatsappHref|null, emailHref|null}`, normaliza el teléfono a dígitos. Lo consumen `/soporte` y `/pedido/[token]`.
- Eliminar de `data/support.ts`: `WHATSAPP_PHONE_NUMBER`, `WHATSAPP_PREFILL_MESSAGE`, `buildWhatsAppHref`, `SUPPORT_EMAIL`, `SUPPORT_HOURS`, y el canal mock que los usa (`supportMocks.channels`).
- Eliminar los componentes muertos que los importan: `account-support.tsx`, `create-ticket-modal.tsx`, `order-actions.tsx`, `order-confirmation-view.tsx` (verificar con `rg` que no tengan consumidores antes de borrar).
- Retirar la rama “live-chat”/`action` de `support-channels-section.tsx` y `support-channel-card.tsx`; borrar `chat-coming-soon-modal.tsx`.
- `/admin/configuracion` (AC-CFG-6) **no se toca**: ya edita `support_email`/`support_whatsapp`.

### 5.4 C-4 — errores de Cuenta

- Nuevo helper puro `accountErrorCopy(code: string | undefined): string` en `src/features/cuenta/lib/account-error-copy.ts`; siempre devuelve un mensaje humano.
- Reemplazar los 3 `problem.detail` por `accountErrorCopy(problem.code)`; guardar `problem.code` en estado (`errorCode`) para que `TurnstileSlot` reciba `showError={errorCode === "CAPTCHA_FAILED"}` (nunca comparando el mensaje).
- Mapa mínimo:

| Código | Copy |
|---|---|
| `CURRENT_PASSWORD_INVALID` | “La contraseña actual no es correcta.” |
| `PASSWORD_POLICY_VIOLATION` | “La contraseña debe tener entre 8 y 128 caracteres.” |
| `TOKEN_INVALID` | “El enlace es inválido o ya venció. Pedí uno nuevo.” |
| `CAPTCHA_FAILED` | “No pudimos verificar que no sos un robot. Intentá de nuevo.” |
| `RATE_LIMITED` | “Hiciste demasiados intentos. Esperá un momento y volvé a probar.” |
| `UNAUTHENTICATED` | “Tu sesión venció. Iniciá sesión de nuevo.” |
| `INTERNAL_ERROR` / desconocido | “No pudimos completar la operación. Probá de nuevo en unos minutos.” |

- Prohibido renderizar `problem.detail`, `problem.title` o el `code` al usuario final.

### 5.5 Acceso — login de cuenta suspendida

- **Respuesta uniforme:** una cuenta `suspended` o soft-deleted que intenta login por contraseña recibe el **mismo** `INVALID_CREDENTIALS` que una contraseña incorrecta o un email inexistente: mismo code, mismo shape, mismo copy público (“Email o contraseña incorrectos.”), mismo status. **Nunca** un mensaje, campo o código que nombre el estado.
- **Uniformidad temporal:** el camino de “cuenta conocida pero suspendida/eliminada” ejecuta la misma verificación de password (o trabajo equivalente) que el camino de “contraseña incorrecta” antes de responder, para no crear un oráculo de tiempo. No se agrega un `setTimeout` cosmético: se reutiliza `verifyPassword` con un hash dummy/real o el patrón que fije design.
- **Auditoría durable:** cuando el email resuelve a un usuario suspendido/soft-deleted, se escribe **una** fila `audit_log`:
  - `actor_type='user'`, `actor_user_id=<id>`, `action='auth.login_blocked'`, `entity_type='user'`, `entity_id=<id>`, `ip`, `created_at` por defecto;
  - `before`/`after`: `null` o `{status}` — **sin** email, nombre, teléfono, password, hash ni token.
  - Se emite después del rate limit (evita flooding) y antes de responder.
  - Si la escritura falla, la respuesta sigue siendo uniforme; el fallo se reporta al sink de seguridad (no se revela al cliente).
- **Sin código nuevo:** no se crea `ACCOUNT_SUSPENDED`/`USER_SUSPENDED`; sería una fuga. Se reutiliza `INVALID_CREDENTIALS`.
- **Ownership:** el login sigue siendo de `specs/acceso` (AC-S5.2); esta spec agrega la uniformidad temporal y la auditoría durable como requisitos de la superficie Admin/Soporte y de Cuenta. No duplica el flujo.

---

## 6. Contratos

### 6.1 Soporte

```ts
type AdminConversationFilters = {
  status?: "open" | "closed";
  topic?: "manual_request" | "order_issue" | "general";
  q?: string;                    // exacto: public_code, users.email o conversations.guest_email
};
// listAdminRequestsPage => { items: ChatAdminRequestDTO[]; total: number }
```

- `countForAdmin` con los mismos filtros.
- `ORDER BY c.created_at DESC, c.id DESC`; `LIMIT 20 OFFSET`.
- `q` exacto: `(o.public_code = $q OR u.email = $q::citext OR c.guest_email = $q::citext)`.
- `ChatAdminRequestDTO` agrega `clientAnonymized: boolean` y `closedByAnonymized: boolean`; `clientEmail`/`closedByEmail` se enmascaran con `maskEmail` cuando el respectivo usuario está anonimizado. SQL: `COALESCE(u.anonymized_at IS NOT NULL,false)` y `COALESCE(ccl.anonymized_at IS NOT NULL,false)`.
- Cierre: sin contrato nuevo; `POST /api/chat/conversations/[id]/close` (admin viewer) ya existe.

### 6.2 Invitado

- `GET /api/chat/conversations` no se modifica; la lista inicial es RSC con `listRequests`.
- `POST /api/chat/conversations` sin cambios: `{topic:"order_issue", note, orderToken}`; `201` con `{data:{request, accessToken}}`.
- La UI ignora `accessToken` (no lo persiste).
- `view.support` es el `SupportContact` existente.

### 6.3 A-4

```ts
type SupportContact = { email: string | null; whatsapp: string | null };
type SupportChannels = { whatsappHref: string | null; emailHref: string | null };
// buildSupportChannels(contact) => SupportChannels  (puro; normaliza a dígitos)
```

- `NULL` ⇒ `null` (canal oculto). Sin canales ⇒ estado vacío. No se inventa URL ni teléfono.

### 6.4 C-4

```ts
type AccountErrorCopy = (code: string | undefined) => string; // siempre string humano
```

- Mapa de §5.4; desconocido/`INTERNAL_ERROR` ⇒ genérico. Nunca `detail`.

### 6.5 Login suspendido

```ts
// Contrato de respuesta (sin cambios de shape):
{ ok:false, error:{ code:"INVALID_CREDENTIALS", correlationId, detail:"Credenciales inválidas" } }
// Auditoría durable:
// audit_log(action='auth.login_blocked', actor_type='user', actor_user_id, entity_type='user',
//           entity_id, ip, before/after sin PII)
```

- `detail` sigue siendo interno; la UI **no** lo renderiza (usa `authActionMessage(code)`).

### 6.6 Errores por superficie

| Código | Superficie | Copy / comportamiento |
|---|---|---|
| `CHAT_ORDER_ACCESS_DENIED` | Invitado | “No pudimos validar el acceso a este pedido.” |
| `CHAT_TOPIC_INVALID` | Invitado | “Este pedido no admite esa solicitud.” |
| `CHAT_RATE_LIMITED` | Invitado | “Esperá un minuto y volvé a intentar.” |
| `CHAT_CONVERSATION_CLOSED` | Admin | “La solicitud ya está cerrada.” |
| `CHAT_NOT_PARTICIPANT` | Invitado/Admin | “No tenés acceso a esta solicitud.” (sin distinguir existencia) |
| `INVALID_CREDENTIALS` | Login | “Email o contraseña incorrectos.” (uniforme para suspendido/eliminado/inexistente/incorrecta) |
| `CURRENT_PASSWORD_INVALID` etc. | Cuenta | §5.4 |
| `INTERNAL_ERROR` | Todas | genérico + `correlationId` solo en admin; en cliente, genérico |

---

## 7. Seguridad

- **Autorización:** páginas admin heredan el guard del layout; el cierre valida admin en el Route Handler (viewer `admin`). No hay chequeo solo-cliente.
- **IDOR/BOLA (invitado):** el invitado lista/crea solo con el token del pedido; la UI no manda IDs internos. En `POST /api/chat/conversations` el `orderId` del body se **ignora** para invitado (el pedido sale del token); `orderItemId` solo en `manual_request` y se valida que pertenezca al pedido del token. Un token de otro pedido ⇒ `CHAT_ORDER_ACCESS_DENIED`/`CHAT_NOT_PARTICIPANT`.
- **PII:** allowlist. Emails enmascarados si `anonymized_at`; soporte sin hashes/tokens; no se exponen IDs internos. El `audit_log` de login bloqueado no guarda email/nombre/password/token.
- **Login (anti-enumeración):** mismo code/copy/shape para suspendido, eliminado, inexistente y password incorrecta; **mismo perfil de tiempo**; rate limit antes de auditar; auditoría durable sin PII.
- **XSS:** `note` y nombres se renderizan como texto; sin `dangerouslySetInnerHTML`.
- **CSRF:** cierre por endpoint same-origin con cookie `SameSite`; sin Server Actions POST nuevas.
- **Rate limit:** creación de solicitud 10/min y cierre 30/min (existentes); login con su rate limit (S6). En memoria (C-3): multi-instancia lo evade; deuda declarada.
- **Auditoría:** cierre `chat.conversation_closed`; login bloqueado `auth.login_blocked`; mutación y audit en la misma operación cuando aplica. No se audita lectura.
- **Caché:** `force-dynamic` en páginas con sesión/token; APIs con `no-store`.

---

## 8. Datos, migración y EXPLAIN

### 8.1 Migración

`db/migrations/<siguiente_libre>_entrega_chat_inbox_index.sql` (aditiva). **No se fija número:** `0016` es la última; E-1 reserva `0017`/`0018` en su rama; si ya están en `main`, esta será `0019`.

```sql
-- migrate:up
CREATE INDEX IF NOT EXISTS ix_conversations_admin_keyset
    ON conversations (created_at DESC, id DESC);

-- migrate:down
DROP INDEX IF EXISTS ix_conversations_admin_keyset;
```

- Sin cambios de columnas, constraints ni backfill.
- `ix_users_created_at_id` ya existe (Parte A no la recrea).
- **No** se agrega `ix_orders_admin_keyset` acá: dueño `specs/admin` (G-5). Se reporta.

### 8.2 Volumen y EXPLAIN (heredado y a re-medir)

| Consulta | Plan/tiempo (benchmark `admin-real` §9.3) |
|---|---|
| Conversaciones p1 | Index Only Scan `spec_ix_conversations_created`: 0,04 ms |
| Offset 10.000 | Index Scan + 50 buffers: 1,75 ms |
| Filtro `open+order_issue` | Index Scan + filtro: 0,02 ms |
| Búsqueda exacta con match | 0,19 ms |
| Búsqueda exacta sin match (20k) | scan claves + filtro: 16 ms |
| Solicitudes de un pedido | `ix_conversations_order`: 0,03 ms |
| `count(*)` conversaciones | Seq Scan 20.000: 1,8 ms |

> El índice manual `spec_ix_conversations_created` se elimina antes de verificar AC-SOP-07 para no tener dos índices idénticos. La migración crea `ix_conversations_admin_keyset`.

### 8.3 Reglas de query

- Bind `$n`; sin concatenar input. `q` de soporte **exacto** (código/email); no se promete parcial. Count separado con los mismos filtros. Sin `SELECT *`; allowlist de columnas.

---

## 9. Testing

| Superficie | Nivel | Qué se prueba |
|---|---|---|
| `listAdminRequestsPage` + filtros + close | 3 (nuevo/extendido) | `status/topic/q` exacto, total, orden con `id`, cierre idempotente, audit, no PII |
| Vista invitado (data path) | 3 (existente + UI) | Token válido, ajeno, inválido, duplicado open, rate limit |
| `buildSupportChannels` | 2 (unit puro) | WhatsApp/email presentes, `NULL` oculta, dígitos normalizados |
| `accountErrorCopy` | 2 (unit puro) | Cada código del mapa; desconocido ⇒ genérico; nunca `detail` |
| Login suspendido | 3 | Suspended vs bad password vs unknown email ⇒ mismo code/copy/status; perfil de tiempo (verify spy); fila `audit_log` `auth.login_blocked` sin PII; rate limit antes de auditar; fallo de audit no cambia la respuesta |
| Páginas RSC / islas | build + manual | `npm run build`, typecheck, lint, recorrido con sesión admin/invitado |
| Migración | 3 | `pg_indexes` contiene el índice; `down` lo elimina |

**Chequeos estáticos (verify):**
- `rg "problem\\.detail" src/features/cuenta/components/password*` ⇒ 0.
- `rg "TU_NUMERO|buildWhatsAppHref|WHATSAPP_PHONE_NUMBER|WHATSAPP_PREFILL_MESSAGE|SUPPORT_EMAIL|SUPPORT_HOURS" src data` ⇒ 0 (tras borrar muertos).
- `rg "adminMocks" src/features/admin/components/admin-soporte-view.tsx` ⇒ 0 / archivo eliminado.
- `rg "Chat en vivo|próximamente" src/app/(shop)/soporte src/features/support` ⇒ 0.
- `rg "dangerouslySetInnerHTML" src/features/chat/components src/features/entrega/components` ⇒ 0.
- `rg "detail" src/features/auth-pages/components/login-form.tsx` ⇒ 0 (la UI no renderiza `detail`).
- `rg "ACCOUNT_SUSPENDED|USER_SUSPENDED" src` ⇒ 0 (no se agrega un código que revele estado).

---

## 10. Criterios de aceptación

### Soporte

1. **AC-SOP-01** El sidebar muestra “Soporte” → `/admin/conversaciones`; `/admin/soporte` y `/admin/tickets` redirigen ahí; no queda vista que lea `adminMocks.supportTickets` ni tabla `tickets`.
2. **AC-SOP-02** `/admin/conversaciones` lista solo `conversations` reales, 20/página, orden `created_at DESC, id DESC`, con tema, estado, cliente, código de pedido, nota, reembolso y cierre. Sin hashes, tokens ni IDs internos de ítem.
3. **AC-SOP-03** Filtros `status`, `topic` y `q` exacto server-side; se combinan; el total corresponde; “Siguiente/Anterior” preserva filtros; `offset` inválido se normaliza a 0.
4. **AC-SOP-04** `q` acepta un `public_code` exacto o un email exacto (registrado o invitado); no promete búsqueda parcial (hint visible). Test con email y código reales.
5. **AC-SOP-05** Cerrar una solicitud abierta pide confirmación y llama al endpoint real; el estado pasa a `closed`, `closed_by_type=admin`, se audita una sola vez y la fila queda sin acciones. Repetir el cierre es idempotente (`200`, sin doble audit).
6. **AC-SOP-06** Una solicitud con usuario anonimizado muestra el email del cliente enmascarado, y el del actor que cerró (`closedByEmail`) también si está anonimizado; el DTO no contiene `access_token_hash` ni emails crudos cuando corresponde enmascarar.
7. **AC-SOP-07** La migración (siguiente número libre) crea `ix_conversations_admin_keyset (created_at DESC, id DESC)`; `EXPLAIN` de p1 y del filtro `open+order_issue` usa el índice (no Seq Scan+Sort); `down` lo elimina. Test de `pg_indexes`.
8. **AC-SOP-08** Estado vacío/error: “Sin solicitudes con estos filtros” o alerta con `code`; sin tickets de ejemplo.
9. **AC-SOP-09** No hay “responder”, composer ni adjuntos; la UI no promete un canal de mensajes.

### Invitado

10. **AC-CHAT-01** `/pedido/[token]` muestra email y/o WhatsApp desde `delivery.support`; `NULL` oculta; si ambos `NULL`, aviso de canal no configurado. No aparece `TU_NUMERO` ni email de ejemplo.
11. **AC-CHAT-02** Sin sesión se muestra el panel de solicitudes; con sesión no se muestra el formulario y aparece el link a `/cuenta/soporte-garantias`.
12. **AC-CHAT-03** La lista inicial se renderiza en el RSC con `listRequests({viewer:{kind:"guest",token}})` y solo incluye solicitudes de ese pedido; el token no se pasa como prop ni se renderiza en HTML.
13. **AC-CHAT-04** “Abrir solicitud” envía `{topic:"order_issue", note, orderToken}`; la UI exige 1..280 y el servidor rechaza `""`/`>280`/`<`/`>`/controles con `CHAT_NOTE_INVALID` (body inválido ⇒ `VALIDATION_FAILED`); un `201` refresca y la solicitud aparece una sola vez.
14. **AC-CHAT-05** Si ya hay una solicitud `open` para el pedido, el servidor devuelve la existente (idempotente) y la UI no duplica; mensaje “Ya tenés una solicitud abierta”.
15. **AC-CHAT-06** Un token de otro pedido no lista ni crea para el pedido ajeno: `CHAT_ORDER_ACCESS_DENIED`/`CHAT_NOT_PARTICIPANT`, sin filtrar existencia. Test de IDOR.
16. **AC-CHAT-07** El rate limit de creación devuelve `CHAT_RATE_LIMITED` y la UI muestra el copy de reintento; no se muestra `detail`.
17. **AC-CHAT-08** No hay botones de cierre, reembolso, mensajes ni adjuntos en la vista del invitado.
18. **AC-CHAT-09** Estados de carga/vacío/error accesibles: `aria-live` para éxito/error, labels asociados, foco visible, targets ≥44px, sin iconos emoji.
19. **AC-CHAT-10** La página declara `dynamic = "force-dynamic"`; la respuesta de la API conserva `no-store`.

### A-4 / C-4

20. **AC-A4-01** `/soporte` muestra solo canales de `store_settings`; sin tarjeta “Chat en vivo” ni modal “próximamente”; `NULL` oculta; sin canales, estado vacío.
21. **AC-A4-02** No queda referencia viva a `WHATSAPP_PHONE_NUMBER`, `WHATSAPP_PREFILL_MESSAGE`, `buildWhatsAppHref`, `SUPPORT_EMAIL`, `SUPPORT_HOURS` ni a los componentes muertos que las usaban; `rg` en verify = 0.
22. **AC-A4-03** La edición del contacto sigue siendo la de `/admin/configuracion` (AC-CFG-6); esta spec no la duplica ni la altera.
23. **AC-ERR-01** Los 3 sitios de los formularios de Cuenta usan `accountErrorCopy(code)` y nunca renderizan `problem.detail`; `CAPTCHA_FAILED` se detecta por `errorCode`, no comparando el mensaje.
24. **AC-ERR-02** Códigos desconocidos y `INTERNAL_ERROR` muestran el copy genérico; no se muestran códigos internos, stack ni SQL al usuario final.
25. **AC-ERR-03** Un test unitario recorre el mapa de §5.4 y falla si un código mapeado devuelve el genérico; el chequeo estático exige 0 `problem.detail` en los 3 sitios de Cuenta.

### Acceso — login suspendido (nuevo)

26. **AC-ACC-01 (mensaje uniforme)** Una cuenta `suspended` o soft-deleted que intenta login por contraseña recibe el **mismo** `INVALID_CREDENTIALS` que una contraseña incorrecta o un email inexistente: mismo `code`, mismo shape, mismo copy público y mismo status. Ningún campo/código/mensaje nombra el estado. Test: tres casos ⇒ respuesta pública idéntica.
27. **AC-ACC-02 (uniformidad temporal)** El camino de cuenta suspendida/eliminada ejecuta trabajo de verificación de password equivalente al de contraseña incorrecta antes de responder; un test con `verifyPasswordFn` espiado/inyectado demuestra que el camino bloqueado **sí** invoca la verificación (no retorna antes). No se usan `setTimeout` cosméticos.
28. **AC-ACC-03 (auditoría durable)** Un intento de login de cuenta suspendida/eliminada escribe **una** fila `audit_log` con `action='auth.login_blocked'`, `actor_type='user'`, `actor_user_id`/`entity_id` del usuario, `ip` y `created_at`; `before/after` sin email, nombre, teléfono, password, hash ni token. El rate limit corre antes; si la escritura falla, la respuesta sigue uniforme y el fallo va al sink de seguridad. Test: fila presente una vez; sin PII; fallo de audit no cambia la respuesta.
29. **AC-ACC-04 (sin código que revele estado)** No se agrega `ACCOUNT_SUSPENDED`/`USER_SUSPENDED` ni copy que distinga suspendido de credenciales inválidas (`rg` = 0). El login sigue siendo de `specs/acceso`; esta spec solo agrega tiempo + auditoría durable.

### Performance

30. **AC-PERF-SOP-01** `EXPLAIN` de conversaciones p1 y del filtro `open+order_issue` usa `ix_conversations_admin_keyset`; no hay Sort de 20k.
31. **AC-PERF-SOP-02** `EXPLAIN` de solicitudes de un pedido usa `ix_conversations_order`; ≤1 ms con los volúmenes declarados.
32. **AC-PERF-SOP-03** La evidencia se midió con los volúmenes de §8.2; el seed y los planes completos no se commitean. `ix_orders_admin_keyset` sigue fuera y se reporta a `specs/admin` (G-5).

---

## 11. Fuera de alcance, deuda y riesgos

### 11.1 Fuera de alcance (con dueño)
| Ítem | Dueño | Motivo |
|---|---|---|
| Productos, clientes, FX | `specs/admin-core` (Parte A) | Split §15.4 |
| Login/sesión (flujo base) | `specs/acceso` | Esta spec solo agrega uniformidad temporal + auditoría durable |
| Mensajes/respuestas, adjuntos | `specs/entrega-chat` v1.1 | No hay lector/escritor de mensajes para cliente |
| Cierre/reembolso del invitado | `specs/entrega-chat` v1.1 | Requiere token recuperable o contrato nuevo |
| `ix_orders_admin_keyset` | `specs/admin` G-5 | 100k pedidos |
| Rate limit distribuido (C-3) | operaciones/infra | En memoria; multi-instancia lo evade |
| Quitar mock de soporte en `/cuenta` | `specs/cuenta` AC-P10 | Esta spec borra componentes **muertos** sin ruta; no toca `/cuenta/soporte-garantias` |

### 11.2 Deuda aceptada explícitamente
- Sin tests de interacción de componentes (D11); cableado por build + manual. Costo: regresión de click no detectada por CI.
- Búsqueda de soporte exacta; parcial/trigram v1.1. Costo: el admin debe pegar código/email completo.
- Peor caso de búsqueda sin match ~16 ms a 20k; a 100k escalaría. Costo: latencia de un filtro.
- Rate limit en memoria (C-3). Costo: abuso multi-instancia.
- No hay respuesta dentro del sistema; la comunicación es por WhatsApp/email.
- Cierre/reembolso del invitado no existe en v1. Costo: el invitado no cierra su caso desde la app.
- **Auditoría de login bloqueado:** se escribe después del rate limit y es best-effort; un fallo de DB no bloquea el login (no se convierte en oráculo). Costo: una fila perdida se compensa con el sink de seguridad.

### 11.3 Bloqueos condicionales del go-live (no silenciosos)
```
🛑 Deuda condicional de Parte B:
- Cierre/reembolso del invitado: no hay token recuperable.
  Impacto: el invitado solo crea y lista; no cierra su caso desde la app.
  Para cerrarlo: contrato nuevo en specs/entrega-chat (v1.1).
- Búsqueda parcial de soporte: exacta en v1.
  Impacto: el admin debe pegar el código/email completo.
  Para cerrarlo: pg_trgm + GIN (otra spec).
¿Se cierran antes del go-live, o quedan como deuda explícita?
```

---

## 12. Coordinación con specs vecinas

| Spec | Relación | Acción |
|---|---|---|
| `specs/admin-real` | Origen del split | **Superada**; fuente histórica con puntero. |
| `specs/admin-core` | Parte A del split | Depende de `maskEmail` extraído y de la suspensión. Orden: A → B. |
| `specs/entrega-chat` | `conversations`, `createRequest`, `listRequests`, `closeRequest` | Esta spec **cierra** la vista invitado con el contrato existente (crear+listar). No toca mensajes ni reembolsos. |
| `specs/cuenta` | AC-P8 (lista real), AC-P10 (mock de soporte), AC-A9 (auth) | No se toca `/cuenta`; se enlaza a `/cuenta/soporte-garantias`. C-4 es de esta spec. |
| `specs/acceso` | AC-S5.2 (error uniforme), AC-S6 (rate limit) | Se consume el login; esta spec agrega uniformidad temporal + auditoría durable. No duplica el flujo. |
| `specs/catalogo` | `defaultTitleForCode` | Se consume; no se modifica. |
| `specs/e1-secretos-reposo` | Reserva de migraciones 0017/0018 | Esta spec **no fija número**; toma el siguiente libre. |

---

## 13. NO VERIFICADO / decisiones por falta de dato

- Volumen real de `conversations` (benchmark 20k sintético).
- Si el `audit_log` de `auth.login_blocked` debe ir en la misma conexión del login o en un job; se fija en design/apply con el owner de Acceso.
- Si `feat/admin-proveedores`/E-1 ya están en `main` al apply (afecta numeración de migración y AC-RES-02 de Parte A).
- Si el dev quiere que el cierre de soporte sea Server Action en vez del endpoint existente (hoy se reutiliza).
- `CLOUDINARY_CLOUD_NAME` no aplica a esta parte.

---

## 14. Decisiones del dev (resueltas de `admin-real` §15)

> El dev resolvió **15.1 (blanda, Parte A)**, **15.4 (partir en dos)** y delegó el resto: “adoptá tu recomendación y dejalo registrado”. Registro de las filas que tocan esta parte (la tabla completa vive en `specs/admin-core/spec.md` §15):

| # | Decisión | Resolución registrada | Dónde vive |
|---|---|---|---|
| 15.2 | Borrado | **Soft delete (v1)**; no aplica a B (no hay borrado en soporte). | `admin-core` |
| 15.3 | Búsqueda de soporte | **Exacta (v1)** (código/email); parcial/trigram = v1.1. | `admin-soporte` D8, AC-SOP-04 |
| 15.4 | Un ciclo o dos specs | **Partido en dos**: A `admin-core`, B `admin-soporte`. | Este split |
| 15.6 | Entradas a `/admin/usuarios` y `/admin/soporte` | **Sin entradas nuevas**; `/admin/soporte` redirige a la bandeja real. | `admin-soporte` D2, AC-SOP-01 |
| 15.7 | Evento de contrato para vista invitado | **Ninguno en v1**; el contrato `order_issue` create+list alcanza. | `admin-soporte` §4/§6 |

> 15.1 (FX blanda) y 15.5 (botones ejecutan) no aplican a esta parte; se registran en `admin-core`.

---

## 15. Orden de apply

Ver `specs/admin-soporte/tasks.md`. Resumen: soporte (data → UI → migración) → invitado → A-4 → C-4 → login suspendido → evidencia EXPLAIN → gates. **No sellar.**

## Enmiendas (reconciliación 2026-12-14)

> Se registran las enmiendas ya descritas por `specs/paginas-html` y `specs/home-editable` (R8), sin agregar contrato nuevo. Re-sello autorizado por escrito por el dev.

| Origen | Sección / línea afectada | Enmienda |
|---|---|---|
| `specs/paginas-html` | invariante "sin `dangerouslySetInnerHTML`" | Se acota la excepción al único sink `SanitizedHtml`; el resto del repo sigue sin HTML crudo. |
| `specs/home-editable` | A-4 | Extender A-4: el footer y los correos consumen `getSupportContact`/helper; `buildWhatsAppHref`/`WHATSAPP_PHONE_NUMBER`/`TU_NUMERO` se eliminan también de `emails/`; el `rg` de verificación incluye `emails/`. |


Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-14 sha256:0c29dc243f19
