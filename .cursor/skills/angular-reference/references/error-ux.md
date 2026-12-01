# Referencia: Errores de cara al usuario — DELTAS de Angular

> **El criterio NO vive acá.** Qué ve el usuario ante cada tipo de error, el catálogo `code → mensaje`,
> la regla del `correlationId` visible y el fallback ante `code` desconocido son **contrato transversal**:
> `.cursor/skills/error-contract/SKILL.md`. Ese criterio no cambia si mañana el proyecto pasa a React o Next.
> `data-http.md` define el `AppError` normalizado. Acá queda SOLO cómo se engancha en Angular.

## Dónde se engancha cada decisión del contrato

| Decisión del contrato | Mecanismo Angular |
|---|---|
| Normalizar la respuesta de error a un tipo propio | Interceptor en `core/http` mapea `HttpErrorResponse` → `AppError` (`data-http.md`). Los componentes JAMÁS catchean `HttpErrorResponse` crudo |
| Catálogo central `code → mensaje` | Un mapa en `shared/util` inyectado por DI. El componente muestra, no traduce |
| Error de sección con "Reintentar" | `httpResource()` expone `error()` → `@if (resource.error())` en el template; el resto de la página vive |
| Error en acción del usuario (submit) | Estado de submit con signals: botón deshabilitado durante la request, rehabilitado al fallar, el form conserva lo escrito |
| Bug inesperado → se reporta solo | `ErrorHandler` global provisto en `app.config.ts` → tracking |
| Retry solo en GET idempotente | Interceptor con `retry({ delay })` filtrando por método y status |
| Error de vista completa | Componente de error reusable en la ruta (resolver/guard), nunca vista en blanco |

## Trampa específica de Angular

`catchError(() => EMPTY)` en un pipe de RxJS **completa el observable en silencio**: la UI no se entera, el
tracking tampoco, y no hay excepción que salte. Es la forma más común del "error tragado" que el contrato
transversal prohíbe. Si vas a cortar el flujo, reportá antes de devolver `EMPTY`.
