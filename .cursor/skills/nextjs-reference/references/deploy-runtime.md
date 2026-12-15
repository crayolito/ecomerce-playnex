# Deploy y runtime — el modelo cambia según DÓNDE corre

> La premisa "Next no es un backend con proceso persistente" es cierta SOLO en serverless. Antes de aplicar cualquier regla de esta referencia, identificá el runtime real (Dockerfile / nixpacks / `output: 'standalone'` → self-hosted; `vercel.json` o proyecto en Vercel → serverless) y declaralo en el documento ODD.

## Tabla de decisión por runtime

| Tema | Self-hosted (`next start` / standalone en VPS, Dokploy, Docker) — **default de este kit** | Vercel (Fluid compute) |
|---|---|---|
| Proceso | Node persistente, como Nest | Instancias reutilizadas, no deterministas |
| Conexiones a BD | Pool normal del ORM (igual que Nest). Tamaño del pool × réplicas ≤ `max_connections` menos margen | Pool en scope de módulo + `attachDatabasePool` de `@vercel/functions` (cierra ociosas antes de suspender); con Prisma, vía driver adapter |
| Estado en memoria | Sirve para cache local barato. Con >1 réplica NO para rate limit, locks ni sesión → store externo | Nunca confiable entre requests |
| Duración | Sin límite del framework; el límite es tu proxy/timeout | 300s default; hasta 800s GA en Pro/Ent; 1800s en **beta**, configurado por función |
| ISR / Image Optimization | Funcionan, pero el cache vive en disco de ESA instancia: con varias réplicas hace falta cache handler compartido | Gestionado |
| Jobs programados | Trigger externo (ver abajo) | Vercel Cron → Route Handler con `CRON_SECRET` |
| Observabilidad | Collector OTEL propio (SigNoz de `topology.md`) | Integración de Vercel o OTLP |

## Base de datos — criterio, no catálogo de proveedores

- Problema real en serverless: agotamiento de conexiones por muchas instancias. Soluciones, en orden de menor a mayor costo de revertir: (1) pool bien dimensionado + `attachDatabasePool` en Vercel, o pooler en modo transacción (PgBouncer/Supavisor/el del proveedor); (2) driver HTTP serverless del proveedor para edge; (3) capa gestionada (Prisma Accelerate). **Migrar de motor/proveedor nunca es el primer movimiento** — es la decisión más cara de esta lista.
- En self-hosted nada de esto aplica: pool normal. Si el VPS comparte CPU con Postgres, el cuello es CPU, no conexiones (`database/runtime/topology.md`).
- Elección de proveedor (Neon, Supabase, PlanetScale, Turso…): decisión de un solo sentido → ADR con números del proyecto. No se mantiene tabla de proveedores en el kit: se desactualiza en meses.

## Jobs y cron en Next

Next no trae scheduler. Criterio general (cuándo cron, dónde corre, límite de CPU): `.cursor/skills/backend-reference/references/jobs-scheduling.md`. Delta Next:
- **Prohibido** scheduler in-process en `instrumentation.ts` (`node-cron` en `register()`): corre una vez POR INSTANCIA → con 2 réplicas ejecuta doble, y compite con el render en el mismo event loop.
- Patrón: Route Handler `app/api/cron/<job>/route.ts` protegido con `Authorization: Bearer ${CRON_SECRET}`, idempotente, con lock de solapamiento, disparado por el scheduler de la plataforma (Dokploy/cron del host) o Vercel Cron. Trabajo pesado → no en el handler: encola y un worker aparte lo procesa.

## Qué sacar de Next siempre (cualquier runtime)

WebSockets persistentes de negocio (chat, colaboración) → servicio dedicado o proceso aparte. Cómputo CPU-bound sostenido (video, ML) → worker con CPU acotada. Esto dispara la propuesta (ODD) → componente de runtime nuevo con número que lo justifique.
