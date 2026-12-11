# API de Vemper — contrato verificado

> Fuente primaria: documentación pública `https://vemper.games/api-docs` (versión 2.1, última
> modificación 2026-09-10), leída el 2026-12-10.
> Fuente de evidencia: `docs/proveedores/vemper-samples.md`, generado por `scripts/vemper-probe.mjs`
> contra la API real el 2026-12-10 (solo GET, 1 req/s, sin crear pedidos ni gastar saldo).
>
> **Donde la documentación y la API real discrepan, manda la API real** y la discrepancia queda listada
> en §9. Ningún campo de este documento se infiere: si algo no está verificado, dice NO VERIFICADO.

## 1. Base y autenticación (NV-5 — VERIFICADO)

| Dato | Valor |
|---|---|
| Base URL | `https://api.vemper.games/api/v2` |
| Auth | **par obligatorio** de cabeceras: `X-API-Key` + `X-Secret-Key` |
| JWT / `X-Client-Secret` | **no** se usan para este contrato (existen para el checkout de tienda, `/store/orders`) |

Evidencia: `GET /balance` con el par respondió **200**; sin el par la API responde 401
(`API_MAYORISTA_UNAUTHORIZED`).

Consecuencia: son **dos** credenciales (`VEMPER_API_KEY` y `VEMPER_SECRET_KEY`), no una. El adapter debe
exigir ambas: con una sola, es `config` (no se llama y no se cobra).

## 2. Envelope real de las respuestas (discrepa con la doc)

| Caso | Documentación | API real (2026-12-10) |
|---|---|---|
| Éxito | `{ "success": true, "balance": … }` | **`{ "data": { … } }`** |
| Error | `{ "error": { "code", "message" } }` | igual (los 401 no se pudieron inspeccionar más allá del status) |

Verificado en `/balance`, `/products` y `/categories`: el payload viene **dentro de `data`**.
El adapter NO debe leer la raíz; el mapeo a columnas vive en la capa que conoce el espejo.

## 3. `GET /balance` (NV-3 parcial)

**Respuesta 200 real:**

```json
{ "data": { "balance": 0.49 } }
```

- Saldo en **USD** (numérico, no string).
- **Estado de la cuenta al 2026-12-10: 0.49 USD.** Con saldo ≤ 0 el proveedor rechaza `POST /orders`.
- Cabeceras de rate limit observadas: `x-ratelimit-limit: 30`, `x-ratelimit-remaining`, `x-ratelimit-reset`.

## 4. `GET /products` (NV-4 — VERIFICADO)

### 4.1 Paginación (obligatoria en el sync)

`?page=N&limit=M` — **hay que mandar ambos**; si falta uno se ignoran y el proveedor devuelve el catálogo
completo (264 productos al 2026-12-10). Con ambos: `data.pagination = { total, page, limit, totalPages }`.

- **264 productos**, 4 categorías con `productCount`.
- Rate limit observado: `x-ratelimit-limit: 100`.

### 4.2 Producto

| Campo | Tipo | Nota |
|---|---|---|
| `id` | uuid | `product_id` |
| `title` | string | nombre visible |
| `description` / `redeem` | string \| null | `redeem` = instrucciones de canje → **contenido entregable de las gift cards** |
| `vemper_internal_id` | string \| null | id interno, **no** es el `price_id` |
| `images` | `{ square, rectangular, smallSquare }` | pueden ser `null`; **esquema `http://` en varios casos** (§9.3) |
| `categories[]` / `category` | array / string | `category` = primera, por retrocompatibilidad |
| `additional_fields_required` | objeto \| ausente | ver 4.4 |
| `has_server_list` | boolean (opcional) | si el campo es "Server" (no "Server ID") |
| `prices[]` | array | ver 4.3 |

### 4.3 Precio

```json
{ "id": "a5fa0b13-…", "name": "Free Fire 210 + 21 Diamonds", "price": 1.9, "stock": 1179, "currency": "USD" }
```

- `id` es el **`price_id`** que exige `POST /orders`. **No** se usa `product_id`.
- `price` en **USD**, con margen mayorista ya incluido.
- `stock`: `null` = ilimitado; `0` = sin stock.
- No existe `is_trial` en este proveedor (eso es de ZonaMovie).

### 4.4 Campos adicionales por producto (NV-4)

**Claves reales observadas (snake_case):**

```json
"additional_fields_required": {
  "player_id": { "type": "text", "required": true, "label": "Player ID" },
  "server_id": { "type": "text", "required": true, "label": "Server ID" }
}
```

Se envían en `POST /orders` dentro de `additional_fields` con **esas keys**:

```json
"additional_fields": { "player_id": "123456789", "server_id": "1234" }
```

El `label` es solo para la UI; la key es la del payload. El `input_schema` de la variante debe mapear
**las keys reales**, no los labels (el ejemplo de la doc pública usa `"User ID"`/`"Server"`: §9.2).

### 4.5 `GET /products/:productId/servers`

Solo para productos con `has_server_list: true`. Devuelve `{ data: { servers: { "<nombre>": "<server-id>" } } }`
según la doc (**NO VERIFICADO en runtime**: en las páginas consultadas ningún producto traía la lista).
El valor a enviar en `additional_fields` es el **id**, no el nombre.

## 5. `POST /orders` (NV-1, NV-2 — documentado)

```json
{
  "order_id": "ORDER-2024-001",
  "products": [{ "price_id": "price-uuid", "quantity": 2, "additional_fields": { "player_id": "123" } }]
}
```

- `order_id` es **nuestro** identificador y **garantiza idempotencia**: mismo `order_id` ⇒ devuelve el
  pedido existente. **No hay ventana de tiempo documentada** (a diferencia de ZonaMovie).
- Respuesta 201: `data.order` con **`id`** (uuid interno) **y `external_order_id`** (= nuestro `order_id`).
  Estado inicial `pending`, `total_amount` string, `items[]` con `gift_cards` anidado.
- Game Top-ups: pedido **separado** de los demás productos.
- `POST /orders/validate` valida `additional_fields` sin crear orden ni descontar saldo (rate limit
  documentado: 60 req/min).

> `POST` queda fuera del probe: crea pedido y descuenta saldo. La ejecución real se prueba con la
> suite de U5 contra el HTTP simulado, no contra la cuenta de producción.

## 6. `GET /orders/:orderId` (NV-1 — ABIERTO en runtime)

- Estado por `status`: `pending` → `processing` → `completed` | `failed`.
- `completed`: `gift_cards[]` con `{ code, pin, serial_number, value, currency }`, tanto a nivel orden
  como por ítem. En recargas directas el campo trae el string `"Recarga Exitosa"` (sin código).
- `failed`: `error_message` con el motivo; **el saldo se devuelve automáticamente**.
- **`items` puede ser objeto (1 ítem) o array (varios).** Hay que normalizarlo antes de mapear.
- La doc recomienda sondear cada 2–3 s.

**Ambigüedad abierta (NV-1):** el ejemplo de la doc consulta con `external_order_id`
(`getOrderStatus(order.external_order_id)`), pero el curl usa `ORDER_ID_AQUI` sin aclarar cuál de los dos
acepta. La respuesta trae ambos campos, así que **el adapter debe funcionar con cualquiera**: se guarda
`id` en `external_order_id` del espejo y se sondea con el mismo valor que devolvió el create.
Confirmarlo requiere una orden real (ver §8).

## 7. Webhook (NV-6, NV-7 — documentado, NO verificado en runtime)

- Eventos: `order.completed`, `order.failed`.
- Configuración: `POST /webhooks` con `{ url, event | events[], secret }` (el `secret` es opcional; si no
  se manda, el proveedor **genera uno aleatorio** → en la práctica hay que mandarlo).
- Firma: cabecera **`X-Webhook-Signature: sha256=<hex>`**, HMAC-SHA256 con ese `secret`.
- Payload `order.completed`: `{ order_id, order_uuid, status, total_amount, items[], gift_cards[],
  provider, created_at, completed_at }`.
- Payload `order.failed`: igual, sin `gift_cards`, con `error` (string) y `failed_at`.
- **No hay id de evento**: la clave de idempotencia es `<order_id>:<status>` (coincide con el diseño).

**Dos trampas documentadas:**

1. El header trae el prefijo `sha256=`; hay que **quitarlo** antes de comparar.
2. Los ejemplos de la propia doc son **inconsistentes sobre qué se firma**: el de Node hace
   `hmac.update(JSON.stringify(payload))` ya parseado (no es el body crudo) y el de Python usa
   `json.dumps(payload, sort_keys=True)`. Nuestro diseño firma el **body crudo** (INV-6), que es la única
   opción correcta frente a re-serialización; si el proveedor firmara distinto, la firma válida fallaría
   con 401 y se vería en el primer webhook real. Queda como verificación pendiente (§8).

## 8. Qué falta verificar en runtime

| Punto | Cómo se cierra | Riesgo si no |
|---|---|---|
| `GET /orders/:id` acepta `id` o `external_order_id` | una orden real (aunque sea fallida) y probar ambos | sondeo que nunca encuentra la orden |
| Firma del webhook sobre body crudo | primer webhook real con `X-Webhook-Signature` | 401 en todos los webhooks |
| Rate limit exacto de `GET /orders/:id` | cabeceras en una consulta real | backoff mal calibrado |

Ninguno bloquea escribir el adapter ni la suite (HTTP simulado); sí bloquea **cerrar** U5/U6 en producción.

## 9. Discrepancias documentación ↔ API real

| # | Discrepancia | Consecuencia |
|---|---|---|
| 9.1 | Envelope: la doc dice `{ success, … }`; la API devuelve `{ data: … }` | leer `data`; el mapeo falla en silencio si se lee la raíz |
| 9.2 | Keys de `additional_fields`: la doc ejemplifica `"User ID"`/`"Server"`; la API devuelve `player_id`/`server_id` | el `input_schema` debe usar las keys reales |
| 9.3 | Imágenes: `images.square` viene con `http://` (Cloudinary propio del proveedor) | la allowlist SSRF del diseño exige HTTPS: se reescribe el esquema a `https` sobre hosts de confianza o se omite la imagen; nunca se descarga por HTTP |
| 9.4 | Saldo de la cuenta: **0.49 USD** | el sync marcará saldo bajo y la vista fail-closed ocultará las variantes de Vemper hasta recargar |
| 9.5 | Rate limits por endpoint (30 `/balance`, 100 `/products`) mientras la doc cita 60 para validate | backoff por endpoint, no global |

## 10. Cómo regenerar las muestras

```bash
VEMPER_API_BASE_URL=https://api.vemper.games/api/v2 \
  node --env-file=/root/proyectos/ecommerce/.env.local scripts/vemper-probe.mjs
```

Opcional: `--search "Mobile Legends"` (campos adicionales) y `--order <id>` (estado de una orden existente).
Solo GET, 1 req/s, máximo 8 peticiones, respeta `429` con `Retry-After`, y nunca imprime claves ni cabeceras.
