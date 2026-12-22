# Server Actions, Route Handlers y errores

> El FORMATO del error es contrato transversal: `.cursor/skills/error-contract/references/servidor.md` (incluye "Transporte sin HTTP status" para actions). Acá solo el cableado Next.

## Server Action — checklist de cada action (el orden importa)

1. Parsear input con el `schema.ts` de la feature (zod). Nunca confiar en tipos del cliente: la action se puede invocar con cualquier payload.
2. Obtener sesión y **autorizar** (función + objeto). Si la authz vive en el DAL, la action igual lo llama — nunca lee datos por fuera del DAL.
3. Llamar al use-case con datos planos.
4. Invalidar cache (`updateTag` para read-your-writes del que escribió; ver `cache-render.md`).
5. Devolver resultado tipado (abajo). `redirect()` después de mutar va FUERA de try/catch (lanza internamente).

Valores críticos (precio, rol, saldo) se recalculan en el server — constitución. Idempotency key en actions de dinero igual que en un POST.

## Forma del resultado — errores esperados son valores, inesperados son excepciones

Guía oficial de Next: los errores esperados (validación, regla de negocio, 404 de dominio) se **retornan** y se muestran con `useActionState`; los inesperados se **lanzan** y los atrapan `error.tsx` / `global-error.tsx`.

```ts
type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; correlationId: string; fields?: Record<string, string[]> } }
```

- `code` y `correlationId` = los mismos campos del RFC 9457 (error-contract). El texto lo pone el cliente por catálogo (constitución), nunca `error.message` del server.
- En producción Next reemplaza el mensaje de una excepción lanzada por uno genérico: un flujo que "anda en dev" mostrando `error.message` se rompe en prod. Otra razón para retornar lo esperado.

## Route Handler (`route.ts`)

Mismo checklist (validar → autorizar → use-case), respuesta éxito `{ data, meta? }`, error `application/problem+json` RFC 9457 completo. Es lo que consumen terceros, webhooks y apps móviles: se versiona como cualquier API (constitución → breaking = versionar). Webhooks: verificación de firma + idempotencia (constitución → controles situacionales).

## Manejador global = `onRequestError` (NO es opt-in)

`instrumentation.ts` exporta `onRequestError`, que recibe errores de Server Components, Route Handlers, Server Actions y proxy antes de que Next arme su respuesta. Ahí se registra con `correlationId` y se reporta. Es el "manejador global siempre" de la constitución. Lo opt-in es el tracing distribuido (`registerOTel` en `register()`), que se agrega cuando se pide (`backend-reference/references/logging.md`). `error.tsx` solo cubre la UI de errores de render; no reporta nada por sí solo.

**Trampa:** `register()` corre una vez por instancia, no por request. Estado por request fuera de AsyncLocalStorage (una variable de módulo "request actual") se mezcla entre usuarios con concurrencia.

## Audit — hallazgos específicos

- Action sin validación de input o sin authz interna → 🔴 (no deuda: vulnerabilidad activa).
- Action que devuelve la entidad del ORM completa → 🟠 (allowlist de lectura).
- `fetch` desde Server Component a `/api` propia → 🟡.
- Sin `onRequestError` en prod → 🟠 (error tragado).
