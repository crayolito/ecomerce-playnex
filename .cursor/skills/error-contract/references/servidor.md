# Contrato de errores — servidor

> Leer ANTES de definir, emitir o cambiar un error (API, Server Action, cola). Índice: `../SKILL.md`.

## Extremo 1 — Lo que emite el backend: RFC 9457 (Problem Details)

Estándar IETF, sucesor de RFC 7807. `Content-Type: application/problem+json`. **No se inventa formato propio**: gateways, SDKs y clientes ya lo parsean.

```json
// HTTP/1.1 409 Conflict
{
  "type": "https://api.ejemplo.com/errors/order-already-delivered",
  "title": "La orden ya fue entregada",
  "status": 409,
  "detail": "La orden VM-2800 fue entregada el 2026-05-30 y no puede cancelarse.",
  "instance": "/api/orders/VM-2800/cancel",
  "code": "ORDER_ALREADY_DELIVERED",
  "correlationId": "corr-abc-123"
}
```

| Campo | Regla |
|---|---|
| `type` | URI estable del TIPO de error; idealmente resuelve a doc. Sin docs todavía: `about:blank` |
| `title` | Corto, humano, **no cambia entre ocurrencias del mismo tipo** |
| `status` | Duplica el HTTP status (útil si un proxy lo reescribe) |
| `detail` | Explica ESTA ocurrencia. Sin internos, sin stack, sin nombres de tabla ni de proveedor |
| `code` *(extensión)* | **Obligatorio.** Código interno estable. Es EL contrato: el cliente hace `switch` sobre esto, nunca sobre el texto |
| `correlationId` *(extensión)* | **Obligatorio.** Puente con los logs. Sin él, el reporte del usuario es inservible |
| `errors` *(extensión, solo 422)* | `[{ field, code, message }]` — **todos** los errores de validación juntos, nunca de a uno |

Éxito, para simetría: `{ data, meta? }` (constitución → API Design).

### Los `code` son contrato — evolucionan como los campos

- **Agregar** un `code` nuevo: libre, pero **el cliente tiene que poder no conocerlo** (ver fallback abajo). Todo `code` nuevo se avisa al equipo de frontend en el mismo PR.
- **Cambiar el significado** de un `code` existente, o **quitarlo**: es BREAKING igual que quitar un campo. Se versiona o se depreca con plazo (constitución → Cambios de contrato).
- **Nunca** reusar un `code` retirado para otra cosa.
- Un `code` se escribe `UPPER_SNAKE_CASE`, describe el problema de negocio, no la implementación: `ORDER_ALREADY_DELIVERED`, no `SQL_CONSTRAINT_23505`.

### Transporte sin HTTP status (Server Actions de Next, RPC, mensajes de cola)

Cuando el transporte no tiene status HTTP (una Server Action devuelve un valor, no una respuesta), el contrato NO cambia: viajan los mismos `code` y `correlationId`, y `fields` para validación (equivale a `errors[]` de HTTP).

```ts
{ ok: false, error: { code: "ORDER_ALREADY_DELIVERED", correlationId: "corr-abc-123", fields?: { email: ["INVALID_FORMAT"] } } }
```

- Errores **esperados** (validación, regla de negocio) se **retornan** con esta forma; los **inesperados** se lanzan y los atrapa el manejador global. En Next, además, producción reemplaza el mensaje de una excepción lanzada por uno genérico: el texto nunca viaja por excepción.
- El texto lo pone el cliente por catálogo de `code`, igual que con RFC 9457 (Extremo 2 no cambia).
- Route Handlers de Next (`route.ts`) SÍ son HTTP: RFC 9457 completo.
- Cableado en Next: `.cursor/skills/nextjs-reference/references/actions-routes-errores.md`.

### Mapeo situación → HTTP status

| Situación | Status |
|---|---|
| Recurso no existe | 404 |
| Request malformado (sintaxis, JSON roto) | 400 |
| Bien formado pero semánticamente inválido | 422 |
| Conflicto con el estado actual | 409 |
| No autenticado 401 · Autenticado sin permiso | 403 |
| Rate limit | 429 |
| Dependencia externa caída (retries agotados) 502/504 · Propio sobrecargado | 503 |
| Bug | 500 opaco |

Elegí un criterio 400 vs 422 y sostenelo en TODO el API. La consistencia importa más que la elección.

Jerarquía de clases de error, handler global, retry/backoff/timeout/breaker: `.cursor/skills/backend-reference/references/error-handling.md`.
