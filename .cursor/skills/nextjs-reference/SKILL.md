---
name: nextjs-reference
description: "Trigger: next.config, app router, page.tsx, route.ts, Server Components, Server Actions, proxy.ts, middleware, cache, render, deploy de Next. SOLO si el proyecto es Next.js: rol de cada archivo y qué referencia leer."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Referencias de Next.js (divulgación progresiva)

Este skill NO define proceso (`odd-kit.mdc`) ni política (`constitution.mdc`). Guarda el criterio específico de Next. Cargá SOLO la referencia que la tarea necesita — nunca todas.

> **Precedencia:** constitución > esta skill > `frontend-reference` / `backend-reference`.
> Esta skill manda en lo ESPECÍFICO de Next (qué rol tiene cada archivo, cómo se implementa la frontera server/cliente, cache, runtime). La constitución manda en POLÍTICA (seguridad, testing, API, errores) — no cambia por framework.
> Si el proyecto ya tiene un ejemplo del mismo patrón, seguí ESE, no el de la referencia.

## Lo primero: Next es DOS stacks en un repo — el rol lo define el archivo, no la carpeta

Next mezcla código de servidor y de cliente bajo `app/`. Las reglas glob del kit (`frontend-layers.mdc`, `patterns-by-layer.mdc`) no pueden distinguirlo por ruta. **La tabla de rol de `references/rol-por-archivo.md` resuelve qué regla aplica a cada archivo y es de lectura obligatoria antes de escribir código Next.** Resumen:

| Archivo | Rol | Regla que aplica |
|---|---|---|
| `'use client'` (y todo lo que importa) | Frontend | `frontend-layers.mdc` completo |
| Server Component (sin directiva, en `app/`) | Presentación server | Esta skill: puede llamar al DAL/use-case directo; NO React Query, NO `fetch` a su propia `/api` |
| `actions.ts` con `'use server'` / `app/**/route.ts` | Controller (endpoint público) | `patterns-by-layer.mdc` → Controllers |
| `features/*/use-cases.ts` | Aplicación | `patterns-by-layer.mdc` → Use Cases (sin `next/*`, sin ORM directo) |
| `dal/` o `features/*/data.ts` con `import 'server-only'` | Repository + autorización | `patterns-by-layer.mdc` → Repositories + `references/auth.md` |
| `proxy.ts` (o `middleware.ts` legacy) | Borde de transporte | `references/auth.md` — solo chequeo optimista |

## Piso no negociable día 1 (mismo estatus que Seguridad en la constitución)

- **Server Action = endpoint público.** Valida input (zod) y autorización DENTRO de la action o del DAL que llama. Que el botón no se vea no protege nada. Sin eso → 🛑 bloquea merge (no es deuda).
- **`import 'server-only'`** en todo módulo que toque BD, secretos o lógica interna.
- **El proxy nunca es la única capa de authz.** Se re-autoriza en action/route/DAL.
- **`onRequestError` en `instrumentation.ts` = el "manejador global" que la constitución exige siempre** (→ API y errores: "Error tragado = prohibido. Manejador global siempre."). Tracing OTEL sigue opt-in.
- **Versión soportada** (`references/versiones-seguridad.md`). Fuera de soporte sin plan = 🛑.

## Referencias

| Archivo | Cargar cuando la tarea involucra... |
|---|---|
| `references/rol-por-archivo.md` | **Siempre al escribir Next.** Frontera server/cliente, DAL + DTO, `server-only`, taint, qué regla del kit aplica a cada archivo |
| `references/estructura.md` | Estructura de carpetas (feature-based + `use-cases.ts` fino), cuándo NO Clean Architecture completa, preset de dependency-cruiser |
| `references/actions-routes-errores.md` | Escribir/auditar Server Actions o Route Handlers: validación, authz, forma del resultado de error, `onRequestError` |
| `references/auth.md` | Sesión, proxy.ts, dónde se decide la autorización |
| `references/cache-render.md` | Cache Components, `'use cache'`, `updateTag`/`revalidateTag`/`refresh`, estrategia de render por ruta |
| `references/deploy-runtime.md` | Self-hosted vs Vercel, conexiones a BD, estado en memoria, duración de funciones, jobs |
| `references/testing-next.md` | CÓMO se testea en Next (async Server Components → E2E). El QUÉ lo define la constitución |
| `references/versiones-seguridad.md` | Versión del proyecto, soporte LTS, parches mensuales, CVEs de RSC. **Datos con fecha — único archivo a actualizar** |

Errores → `error-contract`; BD → `database`; UI → `frontend-reference`; jobs → `backend-reference`. Detalle: `references/fronteras-fuentes.md`.
