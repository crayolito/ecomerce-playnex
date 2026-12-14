# Spec — `admin-core` (Parte A: Admin core + FX + clientes)

> Feature: `admin-core` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-12
> Base: `origin/spec/admin-real` @ `92c432f` (ancestro `origin/main` @ `57e3abd`). Worktree: `/root/proyectos/playnex-spec-admincore`.
> **Origen:** split de `specs/admin-real` por decisión del dev **§15.4** (partir en dos). Esta es la **Parte A**; la **Parte B** (soporte + chat de invitado + errores de Cuenta) vive en `specs/admin-soporte`.
> Evidencia del repo: `specs/admin-core/explore.md`.
> **Estado: PENDIENTE DE APROBACIÓN DEL DEV. NO sellada.** Esta sesión no toca `src/**`, no corre `sdd-gate approve` ni escribe “Aprobado por dev”.
> **No re-especifica** `specs/admin` AC-CLI-1..8 ni el contrato A-FX de Catálogo: los **consume**. Las correcciones/decisiones propias están en §3.

---

## Paths en scope

- `src/features/admin/**`
- `src/app/(admin)/admin/**`
- `src/lib/pii/**`
- `data/admin.ts`
- `data/admin.types.ts`
- `tests/admin/**`
- `specs/admin-core/**`

## 0. Alcance exacto de esta parte

| Entra en `admin-core` (A) | Queda en `admin-soporte` (B) |
|---|---|
| `/admin/productos` (lista, filtros, CRUD, variantes, categorías, portada) | `/admin/soporte` y `/admin/tickets` (redirects), sidebar “Soporte” |
| `/admin/clientes` (lista real, filtros, masking, **moderación**) | `/admin/conversaciones` (bandeja real, filtros, cierre) |
| Tarjeta **FX** en `/admin/configuracion` (tasa, antigüedad, publicación, historial) | `/pedido/[token]` (contacto + panel de solicitudes del invitado) |
| **Pricing revendedor**: audiencia por sesión + slots reseller + `reseller_discount_pct` en checkout | A-4 (contacto real en `/soporte` y `/pedido`; retiro de placeholders) |
| Extracción de `maskEmail` a `src/lib/pii/mask-email.ts` | C-4 (copy de errores de Cuenta) |
| — | **Login de cuenta suspendida**: mensaje uniforme + auditoría |

> `admin-core` no implementa el pct de checkout: lo **consume** de `specs/checkout` / `specs/admin-proveedores` y verifica que la audiencia sea server-side.

---

## 1. Problema y evidencia (Parte A)

### 1.1 Productos es una maqueta
`/admin/productos` usa `adminMocks.products` y muta estado local (`admin-products-view.tsx:57,100-130`). El backend real (`catalogCommands`, 12 acciones) existe y está probado nivel 3; falta la superficie. La maqueta muestra proveedor/precio base que el contrato real no acepta.

### 1.2 Clientes no existe
`/admin/clientes` usa `adminMocks.customers` y un “eliminar” local. No hay query de `users` ni acciones de rol/estado en `features/admin`. `specs/admin` AC-CLI-1..8 ya especificó listado, masking y moderación; su apply no las implementó. `users.status` ya se evalúa en `getSession`, así que suspender tiene efecto real en cuanto exista la acción.

### 1.3 FX: sin UI no se puede publicar la tasa
El gate de checkout es incondicional: sin fila en `exchange_rates`, `quoteOrder`/`createOrder` fallan `FX_RATE_MISSING` (503) y no escriben nada. El backend A-FX (publicar/listar, audit, append-only, tests nivel 3) existe; **falta la UI**. El único rastro es el banner de `/admin/configuracion` que manda a una pantalla inexistente.

### 1.4 Pricing revendedor: contradicción heredada (ver §3, D7 y §1.9)
`admin-real` afirmaba que el rol `reseller` habilita **solo** los slots `price_reseller_*` y que `reseller_discount_pct` estaba muerta. El repo sellado y la rama `feat/admin-proveedores` demuestran lo contrario: el pct se aplica **sobre** el slot resuelto, solo en audiencia reseller, y se snapshotea. Este split **corrige** el texto heredado.

### 1.5 Listas sin filtros server-side
Productos solo pagina por offset sin `q`/`status`/`category`; clientes no tiene query. Conversaciones (Parte B) también carece de índice, pero eso no es de esta spec.

---

## 2. Objetivos / No objetivos

### Objetivos
1. Reemplazar por datos reales `/admin/productos` y `/admin/clientes`, sin inventar columnas ni acciones.
2. Dar UI a las 12 acciones de catálogo huérfanas + las 2 de FX.
3. Moderación real en clientes: suspender/reactivar y autorizar/revocar revendedor (`specs/admin` AC-CLI-3..7), con revocación de sesiones y auditoría.
4. Cerrar el bloqueo de FX: publicar la tasa USD→BOB, ver antigüedad e historial; política **blanda** con alerta visible.
5. Dejar explícito el **modelo de pricing revendedor** y la regla de audiencia: sin sesión = precio cliente; precio revendedor solo con sesión `reseller` autenticada.
6. Extraer `maskEmail` para que Parte B lo consuma sin invertir dependencias.

### No objetivos
- Soporte, chat de invitado, A-4 y C-4: **Parte B** (`specs/admin-soporte`).
- Implementar el pct de checkout: dueño `specs/checkout` / `specs/admin-proveedores` (AC-PRECIOS-5). Aquí solo se consume y se verifica.
- Proveedores/Vemper, antifraude, pedidos, reembolsos, dashboard, inventario.
- Redondeo/márgenes/precios derivados (Catálogo A-8); no se cambia el resolver.
- Upload de portada, borrado masivo, eliminar clientes, editar email/rol a mano.

---

## 3. Decisiones (D)

| ID | Decisión | Por qué |
|---|---|---|
| **D1** | Productos se implementa sobre `catalogCommands` existente; **no** hay backend nuevo. | 12 acciones ya probadas nivel 3; falta superficie. |
| **D2** | La lista de productos **no muestra precio**. Las variantes muestran su configuración de slots (`manual`/`derived`). | `list_price` es legado y el precio real sale del resolver/FX; inventar un importe viola Anti-invención. |
| **D3** | El CRUD no expone proveedor, comisión, SKU ni stock; variante de proveedor = solo lectura + link a `/admin/proveedores`. | `assertVariantPolicy` lo prohíbe; stock es de Inventario; no hay borrado masivo. |
| **D4** | `deleteCategory` conserva el contrato actual: soft-delete **aunque haya productos**; sin guarda `CATALOG_CONFLICT` nueva. La UI advierte y los productos quedan “Sin categoría”. | El test vigente fija ese comportamiento; cambiarlo no fue pedido y obligaría a tocar un assert existente. |
| **D5** | `/admin/clientes` = listado real keyset + **moderación** en este ciclo. Se implementan `specs/admin` AC-CLI-3..7 **sin re-especificar** guardas/códigos/auditoría: se citan. | Sin una forma de marcar `reseller`, los slots reseller son inalcanzables; `users.status` ya tiene efecto en sesión. |
| **D6** | Mutaciones de clientes por `runAdminMutation` (sesión→admin→rate limit→Zod→TX+audit), `SELECT ... FOR UPDATE`, guardas server-side y `revokeAllSessions` en la misma TX. | Mismo patrón que catálogo; auditoría y rate limit ya existen. |
| **D7** | **Modelo de pricing revendedor = B (slot reseller + pct global en checkout).** El rol `reseller` habilita los slots `price_reseller_*` y, además, la orden aplica `store_settings.reseller_discount_pct` **solo** a audiencia reseller, con snapshot en `order_items`; customer/guest = 0. | Es lo sellado en `specs/admin-proveedores` AC-PRECIOS-5 y la enmienda A-5/A-6 de `specs/checkout`, y lo implementado en `feat/admin-proveedores`. Corrige el texto heredado de `admin-real`. |
| **D8** | **Audiencia de precio server-side:** `session?.role === "reseller"` (sesión válida) ⇒ `reseller`; cualquier otro caso, incluido **sin sesión**, ⇒ `client`. Nunca se acepta audiencia por body/query/cookie. | Regla explícita del dev: un anónimo ve precio de cliente; el precio de revendedor exige usuario revendedor autenticado. |
| **D9** | La UI de FX vive en `/admin/configuracion` como tarjeta “Tipo de cambio USD→BOB”: tasa vigente, antigüedad, publicación e historial. Consume `publishFxRateAction`/`listFxRatesAction` y `ConfigOverview.fx`; **no** crea ruta ni re-especifica A-FX. | `ConfigOverview` ya trae `fx`; la página ya muestra el banner; `admin-config-ownership` ya declara a Catálogo dueño. |
| **D10** | **Política FX blanda (decisión del dev §15.1):** `Vigente ≤24 h`, `Revisar 24–72 h`, `Vencida >72 h`, **alerta visible**; el checkout sigue usando la última tasa y **no** se agrega `FX_RATE_STALE` ni `fx_max_age_hours` en v1. | No agrega un modo de falla nuevo; el operador ve la advertencia. La política dura queda como deuda explícita. |
| **D11** | `fxFreshness(createdAt, now)` puro, con `now` inyectado y bordes exactos 24 h/72 h; la edad se calcula en **servidor**, nunca con el reloj del browser. | Evita discrepancias de zona horaria y permite test unitario determinista. |
| **D12** | Productos pagina por **offset**; clientes por **keyset** `(created_at DESC, id)` — mismo orden que `specs/admin` AC-CLI-1 y el índice existente. | Medido: productos ≤7,2 ms a 10k; clientes 0,08 ms con el índice. No se agrega complejidad no demostrada. |
| **D13** | `maskEmail` se extrae de `src/features/admin/lib/pii.ts` a `src/lib/pii/mask-email.ts`; admin (A) y chat (B) lo consumen. | `features/chat` no puede importar `features/admin`; el helper es puro y ya existe. |
| **D14** | **Sin migración en Parte A.** `ix_users_created_at_id` ya existe; productos mide ≤10 ms a 10k; FX no cambia esquema. | No hay índice demostrado que falte. La migración del split es de Parte B. |
| **D15** | Verificación de UI por build + datos/acciones nivel 3 + chequeos estáticos + recorrido manual; **no** se introduce RTL/Playwright en este ciclo. | El repo no tiene infra de tests de componentes; inventarla sería más riesgo que valor. Deuda declarada. |
| **D16** | Códigos: se agregan **solo** `USER_NOT_FOUND` (404), `USER_ACTION_NOT_ALLOWED` (403) y `RESELLER_STATE_INVALID` (409), ya nombrados por `specs/admin` AC-CLI-3..7. El resto se reutiliza. **No** se agrega `FX_RATE_STALE` en v1. | La moderación necesita distinguir 404/403/409; `FX_RATE_STALE` es política dura, no v1. |
| **D17** | Las mutaciones nuevas son **Server Actions** same-origin; no se agregan Route Handlers POST. | Mismo mecanismo que catálogo/config; CSRF por cookie `SameSite`. |

### 3.1 Reconciliación de pricing (qué spec cambia)

**Modelo elegido (B), escrito como contrato:**

```ts
// audiencia: server-side, nunca input del cliente
audience = session?.role === "reseller" ? "reseller" : "client"   // sin sesión ⇒ client
listPrice = resolveUnitPrice({ session, currency }).amount        // slot client_* o reseller_*
unitPrice =
  audience === "reseller"
    ? round2(listPrice * (1 - reseller_discount_pct / 100))
    : listPrice
// snapshot en order_items
reseller_discount_pct = audience === "reseller" ? setting : 0
```

**Qué cambia y qué no:**

| Artefacto | Estado | Detalle |
|---|---|---|
| `specs/admin-core` (este) | **CAMBIA** | Corrige §1.8/D19/§6.2/§12.2 de `admin-real`: el pct **sí** participa; el rol habilita slot + pct. |
| `specs/admin-real` | **SUPERADA** (puntero) | Se deja como fuente histórica; no se usa para apply. |
| `specs/checkout` (enmienda A-5/A-6) | **NO cambia** | Dueño del cálculo `unit_price`/snapshot; AC-PRECIOS-5. |
| `specs/admin-proveedores` | **NO cambia** | Dueño de AC-PRECIOS-5 y de la tarjeta “Precios y reservas” (AC-PRECIOS-2). |
| `specs/catalogo` | **NO cambia** | Ya dice que `reseller_discount_pct` se aplica en el pedido, no en el resolver. |
| Código `main` | **Pendiente** | `create-order.ts:353` inserta `0` fijo; el modelo B se activa con `feat/admin-proveedores`. |

> **Bloqueo declarado:** si `feat/admin-proveedores` no está mergeada al apply de `admin-core`, el AC-RES-02 (snapshot del pct) queda **bloqueado**; el resto (slots + audiencia) funciona. No se silencia: se reporta en verify.

---

## 4. Alcance MoSCoW

### Must
- **Productos**: listado real paginado, `q`/`status`/`category` server-side; alta/edición/soft-delete; portada por `public_id`; variantes (listar/crear/editar/deshabilitar); categorías (listar/crear/editar/eliminar con aviso).
- **Clientes**: listado real keyset, filtros `q`/`role`/`status`, masking de anonimizados; **moderación**: suspender/reactivar y autorizar/revocar revendedor, con revocación de sesiones y auditoría.
- **FX**: tarjeta en `/admin/configuracion` con tasa vigente, antigüedad (`≤24 h`/`24–72 h`/`>72 h`), publicación append-only e historial (20 filas); política blanda.
- **Pricing**: audiencia server-side (anónimo = client) y contrato B documentado; AC explícito.
- **Helper**: `maskEmail` en `src/lib/pii/`.

### Should
- Columnas “Gastado BOB” y “Gastado USD” en clientes (agregado por `orders.currency`).
- `productCount` en el gestor de categorías.
- Preview de portada si `CLOUDINARY_CLOUD_NAME` existe.

### Could (v1.1)
- Búsqueda parcial de clientes (`pg_trgm`).
- Política FX dura (`FX_RATE_STALE` + `fx_max_age_hours`).
- Eliminar variante (hoy solo deshabilitar).

### Out
Ver §12.

---

## 5. Inventario de acciones (Parte A)

- **14 huérfanas en scope:** 12 de catálogo (producto/categoría/variante) + 2 de FX. Ver `admin-real` §5; se consumen desde las superficies de §6.
- **3 nuevas** (nacen consumidas): `listCustomersAction`, `setCustomerStatusAction`, `setCustomerResellerAction`.
- **15 restantes no se tocan:** 2 proveedores, 13 antifraude/settings.

---

## 6. Superficies y comportamiento

### 6.1 `/admin/productos` (RSC + islas)

**Página (RSC, `force-dynamic`)**
- Lee `searchParams`: `q`, `status` (`all|active|hidden`), `category` (`all|none|<uuid>`), `page`.
- Llama `listProductsAction({page,q,status,category})` y `listCategoriesAction({page:1})`.
- Error de action → `ConfigAlert` con `code` + `defaultTitleForCode` + `correlationId`; sin `detail`.

**Isla**
- Barra: buscador, Estado, Categoría, “Nuevo producto”.
- Tabla: Portada (40×40 o placeholder), Producto (título+slug), Categoría, Variantes (conteo), Estado, Destacado, Acciones.
- Paginación offset “Anterior/Siguiente” preservando filtros; `total` visible.
- Sin columnas Proveedor, Precio base, SKU ni acciones masivas.

**Drawer producto**
- Campos exactos al schema: `title`, `slug`, `categoryId`, `status`, `description`/`requirements`/`instructions`, `isFeatured`, `position`.
- Portada: input `public_id` + “Guardar portada”; preview si hay cloud name; sin upload ni “quitar”.
- Errores por campo desde `fields`; `router.refresh()` + toast; cierra solo con `ok:true`.

**Variantes (tab del drawer, producto existente)**
- `listVariantsAction({productId})`; tabla Nombre, Entrega, 4 slots, Estado, Acción.
- Variante de proveedor (`provider_*`/`provider_variant_id`) → badge “Proveedor” + link a `/admin/proveedores`, sin editar.
- “Nueva variante”: `name`, `fulfillmentType` (`own_stock|manual_chat`), `isEnabled`, `position`, costo (monto+moneda juntos o ambos vacíos), 4 slots (`Sin definir`/`Manual` monto/`Derivado` margen; **derivado no envía monto**). Sin SKU/proveedor/comisión/`input_schema`.
- Editar no cambia `fulfillmentType`; deshabilitar en vez de borrar.
- Aviso si una variante habilitada no tiene slot de cliente: “No se podrá cotizar hasta definir un precio” (no bloquea el guardado).

**Categorías**
- Lista paginada con nombre, slug, estado, posición, `productCount` (Should), acciones.
- Crear/editar con `name`, `slug`, `position`, `status`.
- Eliminar: confirmación; si `productCount > 0` advierte “N productos quedarán sin categoría” y el server hace soft-delete igual (D4).

### 6.2 `/admin/clientes` (RSC + isla)

- `force-dynamic`; `searchParams`: `q`, `role`, `status`, `cursor`.
- Nueva capa `listCustomers(adminDeps, input)` (patrón `listOrders`): Zod estricto, `runAdminRead`, keyset `(created_at DESC, id)`, `limit 25`, cursor `${createdAt}|${id}`.
- Columnas: Nombre, Email, Rol, Estado, Registro, Último ingreso, Gastado BOB/USD (Should), Acciones.
- Email completo para normales; si `anonymized_at IS NOT NULL`, `maskEmail` + badge “Anonimizado”. Nombre: `full_name` o “Sin nombre”.
- Filtros server-side; “Siguiente” con `nextCursor`; “Primera página” limpia cursor; sin “Anterior”.
- **Acciones por fila** (visibles solo si no es admin, no es el actor, no anonimizado/eliminado; el servidor revalida):
  - `Suspender` (si `active`) / `Reactivar` (si `suspended`): confirma que **cierra todas las sesiones**; llama `setCustomerStatusAction({userId,status})`.
  - `Hacer revendedor` (si `customer` + `active`) / `Quitar revendedor` (si `reseller`): confirma que cierra sesiones e invalida precios; llama `setCustomerResellerAction({userId,reseller})`.
  - `ok:true` → toast + `router.refresh()`; error → `code` + `correlationId`, nunca `detail`.
- Sin borrar usuarios, sin checkbox masivo, sin editar email/rol. El rol `admin` no se asigna desde aquí.
- **Nota de pricing:** la UI **no promete** “descuento del X%”. El rol habilita los slots `price_reseller_*` y el pct global se aplica en checkout (D7). El porcentaje se edita en la tarjeta “Precios y reservas” (dueño `specs/admin-proveedores`), no acá.

### 6.3 FX — tarjeta en `/admin/configuracion`

**Lectura**
- El RSC ya recibe `ConfigOverview.fx {rate, createdAt}|null` y `fxMissing`; agrega `listFxRatesAction()` y pasa ambos a la isla.
- Componente `AdminFxCard` (`"use client"`) dentro de la página existente. **No hay ruta nueva.**
- Muestra tasa vigente (string `numeric(14,6)`), `createdAt` exacto, antigüedad calculada en servidor, badge `Vigente/Revisar/Vencida` (texto + `aria-label`; el color no es el único indicador) y `note`.
- Sin tasa: “Sin tasa publicada”; se mantiene el banner y el formulario queda habilitado.
- Historial: `rate`, `note`, `created_at`, DESC, máximo 20; solo lectura. Sin `created_by`, sin editar/borrar.

**Publicación**
- Formulario `rate` (texto con el regex de `fxPublishSchema`; **no** convierte a float) + `note` opcional (1..200). Submit `publishFxRateAction({rate,note})`.
- Éxito: fila nueva al tope, toast, actualiza vigente/antigüedad y `router.refresh()`.
- Error: `code` + `correlationId`, `fields.rate` si aplica; sin `detail`.
- Append-only: cambiar la tasa = publicar otra fila.

**Antigüedad (D10/D11)**
- `fxFreshness(createdAt, now)` → `{state:"fresh"|"review"|"stale", ageHours}` con cortes 24 h/72 h; testeado en bordes.
- `fresh`: “Vigente (hace X h)”; `review`: “Revisar (hace X h)”; `stale`: “Vencida (hace X h)”.
- **v1 no bloquea checkout:** `quoteOrder`/`createOrder` siguen usando la última tasa. La política dura queda como deuda (§12).

---

## 7. Contratos

### 7.1 Productos

`listProductsAction` (mismo nombre; input ampliado):

```ts
type ProductListInput = {
  page?: number;                 // 1..500, default 1
  q?: string;                    // trim 1..120; title o slug, case-insensitive, sin wildcards
  status?: "active" | "hidden";
  category?: "all" | "none" | string; // uuid o "none"
};
type ProductRowDTO = {
  id: string; title: string; slug: string;
  status: "active" | "hidden";
  categoryId: string | null; categoryName: string | null;
  isFeatured: boolean; position: number;
  description: string | null; requirements: string | null; instructions: string | null;
  variantCount: number;
  coverSrc: string | null;
  updatedAt: string;
};
```

- SQL: `LEFT JOIN categories` viva + `LATERAL` de cover + subquery `count(product_variants)`; `WHERE p.deleted_at IS NULL`; filtros; `ORDER BY position, lower(title), id`; `LIMIT 20 OFFSET`.
- `category=none` ⇒ `c.id IS NULL` (incluye categoría borrada); `category=<uuid>` ⇒ `p.category_id = $n`.
- Se generaliza `listWith` a `listWithInput` (o equivalente) para pasar el input parseado completo; las demás `list*` conservan `pageSchema`. La firma pública no cambia.
- DTO camelCase; sin `list_price`, costos, proveedor ni stock.
- Count con los mismos filtros.

`listVariantsAction({productId})` ⇒ `VariantRowDTO[]`:

```ts
type SlotDTO = { mode: "manual"; amount: string } | { mode: "derived"; marginPct: string };
type VariantRowDTO = {
  id: string; productId: string; name: string;
  fulfillmentType: "own_stock" | "manual_chat" | "provider_code" | "provider_topup";
  isEnabled: boolean; position: number; isProvider: boolean;
  costAmount: string | null; costCurrency: "BOB" | "USD" | null;
  slots: { clientBob: SlotDTO | null; clientUsd: SlotDTO | null; resellerBob: SlotDTO | null; resellerUsd: SlotDTO | null };
  updatedAt: string;
};
```

- Create/update: esquemas existentes. La UI no envía `sku`, `provider*`, `commission*`, `priceMode` ni `listPrice`; en update no envía `fulfillmentType`; derivado envía `marginPct` y no `amount`.
- `listCategoriesAction` ⇒ `AdminPage<CategoryRowDTO>` (`productCount` Should). `create/update/deleteCategoryAction`: contrato existente; delete = soft-delete sin guarda nueva (D4).

### 7.2 Clientes

```ts
type CustomerListInput = {
  q?: string;                    // 1..120; nombre o email
  role?: "customer" | "reseller" | "admin";
  status?: "active" | "suspended";
  cursor?: string;               // `${createdAt}|${id}`; inválido ⇒ VALIDATION_FAILED
  limit?: number;                // 1..50, default 25
};
type CustomerRowDTO = {
  id: string; name: string | null;
  email: string;                 // enmascarado si anonymized
  anonymized: boolean;
  role: "customer" | "reseller" | "admin";
  status: "active" | "suspended";
  createdAt: string; lastLoginAt: string | null;
  spentBob: string; spentUsd: string; // "0.00" si no hay; Should
};
```

- Salida `{items, nextCursor, total}`. Keyset `(created_at < $c) OR (created_at = $c AND id > $id)`; `LIMIT limit+1`; `spent*` por `currency` y estados `paid|fulfilling|completed`. Sin `phone`, `password_hash` ni tokens. El RSC pasa `actorUserId` solo para ocultar acciones; **la autorización es del servidor**.

**Moderación** (2 comandos, patrón catálogo):

```ts
type CustomerStatusInput = { userId: string; status: "active" | "suspended" };
type CustomerResellerInput = { userId: string; reseller: boolean };
// setCustomerStatusAction / setCustomerResellerAction
// => { ok:true, data:{ userId, role, status, resellerAuthorizedAt } }
```

- **Servidor:** `runAdminMutation` → TX: `SELECT id, role, status, deleted_at, anonymized_at FROM users WHERE id=$1 FOR UPDATE`; sin fila → `USER_NOT_FOUND` (404); actor/`role='admin'`/deleted/anonymized → `USER_ACTION_NOT_ALLOWED` (403).
- **Estado:** suspender solo desde `active`; reactivar solo desde `suspended`; estado inesperado → `USER_ACTION_NOT_ALLOWED`. Suspender ejecuta `revokeAllSessions(userId,{client})` en la misma TX; reactivar no restaura sesiones.
- **Revendedor:** autorizar solo desde `role='customer' AND status='active'` → `role='reseller', reseller_authorized_by=actor, reseller_authorized_at=now()`; revocar solo desde `role='reseller'` → `role='customer'` + nulls + `revokeAllSessions` + invalidar `catalog:price`. Estado inesperado → `RESELLER_STATE_INVALID` (409). Constraints `ck_reseller_*` = última red.
- **Auditoría:** `admin.user.suspend|reactivate|reseller_authorize|reseller_revoke`, `entityType="user"`, `before/after` **solo** `{role,status,reseller_authorized_at}`; nunca email/nombre/teléfono.

### 7.3 Pricing / audiencia

```ts
// Contrato consumido, no reimplementado:
audienceFor(session) = session?.role === "reseller" ? "reseller" : "client"
// checkout (dueño):
unitPrice = audience === "reseller"
  ? round2(listPrice * (1 - store_settings.reseller_discount_pct/100))
  : listPrice
order_items.list_price = listPrice
order_items.reseller_discount_pct = audience === "reseller" ? setting : 0
```

- El `session` es el de `getSession` (rol releído cada request; `suspended`/`deleted`/reseller inválido ⇒ `null` ⇒ client).
- El cliente **nunca** envía audiencia, `unitPrice`, `reseller_discount_pct` ni totales.

### 7.4 FX

Contrato **existente** que la UI consume (A-FX de Catálogo):

```ts
type FxPublishInput = { rate: string; note?: string }; // fxPublishSchema estricto
type FxRateRow = { id: string; rate: string; note: string | null; created_at: string };
```

- `publishFxRateAction(input)` → `{ok:true,data:FxRateRow}`; INSERT append-only, audit `catalog.fx.publish`, invalida `fx`+`price`, rate limit 30/min.
- `listFxRatesAction()` → `FxRateRow[]` (20, `created_at DESC, id DESC`).
- `ConfigOverview.fx` sigue `{rate,createdAt}|null`; sin `created_by`. El rate viaja como string.
- No se implementa `FX_RATE_STALE` en v1.

### 7.5 Errores por superficie (Parte A)

| Código | Superficie | Copy / comportamiento |
|---|---|---|
| `PRODUCT_NOT_FOUND` / `CATEGORY_NOT_FOUND` / `VARIANT_NOT_FOUND` | Admin | “El registro ya no existe o fue eliminado.” |
| `CATALOG_CONFLICT` | Admin | “Ya existe un registro con esos datos.” |
| `VARIANT_POLICY_VIOLATION` | Admin | “La variante es de proveedor: se administra en Proveedores.” |
| `VARIANT_PRICE_INCOMPLETE`, `PRICE_BELOW_COST` | Admin | `defaultTitleForCode` + campo resaltado; sin `detail` |
| `USER_NOT_FOUND` | Admin clientes | “El usuario ya no existe.” |
| `USER_ACTION_NOT_ALLOWED` | Admin clientes | “No podés moderar a este usuario (admin, vos mismo, anonimizado o eliminado).” |
| `RESELLER_STATE_INVALID` | Admin clientes | “El usuario no está en el estado requerido para esa acción.” |
| `PRICE_MARGIN_AT_RISK` | Checkout (consumido) | Copy de checkout; no se re-especifica acá |
| `VALIDATION_FAILED` | Admin | errores por `fields` |
| `INTERNAL_ERROR` | Todas | genérico + `correlationId` solo en admin |

---

## 8. Seguridad

- **Autorización:** páginas admin heredan el guard del layout; cada acción pasa por `runAdminMutation`/`runAdminRead` (401/403). No hay chequeo solo-cliente.
- **Moderación (IDOR/BOLA + TOCTOU):** `userId` llega del cliente, pero el servidor hace `SELECT ... FOR UPDATE` y aplica guardas por fila (`id<>actor`, `role<>'admin'`, `deleted_at/anonymized_at IS NULL`, estado esperado). Dos acciones concurrentes serializan por el lock; la segunda ve el estado nuevo y devuelve 403/409 sin doble audit. Suspender/revocar revoca sesiones en la misma TX.
- **FX:** admin-only, rate limit 30/min, Zod estricto, solo INSERT; el trigger rechaza UPDATE/DELETE. `rate` no se acepta como float ni se recalcula en el cliente.
- **Pricing:** la audiencia y el precio son server-side; el cliente nunca manda rol, audiencia, unit price ni pct. La UI no calcula precios.
- **PII:** allowlist estricta. Clientes sin `phone`; emails enmascarados si `anonymized_at`; productos sin costos; FX sin `created_by`. `audit_log` de moderación guarda solo `{role,status,reseller_authorized_at}`. No se loguean tokens ni emails completos.
- **XSS:** `note`/nombres/slugs se renderizan como texto; React escapa. Sin `dangerouslySetInnerHTML`.
- **CSRF:** Server Actions same-origin; sin Route Handlers POST nuevos (D17).
- **Rate limit:** toda mutación admin comparte 30/min por actor (`runAdminMutation`). En memoria (C-3): multi-instancia lo evade; **deuda declarada**.
- **Auditoría:** catálogo `catalog.*`; FX `catalog.fx.publish`; moderación `admin.user.*`; mutación y audit en la misma TX. No se audita lectura.
- **Caché:** `force-dynamic` en páginas con sesión; invalidación `catalog:price` al autorizar/revocar revendedor.

---

## 9. Datos, migración y EXPLAIN

### 9.1 Migración
**Ninguna.** `ix_users_created_at_id` ya existe (`0009_admin_indexes.sql`). No se agrega índice de productos (medición ≤7,2 ms a 10k). La migración del split (`ix_conversations_admin_keyset`) es de Parte B.

### 9.2 Evidencia EXPLAIN (heredada y a re-medir)
- Productos p1: 5,5 ms; offset 9k: 7,2 ms; filtro `status+category`: 3,8 ms; búsqueda: 6,7 ms.
- Clientes keyset p1: 0,08 ms; filtro `role+status`: 0,07 ms; `spent*` lateral: 1,1 ms; búsqueda sin match 20k: 15,7 ms.
- Volumen: `orders` 100.042, `users` 20.018, `products` 10.143, `product_variants` 1.043, `categories` 20 (benchmark de `admin-real` §9.2; sintético).

### 9.3 Reglas de query
- Bind `$n`; nada de concatenar input. `strpos(lower(col), lower($n)) > 0` para búsquedas parciales (sin wildcards del usuario). Sin `SELECT *`; allowlist de columnas. Count con los mismos filtros.

---

## 10. Testing

| Superficie | Nivel | Qué se prueba |
|---|---|---|
| `listProducts` filtros/count/cover | 3 (PG real) | Filtros combinados, `q` sin wildcards, `category=none`, conteo, DTO sin precio |
| create/update/delete product, cover | 3 (existente + wiring) | Ya cubierto; se agrega que la UI no envíe campos prohibidos |
| Variantes create/update/list | 3 (existente) | Slots manual/derivado, costo par, política de proveedor, `provider_*` read-only |
| `deleteCategory` | 3 (existente) | Soft-delete con productos sigue permitido; no se agrega guarda |
| `listCustomers` | 3 (nuevo) | Keyset sin huecos/duplicados, filtros, masking, `spent*`, allowlist |
| `setCustomerStatus` / `setCustomerReseller` | 3 (nuevo) + mutation admin | Guardas (self/admin/anonimizado/eliminado/estado), `revokeAllSessions` en TX, constraints, audit allowlist, authz/rate limit, concurrencia (2.ª 403/409, sin doble audit) |
| `fxFreshness` | 2 (unit puro) | Bordes 23:59/24:00/71:59/72:00, fecha inválida ⇒ stale, `now` inyectado |
| `publishFxRateAction` + tarjeta | 3 (existente A-FX + wiring) | Publica/audita/invalida; la tarjeta muestra antigüedad e historial; no edita/borra |
| Regresión FX precios manuales | 3 (existente) | Sin tasa + variante `manual` ⇒ `FX_RATE_MISSING` (503); publicada ⇒ quote/create OK |
| Audiencia/pricing (AC-RES) | 3 | Anónimo ⇒ client; reseller autenticado ⇒ reseller slot + pct snapshot; customer = 0; cliente no puede forzar audiencia |
| `maskEmail` (extraído) | 2 (unit puro) | Mismos outputs que hoy; `@` inválido ⇒ `•••` |
| Páginas RSC / islas | build + manual | `npm run build`, typecheck, lint, recorrido con sesión admin |

**Chequeos estáticos (verify):**
- `rg "adminMocks" src/features/admin/components/admin-products-view.tsx src/features/admin/components/admin-customers-view.tsx` ⇒ 0 / archivos reemplazados.
- `rg "providerVariantId|commission|list_price" src/features/admin/components/admin-products-view.tsx` ⇒ 0.
- `rg "reseller_discount_pct|descuento del" src/features/admin/components/admin-customers-view.tsx` ⇒ 0 (la UI no promete porcentaje).
- `rg "created_by|password_hash|phone" src/features/admin/components/admin-customers-view.tsx src/features/admin/components/admin-fx-card.tsx` ⇒ 0.
- `rg "FX_RATE_STALE|fx_max_age_hours" src` ⇒ 0 en v1.
- `rg "problem\\.detail" src/features/admin` ⇒ 0 en superficies nuevas.

---

## 11. Criterios de aceptación

### Productos

1. **AC-PROD-01** `/admin/productos` renderiza la página 1 desde `products` (no `data/admin.ts`), 20 filas, con título, slug, categoría, variantes, estado, destacado y portada; `total` coincide con el count filtrado. Test con ≥2 productos.
2. **AC-PROD-02** `q`, `status` y `category` se aplican en SQL y se combinan; `q` busca en título/slug sin interpretar `%`/`_`; `category=none` incluye sin categoría y categoría borrada; el total refleja el filtro. Test que distingue cada caso.
3. **AC-PROD-03** Crear producto con los campos del schema persiste y aparece tras refresh; slug inválido ⇒ `VALIDATION_FAILED` con `fields.slug`; duplicado ⇒ `CATALOG_CONFLICT`; audit `catalog.product.create` con `after` allowlisted.
4. **AC-PROD-04** Editar carga valores actuales, envía solo campos editados y persiste; audit `catalog.product.update` con `before/after`; no se puede asignar categoría inexistente.
5. **AC-PROD-05** Eliminar producto pide confirmación, hace soft-delete (`deleted_at`), desaparece de la lista y no borra otros productos; sin checkbox ni borrado masivo.
6. **AC-PROD-06** “Guardar portada” con `public_id` válido persiste en `product_images` (`is_cover=true`), reemplaza la anterior y no sube archivos; sin `CLOUDINARY_CLOUD_NAME` muestra placeholder y no inventa URL.
7. **AC-PROD-07** El drawer de variantes llama `listVariantsAction({productId})` y muestra nombre, entrega, 4 slots y estado; una variante `provider_*`/`provider_variant_id` se muestra “Proveedor”, sin editar, con link a `/admin/proveedores`.
8. **AC-PROD-08** Crear variante envía el payload exacto: nombre, `fulfillmentType`, `isEnabled`, `position`, costo par o ambos vacíos, slots; derivado envía `marginPct` y **no** `amount`; slot ausente se omite. Persiste y aparece; audit `catalog.variant.create`.
9. **AC-PROD-09** Editar variante no cambia `fulfillmentType`; permite deshabilitar; variante de proveedor ⇒ `VARIANT_POLICY_VIOLATION`; audit `catalog.variant.update`; no existe acción de borrar variante.
10. **AC-PROD-10** El gestor de categorías lista, crea, edita y elimina; eliminar hace soft-delete y audita `catalog.category.delete`; si `productCount > 0` la confirmación lo advierte y los productos quedan “Sin categoría” (D4).
11. **AC-PROD-11** La pantalla no muestra Proveedor, Precio base, SKU, stock ni acciones masivas; no envía `sku`, `provider*`, `commission*`, `priceMode` ni `listPrice`; `list_price` no se lee en la lista.
12. **AC-PROD-12** Errores de action se muestran por `code` (+ `correlationId` admin) sin `detail`; un 401/403 no rompe la página.
13. **AC-PROD-13** [Should] El gestor muestra `productCount` y la confirmación de borrado advierte cuántos productos quedarán sin categoría; no se deshabilita el botón.

### Clientes

14. **AC-CLI-01** `/admin/clientes` lee `users` reales (no mocks), 25 por página, orden `created_at DESC, id` con keyset; columnas Nombre, Email, Rol, Estado, Registro, Último ingreso. Sin borrado ni checkbox masivo.
15. **AC-CLI-02** Filtros `q`/`role`/`status` server-side; el cursor sobrevive solo dentro del mismo filtro; “Primera página” lo limpia. Test de keyset: una fila nueva al tope no duplica ni saltea.
16. **AC-CLI-03** Si `anonymized_at IS NOT NULL`, el email se muestra enmascarado con badge “Anonimizado”; el DTO no contiene `phone`, `password_hash`, tokens ni hashes.
17. **AC-CLI-04** [Should] `spentBob`/`spentUsd` se muestran como strings, sumando solo `paid|fulfilling|completed` por moneda; sin convertir monedas.
18. **AC-CLI-05** Un 401/403/DB error muestra el estado de error con `code`/correlación; lista vacía ⇒ “Sin clientes con estos filtros”, sin filas inventadas.
19. **AC-CLI-06** `EXPLAIN` de la página 1 usa `ix_users_created_at_id`; no hay `Seq Scan` de `users` para el orden.
20. **AC-CLI-07 (suspender/reactivar)** Fila elegible (no admin, no el actor, no anonimizada/eliminada) muestra `Suspender` si `active` o `Reactivar` si `suspended`, con confirmación; llama `setCustomerStatusAction({userId,status})`; `ok:true` refresca. Servidor: `SELECT ... FOR UPDATE`; inexistente ⇒ `USER_NOT_FOUND` (404); self/admin/anonimizado/eliminado ⇒ `USER_ACTION_NOT_ALLOWED` (403); estado inesperado ⇒ `USER_ACTION_NOT_ALLOWED`; audit `admin.user.suspend|reactivate` con `{role,status,reseller_authorized_at}`. Sin borrado.
21. **AC-CLI-08 (suspender revoca)** Suspender ejecuta `revokeAllSessions(userId,{client})` en la **misma TX** que el `UPDATE` y el audit. Test PG: el token previo deja de resolver (`getSession` → `null`) y la fila de `sessions` queda con `revoked_at` no nulo; reactivar **no** restaura sesiones. Dos suspensiones concurrentes serializan por el `FOR UPDATE`: una cambia el estado, la otra recibe 403/409 y no duplica audit.
22. **AC-CLI-09 (autorizar revendedor)** Solo desde `role='customer' AND status='active'` (y no self/admin/anonimizado/eliminado): `UPDATE role='reseller', reseller_authorized_by=actor, reseller_authorized_at=now()`; se cumplen `ck_reseller_authorized` y `ck_reseller_not_self`. La UI dice “Hacer revendedor” y **no** promete porcentaje. Estado inesperado ⇒ `RESELLER_STATE_INVALID` (409); self ⇒ `USER_ACTION_NOT_ALLOWED` (403); inexistente ⇒ `USER_NOT_FOUND` (404); audit `admin.user.reseller_authorize`; invalida `catalog:price`.
23. **AC-CLI-10 (revocar revendedor)** Solo desde `role='reseller'`: `UPDATE role='customer'`, nulls, `revokeAllSessions` en la misma TX e invalidación `catalog:price`. Test: la sesión previa queda revocada y el siguiente cálculo usa los slots de cliente (no los `reseller`); estado inesperado ⇒ `RESELLER_STATE_INVALID`; audit `admin.user.reseller_revoke`.
24. **AC-CLI-11 (authz, rate limit y no-secretos)** Sin sesión 401; rol no-admin 403; las 2 acciones comparten el rate limit 30/min de `runAdminMutation`; son Server Actions (sin Route Handler). El DTO y el `audit_log` nunca incluyen `password_hash`, `phone`, email/nombre en audit ni tokens. Tests nivel 3; si Stryker admin cubre los comandos nuevos, mutation obligatoria (si no, se declara en verify).

### Pricing / audiencia (nuevo)

25. **AC-RES-01 (audiencia server-side)** El precio mostrado/cotizado/creado se resuelve con la sesión del servidor: **sin sesión ⇒ audiencia `client`** (precio de cliente normal); solo una sesión válida con `role='reseller'` (status active, autorización vigente) ⇒ audiencia `reseller`. La audiencia **nunca** se acepta por body, query, cookie ni header. Test: request anónimo a PDP/quote ⇒ `roleAudience='client'`; request de revendedor autenticado ⇒ `'reseller'`; un `audience=reseller` inyectado en el body no cambia nada.
26. **AC-RES-02 (modelo B: slot + pct + snapshot)** Para audiencia reseller, `unit_price = round2(list_price × (1 − store_settings.reseller_discount_pct/100))` y `order_items.reseller_discount_pct` guarda el setting; customer/guest guardan `0` y `unit_price = list_price`. Se alinea con `specs/checkout` AC-PRECIOS-5 y `specs/admin-proveedores` AC-PRECIOS-5. **Bloqueado si `feat/admin-proveedores` no está mergeada**; se reporta, no se silencia.
27. **AC-RES-03 (rol habilita slots)** Con `role='reseller'` el resolver usa `price_reseller_{BOB,USD}`; con `customer`/`guest` usa `price_client_{BOB,USD}`. Cambiar el rol cambia la audiencia del siguiente cálculo. Test con misma variante y ambos roles.
28. **AC-RES-04 (moderación invalida precio)** Autorizar/revocar revendedor invalida `catalog:price`; el siguiente cálculo usa la audiencia nueva. La UI no promete un porcentaje; el setting se edita en “Precios y reservas” (dueño `specs/admin-proveedores`), no se duplica acá.

### FX

29. **AC-FX-01 (lectura)** `/admin/configuracion` muestra la tarjeta “Tipo de cambio USD→BOB” con la tasa vigente (última por `created_at DESC, id DESC`), su `created_at` exacto, la antigüedad calculada en servidor y el badge de estado. Sin filas: “Sin tasa publicada” + banner; nunca una tasa inventada. Test con 0 y 1 fila.
30. **AC-FX-02 (publicar)** Formulario con `rate` string según `fxPublishSchema` (`^\d{1,8}(\.\d{1,6})?$`, >0) y `note` opcional 1..200; submit `publishFxRateAction`. Éxito: fila nueva al tope, toast y refresh; audit `catalog.fx.publish` con `before/after` e invalidación `fx`+`price`. Inválidos (`0`, negativo, texto, >8 enteros/6 decimales, note >200) ⇒ `VALIDATION_FAILED` con `fields` y **cero escrituras**; rate limit 30/min; admin-only.
31. **AC-FX-03 (antigüedad)** `fxFreshness(createdAt, now)` con cortes exactos: `fresh ≤24 h`, `review >24 h ≤72 h`, `stale >72 h`; la tarjeta muestra “Vigente”/“Revisar”/“Vencida” con texto + `aria-label` (el color no es el único indicador). La edad usa el reloj del servidor. Test unitario en 23:59/24:00/71:59/72:00 y fecha inválida.
32. **AC-FX-04 (historial append-only)** El historial lista hasta 20 filas (`rate`, `note`, `created_at`, DESC) y es solo lectura: no hay editar/borrar. El DTO no expone `created_by`; el trigger append-only sigue rechazando UPDATE/DELETE (test existente).
33. **AC-FX-05 (el bloqueo queda probado)** Sin tasa y con una variante `manual` en BOB, `quoteOrder` y `createOrder` fallan `FX_RATE_MISSING` (503) y **cero escrituras** (tests existentes). Publicada una tasa desde la UI, el mismo quote resuelve y un pedido nuevo congela `fx_rate_to_bob`; un pedido anterior conserva su tasa.
34. **AC-FX-06 (política v1 blanda)** Tasa `>72 h` = “Vencida” **solo advertencia**; el checkout sigue usando la última tasa y **no** se agrega `FX_RATE_STALE` ni `fx_max_age_hours` en v1 (`rg` en verify = 0). Si el dev cambiara a política dura, este AC se reemplaza y requiere migración + código + copy + tests.

### Performance

35. **AC-PERF-01** `EXPLAIN` de clientes página 1 usa `ix_users_created_at_id`; el keyset no hace `Seq Scan` de `users`.
36. **AC-PERF-02** `EXPLAIN` de productos página 1, offset 9k, filtro y búsqueda queda ≤10 ms en la BD de sesión; sin índice nuevo.
37. **AC-PERF-03** `EXPLAIN` de variantes por producto usa `uq_variants_name_active`/`ix_variants_product` y queda ≤1 ms.
38. **AC-PERF-04** La evidencia se midió con los volúmenes declarados; el seed y los planes completos no se commitean. `ix_orders_admin_keyset` sigue fuera (dueño `specs/admin` G-5) y no se da por resuelto.

---

## 12. Fuera de alcance, deuda y riesgos

### 12.1 Fuera de alcance (con dueño)
| Ítem | Dueño | Motivo |
|---|---|---|
| Soporte, invitado, A-4, C-4, login suspendido | `specs/admin-soporte` (Parte B) | Split §15.4 |
| Cálculo del pct reseller en checkout | `specs/checkout` / `specs/admin-proveedores` | AC-PRECIOS-5; `admin-core` lo consume |
| Tarjeta “Precios y reservas” (`reseller_discount_pct`, TTL, redondeo) | `specs/admin-proveedores` | AC-PRECIOS-2; no se duplica |
| Vincular/registrar proveedor | `specs/admin-proveedores` | Superficie Vemper |
| Antifraude (cola/listas/settings) | `specs/antifraude` | Contrato del owner |
| `/admin/pedidos`, reembolsos, dashboard | `specs/admin` | Fuera del objetivo A-1/A-2 |
| `ix_orders_admin_keyset` | `specs/admin` G-5 | 100k pedidos |

### 12.2 Deuda aceptada explícitamente
- Sin tests de interacción de componentes (D15); el cableado se cubre con build + manual. Costo: una regresión de click no la detecta CI.
- Búsqueda de clientes sin match ~15,7 ms a 20k; trigram = v1.1. Costo: latencia de un filtro.
- Rate limit en memoria (C-3). Costo: abuso multi-instancia.
- Productos por offset; a 100k productos habría que revisar. Base declarada: 10k.
- **FX v1 blanda:** una tasa vieja se muestra “Vencida” pero no bloquea checkout; un pedido nuevo podría usar una tasa de >72 h. Costo: riesgo de margen, visible en la tarjeta.
- **Modelo B depende de `feat/admin-proveedores`:** hasta el merge, `main` inserta `0` y el rol solo cambia de slots. Costo: la UI de moderación habilita un rol cuyo pct no se aplica todavía; visible en verify.

### 12.3 Bloqueos condicionales del go-live (no silenciosos)
```
🛑 Deuda condicional de Parte A:
- Política FX dura: v1 advierte pero no bloquea una tasa vencida.
  Impacto: un pedido nuevo con tasa de >72 h puede mispricear; se ve en la tarjeta, no se impide.
  Para cerrarlo: decisión §15.1 revertida + FX_RATE_STALE + fx_max_age_hours (migración y copy).
- Modelo B (pct reseller): main aún no lo aplica.
  Impacto: el rol reseller cambia de slots pero el pct global queda en 0.
  Para cerrarlo: mergear/aplicar feat/admin-proveedores (AC-PRECIOS-5) antes o junto con este apply.
¿Se cierran antes del go-live, o quedan como deuda explícita?
```

---

## 13. Coordinación con specs vecinas

| Spec | Relación | Acción |
|---|---|---|
| `specs/admin-real` | Origen del split | **Superada**; se deja como fuente histórica con puntero. |
| `specs/admin` | AC-CLI-1..8 (clientes), AC-CFG-6 (contacto), AC-ORD-1 | Se consume; **esta spec implementa AC-CLI-3..7** (moderación) citando reglas, sin duplicar. |
| `specs/checkout` | Enmienda A-5/A-6; AC-PRECIOS-5 | Dueño del pct y snapshot; `admin-core` consume y verifica AC-RES-02. **No cambia.** |
| `specs/admin-proveedores` | AC-PRECIOS-2/5; tarjeta “Precios y reservas” | Dueño del setting y su UI; no se duplica. **No cambia.** |
| `specs/catalogo` | Contrato de productos/variantes/categorías y A-FX | Se consume; no se cambia el resolver ni precios. |
| `specs/admin-soporte` | Parte B del split | Depende de `maskEmail` extraído acá y de la moderación (suspensión) para su AC de login. Orden: A → B. |
| `specs/e1-secretos-reposo` | Reserva de migraciones 0017/0018 | Irrelevante para A (sin migración). |

---

## 14. NO VERIFICADO / decisiones por falta de dato

- Volumen real de `users` (benchmark 20k sintético).
- Si el dev quiere “desde” con FX en la lista de productos (hoy se omite).
- Si `feat/admin-proveedores` se mergea antes del apply (bloquea AC-RES-02).
- Si el dev quiere búsqueda parcial de clientes en v1 (hoy exacta/`strpos`).
- `CLOUDINARY_CLOUD_NAME` en producción: si falta, la portada se guarda pero no se previsualiza; no se inventa URL.

---

## 15. Decisiones del dev (resueltas de `admin-real` §15)

> El dev resolvió **15.1 (blanda)**, **15.4 (partir en dos)** y delegó el resto: “adoptá tu recomendación y dejalo registrado”. Esta tabla deja el registro. No se re-preguntan.

| # | Decisión | Resolución registrada | Dónde vive |
|---|---|---|---|
| 15.1 | Política FX vencida | **BLANDA**: `Vigente ≤24 h`, `Revisar 24–72 h`, `Vencida >72 h`, alerta visible; no bloquea checkout. | `admin-core` D10, AC-FX-03/06 |
| 15.2 | Borrado de productos/categorías/etiquetas | **Soft delete (v1)**; la UI dice “archivar”; sin hard delete. | `admin-core` D4, AC-PROD-05/10 |
| 15.3 | Búsqueda de soporte | **Exacta (v1)** (código/email); parcial/trigram = v1.1. | `admin-soporte` |
| 15.4 | Un ciclo o dos specs | **Partido en dos**: A `admin-core`, B `admin-soporte`. | Este split |
| 15.5 | Botones “Siguiente paso” | **Ejecutan** con confirmación (recomendación aceptada). | Fuera del alcance de A/B (dueño `specs/admin` pedidos); se registra acá |
| 15.6 | Entradas a `/admin/usuarios` y `/admin/soporte` | **Sin entradas nuevas**; accesibles por URL; `/admin/soporte` redirige en B. | `admin-soporte` |
| 15.7 | Evento de contrato para vista invitado | **Ninguno en v1**; el contrato `order_issue` create+list alcanza. | `admin-soporte` |

> **Nota sobre 15.5:** los botones de “siguiente paso” son de `/admin/pedidos`/dashboard, que no forman parte del alcance de `admin-real` ni de este split. Se registra la recomendación aceptada (ejecutan) para que el dueño (`specs/admin`) la consuma; no se implementa acá.

---

## 16. Orden de apply

Ver `specs/admin-core/tasks.md`. Resumen: helper `maskEmail` → productos (data → UI) → clientes (lectura → moderación) → verificación de pricing/audiencia → FX → evidencia EXPLAIN → gates. **No sellar.**

## Enmiendas (reconciliación 2026-12-14)

> Se registran las enmiendas ya descritas por `specs/paginas-html` y `specs/home-editable` (R8), sin agregar contrato nuevo. Re-sello autorizado por escrito por el dev.

| Origen | Sección / línea afectada | Enmienda |
|---|---|---|
| `specs/paginas-html` | `:367` (XSS), `:176`/`:246` (campos), `:26` (pantallas/nav) | Excepción acotada al sink `SanitizedHtml`; `descriptionHtml` en el drawer; pantalla Páginas + nav. |
| `specs/home-editable` | lectura admin | Agregar la lectura admin aditiva `searchHomeProducts` (búsqueda global de productos, incl. ocultos, sin cambiar `listProducts`/`listCategories`). |


Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-14 sha256:bb8a53c92773
