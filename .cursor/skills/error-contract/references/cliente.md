# Contrato de errores — cliente

> Leer ANTES de mapear un error o decidir qué ve el usuario. Índice: `../SKILL.md`.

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
