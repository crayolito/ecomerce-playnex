# Activación de los ticks en Dokploy — checklist de go-live (U19)

> **Estado: NO EJECUTADO.** El apply de `specs/ops` no crea ni edita scheduled
> jobs, variables ni deploys: todo cambio en Dokploy requiere OK explícito del
> DEV **por acción** (`specs/ops/design.md` §6). Este documento y
> `scripts/ops-activation-plan.mjs` son el insumo para esa fase; el agente nunca
> los aplica por iniciativa propia.

## 1. Insumo: plan derivado del registro

```sh
# 7 ticks active, reserved vacío, rutas únicas (no toca Dokploy ni la red)
node scripts/ops-activation-plan.mjs --check

# Una línea JSON por job: nombre, cron, ruta, timeout y comando exacto
node scripts/ops-activation-plan.mjs \
  --application-id=<id de la app web> \
  --providers=<a,b> \
  --purge-time=HH:MM
```

- `--application-id`: sale de `application-search` (MCP Dokploy, solo lectura).
- `--providers`: **no se deriva del código**; sale de
  `select provider from provider_accounts where enabled` (la lista real).
  Sin `--providers` el script no emite el fan-out: no se inventa.
- `--purge-time`: la cadencia es 1/día (D-10) pero la hora es del DEV; sin esa
  bandera `purge-tick` se omite con aviso.
- Cada `command` es el verificado en `design.md` §6: `timeout 30 node -e
  'fetch(…)'` porque `node:20-alpine` no trae `curl`. El secreto se lee del env
  del contenedor (`process.env.CRON_SECRET`), **nunca** se pega en el panel.

## 2. Checklist por acción (P0 → P5)

Cada paso se propone al DEV y espera su OK. Si el paso anterior no cumple su
verificación, **no se avanza**.

| Paso | Acción en Dokploy | Verificación |
|---|---|---|
| **P0** | Deploy del código con **cero** jobs. `DATABASE_URL` y `CRON_SECRET` cargados; `CRON_SECRET_PREVIOUS` vacío | `POST` sin header ⇒ `401`; con header ⇒ `200 {data}` con ceros; baseline de `jobs` y `provider_orders` anotada |
| **P1** | Crear job `email-tick` (15 min) | 2 cadencias con `tick.finished ok:true`; `sent + duplicated == claimed`; ningún `dead` nuevo |
| **P2** | Crear job `pagos-tick` (5 min) | 3 cadencias `ok`; `dead` no crece; backlog de `checkout` baja |
| **P3** | Crear job `fraud-tick` (2 min) | `post_payment` drena; aparecen `fulfillment/order.release` |
| **P4** | Crear job `fulfillment-tick` (2 min) | Un pedido recorre `paid → release → delivery`; `stock_units` e intents coherentes |
| **P4.5** | `purge-tick` (1/día) **solo con dry-run + dump** de `sessions`/`user_tokens`/`refunds` | La primera corrida manual devuelve una magnitud coherente con el dry-run |
| **P4.6** | `provider-sync` (15 min) y `provider-tick` (1 min) **por proveedor habilitado** | 2 cadencias de sync con `status="ok"`; tick con `retry.claimed > 0` con backlog y `0` sin él |
| **P5** | Alertas (D-4) + drill de rotación de secreto | Viejo+nuevo ⇒ 200, solo viejo ⇒ 401; la alerta dispara al desactivar un job a propósito |

Detalle operativo y comandos por tick: `docs/ops/runbook-ticks.md`.
Gate destructivo de `purge-tick`: §6.3 de `specs/ops/spec.md`.

## 3. Verificación posterior (solo lectura)

```sh
# Cada job «activo» tuvo que dejar una línea por corrida (sin PII ni secretos)
#   {"type":"tick.finished","tick":"<id>","ok":true,...}
# Heartbeat por señal y umbrales: docs/ops/heartbeat.md
```

- Un proveedor habilitado **sin** job se detecta por el heartbeat: no aparece
  en `provider_sync_runs` dentro de 30 min. No se usa HTTP como latido (un sync
  fallido responde `200`).
- `200 { skipped: "locked" }` / `{ skipped: "in_progress" }` es una corrida
  correcta (otra toma el lock), no un fallo.

## 4. Reversión

| Job | Efecto de desactivarlo |
|---|---|
| `email-tick` | El outbox retiene jobs `pending`; lo ya enviado no se des-envía |
| `pagos-tick` | El backlog queda `pending`; lo expirado no se des-expira |
| `fraud-tick` | Los `order.paid` quedan encolados; no hay releases nuevos |
| `fulfillment-tick` | Entregas hechas no se deshacen; `processing` lo recupera `recoverStuck` (> 5 min) |
| `purge-tick` | Lo borrado solo vuelve del dump |
| proveedores | Los intents quedan `pending` en Postgres y drenan al reactivar; **no** se borra ni se re-crea nada |

**Prohibido** durante una reversión: `UPDATE`/`DELETE` manual sobre `jobs`,
des-exprimir pedidos, des-enviar correos o borrar órdenes del proveedor.
