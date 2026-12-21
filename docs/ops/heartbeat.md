# Heartbeat de los ticks — cómo detectar que un tick dejó de correr

Fuente de verdad del **registro**: `src/lib/ops/tick-registry.ts`.
Cadencia, timeout y fuentes de señal salen de ahí; este documento no inventa
números: cada umbral es `2 × cadence.minutes` del tick dueño.

Dos señales, ninguna depende de que el scheduler avise:

- **Señal A — corrida observable**: cada handler emite **una** línea
  `tick.finished`/`tick.failed` con `tick`, `ok`, `durationMs`,
  `correlationId` y `counters` (JSON plano de numéricos). Es la única señal
  para `purge-tick` y `chat-auto-close-tick`.
- **Señal C — trabajo pendiente**: edad del ítem más viejo de la cola que el
  tick debe drenar, más contadores de filas rotas (`processing` colgados,
  `dead` recientes). Es la señal de `email`, `pagos`, `fraud` y
  `fulfillment`, y —con otras tablas— también de los dos ticks de
  proveedores, que **no** usan `jobs`.

Regla única: **sin corrida OK en `2 × cadencia` ⇒ alerta por tick**; **edad
de la cola `> 2 × cadencia` ⇒ alerta por cola**; **dos `5xx`/timeouts
seguidos (`alertAfterMisses: 2`) ⇒ alerta**. El canal de alerta es un monitor
externo (D-4): la spec no trae mailer.

## 1. Consultas sobre `jobs`

Las tres consultas usan solo columnas existentes (`status`, `queue`,
`run_at`, `locked_at`, `finished_at`) e índices `ix_jobs_ready` /
`ix_jobs_stuck`.

### 1.1 Backlog listo (edad del ítem más viejo que ya debería haberse corrido)

```sql
SELECT queue,
       count(*)                AS pending,
       now() - min(run_at)     AS oldest_age
FROM jobs
WHERE status = 'pending'
  AND run_at <= now()
GROUP BY queue
ORDER BY oldest_age DESC;
```

### 1.2 Colgados (`processing` con lock viejo)

```sql
SELECT queue, count(*) AS stuck
FROM jobs
WHERE status = 'processing'
  AND locked_at < now() - interval '5 minutes'
GROUP BY queue;
```

`recoverStuck` los devuelve a `pending` en la corrida siguiente (>5 min).
Un `stuck > 0` sostenido ⇒ el consumidor no corre o muere a mitad de lote.

### 1.3 Muertos recientes

```sql
SELECT queue, count(*) AS dead_24h
FROM jobs
WHERE status = 'dead'
  AND finished_at > now() - interval '24 hours'
GROUP BY queue;
```

### 1.4 Cola → tick → umbral

| Tick | Cola(s) a vigilar | Umbral (`2 × cadence`) |
|---|---|---|
| `email-tick` | `email` | 30 min |
| `pagos-tick` | `checkout` | 10 min |
| `fraud-tick` | `post_payment`, `fraud` | 4 min |
| `fulfillment-tick` | `fulfillment` | 4 min |
| `purge-tick` | — (no encola ni drena colas) | solo señal A |
| `chat-auto-close-tick` | — (no encola ni drena colas; barre `conversations`) | solo señal A |

`pagos-tick` además sondea Binance Pay: el poll **no encola** en `jobs`, así
que no tiene señal C propia; su salud se ve en la línea `tick.finished` de la
corrida (señal A).

## 2. Proveedores — el heartbeat no es `jobs`

`provider-tick` y `provider-sync` no encolan en `jobs`. Su señal C vive en
`provider_orders` y `provider_sync_runs`.

### 2.1 Backlog reclamable del tick (edad del intent más viejo)

```sql
SELECT provider,
       count(*)                             AS due,
       now() - min(next_retry_at)           AS oldest_age
FROM provider_orders
WHERE status IN ('pending', 'unknown')
  AND next_retry_at <= now()
GROUP BY provider;
```

Cubre el índice `ix_provider_orders_work` (restringido a
`pending|processing|unknown`). Un `oldest_age > 2 min` **con `due > 0`**
durante al menos **2 cadencias** ⇒ el tick no está drenando.

### 2.2 Intents en estado `unknown` (alerta de negocio)

```sql
SELECT provider, count(*) AS unknown_orders
FROM provider_orders
WHERE status = 'unknown'
GROUP BY provider;
```

`unknown > 0` ⇒ **revisión manual** por proveedor: no se borra la fila ni se
crea una orden nueva (idempotencia por `(provider, idempotency_key)`).

### 2.3 Sync: último `ok` y fallos seguidos

```sql
SELECT provider,
       max(started_at) FILTER (WHERE status = 'ok')      AS last_ok_at,
       count(*) FILTER (WHERE status = 'failed'
                        AND started_at > now() - interval '2 hours')
                                                          AS failures_2h
FROM provider_sync_runs
GROUP BY provider;
```

Umbral: **sin `ok` en 30 min** (2 × 15) o **≥ 2 fallos seguidos** ⇒ alerta.
**No** se mira el HTTP del sync: un sync fallido responde `200
{status:"failed"}` (contrato), así que el código HTTP no distingue éxito de
fallo.

### 2.4 Proveedor habilitado sin job (fan-out incompleto)

```sql
SELECT a.provider
FROM provider_accounts a
LEFT JOIN provider_sync_runs r
       ON r.provider = a.provider
      AND r.started_at > now() - interval '30 minutes'
LEFT JOIN provider_orders o
       ON o.provider = a.provider
      AND o.updated_at > now() - interval '30 minutes'
WHERE a.enabled = true
  AND r.id IS NULL
  AND o.id IS NULL;
```

El filtro es `provider_accounts.enabled = true`. Un proveedor habilitado que
no aparece en ninguna de las dos tablas en **30 min** ⇒ **falta su job** en el scheduler (drift del panel de Dokploy).
Es la única forma de detectar un fan-out incompleto sin que el repo conozca la
lista de proveedores: el panel es la fuente, el registro solo exige “un job
por proveedor habilitado”.

### 2.5 Proveedor → tick → umbral

| Tick | Fuente / consulta | Umbral (`2 × cadence`) |
|---|---|---|
| `provider-tick` | `provider_orders.next_retry_at` (§2.1) + `unknown` (§2.2) | 2 min con backlog > 0 durante ≥ 2 cadencias; `unknown > 0` ⇒ alerta de negocio |
| `provider-sync` | `provider_sync_runs` (§2.3) | 30 min sin `ok` o ≥ 2 fallos |

## 3. `purge-tick`: solo señal A

`purge-tick` **no encola y no drena colas**: no tiene señal C. Si deja de
correr, se detecta por la **ausencia de `tick.finished`** en `2 × cadencia`
(2880 min = 2 días), no por `jobs`. Su activación tiene gate propio de datos
destructivos: `docs/ops/runbook-ticks.md` §Activación de `purge-tick`.

## 4. Corrida OK por tick

| Tick | Cadencia | `maxSilenceMinutes` | Alerta si… |
|---|---|---|---|
| `chat-auto-close-tick` | 60 min | 120 | no hay `tick.finished` con `ok:true` en 120 min |
| `email-tick` | 15 min | 30 | no hay `tick.finished` con `ok:true` en 30 min |
| `pagos-tick` | 5 min | 10 | no hay `tick.finished` con `ok:true` en 10 min |
| `fraud-tick` | 2 min | 4 | no hay `tick.finished` con `ok:true` en 4 min |
| `fulfillment-tick` | 2 min | 4 | no hay `tick.finished` con `ok:true` en 4 min |
| `purge-tick` | 1440 min (1/día) | 2880 | no hay `tick.finished` con `ok:true` en 48 h |
| `provider-sync` | 15 min | 30 | no hay `tick.finished` con `ok:true` en 30 min (por proveedor) |
| `provider-tick` | 1 min | 2 | no hay `tick.finished` con `ok:true` en 2 min (por proveedor) |

Los dos ticks de proveedores se evalúan **por proveedor habilitado**: el
mismo handler corre una vez por job del panel, y cada corrida emite su propia
línea.

## 5. Señal diferida: `tick_runs`

**No existe** la tabla `tick_runs` (`tick`, `started_at`, `finished_at`,
`status`, `counters`, `correlation_id`) ni su migración en este ciclo:
crearla requiere migración y el ciclo es de cero migraciones
(`migrate ≠ boot`). Queda **diferida**.

**Disparador para crearla**: cuando la señal C no alcance —por ejemplo, para
medir duración histórica por tick, para alertar sobre `purge-tick` sin
depender del backend de logs, o si las tres consultas de `jobs` se vuelven
caras con el volumen de `dead`. Hasta entonces, la fuente de la señal A es el
log (`tick.finished`/`tick.failed`) y la de la señal C, este documento.

## 6. Qué no hace el heartbeat

- No ejecuta los ticks ni los reintenta: eso es del scheduler
  (`docs/ops/scheduler.md`).
- No cambia estados de `jobs` ni de `provider_orders`: es **solo lectura**.
  Prohibido `UPDATE` manual sobre `jobs` (runbook §Parada).
- No inventa proveedores: el panel es la fuente; el repo solo verifica que
  cada proveedor habilitado tenga corridas recientes.
