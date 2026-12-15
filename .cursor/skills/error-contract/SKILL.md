---
name: error-contract
description: "Contrato de errores extremo a extremo — el formato que emite el backend (RFC 9457 Problem Details) y el criterio de qué ve el usuario final en la UI. TRANSVERSAL: no es de backend ni de frontend, tiene dos extremos. Cargar SIEMPRE que la tarea defina, cambie o consuma un error de API: diseñar endpoints o códigos de error, escribir el manejador global o exception filter, mapear errores en un interceptor/cliente HTTP, decidir qué mensaje ve el usuario (toast, inline, página de error), o auditar manejo de errores. Aplica igual en cualquier stack y cualquier framework — Nest, Express, Angular, React, Next, Vue: cambia la sintaxis, no el contrato."
---

# Contrato de errores — un solo contrato, dos extremos

> **Por qué esto es transversal y no vive en `backend-reference/` ni en `frontend-reference/`:** un contrato tiene dos puntas. Si el criterio vive en la carpeta de un lado, la fase del otro lado nunca lo carga — el backend termina inventando códigos sin saber cómo se renderizan, y el frontend inventando mensajes sin saber qué le va a llegar. Mismo estatus que `code-comments/`.
>
> **Precedencia:** constitución (política) > esta skill (el contrato) > `backend-reference/references/error-handling.md` (cómo lo implementa el servidor) y `frontend-reference/references/error-resilience.md` (cómo lo absorbe el cliente) > skill de framework (sintaxis).

---

## Decisión de fondo, ya tomada — no re-litigar por proyecto

> **El `code` es el contrato. El texto que lee el usuario es del CLIENTE.**

El servidor manda un identificador estable; el cliente decide qué palabras usa. Razones:

- **i18n**: el servidor no conoce el locale ni debería negociarlo por respuesta.
- **Tono de producto**: el mismo `INSUFFICIENT_STOCK` se dice distinto en un e-commerce que en un panel interno.
- **Superficie de fuga**: un `detail` armado en el servidor termina, tarde o temprano, filtrando el nombre de una tabla o de un proveedor.

`title` y `detail` del RFC igual se mandan — sirven para el log, para el dev que debuggea, para un consumidor que no sea nuestra UI, y como **fallback de último recurso** cuando el catálogo del cliente no conoce el `code`.

**Cuándo dar vuelta esta decisión:** si el API tiene varios consumidores que no controlás (app móvil de otro equipo, integraciones de terceros, portal externo), el catálogo se duplica N veces y el drift es seguro. Ahí conviene que el servidor sea dueño del texto. Es una decisión de arquitectura: se toma una vez, se escribe acá, y no se cambia por feature.

---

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

Cuando el transporte no tiene status HTTP (una Server Action devuelve un valor, no una respuesta), el contrato NO cambia: viajan los mismos `code` y `correlationId`, y `errors` para validación.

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

---

## Extremo 2 — Lo que ve el usuario: criterio único (framework-agnóstico)

> Sin esto, un proyecto termina con cuatro estilos de toast y errores tragados. **Aplica igual en React, Next, Vue, Angular o Svelte**: cambia dónde se engancha, no la decisión.

### Tabla de decisión por tipo de error

| Situación | Qué ve el usuario | Cómo |
|---|---|---|
| Validación de campo (422 con `errors[]`) | Mensaje pegado **al campo** | El form mapea cada `field` + `code` → mensaje del catálogo. Nunca el texto crudo del server |
| Error de negocio esperado (`code` conocido: sin stock, cupón vencido) | Mensaje **inline en el flujo**, accionable | Catálogo central `code → mensaje`. El componente muestra, no traduce |
| Fallo transitorio en una **acción** del usuario (submit, guardar) | Toast/snackbar + **el form conserva lo escrito** + botón rehabilitado | Nunca perder input del usuario ante un error de red |
| Fallo cargando datos de una **sección** | Estado de error local de esa sección, con botón "Reintentar" | El resto de la página sigue viva |
| Fallo cargando datos **críticos de la vista** | Página/panel de error de la ruta | Componente de error reusable; nunca una vista en blanco |
| `401` | Nada visible: refresh silencioso o redirect a login con `returnUrl` validado | Ver security de frontend (open redirect) |
| `403` | "No tenés permiso para esto" — honesto | Nunca fingir "algo salió mal": es autorización, se dice |
| `404` de recurso | Vista de "no existe" **con salida** (volver al listado) | — |
| `5xx` / red caída | Mensaje genérico + reintento. Si es GET idempotente, retry con backoff ANTES de molestar al usuario | Retry solo en idempotentes |
| Bug inesperado | Mensaje genérico + **se reporta solo** a observabilidad | El usuario jamás ve stack ni internos (constitución) |

### `correlationId` — cerrá el circuito de soporte

El backend ya lo emite en cada error y lo escribe en el log. **Si el cliente no lo muestra, toda esa trazabilidad no se cobra**: el usuario reporta "no me dejó guardar como a las 3" y soporte busca a ciegas.

- **En `5xx` y errores inesperados: se MUESTRA.** Texto secundario, copiable de un toque: *"Código de referencia: `corr-abc-123` — compartilo con soporte."*
- **En `4xx` de negocio (409, 422, 403, 404): NO se muestra.** Ahí el usuario tiene una acción concreta; el ID es ruido que lo asusta.
- Siempre se manda a observabilidad, se muestre o no.

### `code` desconocido — el caso que nadie define y siempre pasa

El backend agrega `COUPON_EXPIRED` y el catálogo del cliente todavía no lo tiene. Regla:

1. Mostrar el `detail` del RFC **si vino y es presentable**; si no, el mensaje genérico del tipo de error.
2. **Reportar a observabilidad como bug de sincronización de contrato**, con el `code` y el `correlationId`. No es un estado normal de la app: es una desincronización entre repos que alguien tiene que cerrar.
3. Nunca mostrar el `code` crudo al usuario. `ORDER_ALREADY_DELIVERED` no es un mensaje.

### Reglas duras

- **Error tragado = prohibido.** Todo `catch` que devuelve vacío/valor default sin mostrar ni reportar está mal. O lo ve el usuario, o lo ve el tracking, o ambos — nunca nadie.
- **Los mensajes salen del catálogo central**, no de strings sueltos en componentes. Un cambio de tono o un idioma nuevo no puede significar tocar 40 archivos.
- **Retry automático solo en GET idempotente.** Las acciones del usuario las reintenta el usuario (o con idempotency key mediante — constitución).
- **El contrato se verifica con tests en AMBOS extremos** (constitución → Testing, segundo eje → "Cruza un contrato"): un solo artefacto de shape, provider y consumer lo testean. Dos mocks independientes a mano no es verificación — es cómo el cambio de contrato rompe en silencio.
- **El cliente hace `switch` sobre `code`, jamás sobre `title`/`detail`/`message`.** Cualquier comparación de strings de texto es un bug esperando un cambio de copy.

Error Boundaries por sección, backoff, doble submit y fallback UI: `.cursor/skills/frontend-reference/references/error-resilience.md`.

---

## Verificación (la ejecutan la verificación (skill `verificacion`) y `auditor` cuando la tarea toca errores)

**Backend**
- [ ] Existe manejador/filtro global de errores
- [ ] Toda respuesta de error es `application/problem+json` (RFC 9457) — cero formatos alternativos conviviendo
- [ ] Todo error lleva `code` estable y `correlationId`
- [ ] 422 devuelve `errors[]` completo, no el primer campo que falló
- [ ] El cliente no ve stack traces, mensajes de driver, paths internos ni nombres de proveedor
- [ ] `code`s nuevos documentados; ninguno cambió de significado sin versionar

**Frontend**
- [ ] Existe catálogo central `code → mensaje`; cero mensajes de error hardcodeados en componentes
- [ ] El `switch` es sobre `code`, nunca sobre texto
- [ ] `correlationId` visible y copiable en 5xx e inesperados; oculto en 4xx de negocio
- [ ] `code` desconocido tiene fallback definido **y** se reporta a observabilidad
- [ ] Cero errores tragados (`catch` vacío, `EMPTY` sin reportar)
- [ ] El input del usuario sobrevive a un error de submit
- [ ] Retry automático solo en GET idempotente
