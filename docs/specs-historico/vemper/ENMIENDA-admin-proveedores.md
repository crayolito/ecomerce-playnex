# ENMIENDA — Admin de proveedores (`/admin/proveedores`)

> Estado: **PROPUESTA — pendiente de aprobación del dev.** No se implementó nada de
> esta enmienda. Fecha: 2026-12-10. Dueño del spec: `specs/vemper/spec.md` (sellado).
> Origen: pedido del dev del 2026-12-10 (punto 5), que va más allá de lo que
> `tasks.md` U4.10 declara.

## Qué está implementado hoy (sin enmienda)

U4.10 tal cual está en `tasks.md`: la pantalla `/admin/proveedores` dejó el mock
(`adminMocks.suppliers`, `AdminSupplier` inventado) y muestra datos reales de
`provider_accounts` + `provider_sync_runs` + `provider_variants`:

- saldo (créditos o USD según `cost_currency`), umbral editable y fecha de la
  última alerta de saldo bajo;
- estado de sync (al día / vencido / en curso), última corrida OK y las últimas
  cinco corridas con `items_seen`/`items_changed`/`error` redactado;
- espejo del catálogo por proveedor (título, costo USD, vinculadas, prueba,
  faltante);
- habilitar/deshabilitar y editar umbral por la Server Action admin (sesión →
  rol → rate limit → allowlist → TX {update + `audit_log`}).
- `PROVIDER_ACCOUNT_NOT_FOUND` (404) si el proveedor no existe.

Contra `tasks.md`, eso cubre U4.10 y nada más.

## Lo que el pedido agrega y **no** está en el spec

### E-1 — Últimas `provider_requests` en la tarjeta del proveedor

Hoy el diagnóstico de llamadas vive sólo en SQL (runbook §3). El pedido pide verlo
en la pantalla.

**Propuesta:** una query por proveedor (`ORDER BY created_at DESC LIMIT 20`) con
`created_at`, `method`, `endpoint`, `status_code`, `duration_ms`, `error` — las
columnas que ya existen en `provider_requests`. **Nunca** `request_payload` ni
`response_payload` (pueden traer credenciales de la línea).

- **AC-E1.1** La respuesta de la server action no incluye cuerpos de request/response
  ni ningún valor de credencial (test que serializa el DTO y busca `username`,
  `password`, `m3u`).
- **AC-E1.2** El costo es O(1) queries por proveedor (sin N+1 por request).

### E-2 — Mapeo producto/variante ↔ plan del proveedor (alta, edición, baja)

Es la unidad **U4.1–U4.9** de `tasks.md`, hoy **bloqueada por NV-4** (§"Orden" del
spec: *U4 linking admin → NO arranca*). El pedido la pide explícita.

**Hallazgo que desbloquea el caso ZonaMovie:** NV-4 pregunta "qué campo pide cada
producto de recarga". En ZonaMovie **no hay campo por producto**: `POST /lines`
sólo requiere `plan_id` (ver `docs/proveedores/zonamovie-api.md` §POST /lines);
`username`, `password`, `bouquets`, `notes` son opcionales y los genera el
proveedor. Por lo tanto, para ZonaMovie, `input_schema = {}` y el mapeo es
`product_variants ↔ provider_variants (external_price_id = plan.id)`.

**Propuesta:** habilitar U4 **sólo para registros de proveedor con `input_schema`
vacío** (ZonaMovie). Vemper sigue bloqueada por NV-4 (sus recargas piden un dato
por producto) hasta verificarlo con evidencia, como ya exige `STATUS.md`.

Al aprobarse, la implementación es la del `design.md` §6, sin desvíos:

- `application/link-provider-variant.ts` + Server Action admin, orquestada por
  `runAdminMutation` (authz, rate limit, allowlist, TX única, `audit_log`
  `variant.provider_link` con before/after sin secretos).
- Allowlist: `productVariantId`, `providerVariantId`, `fulfillmentType`
  (`provider_code` | `provider_topup`), `inputSchema`, `marginPct` por slot,
  `isEnabled`. Rechazo explícito de montos, de `own_stock`/`manual_chat` y de
  `provider_*` sin `provider_variant_id`.
- Precio **siempre derivado**: no se persiste monto; `price_mode='commission'`
  (legado), `list_price=0`, `cost` desde el espejo; `is_enabled=false` salvo que
  el admin lo encienda.
- Tests: BFLA (customer/reseller → `FORBIDDEN`, sin sesión → `UNAUTHENTICATED`),
  el monto derivado no se escribe, y baja (`provider_variant_id = null`) vuelve la
  variante a `manual_chat` sin dejar precio huérfano.

**Verificación previa obligatoria (Catálogo):** `design.md` §330 avisa que la
allowlist admin de `0003` rechaza `provider_*` y `price_mode='commission'`, y pide
que Catálogo confirme que (a) no se rompe su allowlist y (b) consume
`v_variant_availability` con la condición de saldo. Sin esa confirmación, U4 no
arranca aunque esta enmienda se apruebe.

### E-3 — Disponibilidad fail-closed visible por variante

Pedido: ver en pantalla si una variante del espejo está publicada u oculta por
`v_variant_availability`.

**Propuesta:** agregar al DTO del espejo una columna `visible` leída de
`v_variant_availability` (la vista ya es la fuente de verdad; no se recalcula en
TS para no duplicar la regla de saldo/frescura).

- **AC-E3.1** `visible=false` se muestra con el motivo (`sin cuenta`, `cuenta
  deshabilitada`, `saldo desconocido`, `saldo < umbral`, `sync vencido`) resuelto
  por la misma vista, no por lógica nueva.
- **AC-E3.2** Si la vista y la tarjeta discrepan (p. ej. sync posterior al render),
  no se inventa estado: se muestra el dato de la vista tal como vino.

## Riesgo si no se aprueba

- El admin no puede dar de alta un plan nuevo sin SQL manual: el catálogo se
  sincroniza (espejo) pero ninguna variante queda vinculada.
- El saldo y el sync se monitorean; las llamadas al proveedor se siguen
  diagnosticando sólo por SQL.
- La disponibilidad se infiere de "saldo + sync" en la tarjeta y no de la vista
  que realmente decide la publicación: dos fuentes para la misma verdad.
