---
name: error-contract
description: "Trigger: error de API, códigos de error, exception filter, manejador global, resultado de Server Action, interceptor HTTP, toast o mensaje de error al usuario, auditar errores. Contrato RFC 9457 entre servidor y cliente."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Contrato de errores — un solo contrato, dos extremos

> **Por qué esto es transversal y no vive en `backend-reference/` ni en `frontend-reference/`:** un contrato tiene dos puntas. Si el criterio vive en la carpeta de un lado, la fase del otro lado nunca lo carga — el backend termina inventando códigos sin saber cómo se renderizan, y el frontend inventando mensajes sin saber qué le va a llegar. Mismo estatus que `code-comments/`.
>
> **Precedencia:** constitución (política) > esta skill (el contrato) > `backend-reference/references/error-handling.md` (cómo lo implementa el servidor) y `frontend-reference/references/error-resilience.md` (cómo lo absorbe el cliente) > skill de framework (sintaxis).

## Decisión de fondo, ya tomada — no re-litigar por proyecto

> **El `code` es el contrato. El texto que lee el usuario es del CLIENTE.**

El servidor manda un identificador estable; el cliente decide qué palabras usa. Razones:

- **i18n**: el servidor no conoce el locale ni debería negociarlo por respuesta.
- **Tono de producto**: el mismo `INSUFFICIENT_STOCK` se dice distinto en un e-commerce que en un panel interno.
- **Superficie de fuga**: un `detail` armado en el servidor termina, tarde o temprano, filtrando el nombre de una tabla o de un proveedor.

`title` y `detail` del RFC igual se mandan — sirven para el log, para el dev que debuggea, para un consumidor que no sea nuestra UI, y como **fallback de último recurso** cuando el catálogo del cliente no conoce el `code`.

**Cuándo dar vuelta esta decisión:** si el API tiene varios consumidores que no controlás (app móvil de otro equipo, integraciones de terceros, portal externo), el catálogo se duplica N veces y el drift es seguro. Ahí conviene que el servidor sea dueño del texto. Es una decisión de arquitectura: se toma una vez, se escribe acá, y no se cambia por feature.

## Hard Rules

- Un solo formato: RFC 9457 en HTTP; sin status HTTP viajan los mismos `code` y `correlationId`.
- `code` estable y `correlationId` son obligatorios en todo error. Cambiar o quitar un `code` es BREAKING.
- El cliente hace `switch` sobre `code`, nunca sobre texto. Los mensajes salen del catálogo central.
- Nunca llegan al usuario stack traces, tablas, proveedores ni el `code` crudo.
- Error tragado = prohibido.

## Decision Gates

Lectura OBLIGATORIA antes de escribir. Si aplican varias filas, leelas en un solo lote.

| La tarea... | Leé |
|---|---|
| Define o emite un error: endpoint, handler global, Server Action, cola | `references/servidor.md` |
| Consume o muestra un error: interceptor, form, toast, página de error | `references/cliente.md` |
| Agrega o cambia un `code`, o es fullstack | `references/servidor.md` + `references/cliente.md` |
| Verifica o audita | `references/verificacion.md`; las otras filas solo si un punto falla o hay duda |
