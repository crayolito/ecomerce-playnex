# Runbook — Login con Google (OAuth 2.0)

AC-DEV-1/2 de `specs/google-login`. Checklist manual del dev, sin secretos: los
valores viven solo en el entorno de deploy (`.env.local` local / variables de
Dokploy en producción) y nunca se pegan acá ni en el repo.

## 1. Alta del cliente OAuth en Google Cloud

1. Crear (o reutilizar) un proyecto en Google Cloud Console.
2. Pantalla de consentimiento OAuth: tipo **External**, modo **Testing** mientras
   se valida; agregar los correos del equipo como *test users*.
3. Credenciales → Crear credenciales → **ID de cliente de OAuth** → tipo
   **Aplicación web**.
4. **URI de redirección autorizado** (exacto, sin barra final):
   - Producción: `https://<dominio-de-la-tienda>/api/auth/google/callback`
   - Local: `http://localhost:3000/api/auth/google/callback`
   El `redirect_uri` que arma la app sale de `NEXT_PUBLIC_APP_URL` +
   `/api/auth/google/callback`; si no coinciden carácter por carácter, Google
   devuelve `redirect_uri_mismatch`.
5. Scopes: solo `openid email profile` (la app no pide APIs de Google).

## 2. Variables de entorno (solo estos nombres)

| Variable | Dónde | Notas |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | entorno del server | No es secreto, pero tampoco va como `NEXT_PUBLIC_*`. |
| `GOOGLE_CLIENT_SECRET` | entorno del server | **Secreto**. Solo en el entorno de deploy. |
| `NEXT_PUBLIC_APP_URL` | build/runtime | Define el `redirect_uri`. Cargarla ANTES del build. |

- Sin `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` el flujo falla cerrado con
  `CONFIG_MISSING` y el resto del sitio sigue funcionando (login por contraseña
  intacto). No hay fallback hardcodeado.
- Al cambiar cualquiera de las dos variables: reiniciar el proceso (`next start`
  / redeploy). No se leen en el cliente.

## 3. Verificación después de configurar

1. Abrir `/login`: debe verse el botón “Continuar con Google” y el aviso
   permanente “¿Te registraste con Google? Usá el botón…”.
2. Click → dominio `accounts.google.com` con `redirect_uri` y `state`; volver al
   callback y terminar en `/cuenta` con sesión nueva.
3. `/cuenta/ajustes`: “Google: Vinculado”, “Contraseña: Configurada/No
   configurada”. Probar vincular (usuario logueado) y desvincular con la
   contraseña actual.
4. Recuperación: pedir “olvidé mi contraseña” con una cuenta solo-Google; llega
   el correo “Tu cuenta usa Google” con un enlace de un solo uso de 30 min para
   crear contraseña.
5. Regresión: login/registro por contraseña siguen funcionando; un usuario
   existente sin verificar que entra con Google conserva sus pedidos y pierde la
   contraseña local (reemplazo, auditado como `auth.google.replaced`).

## 4. Síntomas y resolución

| Síntoma | Causa habitual | Resolución |
| --- | --- | --- |
| `redirect_uri_mismatch` en Google | El URI registrado no coincide con `NEXT_PUBLIC_APP_URL` + `/api/auth/google/callback` (protocolo, host, puerto o barra final). | Corregir el URI autorizado en Google Cloud **y** `NEXT_PUBLIC_APP_URL`; redeploy. |
| `invalid_client` | `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` ausentes, con espacios o de otro proyecto. | Revisar las dos variables en el entorno del server y reiniciar; regenerar el secret si se filtró. |
| `OAUTH_FAILED` | Firma/claims inválidos, state vencido o reusado, code ya canjeado, JWKS caído. | Mirar el log de seguridad (`oauth_callback_failed`, campo `reason`); reintentar el flujo desde `/login`. Si es `jwks_failed`, verificar salida a `www.googleapis.com`. |
| `GOOGLE_EMAIL_NOT_VERIFIED` | El correo de Google no está verificado. | El usuario debe verificar su correo en Google; no se crea cuenta ni identidad. |
| `GOOGLE_EMAIL_MISMATCH` | Intent=link con un correo de Google distinto al de la cuenta logueada. | Entrar con la cuenta correcta o usar ese correo. |
| `LAST_AUTH_METHOD` | Intento de desvincular Google sin contraseña. | Crear contraseña desde “olvidé mi contraseña” (correo `cuenta.google_only`) y reintentar. |
| `RATE_LIMITED` | Más de 10 starts / 20 callbacks por IP cada 15 min, o 5 unlink por usuario/hora. | Esperar la ventana; el `Retry-After` viene en la respuesta. |

## 5. Cómo rotar el secreto

1. Google Cloud → credenciales → el cliente OAuth → **Agregar secreto**.
2. Actualizar `GOOGLE_CLIENT_SECRET` en el entorno de deploy y reiniciar.
3. Smoke test de login y de link.
4. Revocar el secreto viejo en Google Cloud.

## 6. Rollback de la migración `0021_google_login`

- `dbmate down` borra `user_identities` y vuelve a `users.password_hash NOT NULL`.
- El rollback **aborta** con `rollback_blocked` si existe alguna cuenta solo-Google
  (`password_hash IS NULL`). No borra usuarios ni datos.
- Para revertir: a cada cuenta afectada asignarle una contraseña (desde
  `/cuenta/ajustes` o por el flujo de recuperación con el correo
  `cuenta.google_only`) y reintentar `dbmate down`. Un usuario siempre puede
  crear contraseña con el enlace de un solo uso de 30 min.
- Los tests de esta feature no llaman a Google: el intercambio y el JWKS están
  doblados localmente (`tests/acceso/google-id-token.test.ts`).
