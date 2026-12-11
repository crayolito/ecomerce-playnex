# Runbook — Proveedores v2 (ZonaMovie)

Operación del fulfillment automático por créditos: qué mirar, qué correr y qué
**nunca** se corre desde CI. Complementa `specs/vemper/spec.md` (contrato) y
`docs/proveedores/zonamovie-api.md` (API del proveedor).

## 1. Configuración (una vez)

| Env | Uso |
|---|---|
| `ZONAMOVIE_API_KEY` | clave `X-API-Key` del proveedor |
| `ZONAMOVIE_API_BASE_URL` | `https://zone593.com:2096/api/v1/public` |
| `ZONAMOVIE_HTTP_TIMEOUT_MS` | opcional; default `10000` |
| `ZONAMOVIE_MIN_INTERVAL_MS` | opcional; espaciado mínimo entre requests (default `250` = 4 req/s, `0` lo desactiva) |
| `CRON_SECRET` | Bearer del tick interno |

Sin `ZONAMOVIE_API_*` el cliente responde `config` sin llamada externa: no se
cobra y no se crea nada (fail-closed).

El cliente se auto-limita con `ZONAMOVIE_MIN_INTERVAL_MS` **antes** de cada
request (incluidos los reintentos) y además respeta `Retry-After` del `429`. El
límite real de la clave es por minuto y no viene en la respuesta: si el proveedor
devuelve `429` seguidos, subí el intervalo en lugar de bajar los reintentos.

La cuenta del proveedor vive en `provider_accounts`:

```sql
SELECT provider, enabled, cost_currency, credits_usd_rate, balance_amount,
       low_balance_threshold, balance_checked_at, low_balance_alerted_at,
       sync_interval_minutes, stale_after_intervals, has_webhooks,
       idempotency_window_seconds
FROM provider_accounts WHERE provider = 'zonamovie';
```

Requisitos para publicar: `enabled = true`, `balance_amount` y
`low_balance_threshold` **no nulos**, saldo ≥ umbral, último sync `ok` dentro de
`sync_interval_minutes × stale_after_intervals`, plan no `is_trial`. Si algo falta,
la vista `v_variant_availability` oculta las variantes (fail-closed).

## 2. Operación diaria

1. **Sync** de catálogo + saldo (cada `sync_interval_minutes`):

```bash
curl -sS -X POST "$BASE_URL/api/internal/jobs/provider-sync" \
  -H "Authorization: Bearer $CRON_SECRET"
```

2. **Tick** de intents (sondeo, sin webhooks):

```bash
curl -sS -X POST "$BASE_URL/api/internal/jobs/provider-tick" \
  -H "Authorization: Bearer $CRON_SECRET"
```

Ambos devuelven `{"skipped":"locked"}` si otra instancia ya corre: es normal.

## 3. Diagnóstico

```sql
-- Corridas de sync (una por intento)
SELECT id, status, items_seen, items_changed, balance, error, started_at, finished_at
FROM provider_sync_runs WHERE provider = 'zonamovie'
ORDER BY started_at DESC LIMIT 10;

-- Intents vivos
SELECT id, order_item_id, status, attempt_no, retry_count, next_retry_at,
       external_order_id, last_error
FROM provider_orders WHERE provider = 'zonamovie'
  AND status IN ('pending','processing','unknown','failed')
ORDER BY updated_at DESC LIMIT 20;

-- Llamadas HTTP (90 días; sin secretos ni bodies)
SELECT created_at, method, endpoint, status_code, duration_ms, error
FROM provider_requests WHERE provider = 'zonamovie'
ORDER BY created_at DESC LIMIT 50;

-- Alertas admin (audit_log es append-only)
SELECT created_at, action, entity_type, entity_id, after
FROM audit_log WHERE action LIKE 'provider.%'
ORDER BY created_at DESC LIMIT 20;
```

Estados: `pending` (espera ventana/saldo), `processing` (en vuelo),
`completed` (línea creada y entregada), `unknown` (no sabemos si se creó: se
sondea, **nunca** se crea otra), `failed` (definitivo: revisar y resolver por
chat).

## 4. Smoke manual de creación (gasta 1 crédito)

**Solo humano, nunca CI ni tests.** Primero preflight sin gastar:

```bash
node --env-file=/root/proyectos/ecommerce/.env \
  scripts/zonamovie-smoke-create.mjs --plan-id 132
```

Sale con código 2 y no crea nada. Con confirmación explícita:

```bash
node --env-file=/root/proyectos/ecommerce/.env \
  scripts/zonamovie-smoke-create.mjs --plan-id 132 --yes-gastar-creditos
```

Qué verifica: `/me`, `/credits`, `POST /lines` con `notes=playnex:smoke-<ts>` y
la lectura de la línea creada. La salida va enmascarada (sin clave, sin
credenciales, sin hosts). La línea de prueba **no** se borra: eliminarla a mano
en el panel del proveedor.

## 5. Incidencias típicas

| Síntoma | Causa probable | Acción |
|---|---|---|
| `provider.balance.low` en `audit_log` | saldo < umbral o desconocido | recargar créditos; el próximo sync limpia la alerta |
| variantes ocultas sin error | sync viejo o cuenta deshabilitada | correr sync; revisar `provider_sync_runs` |
| `last_error = 'POST /lines timeout'` y `status='unknown'` | respuesta ambigua | el tick reconcilia por `notes`; **no** forzar creación |
| `last_error = 'sin permiso de credenciales (403)'` | la clave no tiene el permiso | `GET /me` y corregir permisos del proveedor |
| `provider.sync.failed` | `/plans` caído o config inválida | revisar `error` de la corrida; reintentar el sync |

## 6. Prohibiciones

- No reusar una `Idempotency-Key` vencida ni "forzar" un `POST /lines` desde SQL
  o consola: el camino es el tick (reconcilia primero).
- No borrar filas de `provider_orders`/`provider_requests`: son el historial de
  auditoría del gasto.
- No commitear `.env` ni pegar la clave en tickets/chat/logs.
