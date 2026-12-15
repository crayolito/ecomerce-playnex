# Spec — checkout-turnstile (widget real, site key runtime, secret canónico y guard de producción)

> Fecha: 2026-12-14. Base: `origin/main` `50fee7e` en worktree `../playnex-spec-turnstile`, rama
> `spec/checkout-turnstile`. Explore: `specs/checkout-turnstile/explore.md`.
> Ciclo **SPEC**: no toca `src/**`, no crea migraciones, no llama a Cloudflare y no agrega
> dependencias npm. El apply va en un ciclo separado detrás del gate.
> Estado: **PENDIENTE de sello del dev** al final de este archivo.

## Paths en scope

- `src/features/checkout/components/guest-turnstile-slot.tsx`
- `src/features/checkout/components/checkout-payment-client.tsx`
- `src/features/checkout/components/order-recover-client.tsx`
- `src/features/checkout/lib/turnstile/**`
- `src/features/checkout/lib/checkout-error-copy.ts`
- `src/app/(shop)/checkout/pago/page.tsx`
- `src/app/(shop)/pedido/recuperar/page.tsx`
- `src/components/turnstile/**`
- `src/features/cuenta/components/turnstile-slot.tsx`
- `src/features/cuenta/components/password-reset-form.tsx`
- `src/features/auth-pages/components/register-form.tsx`
- `src/app/(auth)/register/page.tsx`
- `src/app/(auth)/recuperar-contrasena/page.tsx`
- `tests/checkout/**`
- `tests/cuenta/**`
- `.env.example`
- `docs/ops/env-produccion.md`
- `docs/ops/despliegue-1.md`
- `specs/checkout-turnstile/**`
- `specs/cuenta/spec.md`

## Problema

En producción el checkout de invitado no puede completarse. La evidencia del repo (`50fee7e`):

- `src/features/checkout/components/guest-turnstile-slot.tsx:11-36` sólo renderiza un input manual
  `#turnstile-dev-token` (`data-testid="turnstile-token-input"`), sin widget de Cloudflare ni site key.
- `src/features/checkout/lib/turnstile/verify.ts:14-21` acepta tres nombres de secret
  (`TURNSTILE_SECRET_KEY`, `CLOUDFLARE_TURNSTILE_SECRET_KEY`, `TURNSTILE_SECRET`) y `verify.ts:39-41`
  falla cerrado con `CAPTCHA_FAILED` si no hay secret. Ninguna de las tres está declarada en
  `.env.example`; `docs/ops/env-produccion.md:28,60,61` las marca ausentes en todos los archivos
  revisados. En producción no hay widget, el usuario no tiene token real y el submit no puede pasar
  del verify.
- El mismo slot lo consume `src/features/checkout/components/order-recover-client.tsx:104` para
  `POST /api/orders/recover`, y el puerto `verify.ts` también lo consume Cuenta
  (`src/features/cuenta/lib/captcha.ts:2,12`, registro y recuperación).
- No hay guard que impida claves de prueba de Cloudflare (`1x…`, `2x…`, `3x…`) en producción y no
  existe CSP global todavía (`src/proxy.ts` sólo agrega `no-store`/`no-referrer`).

El objetivo: que un invitado real complete el checkout y la recuperación de pedidos con el widget
real de Cloudflare Turnstile, configurando un único nombre canónico de secret y una site key leída
en servidor en runtime, sin abrir bypass ni cambiar el contrato público.

## Decisiones firmes (R1–R8)

Estas decisiones están cerradas por el dev; se transcriben acá para que el apply no las reabra.

- **R1 — Site key runtime por prop.** La site key es `TURNSTILE_SITE_KEY`, leída en **servidor** en
  runtime y pasada como prop a los componentes cliente. **No** es `NEXT_PUBLIC_*` ni depende de build
  args. Se aplica a `/checkout/pago`, `/pedido/recuperar`, `/register` y `/recuperar-contrasena`; las
  rutas que no ya son request-time por cookies/searchParams deben ser request-time
  (`connection()` o API equivalente) antes de resolverla, para no hornear el valor en prerender.
- **R2 — Secret canónico.** El único nombre leído es `TURNSTILE_SECRET_KEY`. Se elimina la cadena de
  alias `CLOUDFLARE_TURNSTILE_SECRET_KEY` / `TURNSTILE_SECRET` de `resolveTurnstileSecret`; si el
  entorno trae sólo un alias, el verify **no** lo lee y falla cerrado. Las variables canónicas quedan
  declaradas (comentadas, sin valores reales) en `.env.example`.
- **R3 — Widget real sin cambio de contrato público.** `GuestTurnstileSlot` y el `TurnstileSlot` de
  Cuenta montan el **mismo** componente compartido `TurnstileWidget` (widget real de Cloudflare
  Turnstile) y entregan el token al mismo `onToken`/`CaptchaPort` del servidor. Cubre checkout de
  invitado (`CheckoutPaymentClient`), recuperación de pedidos (`OrderRecoverClient`), registro
  (`RegisterForm`) y recuperación de contraseña (`PasswordResetForm`/`RequestResetForm`). No cambia el
  contrato público de `POST /api/orders`, `POST /api/orders/recover` ni
  `POST /api/auth/password-reset/request` ni las entradas de las Server Actions de Cuenta (body,
  headers, status, codes, schemas): el token sigue viajando como `captchaToken`/`turnstileToken`
  según el flujo existente. Si un contrato tuviera que cambiar, el apply debe **parar y reportarlo**;
  no se prevé cambio inevitable.
- **R4 — Input manual sólo en no-producción.** El input manual de desarrollo (`#turnstile-dev-token`
  del checkout/recover o `#turnstile-token` de Cuenta; ambos con
  `data-testid="turnstile-token-input"`) sólo existe cuando `NODE_ENV !== "production"`. En
  producción no debe estar en el árbol renderizado ni en el HTML, en ninguno de los flujos (checkout,
  recuperación de pedidos, registro o recuperación de contraseña), en ningún estado (con o sin site
  key).
- **R5 — Guard de claves de prueba en producción.** Si `NODE_ENV === "production"` y el secret o la
  site key (tras `trim()`) coinciden con `^[123]x0{10,}` (patrón de claves de prueba publicadas por
  Cloudflare), **el verify falla cerrado con `CAPTCHA_FAILED`**, no llama a `siteverify` y registra un
  warning estructurado mediante `logEvent("warn", "turnstile.test_key_in_production", …)` indicando
  la(s) variable(s) afectada(s), **sin imprimir el valor**. En desarrollo y test las claves de prueba
  se permiten y el flujo normal sigue.
- **R6 — Fail-closed y sin site key en producción.** Sin secret → `CAPTCHA_FAILED` sin fetch
  (comportamiento actual preservado). Sin site key en producción (ausente, vacía o rechazada por R5)
  el checkout, la recuperación de pedidos y las pantallas de registro/recuperación de contraseña
  muestran un **estado de error claro**, bloquean el submit y **nunca** muestran el input manual. El
  servidor sigue fallando cerrado.
- **R7 — Deuda de CSP (D-3).** No existe CSP global en esta feature y no se implementa ahora. Se
  declara que, cuando exista CSP (Hardening), deberá permitirse `challenges.cloudflare.com` para el
  script y el widget/frame de Turnstile (y lo que corresponda para su conexión; verificar en docs de
  Cloudflare al implementar CSP). Dependencia de Hardening, no de este apply.
- **R8 — Tests sin red real.** Todos los tests nuevos usan `fetch` inyectado y/o dobles de
  `window.turnstile`/cargador de script; **nunca** llaman a Cloudflare real ni descargan `api.js`.
  Incluyen: test del guard R5 (secret y site key), test del widget/estados con dobles, y un
  **sentinel de HTML de producción** que afirma que no aparece `turnstile-dev-token` (ni
  `turnstile-token-input`).

## Scope (MoSCoW)

### Must

1. **Env canónico y docs:** `.env.example` declara `TURNSTILE_SECRET_KEY` y `TURNSTILE_SITE_KEY`
   (comentadas, sin valores); `docs/ops/env-produccion.md` refleja los nombres canónicos y su lectura
   en el código; `docs/ops/despliegue-1.md` no indica usar los alias eliminados como activos. El
   secret nunca se expone al cliente ni a logs/errores.
2. **Resolver de site key server-side:** función en `src/features/checkout/lib/turnstile/**` (módulo
   server-only o consumido sólo desde Server Components) que lee `process.env.TURNSTILE_SITE_KEY`,
   recorta, devuelve `null` si queda vacía, y en producción trata como no usable/loguea las claves que
   matchean el patrón R5. Se usa en `/checkout/pago`, `/pedido/recuperar`, `/register` y
   `/recuperar-contrasena` en runtime (request-time).
3. **Verify canónico + guard R5:** `resolveTurnstileSecret` lee sólo `TURNSTILE_SECRET_KEY`; el
   puerto conserva token ≤2048, timeout 5 s, form-urlencoded, `remoteip` opcional, `success === true`
   y todos los fallos → `BusinessError(CAPTCHA_FAILED)` sin fetch cuando corresponde. Antes de
   llamar a `siteverify`, aplica el guard R5 a secret y site key en producción y registra el warning
   sin valor. No loguea token, secret ni site key.
4. **Widget real compartido (`TurnstileWidget`) en `GuestTurnstileSlot` y `TurnstileSlot` de Cuenta:**
   un único componente `TurnstileWidget` en `src/components/turnstile/**` carga el script oficial de
   Cloudflare Turnstile (`https://challenges.cloudflare.com/turnstile/v0/api.js`, render explícito o
   el patrón oficial equivalente) una sola vez (dedupe por script/global), renderiza el widget dentro
   del contenedor del slot con la site key recibida por prop, y entrega el token por `onToken(token)`.
   En expiración (`expired-callback`), error (`error-callback`) o timeout (`timeout-callback`) limpia
   el token con `onToken("")`. Si el script no carga o falla el render, muestra error claro y mantiene
   token vacío (submit bloqueado). No usa `dangerouslySetInnerHTML` con datos de usuario ni añade
   dependencias npm. Lo reutilizan checkout invitado, recuperación de pedidos, registro y recuperación
   de contraseña a través de los slots existentes (sin duplicar el widget).
5. **Estados de UI:**
   - Producción con site key usable → widget real; sin input manual.
   - Producción sin site key o con site key que matchea R5 → mensaje de error claro y accesible
     (por ejemplo `role="alert"`), sin widget ni input manual, submit deshabilitado.
   - No-producción (`NODE_ENV !== "production"`) sin site key → se conserva el input manual de dev
     para ejercitar el flujo; no-producción con site key usable → widget real con dobles/API de
     Cloudflare (el input manual no es necesario).
   - Los tres estados aplican igual a checkout/recover y a las pantallas de registro/recuperación de
     contraseña de Cuenta.
6. **Integración Checkout, Recover y Cuenta:** `CheckoutPaymentClient` (sólo invitado),
   `OrderRecoverClient`, `RegisterForm` y `PasswordResetForm` (`RequestResetForm` únicamente) reciben
   la site key resuelta en servidor como prop y la pasan al slot compartido; conservan sus tokens,
   `canSubmit`/`submitDisabled`, payloads y mapeo de errores (`CAPTCHA_FAILED` con el copy existente
   de cada flujo; sin mostrar `detail` crudo). Ante `CAPTCHA_FAILED` del servidor, limpian el token y
   resetean/remontan el widget para que el usuario obtenga uno nuevo; el botón queda deshabilitado
   hasta un token nuevo. Un usuario con sesión en checkout no monta widget ni token.
7. **Tests nivel 3 en `tests/checkout/**` y `tests/cuenta/**`:** se agregan/aplican los casos de la
   sección de ACs, todos con fetch/dobles inyectados, incluyendo el test del guard R5 y los sentinels
   de HTML productivo sin input manual (checkout/recover y registro/recuperación de Cuenta). Los tests
   existentes (turnstile.test.ts y suites de Cuenta) no se debilitan ni se borran; se extienden o
   complementan.
8. **Sin cambios fuera de alcance:** sin migraciones/DB, sin cambios en `POST /api/orders`,
   `POST /api/orders/recover` ni `POST /api/auth/password-reset/request` / acciones de registro
   (schemas, status, codes), sin cambios en la lógica de negocio server-side de Cuenta
   (`register-user`, `password-reset`, `lib/captcha.ts` más allá del puerto compartido) ni en
   `src/proxy.ts`/`next.config.ts`, sin nuevas dependencias.

### Should

- El estado del widget coincide con el lenguaje visual existente: extender el contenedor
  `data-testid="turnstile-slot"` con los tokens de la tarjeta actual, foco visible AA, texto de ayuda
  y `aria` adecuados; no inventar estilos ni literales de color.
- Reusar el helper de guard/patrón entre verify y el resolver de site key para no duplicar la regla
  `^[123]x0{10,}`.
- Evitar inyectar el script dos veces si ya está cargado/`window.turnstile` existe.

### Could

- Un `data-testid` explícito para el estado de error de configuración (p. ej.
  `turnstile-unavailable`) que facilite el sentinel y las pruebas, sin cambiar el contrato público.

### Won't

- Cambiar la lógica server-side de Cuenta (`register-user`, `password-reset`, `registerAction`,
  `password-reset/request`) ni sus códigos/contratos: Cuenta solo cambia su UI/site key y comparte
  widget y puerto.
- Implementar CSP global, SRI del script de Cloudflare o cabeceras nuevas en `proxy.ts` (D-3/D-5).
- Cambiar `POST /api/orders`, `POST /api/orders/recover`, schemas de contrato, códigos de error,
  límites de rate limit, lógica de dinero/stock/idempotencia o DB/migraciones.
- Llamar a Cloudflare real desde tests o agregar dependencias npm para el widget.
- Reabrir el scope mock histórico de `specs/checkout-ui` (sólo se enmienda lo relativo a Turnstile).

## Requisito no funcional y su costo

- **Sin build args nuevos:** `TURNSTILE_SITE_KEY` se resuelve en cada request del servidor y viaja
  como prop serializada al cliente; un cambio de variable en Dokploy no requiere rebuild.
  Contrapartida: `/pedido/recuperar` deja de ser estática y se renderiza por request (ya está bajo
  `no-store` en `src/proxy.ts`), y `/checkout/pago` ya era request-time por sesión/moneda.
- **Costo externo:** cada página con widget carga `api.js` desde `challenges.cloudflare.com` una vez
  y el verify hace un `POST` a `siteverify` por intento (ya existente); sin CSP global todavía, queda
  como dependencia de Hardening (D-3). Sin costo de DB ni jobs.
- **Seguridad:** el secret vive sólo en servidor y nunca se loguea; la site key es pública por diseño
  pero no se inlinea en build. El fallo de Cloudflare o de configuración es cerrado (bloquea el submit
  con mensaje claro) y no abre bypass.

## Criterios de aceptación

### AC-CFG — Configuración canónica y site key runtime

1. **AC-CFG-1** `resolveTurnstileSecret(env)` lee **sólo** `env.TURNSTILE_SECRET_KEY` (trim; vacío o
   sólo espacios → `null`). Un entorno con `CLOUDFLARE_TURNSTILE_SECRET_KEY` o `TURNSTILE_SECRET`
   (o ambos) y sin `TURNSTILE_SECRET_KEY` devuelve `null`; `createTurnstileCaptchaPort({ env }).verify(...)`
   con token válido rechaza con `BusinessError` `CAPTCHA_FAILED` y **no** llama a `fetchFn`. No
   quedan referencias a los alias en el código de `src/features/checkout/lib/turnstile/**`.
2. **AC-CFG-2** `.env.example` contiene `# TURNSTILE_SECRET_KEY=` y `# TURNSTILE_SITE_KEY=` (o el
   formato comentado equivalente sin valores reales) y ninguna variable `TURNSTILE_*` como
   `NEXT_PUBLIC_*`. `docs/ops/env-produccion.md` (actualizado/regenerado con
   `scripts/audit-env.mjs`) lista ambos nombres canónicos como leídos por el código y declarados en
   `.env.example`; `docs/ops/despliegue-1.md` no presenta los alias eliminados como instrucción activa.
3. **AC-CFG-3 (R1)** El resolver de site key server-side devuelve el valor de
   `env.TURNSTILE_SITE_KEY` recortado, o `null` si falta/vacío. Con valores distintos de entorno
   devuelve valores distintos (prueba de lectura runtime, sin valor de build). `/checkout/pago` y
   `/pedido/recuperar` lo invocan en el servidor y pasan el resultado como prop a sus clientes;
   `/pedido/recuperar` usa `connection()` (o API request-time equivalente) antes de resolverlo. En
   `src/**` y `tests/checkout/**` no se usa `NEXT_PUBLIC_TURNSTILE_*` ni se lee la site key en un
   Client Component (`'use client'`).
4. **AC-CFG-4 (R2/R6)** Sin `TURNSTILE_SECRET_KEY` (o vacío) el verify rechaza con `CAPTCHA_FAILED`
   sin llamar a `fetchFn`, aunque existan alias viejos en el entorno. Si existe secret canónico, el
   comportamiento existente de token vacío/inválido (>2048) también falla sin fetch.

### AC-GUARD — Guard R5 de claves de prueba

5. **AC-GUARD-1** Con `NODE_ENV: "production"` y un secret que matchea `^[123]x0{10,}` (por ejemplo
   `1x0000000000`, `2x00000000000`), `verify` con token válido rechaza con
   `BusinessError` `CAPTCHA_FAILED`, **no** llama a `fetchFn`, y emite exactamente un log `warn`
   estructurado (capturado de `console.warn` o sink inyectable) con `event:
   "turnstile.test_key_in_production"` y la variable afectada (`TURNSTILE_SECRET_KEY`); el log **no
   contiene** el valor del secret ni el token.
6. **AC-GUARD-2** Con `NODE_ENV: "production"`, secret válido (no test) y `TURNSTILE_SITE_KEY` que
   matchea el patrón, `verify` rechaza con `CAPTCHA_FAILED`, no llama a `fetchFn` y registra el
   warning con la variable `TURNSTILE_SITE_KEY` sin imprimir el valor. Si **ambas** variables
   matchean, falla cerrado, no llama a fetch, y el log identifica ambas variables sin valores (o
   emite un warning por variable; en cualquier caso nunca el valor).
7. **AC-GUARD-3** En `development` y `test` las claves de prueba se permiten: con secret y site key
   que matchean el patrón, `verify` llama a `fetchFn` con el `secret`/`response` esperados y un
   `{ success: true }` resuelve sin error. El patrón se evalúa sobre el valor recortado: la cadena
   `1x000000000` (9 ceros) **no** matchea; `1x0000000000` (10 ceros) **sí**; `0x0000000000` y
   `1X0000000000` no matchean; `NODE_ENV` distinto de `"production"` no dispara el guard.
8. **AC-GUARD-4 (R6)** En producción, el resolver de site key trata una site key que matchea el
   patrón como **no usable** (`null`/estado misconfigurado), registra el warning correspondiente sin
   el valor, y la UI cae en el estado de error claro (AC-UI-3), nunca en el input manual.

### AC-VERIFY — Regresión del puerto

9. **AC-VERIFY-1** Se mantienen todas las conductas actuales de `tests/checkout/turnstile.test.ts`
   (sin debilitar asserts): secret ausente → `CAPTCHA_FAILED`; token `null`/vacío/>2048 →
   `CAPTCHA_FAILED` sin fetch; `success: false` → `CAPTCHA_FAILED`; timeout/red/no-2xx/JSON inválido
   → `CAPTCHA_FAILED`; `success: true` → resuelve; `remoteip` se envía si viene; el body incluye
   `secret` y `response`; timeout explícito ≤5 s; el token y el secret no aparecen en logs de error.
10. **AC-VERIFY-2** `POST /api/orders` y `POST /api/orders/recover` no cambian su contrato: el mismo
    body/headers/status/codes (`CAPTCHA_FAILED` 422) y las suites de create-order/order-access/
    rate-limit existentes siguen verdes. Los tests de Cuenta que usan `features/cuenta/lib/captcha.ts`
    siguen verdes con la lectura canónica y el guard (sin editar asserts para que pasen).

### AC-UI — Widget real y estados

11. **AC-UI-1 (R3)** En `GuestTurnstileSlot`, con una `siteKey` usable en producción, el componente
    monta el widget real de Cloudflare Turnstile usando el script oficial y render explícito (o el
    patrón oficial equivalente con `window.turnstile.render`): el contenedor conserva
    `data-testid="turnstile-slot"`, no hay input manual, y al invocar el callback de éxito del
    widget se llama `onToken(token)` con el token recibido. La carga del script usa
    `https://challenges.cloudflare.com/turnstile/v0/api.js` (con query de render explícito si aplica)
    y no se duplica si ya está cargado.
12. **AC-UI-2 (R3/R4)** En `NODE_ENV === "production"` el HTML renderizado del slot **no contiene**
    `turnstile-dev-token` ni `turnstile-token-input` en ninguno de sus estados (con site key, sin
    site key, error de script). En `NODE_ENV !== "production"` sin site key, el input manual existe y
    su `onChange` entrega el token recortado por `onToken` (comportamiento de dev actual). En
    no-producción con site key usable, se muestra el widget real y el input manual no es necesario.
13. **AC-UI-3 (R6)** En producción, cuando la site key falta, está vacía o es rechazada por R5, el
    slot muestra un estado de error claro y accesible (`role="alert"` o `aria-live` equivalente) con
    copy en español que indica que la verificación anti-bot no está disponible y que el usuario
    puede reintentar más tarde; no renderiza widget ni input manual; el submit de Checkout y Recover
    queda deshabilitado porque el token permanece vacío. Lo mismo aplica si falla la carga del script
    o el render del widget.
14. **AC-UI-4 (widget lifecycle)** Al dispararse los callbacks de expiración, error o timeout del
    widget, el componente llama `onToken("")` y el submit queda deshabilitado hasta que un nuevo
    token de éxito llegue. Tras una respuesta `CAPTCHA_FAILED` del servidor en checkout, recover,
    registro o recuperación de contraseña, el cliente limpia el token y resetea/remonta el widget
    (por ejemplo incrementando una key o llamando al reset oficial si está disponible); el botón no
    queda habilitado con un token gastado. Al volver a primer plano en celular / restaurar desde
    bfcache, el token se limpia y el widget se resetea (ver `design.md`).
15. **AC-UI-5 (superficies)** `CheckoutPaymentClient` sólo monta `GuestTurnstileSlot` cuando
    `sessionEmail === null` (invitado); con sesión no hay slot, no se exige token y el submit no
    depende de captcha. `OrderRecoverClient` siempre monta el slot. Ambos siguen enviando
    `captchaToken` en el mismo campo del payload existente y mapean `CAPTCHA_FAILED` con el copy
    central actual sin mostrar `detail` crudo ni valores de entorno.

### AC-CUENTA — Widget Turnstile en registro y recuperación (enmienda 2026-12-14; cierra D-4)

18. **AC-CUENTA-1 (widget único compartido)** Existe un único `TurnstileWidget` en
    `src/components/turnstile/**` que usan `GuestTurnstileSlot` (checkout invitado y
    `OrderRecoverClient`) y `TurnstileSlot` de Cuenta (`RegisterForm` y `RequestResetForm` de
    `PasswordResetForm`). No hay una segunda implementación del widget ni del cargador del script en
    `src/features/**`; el puerto server-side sigue siendo el único
    `createTurnstileCaptchaPort` de `src/features/checkout/lib/turnstile/verify.ts` (consumido por
    Cuenta vía `src/features/cuenta/lib/captcha.ts`). Ninguno de los dos slots usa `NEXT_PUBLIC_*`.
19. **AC-CUENTA-2 (site key runtime en Cuenta)** `/register` y `/recuperar-contrasena` son
    request-time (`connection()` o equivalente antes de leer el entorno, dentro de su `Suspense`),
    resuelven `TURNSTILE_SITE_KEY` en servidor con el mismo resolver que Checkout
    (`resolveTurnstileSiteKey`), y pasan la prop `siteKey` a `RegisterForm` y `PasswordResetForm`
    (esta a `RequestResetForm`; el formulario con `token` para definir contraseña no monta captcha).
    Con valores distintos de `TURNSTILE_SITE_KEY` el HTML/Prop recibido cambia en cada request
    (lectura runtime); en `src/features/cuenta/**` y `src/features/auth-pages/**` no se lee
    `process.env.TURNSTILE_SITE_KEY`.
20. **AC-CUENTA-3 (producción: widget real, sin input manual, fail-closed)** En `NODE_ENV ===
    "production"` con site key usable, registro y recuperación montan el widget real de Cloudflare a
    través del componente compartido y **no** renderizan `turnstile-token` ni
    `turnstile-token-input`. En producción sin site key o con site key que matchea el patrón R5
    (tratada como no usable por el resolver, con warning estructurado sin valor), ambas pantallas
    muestran el mismo estado de error claro y accesible (`role="alert"` o equivalente con copy en
    español), **no** renderizan widget ni input manual, y el submit permanece deshabilitado
    (`turnstileToken === ""`). Si falla la carga del script o el render, mismo fail-closed.
21. **AC-CUENTA-4 (no-producción)** En `NODE_ENV !== "production"` sin site key, `TurnstileSlot`
    conserva el input manual de desarrollo (`id="turnstile-token"`,
    `data-testid="turnstile-token-input"`) y su `onChange` entrega el token recortado por `onToken`;
    con site key usable se muestra el widget real y el input manual no se renderiza. El guard R5 no
    bloquea claves de prueba en development/test; el verify server-side las permite igual que hoy.
22. **AC-CUENTA-5 (lifecycle y CAPTCHA_FAILED en Cuenta)** En registro y recuperación de contraseña,
    los callbacks de expiración/error/timeout del widget limpian el token y deshabilitan el submit
    hasta un token nuevo. Ante `CAPTCHA_FAILED` del servidor (registro o solicitud de recuperación),
    el flujo limpia `turnstileToken` y resetea/remonta el widget compartido; el botón queda
    deshabilitado hasta un token nuevo. La recarga y el regreso a primer plano/bfcache siguen la
    misma estrategia que Checkout (token nunca persistido; reset al volver a primer plano). El copy
    de `CAPTCHA_FAILED` no muestra `detail` crudo ni valores de entorno.
23. **AC-CUENTA-6 (sentinel HTML productivo de Cuenta)** Existe un test automatizado (en
    `tests/checkout/**` o `tests/cuenta/**`) que renderiza el slot/pantalla de registro y de
    recuperación de contraseña en modo producción y afirma: (a) no aparece `turnstile-token` ni
    `turnstile-token-input` (ni `turnstile-dev-token`) en ningún estado; (b) con site key usable
    aparece el contenedor del widget compartido; (c) sin site key aparece el estado de error y no el
    input manual; (d) en no-producción sin site key sí aparece el input manual de dev. No requiere
    navegador real ni red (SSR con `react-dom/server` y/o dobles inyectados) y falla si el input
    manual reaparece en producción.

### AC-TEST — Tests, sentinel y sin red

16. **AC-TEST-1 (R8)** Los tests nuevos de Turnstile corren en `npm run test:checkout` (y los
    específicos de Cuenta en `npm run test:cuenta`, ambos gates del recibo) sin salida de red:
    `verify` usa `fetchFn` inyectado; los tests de widget usan dobles de `window.turnstile` y/o del
    cargador de script; no se llama a `challenges.cloudflare.com` ni se descarga el script real.
    Todos los casos de AC-CFG/AC-GUARD/AC-UI/AC-CUENTA tienen al menos un test automatizado
    (unitario o estructural/SSR) que falla si se rompe la regla.
17. **AC-TEST-2 (sentinel HTML producción)** Existe un test automatizado en `tests/checkout/**` que
    renderiza/obtiene el HTML del slot (o del flujo que lo contiene) en modo producción y afirma:
    (a) no aparece `turnstile-dev-token` ni `turnstile-token-input`; (b) con site key usable aparece
    el contenedor del widget; (c) sin site key aparece el estado de error y no el input manual. El
    test no requiere navegador real ni red y falla si el input de dev se renderiza en producción.
    El sentinel equivalente de las pantallas de Cuenta (registro y recuperación) es AC-CUENTA-6.

## Flujos conectados y disposición

| Flujo | Disposición |
|---|---|
| Checkout invitado (`/checkout/pago` → `POST /api/orders`) | **En scope**: site key runtime, widget real, estados, reset tras `CAPTCHA_FAILED`; contrato HTTP intacto. |
| Recuperar pedidos (`/pedido/recuperar` → `POST /api/orders/recover`) | **En scope**: idéntico widget/site key, página request-time. |
| Checkout con sesión | **Sin cambio**: no monta widget ni captcha. |
| Cuenta registro/recuperación | **En scope (enmienda 2026-12-14)**: UI `TurnstileSlot` migrada al widget compartido `TurnstileWidget` (+ site key runtime por prop, estados prod/dev/error, sentinel); `verify.ts` con R2/R5 sigue siendo el puerto único. Cierra D-4. |
| `src/proxy.ts` / CSP | **Fuera**: D-3 documentada; no se edita. |
| DB/migraciones/dinero/stock | **Sin cambios**. |

## Deuda declarada

| ID | Deuda | Costo si no se cierra | Cómo se cierra |
|---|---|---|---|
| **D-3** | No existe CSP global; al introducir CSP hay que permitir `challenges.cloudflare.com` para el script y el widget/frame de Turnstile (y lo que corresponda a su conexión, a verificar con docs de Cloudflare en ese momento). Dependencia de **Hardening**. | Una CSP futura sin allowlist bloquea el widget y deja checkout/recover fallando cerrado en producción. | Spec/implementación de Hardening con CSP y allowlist explícita; test/verificación de carga del widget. |
| **D-4** | **Cerrada por enmienda 2026-12-14:** el `TurnstileSlot` de Cuenta (`src/features/cuenta/components/turnstile-slot.tsx`, registro y recuperación) entra en el mismo ciclo usando el componente compartido `TurnstileWidget` y el mismo puerto `verify.ts` (site key `TURNSTILE_SITE_KEY` runtime por prop, guard R5, input manual sólo si `NODE_ENV !== "production"`, fail-closed). ACs medibles: AC-CUENTA-1…6. | — (cerrada; sin deuda residual de UI Turnstile en Cuenta). | Cumplida por esta spec; el sentinel de AC-CUENTA-6 verifica que en producción no aparece el input manual en registro ni recuperación. |
| **D-5** | El script `api.js` de Cloudflare se carga desde `challenges.cloudflare.com` sin SRI fijado (no hay URL versionada/SRI verificada en el repo). | Si el CDN se compromete o cambia, el navegador ejecuta el script del proveedor; riesgo aceptado temporalmente, mitigable con SRI si Cloudflare ofrece artefacto estable. | Revisar SRI/versión en Hardening junto con D-3; si no es viable, mantener allowlist estricta y documentar el riesgo aceptado. |
| **D-6** | Sin prueba end-to-end contra Cloudflare real (R8 prohíbe red en tests); la verificación con claves reales es manual en el entorno desplegado. | Un error de configuración del panel de Cloudflare (dominio/site key) se detecta recién en deploy. | Checklist manual de deploy: cargar `TURNSTILE_SITE_KEY`/`TURNSTILE_SECRET_KEY` reales, verificar widget en `/checkout/pago` y `/pedido/recuperar`, y confirmar éxito/failure de siteverify. |

## Dependencias y enmiendas

- Sin dependencias npm nuevas: se usa React/Next existentes, `react-dom/server` para el sentinel y
  el script oficial de Cloudflare desde el navegador. `fetch` del servidor se inyecta en tests.
- Enmiendas aplicadas en esta misma sesión, en una sección `## Enmiendas (checkout-turnstile)` por
  spec:
  - `specs/checkout/spec.md`: reemplaza el estado «NO VERIFICADO» de la sección Captcha, fija
    `TURNSTILE_SECRET_KEY`/`TURNSTILE_SITE_KEY`, widget real, R5 y R6; confirma que el contrato
    público y `CAPTCHA_FAILED` no cambian.
  - `specs/checkout-ui/spec.md`: aclara que el stub histórico fue reemplazado por el checkout real;
    suma la lectura server-side de site key y el widget real en checkout invitado/recuperar, y que
    en producción no hay input manual; no reabre el scope mock ni la pasarela.
- Sin apply todavía: este ciclo agrega `design.md` y `tasks.md` a `specs/checkout-turnstile/`.

## Enmienda 2026-12-14 — alcance Cuenta (cierra D-4)

> Autorizada por escrito por el dev en la misma sesión (solo `specs/**`, sin `src/**` ni apply).
> Re-sello de este spec y de `specs/cuenta/spec.md` autorizado con `sdd-gate` + `read-proof` en verde.

- **Qué cambia:** se incluye `src/features/cuenta/components/turnstile-slot.tsx` (registro y
  recuperación de contraseña) en el mismo ciclo, usando el **mismo** componente compartido
  `TurnstileWidget` en `src/components/turnstile/**` y el **mismo** puerto compartido
  `src/features/checkout/lib/turnstile/verify.ts`. Aplica R1 (site key `TURNSTILE_SITE_KEY` en
  runtime vía prop desde `/register` y `/recuperar-contrasena`, request-time con `connection()`),
  R4 (input manual sólo si `NODE_ENV !== "production"`), R5/R6 (guard de claves de prueba y
  fail-closed con error claro y submit deshabilitado) y R8 (tests sin red real).
- **Paths:** se actualizó `## Paths en scope` con los globs de `src/components/turnstile/**`,
  `src/features/cuenta/components/turnstile-slot.tsx`,
  `src/features/cuenta/components/password-reset-form.tsx`,
  `src/features/auth-pages/components/register-form.tsx`, `src/app/(auth)/register/page.tsx`,
  `src/app/(auth)/recuperar-contrasena/page.tsx`, `tests/cuenta/**` y `specs/cuenta/spec.md`.
- **ACs nuevos:** AC-CUENTA-1…AC-CUENTA-6 (widget único, site key runtime en Cuenta, estados
  producción/no-producción, lifecycle y `CAPTCHA_FAILED`, sentinel productivo de registro y
  recuperación). AC-UI-4/AC-UI-5 y AC-TEST-1/2 se alinean para cubrir también Cuenta.
- **Deuda:** D-4 queda **cerrada**; permanecen D-3 (CSP), D-5 (SRI) y D-6 (validación manual contra
  Cloudflare real en deploy).
- **Regla del pedido incompleto:** no queda deuda nueva; no hay cambios de contrato público ni de
  base de datos.

## Aprobación

Checkpoint de aprobación: sello vigente re-emitido por autorización escrita del dev (enmienda
2026-12-14) con `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/checkout-turnstile`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-14 sha256:8f86ea923d8d
