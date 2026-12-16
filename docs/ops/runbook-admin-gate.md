# Runbook — puerta de acceso admin (`ADMIN_GATE_SECRET`)

La puerta de la opción A oculta `/admin` y `/admin/**` detrás de una cookie
firmada (HMAC-SHA256) que se entrega al visitar un segmento secreto. **No
reemplaza la autorización del admin**: el layout, las páginas, las Server
Actions y el API admin siguen exigiendo sesión y rol `admin`; la puerta sólo
evita que un visitante sin cookie vea la superficie admin (recibe el mismo 404
del sitio).

- Cookie: `playnex_admin_gate`, `HttpOnly`, `Secure`, `SameSite=Strict`,
  `Path=/`, `Max-Age=30 días`.
- Entrada: `GET`/`HEAD` a `https://<host>/_admin-gate/<ADMIN_GATE_SECRET>` →
  `303` a `/admin` + `Set-Cookie`.
- Login admin: un login por correo/contraseña exitoso con rol `admin` emite la
  misma cookie firmada si el request no trae una válida y redirige a `/admin`
  (ver "Login admin y /cuenta").
- Ambos usan la misma variable: el valor de `ADMIN_GATE_SECRET` es el segmento
  secreto de entrada y la clave HMAC de la cookie. Nunca se escribe en el repo,
  en tickets ni en documentos; vive sólo en el entorno (Dokploy).

## Activar

1. Generar un secreto nuevo (32 bytes aleatorios en base64url):

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

2. Cargar `ADMIN_GATE_SECRET=<valor>` en el entorno de la app (Dokploy →
   Environment). Recomendado: ≥32 bytes y caracteres compatibles con path
   (base64url evita `/`, espacios y escapes).
3. Redeploy de la app.
4. Iniciar sesión con la cuenta admin en `/login` (o, alternativamente,
   visitar `https://<host>/_admin-gate/<ADMIN_GATE_SECRET>`). El login admin
   emite la cookie y redirige a `/admin`; visitar la URL de entrada también
   redirige a `/admin` y deja la cookie. Los enlaces internos del panel no
   cambian.

Con la variable presente, una request a `/admin` o `/admin/**` sin cookie
válida (ausente, manipulada, firma de otro secreto o versión desconocida)
recibe el mismo 404 del sitio (`status 404` y el `not-found` de páginas).

## Apagar / fail-open

Si `ADMIN_GATE_SECRET` está ausente o vacía:

- La puerta queda apagada y `/admin/**` se comporta igual que antes de esta
  feature (fail-open: el layout redirige a `/login` o `/` según la sesión).
- Cada request a `/admin` o `/admin/**` emite un aviso estructurado en logs,
  sin valores secretos:

  ```json
  {"type":"security","event":"admin_gate_disabled","reason":"secret_missing","at":"2026-12-15T00:00:00.000Z"}
  ```

- La ruta de entrada `/_admin-gate/...` no entrega cookie y el login admin
  tampoco emite la cookie de puerta (el login admin igual redirige a `/admin`,
  que queda accesible por fail-open).
- Para apagar la puerta a propósito: quitar la variable del entorno y redeploy.
  Es la vía de emergencia si el dueño queda bloqueado.

## Rotar el secreto (reaprovisionar la cookie)

Rotar `ADMIN_GATE_SECRET` invalida en el acto todas las cookies firmadas con el
valor anterior y la URL de entrada anterior. Es el trade-off pedido: **rotar
secreto = todas las sesiones/dispositivos tienen que reaprovisionar la cookie**.

1. Generar un valor nuevo (paso 1 de Activar).
2. Reemplazar `ADMIN_GATE_SECRET` en el entorno y redeploy.
3. Verificar que la cookie vieja ya no entra: `/admin` sin la cookie nueva
   responde 404.
4. En cada dispositivo del dueño, iniciar sesión admin en `/login` (emite la
   cookie nueva y va a `/admin`) o visitar
   `https://<host>/_admin-gate/<nuevo valor>`.

## Login admin y /cuenta

- Un login exitoso con rol `admin` emite la cookie de puerta si falta o no es
  válida y redirige a `/admin`. No debilita la puerta: la autorización real
  sigue siendo sesión + rol admin y `/api/admin/**` ya es alcanzable con sesión
  admin sin la puerta.
- Un `nextPath` seguro se respeta salvo que apunte a `/cuenta` o `/cuenta/**`:
  para admin se ignora y se va a `/admin`. Si la puerta no se puede asegurar,
  el login admin falla cerrado a `/` (ni `/admin` ni `/cuenta`).
- `/cuenta` y sus subrutas redirigen al rol admin a `/admin`; cliente y
  revendedor conservan `/cuenta`. El admin cambia su contraseña por el flujo de
  recuperación.

## Recuperar acceso

- **Perdí la cookie** (borré cookies, navegador nuevo, venció el `Max-Age`):
  iniciar sesión admin en `/login` (emite la cookie de nuevo) o visitar
  `https://<host>/_admin-gate/<ADMIN_GATE_SECRET>` estando en el mismo dominio.
- **Perdí/olvidé el secreto** (no está en el entorno o no se recuerda): generar
  un secreto nuevo, cargarlo en el entorno y redeploy; la URL vieja deja de
  existir y se entra con la nueva. No hay recuperación del valor viejo por
  diseño.
- **No puedo entrar a la cuenta admin**: la puerta no da sesión ni rol. Se
  recupera con el flujo normal de credenciales de admin (recuperar contraseña /
  otro admin activo). Si no hay forma de iniciar sesión admin, quitar
  `ADMIN_GATE_SECRET` (fail-open) no otorga sesión; sirve para diagnosticar,
  no para autorizar.
- **El dueño quedó fuera y hay riesgo**: quitar la variable + redeploy apaga la
  puerta y vuelve al comportamiento actual; si se prefiere mantenerla, rotar el
  secreto y usar la URL nueva. Recordar que el acceso efectivo sigue exigiendo
  cuenta admin activa.

## Login endurecido y cabeceras

El admin entra por el mismo `/login` que los clientes. El captcha de Turnstile
y el límite persistente de intentos aplican también a esa cuenta. Si el
captcha impide entrar, el corte de emergencia es `TURNSTILE_LOGIN_MODE=off`
en el entorno de la app y un reinicio (detalle en
`docs/ops/cabeceras-seguridad.md`). Ese corte no abre esta puerta ni entrega
su cookie.

La CSP en modo reporte, HSTS, `nosniff` y `Permissions-Policy` se suman a las
respuestas, incluidas las de esta puerta. No cambian la cookie, la URL de
entrada, el fail-open ni la recuperación de arriba. Apagar la CSP
(`CSP_MODE=off`) o quitar cabeceras no restaura ni revoca el acceso admin.

## Límites y cuidado del valor

- Requiere HTTPS en producción (`Secure`); en desarrollo local sobre HTTP el
  navegador puede no guardar la cookie.
- El secreto viaja en la URL de entrada: no lo pegar en chats/tickets, evitar
  que access logs de reverse proxy registren el path completo si es posible, y
  no compartir capturas con la URL. La respuesta de entrada manda
  `Cache-Control: no-store`, `Referrer-Policy: no-referrer` y
  `X-Robots-Tag: noindex`.
- `/admin-preview/**` y `/api/admin/**` no están bajo `/admin/**` y quedan
  fuera de esta puerta: siguen protegidos por su autorización de sesión admin.
- Endurecimiento recomendado (no incluido): restringir `/admin/**` por IP/VPN
  o Basic Auth en el borde (opción C) como capa adicional.
