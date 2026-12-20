# Cabeceras de seguridad

La app emite estas cabeceras. Traefik sigue terminando TLS; esta unidad no cambia su configuración. Si un `curl -I` en producción muestra el mismo nombre con dos valores distintos, hay que unificarlo en un solo lado antes de subir HSTS.

## HSTS

Solo producción, valor inicial:

```http
Strict-Transport-Security: max-age=86400
```

Sin `includeSubDomains` y sin `preload`. Un navegador que ya recibió el header lo recuerda hasta que ese plazo vence, por eso se empieza en un día.

Cómo y cuándo subirlo, cada paso con un deploy nuevo:

1. Tras al menos una semana de HTTPS limpio en el ápice, `max-age=604800` (7 días).
2. Si esa ventana no muestra hosts HTTP accidentales, `max-age=2592000` (30 días).
3. Después, `max-age=63072000` (2 años).

`includeSubDomains` solo cuando se haya vuelto a comprobar que cada subdominio de `playnexstore.com` es solo HTTPS. `preload` no va en el header: es un trámite de la lista de precarga, aparte, y no se pide en esta unidad.

En desarrollo y en tests el header no se envía.

## Referrer, nosniff y permisos

- Documentos HTML: `Referrer-Policy: strict-origin-when-cross-origin`.
- Rutas que ya eran sensibles (`/pedido`, `/checkout/pago`, `/api/orders`, `/verificar-correo`, `/recuperar-contrasena`, home, catálogo, carrito, categoría, productos y `/admin-preview`): se conserva un solo `Referrer-Policy: no-referrer`.
- Todas las respuestas, vía `headers()` de `next.config.ts`: `X-Content-Type-Options: nosniff` y `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`. `geolocation=(self)` habilita el prompt de ubicación del navegador que usa el storefront cuando no hay cookie de moneda ni país por IP (BO→BOB, resto→USD); si el usuario rechaza o falla, la página igual carga con el fallback.
- No se envía `X-Frame-Options`. El framing lo decide CSP (`frame-ancestors`).

## CSP

`CSP_MODE` acepta `off`, `report-only` y `enforce`. Ausente o desconocido equivale a `report-only`. Esta unidad deja activo solo `report-only`. No poner `enforce` en Dokploy.

El paso a `enforce` es una tarea futura: crawl sintético de las páginas HTML más una prueba en celular. Recién con eso se evalúa el cambio. El criterio que esa tarea tendrá que cumplir, y que esta unidad no ejecuta:

1. `report-only` en producción al menos 7 días consecutivos sin violaciones inesperadas en `/`, `/catalogo`, PDP, `/carrito`, `/login`, `/register`, `/checkout/pago`, `/pedido`, `/admin` y `/admin-preview`, ni en Cloudinary ni Turnstile.
2. Smoke con `CSP_MODE=enforce` en staging (login con Turnstile, home, catálogo, PDP, carrito, checkout y pago, `/pedido`, admin, preview en iframe, subida de imagen y variables del tema en `<html>`) sin errores de CSP en consola.
3. Evidencia en el log de la feature y rollback listo (`CSP_MODE=report-only` o `off`, y redeploy).

Los reportes entran por `POST /api/csp-report` (máximo 64 KiB, 60 por minuto por IP). No se guardan en la base.

## Turnstile en /login

`TURNSTILE_LOGIN_MODE=enforce|off`. Si falta o el valor no se reconoce, es `enforce`. Se lee en cada petición.

- `enforce` en producción, con `TURNSTILE_SECRET_KEY` y la site key ya usadas por registro: el login exige el captcha.
- `enforce` en producción sin esas claves: el login no abre sesión y responde error de configuración. No se llama a Turnstile.
- Desarrollo sin claves: el login funciona sin captcha.
- `off`: el login no exige captcha y cada petición deja un log `warn` `turnstile.login_mode_off`.

Runbook de emergencia (el captcha de Cloudflare caído o bloqueando a todo el mundo): en Dokploy, poner `TURNSTILE_LOGIN_MODE=off` y reiniciar la app. No hace falta un deploy de código. Para volver a exigirlo, poner `enforce` (o borrar la variable) y reiniciar.

Claves de prueba oficiales de Cloudflare, solo para local. Producción las rechaza:

- Site key que siempre pasa: `1x00000000000000000000AA`
- Secret que siempre pasa: `1x0000000000000000000000000000000AA`

## SRI

`experimental.sri` no está activo. La decisión y la salida del spike están en el log de `odd/tasks/hardening-seguridad-web.md`.
