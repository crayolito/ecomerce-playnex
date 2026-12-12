# Runbook — arranque y parada de los ticks

Ejecutable por quien opera el VPS sin leer código. El registro
(`src/lib/ops/tick-registry.ts`) es la fuente de verdad de rutas, cadencias y
locks; el disparo vive **fuera del repo** (scheduled jobs de Dokploy, D-1).

> **Cada cambio en Dokploy lo hace el DEV con OK explícito por acción.** Este
> runbook no ejecuta nada: describe el orden y las verificaciones.

## Datos del entorno (fijos en este despliegue)

- URL interna: `http://127.0.0.1:3000` (loopback dentro del contenedor, sin
  pasar por Traefik ni TLS — D-8).
- Auth: `Authorization: Bearer $CRON_SECRET`. El secreto **nunca** se pega en
  el panel ni en este documento: el job hereda el env del contenedor.
- `curl` **no** existe en la imagen `node:20-alpine`; el comando del job usa
  `timeout 30 node -e "fetch(…)"`.
- Zona horaria del panel: `UTC`, con offsets escalonados `0/15/30/45 s`
  (D-7).
- El deploy **P0 va con cero jobs**: nada se activa hasta que el código
  esté desplegado y el entorno cargado.

---

# Arranque

## 0. Prerrequisito — entorno de la app

1. `CRON_SECRET` presente en el env de la app (`.env.example` lo lista
   comentado; en producción vive en el gestor de secretos).
2. `DATABASE_URL` presente y con migraciones al día (`npm run db:migrate`).
3. Verificación rápida dentro del contenedor:

```sh
timeout 30 node -e "console.log(Boolean(process.env.CRON_SECRET))"
```

Si imprime `false`: **no se activa ningún job**. Sin secreto, las 7 rutas
responden `503 INTERNAL_TICK_NOT_CONFIGURED`.

4. Redeploy del código actual **antes** de crear jobs: un panel con jobs y una
   app sin `DATABASE_URL` da 7 fallos por cadencia.

## 1. Probar la auth a mano (por tick, sin jobs)

Desde **dentro** del contenedor, con el secreto en una variable de shell:

```sh
# 401 sin header
node -e "fetch('http://127.0.0.1:3000/api/internal/jobs/email-tick',{method:'POST'}).then(r=>console.log(r.status))"

# 200 con header y colas vacías ⇒ { data } con ceros
node -e "fetch('http://127.0.0.1:3000/api/internal/jobs/email-tick',{method:'POST',headers:{authorization:'Bearer '+process.env.CRON_SECRET}}).then(async r=>console.log(r.status, await r.text()))"
```

Checklist por tick (mismo patrón, cambiando la URL):

| Tick | Ruta | Esperado con header (colas vacías) |
|---|---|---|
| `email-tick` | `/api/internal/jobs/email-tick` | `200 {data:{claimed:0,…}}` |
| `pagos-tick` | `/api/cron/pagos-tick` | `200 {data:{expire:{…},poll:{…}}}` |
| `fraud-tick` | `/api/internal/jobs/fraud-tick` | `200 {data:{claimed:0,…}}` |
| `fulfillment-tick` | `/api/internal/jobs/fulfillment-tick` | `200 {data:{claimed:0,…}}` |
| `purge-tick` | `/api/internal/jobs/purge-tick` | ver §Activación de `purge-tick` — **no** se prueba «por las dudas» |
| `provider-sync` | `/api/internal/jobs/provider-sync?provider=<habilitado>` | `200 {data:{status:"ok"…}}` o `skipped` |
| `provider-tick` | `/api/internal/jobs/provider-tick?provider=<habilitado>` | `200 {data:{locked:true,…}}` |

Un `?provider=` inexistente responde `422 VALIDATION_FAILED`: es correcto y
**no** ejecuta trabajo.

## 2. Verificar el backlog antes de activar

```sql
SELECT queue, status, count(*) FROM jobs GROUP BY 1, 2 ORDER BY 1, 2;
SELECT provider, status, count(*) FROM provider_orders GROUP BY 1, 2 ORDER BY 1, 2;
```

Anotar los números: son la línea base para comparar después de cada
activación.

## 3. Activar en orden de dependencia (D-9)

**`email-tick` → `pagos-tick` → `fraud-tick` → `fulfillment-tick`**

- `email-tick` primero: es independiente y no toca dinero.
- `pagos-tick` produce `order.paid` (y expira pedidos vencidos).
- `fraud-tick` convierte `order.paid` en `order.release`.
- `fulfillment-tick` consume `order.release` y dispara el kick de proveedores.

Para cada tick, crear el job con `timeout 30 node -e "fetch(…)"`, cadencia y
tz de `docs/ops/scheduler.md`, y **esperar 2 cadencias**. No se pasa al
siguiente si el anterior no muestra `tick.finished` con `ok:true` o si su
cola crece.

### 3.1 Ticks de proveedores (P4.6)

Después de que los 4 de drenaje estén estables:

1. `provider-sync`: cadencia **15 min**, **un job por proveedor con
   `provider_accounts.enabled = true`**, con `?provider=<name>` en la URL.
2. `provider-tick`: cadencia **1 min**, mismo fan-out por proveedor.
3. Verificar dos cadencias seguidas de sync con `status:"ok"` y una corrida
   del tick con `claimed > 0` cuando hay backlog (`provider_orders` con
   `next_retry_at <= now()`).

Detalle de fan-out y comandos exactos: `docs/ops/scheduler.md`
(§Expansión por proveedor).

## 4. Verificar latencia funcional

Con los 4 ticks activos, un pedido de prueba debe cumplir:

- `paid` → `order.release` en **≤ 2 × cadencia** de `fraud-tick` (4 min).
- `order.release` → `delivery` en **≤ 2 × cadencia** de `fulfillment-tick`
  (4 min).
- correo de reembolso en **≤ 2 × cadencia** de `email-tick` (30 min).
- con proveedores activos, el intent sale del backlog en **≤ 2 × cadencia**
  de `provider-tick` (2 min).

Si una etapa tarda más, revisar `docs/ops/heartbeat.md` §1 y §2 antes de subir
nada: la cadencia se mide, no se adivina.

## 5. Registrar la activación

Anotar en el ticket/cambio: opción de disparo usada (D-1 = scheduled job de
Dokploy), dónde vive la config del panel, fecha/hora de cada activación y la
línea base del punto 2. Sin ese registro no se puede revertir con criterio.

Plan derivado del registro, checklist por acción (P0…P5) y reversión:
`docs/ops/activacion-dokploy.md` + `node scripts/ops-activation-plan.mjs`.

---

# Parada

## 1. Desactivar en orden inverso

**`purge-tick` → `fulfillment-tick` → `fraud-tick` → `pagos-tick` →
`email-tick`** (y por último los dos de proveedores).

`purge-tick` primero si hay que apagar todo: es el único que no produce nada
para otros ticks. Después se cortan los consumidores antes que los
productores, para que un productor no siga encolando hacia un consumidor
detenido.

Si solo se retira **un** tick, se apaga ese job y se deja constancia; no se
apaga el scheduler entero.

## 2. No tocar `jobs`

- **Prohibido** `UPDATE` manual sobre `jobs`. Los `pending` quedan como
  backlog y drenan al reanudar; `run_at` vencido no es un error.
- No se borran filas `processing` ni `dead`: `recoverStuck` (>5 min) las
  recupera al reanudar.

## 3. Verificar el estado congelado

```sql
SELECT count(*) FROM jobs
WHERE status = 'processing'
  AND locked_at < now() - interval '5 minutes';   -- esperado: 0 (o <5 min)

SELECT queue, count(*) FROM jobs
WHERE status = 'pending' GROUP BY 1 ORDER BY 1;    -- esperado: backlog intacto y contado

SELECT queue, count(*) FROM jobs
WHERE status = 'dead'
  AND finished_at > now() - interval '24 hours';   -- esperado: no crece
```

Comparar el conteo de `pending` con la última línea base registrada.

## 4. Reanudar

En el **orden de arranque** (`email → pagos → fraud → fulfillment`, después
proveedores) y verificar que la `age` de cada cola baja
(`docs/ops/heartbeat.md` §1.1). Un backlog que no baja con el tick activo es
un fallo de contrato, no un motivo para subir la cadencia.

---

# Activación de `purge-tick` (la única que borra datos)

Gate de datos destructivos de la constitución. **Ningún paso se saltea.**

## 1. Dry-run de conteo (no borra)

Contar con el **mismo predicado** de cada función (no reescribir el `DELETE`
en el tick, no inventar un `LIMIT`):

```sql
-- purga de sesiones (0002:17)
SELECT count(*) FROM sessions
WHERE (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')
   OR (expires_at < now() - interval '30 days');

-- purga de tokens (0010:31)
SELECT count(*) FROM user_tokens
WHERE (consumed_at IS NOT NULL AND consumed_at < now() - interval '90 days')
   OR (invalidated_at IS NOT NULL AND invalidated_at < now() - interval '30 days')
   OR (consumed_at IS NULL AND invalidated_at IS NULL
       AND expires_at < now() - interval '30 days');

-- contacto de invitado en reembolsos (0007:72) — anonimiza, no borra la fila
SELECT count(*) FROM refunds
WHERE guest_whatsapp IS NOT NULL
  AND status IN ('done', 'rejected')
  AND COALESCE(processed_at, updated_at) <= now() - interval '30 days';
```

Si el número es grande o inesperado: **se para acá**.

## 2. Dump con timestamp

```sh
pg_dump "$DATABASE_URL" \
  -t sessions -t user_tokens -t refunds \
  -f "pre-purge-$(date -u +%Y%m%dT%H%M%SZ).sql"
```

**Sin dump no se activa.** Verificar que el archivo exista y no esté vacío
antes de seguir.

## 3. Registrar el gate

Asentar: conteo esperado de los tres dry-runs, tamaño del dump, ubicación del
dump y quién autorizó la activación.

## 4. Activar y correr una vez a mano

Crear el job con cadencia **1/día** (`1440` min) y ejecutar **una** corrida
manual (mismo comando `node -e "fetch(…)"`, botón de «run now» del panel).

## 5. Verificar la corrida

- El `200 { data }` devuelve `sessions`, `userTokens`, `guestContact`,
  `skippedFunctions`, `durationMs`, `correlationId`.
- Los contadores cuadran en magnitud con el dry-run del paso 1 (pueden ser
  menores: la ventana avanza).
- La línea `tick.finished` queda con `ok:true`; si hay
  `skippedFunctions`, la corrida se cortó por presupuesto y se revisa.
- `guestContact` anonimiza (`guest_whatsapp = NULL`), no borra la fila.

## 6. Reversión

Desactivar el job. Lo borrado **no se recupera** salvo restaurando del dump
del paso 2; lo anonimizado, del mismo dump.
