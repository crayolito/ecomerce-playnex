# binance-sapi-cobro-unico — cobro Binance por monto único + código con verificación SAPI

Objetivo: reemplazar la confirmación manual del pago Binance (`binance_pay` / QR fijo) por un cobro con monto único, código de 5 caracteres para la nota, contador de 15 min y verificación automática consultando `GET /sapi/v1/pay/transactions` desde el servidor, con la pantalla de pago consultando cada 10 s y botón «Verificar».

Origen: pedido directo del dev (2026-12-22) y definiciones posteriores del mismo chat.

Paths: src/features/payments/**, src/features/checkout/**, src/app/api/orders/[token]/binance/**, src/app/(shop)/checkout/**, db/migrations/**, db/schema.sql, .cursor/skills/database/schema/**, tests/pagos/**, tests/checkout/**, tests/storefront/**, tests/ops/**, tests/security/**, .env.example, docs/ops/env-produccion.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-22 sha256:cc552a1090f2 (sellado por agente; dev dijo: "Dale, aprobado: arrancá con la implementación")

## Specs

### Pedido del dev (textual)

- «VAMOS A INTEGARAR BINANCE NOMAS EL COMPRAR» / «GET https://api.binance.com/sapi/v1/pay/transactions».
- «Header: X-MBX-APIKEY» / «Firma: HMAC-SHA256 del query string con el secret, enviada como signature» / «API key: solo lectura, restringida a la IP del servidor, nunca en el frontend».
- «VAMOS A CONSULTAR LOS COBROS CADA 10S EN EL FRONTEND».
- «startTime última sincronización exitosa - 10 min», «endTime ahora», «limit 100 (máximo)», «timestamp ahora (obligatorio)».
- «Fechas en milisegundos UTC. Límite: 60 llamadas por minuto por cuenta.» «Campos que usamos: transactionId, transactionTime, amount (positivo = ingreso), currency, note, orderId.»
- «Monto único: precio + decimales, ej. 10.0037. No repetirlo entre pedidos activos ni en las 24 h siguientes.»
- «Código de 5 caracteres, ej. PX7K2. Aleatorio y único, con el alfabeto ABCDEFGHJKMNPQRSTVWXYZ23456789.»
- «Se muestra el QR, el monto exacto con botón de copiar, el código para la nota y un contador de 15 min.»
- «EL FRONTEN VA ESTAR CONSLULTADO CADA 10S VA TENR UN BOTON VERIFICAR ESA OPCION UN BOTON COPIAR CODIGO ESA PANTALL 15M EL CONTAONTODO ESO MISMO».
- Respuestas del dev a las preguntas: credenciales «no rotare las credenciales se queda» (se usan las entregadas, en env solo servidor); QR «el Administrain tien que subir un QR de imange nosotrmo mostarmo eso»; moneda «es no es USDT el dólar» (se muestra USD); TTL «ttl_global_15» (todos los pedidos vencen juntos a 15 min); decimales extra «3» (5 decimales totales); pagos reales «no podemos hacer eso pero invein la documento el fomroat de respeusta y todo ?» (se programa con la doc oficial + la respuesta real ya verificada en solo lectura, y la prueba con pago real queda como deuda declarada).

### Clasificación (riesgo y tamaño)

Tamaño: grande (varias unidades, migración, backend, API y UI).
Riesgo: **alto** — ítems 1 (migración/estado de pagos), 2 (seguridad: credenciales y API key), 3 (contrato `PaymentView` y endpoint nuevo), 4 (concurrencia: asignación de monto único y aplicación de transacciones), 6 (la confirmación end-to-end con pago real no se puede probar antes de producción). Zona sensible (`sdd.paths.json`: pagos, checkout, db, app/api). Requiere verificación independiente (skill `verificacion`).

### S1 — Credenciales SAPI (solo servidor)

- Variables de entorno nuevas: `BINANCE_SAPI_API_KEY`, `BINANCE_SAPI_API_SECRET`; opcional `BINANCE_SAPI_BASE_URL` (default `https://api.binance.com`). Se documentan comentadas en `.env.example` y en `docs/ops/env-produccion.md`.
- Solo se leen en módulos `server-only`. Nunca se exponen al cliente, ni en respuestas, ni en logs, ni en errores. Prohibido `NEXT_PUBLIC_*` para estas claves.
- Sin credenciales completas, la sincronización SAPI queda `unconfigured` (no llama a Binance) y el modo `fixed_qr` de `binance_pay` queda **no disponible** (fail-closed) en `resolveBinancePayCheckoutAvailability`: se exige QR publicado + Cloudinary + credenciales SAPI completas. Se actualizan los tests existentes de disponibilidad/arranque `fixed_qr` para incluir las credenciales SAPI de prueba (cambio declarado: el método ya no se habilita sin credenciales SAPI).

### S2 — Cliente SAPI firmado y formato de respuesta

- `GET {base}/sapi/v1/pay/transactions` con query `startTime`, `endTime`, `limit=100`, `timestamp`, `recvWindow` y `signature`; header `X-MBX-APIKEY`. `signature` = HMAC-SHA256 hex (secret como clave, query string exacta sin `signature` como mensaje), calculada antes de agregar `signature` a la URL.
- Timeout explícito en cada llamada (por defecto 10 s, con `AbortSignal.timeout`/`AbortController`). Sin reintentos automáticos dentro de la misma llamada.
- Respuesta esperada (doc oficial, verificada además contra la cuenta real en solo lectura): HTTP 200 con `{ code: "000000", message, success: true, data: [...] }`. Cada item se valida con allowlist defensiva: `transactionId` (string no vacío), `transactionTime` (entero ms), `amount` (string decimal; positivo = ingreso), `currency` (string), `note` (string opcional; puede venir vacío o ausente), `orderId` (string opcional; id interno de Binance, no nuestro), `orderType` (string opcional). Items inválidos se descartan individualmente y se cuentan.
- No se persisten ni loguean `payerInfo`, `receiverInfo`, `fundsDetail` ni otras PII. El snapshot persistido se arma solo con los campos de la allowlist.
- HTTP no-200 / `code !== "000000"` / red / timeout / JSON inválido → error de sincronización sanitizado; si Binance responde 429/418 se respeta `Retry-After` para el próximo intento.

### S3 — Monto único y código

- **Monto único** (solo `binance_pay`): base = `orders.total` (2 decimales). Se suma un valor entre `0.00001` y `0.00999` con 3 decimales extra (total 5 decimales: `10.00` → `10.00001..10.00999`, 999 valores por precio). Aritmética decimal exacta con `BigInt`/strings, nunca `Number`/float. Ejemplo del dev: `10.0037` con 2 extra; el dev eligió 3 extra → `10.00371`.
- **Código**: 5 caracteres aleatorios con el alfabeto exacto `ABCDEFGHJKMNPQRSTVWXYZ23456789`, generados con aleatoriedad criptográfica uniforme (`crypto.randomInt`). Sin caracteres fuera del alfabeto.
- `orders.total` no cambia; el monto único se guarda en `payments.amount_expected` (numeric(20,8)) y el código en `payments.note_code` (columna nueva, nullable, CHECK de formato `^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$` cuando no es NULL).
- **No repetición**: un monto y un código de Binance no se reutilizan si existe otro pago `binance_pay` con ese monto/código que esté activo (`status IN ('created','pending')`) o creado en las últimas 24 h. La asignación ocurre dentro de la TX de creación del pago bajo `pg_advisory_xact_lock` (clave propia), con sondeo sobre valores libres; si se agotan los 999 valores del precio, falla el inicio del pago (`START_PAYMENT_FAILED`, logueando `binance_amount_exhausted`) sin crear un pago con monto repetido.
- Prueba de concurrencia sobre BD real: N creaciones simultáneas del mismo precio → N montos distintos y N códigos distintos (un solo efecto por valor).

### S4 — Creación del pago (QR fijo)

- Se conserva el modo `fixed_qr` y el QR publicado por el admin (pantalla Admin → Configuración → Pagos, `payment_qr_versions` + Cloudinary); se reutiliza el snapshot `fixedQr` existente. Sin cambios en la subida del QR.
- En `startPaymentInTx` para `binance_pay` `fixed_qr`, en la misma TX del pago: se asigna monto único + código (S3), se guarda `amount_expected = monto único`, `note_code`, y el snapshot `fixed_qr` en `raw_confirmation`. `payments.currency` sigue siendo la del pedido (`USD`).
- Reintentos / recarga / volver atrás sobre el mismo pedido devuelven el pago abierto existente con el mismo monto único y el mismo código (`startOrderPayment` ya devuelve el pago `created`/`pending` existente y `uq_payments_one_open` lo garantiza). Nunca se genera un monto o código nuevos mientras el pago siga abierto.
- Pagos Binance legacy (creados antes de esta feature, con `note_code IS NULL`) no participan del matching SAPI; la pantalla los muestra con el comportamiento anterior hasta que venzan.

### S5 — Lectura del pago (contrato)

- `PaymentView` agrega `noteCode: string | null` (allowlist; `null` en `qr_bob`, `wallet` y pagos Binance legacy). Se actualiza la allowlist de `readLastPayment` (`order-read.ts`) y `toPaymentView` de `order-payment.ts`.
- `amountExpected` deja de redondearse a 2 decimales: se devuelve el decimal exacto normalizado sin ceros sobrantes y con mínimo 2 decimales (`12.50`, `10.00371`). Se actualizan los asserts existentes declarados: `tests/storefront/order-read.test.ts` (agrega `noteCode` a las claves y conserva `12.50`), `tests/storefront/order-payment.test.ts` (`12.50000000` → `12.50`, mismo valor normalizado), `tests/storefront/contract.test.ts` y `tests/pagos/checkout-fixed-qr.test.ts` si listan claves/campos.
- `raw_confirmation` sigue sin exponerse crudo; el estado de pago y el `noteCode` salen solo de la allowlist.

### S6 — Sincronización SAPI (servidor)

- Función de aplicación `syncBinanceSapiPayments` (server-only, dependencias inyectables: pool, env, `fetch`, reloj) invocada por el endpoint de S8.
- **Ventana**: `endTime` = ahora (ms UTC); `startTime` = `last_success_at - 10 min`; si nunca hubo sincronización exitosa, `startTime = endTime - 24 h` (cubre pagos abiertos sin página abierta); con paginación: si una página trae 100 items, se pide la siguiente con `endTime = min(transactionTime de la página) - 1 ms`, hasta agotar (tope de páginas por corrida, cada página cuenta como llamada). Cada llamada lleva `limit=100`, `timestamp` = ahora y `recvWindow=10000`.
- **Estado**: tabla nueva `binance_sapi_sync_state` (fila única: `last_success_at`, `last_attempt_at`, `window_started_at`, `calls_in_window`, `updated_at`). Solo se avanza `last_success_at = endTime` tras procesar y commitear todas las páginas.
- **Límite de 60 llamadas/min por cuenta**: guarda DB en la misma tabla que cuenta cada llamada HTTP a Binance en ventana móvil de 60 s; al llegar a 55 llamadas en la ventana se corta sin llamar (resultado `throttled`). Además, enfriamiento global por modo: sincronización automática (`poll`) no llama a Binance si la última llamada fue hace menos de 10 s; la manual (`manual`, botón Verificar) no llama si fue hace menos de 2 s. Llamadas concurrentes se coalescen con `pg_try_advisory_lock`: si otra corrida tiene el lock, se responde `throttled` sin llamar a Binance.
- Un fallo de Binance (red/timeout/HTTP/API) no avanza `last_success_at`, hace rollback de la aplicación de esa corrida, se registra sanitizado y devuelve resultado `error`. La próxima corrida reintenta con la misma ventana solapada.
- Tests: ventana (con y sin `last_success_at`), paginación, guarda de 55 llamadas, enfriamientos, lock/coalescencia, `unconfigured`, error de red/timeout/429; reloj inyectable, cero `Date.now()` en la lógica bajo test.

### S7 — Matching y confirmación

- Solo se consideran transacciones con `amount > 0` (comparación decimal exacta, sin float) y `currency === "USDT"` (verificado en la cuenta real; se muestra USD al cliente como 1 a 1). Las egresos (`amount < 0`) y otras monedas/tipos se ignoran (no se filtra por `orderType`).
- **Matching**: pago `binance_pay` con `note_code IS NOT NULL`, `status IN ('created','pending')`, `amount_expected = tx.amount` exacto (comparación decimal; tolerancia 0), creado antes del pago (`created_at <= transactionTime + 60 s` desfase de reloj) y dentro de 24 h de la transacción. Se registra `transactionId` en `payments.provider_ref` (el índice único `uq_payments_provider_ref` y la verificación previa impiden reutilizar una transacción). Si el `transactionId` ya está usado → se saltea (idempotente).
- **Nota**: si la transacción trae `note` no vacío y no coincide con `note_code`, NO se confirma: el pago pasa a `mismatch` con `failure_reason = 'PAYMENT_NOTE_MISMATCH'` y log sanitizado (control extra; en la cuenta real `note` vino vacío). Si `note` viene vacío o ausente, se confirma igual por monto exacto + `transactionId`.
- **Confirmación**: se reutiliza `confirmPayment` (misma TX, orden de locks `orders → payments`, job `order.paid`, reenvío de correo, pago tardío) pasándole `rawConfirmation` = snapshot allowlist de la transacción, `source = "poll"`, `correlationId = "binance-sapi:<transactionId>"`, `amountReceived = amount_expected` y reloj `transactionTime` (el pago se considera hecho en el momento que Binance informa; si `transactionTime` supera `expires_at`/pedido no pagable, `confirmPayment` lo registra como `late_confirmed` con su cola de conciliación, sin efectos de pedido pagado). Luego se guarda `provider_ref = transactionId` en la misma TX.
- Replay: volver a leer la misma transacción no duplica confirmación, no reescribe audit ni crea otro caso tardío (idempotencia de `confirmPayment` + matching por `provider_ref`). Concurrencia sobre BD real: N corridas en paralelo con la misma transacción → 1 solo efecto.
- Transacciones sin pago candidato se ignoran y solo se cuentan en el resumen (nunca se loguean montos/notas/PII individuales).

### S8 — Endpoint de verificación

- `POST /api/orders/[token]/binance/sync` (runtime `nodejs`, `dynamic = "force-dynamic"`, `no-store`). El token del path es la única autorización (misma semántica de `GET /api/orders/[token]`: token inválido/desconocido → 404 `ORDER_NOT_FOUND` sin distinguir existencia).
- Body opcional validado con esquema estricto: `{ manual?: boolean }` (default `manual: false`; campos extra → `VALIDATION_FAILED` 422).
- Rate limit propio en memoria con `assertRateLimit` (`CHECKOUT_RL.binanceSync`, clave por hash del token + IP, 30/min) → 429 `RATE_LIMITED` con `Retry-After`.
- Solo dispara la sincronización SAPI si el último pago del pedido es `binance_pay` con `note_code IS NOT NULL` y `status IN ('created','pending')`; en otro caso no llama a Binance y devuelve el estado actual. Si la sincronización da `throttled`/`unconfigured`, no es error HTTP.
- Respuesta 200: `{ data: { order, payment, items, binanceSync: { result: "synced" | "throttled" | "unconfigured" | "error", manual: boolean } } }` usando las allowlist de `readOrderState` (sin `raw_confirmation`, sin claves, sin PII). En `error` el HTTP sigue siendo 200 con `binanceSync.result = "error"` (el poll sigue vivo); los problemas de token/validación/rate limit sí son problema HTTP estándar.
- Errores de sincronización se loguean con `correlationId` y sin secretos.

### S9 — Pantalla de pago Binance (cliente)

- La ruta existente `/checkout/pago/[token]/qr` sigue siendo la URL de la pantalla (refrescar/atrás conserva el token). Para `binance_pay` con `fixedQr` y `noteCode` se renderiza el nuevo componente `BinancePaymentView`; para `qr_bob` y Binance legacy se conserva `QrPaymentView` actual.
- La pantalla muestra, con componentes y tokens visuales existentes (sin estilos ni dependencias nuevas):
  1. El **QR** publicado por el admin (imagen `fixedQr` existente, sin HTML crudo).
  2. El **monto exacto** con 5 decimales (ej. `10.00371`, moneda mostrada `USD`) y botón copiar que copia exactamente el string decimal para Binance (sin símbolo ni separador de miles).
  3. El **código** de 5 caracteres (`noteCode`) con leyenda «Pon este código en la nota» y botón «Copiar código» (copia solo los 5 caracteres).
  4. El **contador de 15 min** existente basado en `payment.expiresAt` (mismo componente `QrCodeDisplay`, reloj inyectable, sin `Date.now()` en lógica pura).
  5. El botón **«Verificar»** que llama al endpoint S8 con `{ manual: true }` y muestra estado de carga y resultado (si sigue sin aparecer / error de verificación).
  6. Indicación visible de comprobación automática cada 10 s.
- **Polling**: la pantalla consulta el endpoint S8 con `{ manual: false }` al montar (inmediato) y cada 10 s; también tick inmediato al volver la pestaña visible (`visibilitychange`) y al restaurarse desde bfcache (`pageshow`). Al resultar pedido `paid`/`fulfilling`/`completed` redirige una sola vez a `/pedido/[token]` y limpia el puntero pendiente. Si el pedido sigue pendiente, actualiza estado. Si el pedido venció/mostró estado no pagable, muestra el mensaje existente y `RepurchaseButton`. Una respuesta vieja de un tick lento se descarta.
- Los botones copiar usan `navigator.clipboard.writeText` con feedback accesible (`role="status"`/`aria-live`, texto «Copiado»), target ≥44 px y estilos del sistema; nunca muestran secretos. Sin emoji como icono.
- Tests: polling 10 s (con timers inyectados), tick inmediato al volver visible, redirección una sola vez al pagarse, no redirige si sigue pendiente, botón Verificar llama `manual:true`, botones copiar escriben el valor exacto, render de QR/monto exacto/código/contador, y verificación estática de que ningún módulo cliente importa credenciales SAPI.

### S10 — Navegación y resiliencia (recarga / atrás / restauración)

- Todo el estado del cobro (monto único, código, QR, vencimiento, estado) vive en la base de datos y se resuelve por el token del pedido en la URL; el navegador no genera ni guarda nada nuevo.
- Refrescar la pantalla de pago, volver atrás y volver a entrar, o restaurar la pestaña con la misma URL: mismo pago abierto, mismo monto único, mismo código, mismo contador; **no** se crea otro pedido ni se genera otro código/monto. El servidor devuelve el pago abierto existente (`startOrderPayment` idempotente).
- Si el cliente ya pagó y volvió/recargó, el primer tick inmediato de la pantalla sincroniza y redirige a `/pedido/[token]`. Si el tick cayó en error de red, conserva la pantalla y reintenta al próximo ciclo.
- Si el pedido venció (15 min): no se puede pagar; el mensaje existente y `RepurchaseButton` permiten una compra nueva (recién ahí se generan monto/código nuevos, S3). Si el pedido es invitado y perdió la URL, sigue disponible la recuperación por correo y el aviso de pedido pendiente existentes (sin cambios).
- Test: simular dos lecturas seguidas del mismo pedido (refresh) y una creación/retry de pago devuelven el mismo `amount_expected` y `note_code`; contar pagos del pedido = 1.

### S11 — TTL global de 15 minutos

- Migración actualiza `store_settings.reservation_ttl_minutes = 15` (decisión del dev «ttl_global_15»), de modo que el vencimiento del pedido, la reserva de stock y el contador de la pantalla coinciden en 15 min para todos los métodos. No se cambia lógica de expiración/stock (`expireOrder`, `order.expire`).

### S12 — Regresiones y compatibilidad

- `qr_bob` y `wallet` no cambian de comportamiento; el QR BOB manual, la cola de pagos pendientes/late payments y `confirmPayment` conservan su contrato.
- El webhook y el poll legacy de Binance Pay Merchant (`binance-webhook.ts`, `binance-poll.ts`, `binance-apply-query.ts`) no se modifican; sin credenciales `BINANCE_PAY_*` no se ejecutan.
- Migración nueva `db/migrations/0050_*.sql` con `up`/`down` (down solo revierte esquema: columnas/tabla/índice; el TTL de configuración no se revierte automáticamente porque es decisión de negocio). Se regenera índice de esquema (`schema-index`) sin editar el dump.
- Se actualizan tests existentes solo donde esta spec lo declara (S1, S4, S5): disponibilidad `fixed_qr` ahora exige SAPI, `PaymentView.noteCode` en allowlist y `amountExpected` normalizado.

### S13 — Deuda declarada y fuera de alcance

- **Deuda [NO VERIFICADO]**: la primera confirmación automática con un pago real a este QR no se puede ejecutar antes de producción (el dev no puede hacer una transferencia de prueba). La programación se basa en la doc oficial y en la respuesta real verificada en solo lectura de la cuenta (claves `note`/`orderId` presentes, `note` vacío, `currency` USDT, `orderType` C2C/DEPAY_QR_CODE, orden DESC, `amount` string). El primer cobro real se valida con el snapshot allowlist que queda en `raw_confirmation` y el log sanitizado de sincronización; hasta entonces la confirmación automática end-to-end queda pendiente de verificación.
- **Deuda [NO VERIFICADO]**: restringir la API key a la IP del servidor (la key respondió desde la máquina de desarrollo; el dev debe verificar/ajustar la allowlist de IP en Binance) y confirmar que el QR publicado en admin pertenece a la misma cuenta de las credenciales SAPI.
- No incluye: cron/tick nuevo (la verificación la dispara la pantalla cada 10 s y el botón Verificar; `pagos-tick` queda intacto), webhook Merchant nuevo, API de pagos Merchant (`bpay.binanceapi.com`), reembolsos automáticos por Binance, cambio de moneda del pedido (sigue USD), compra (solo cobro/verificación), ni rotación de credenciales.

## Tasks

- [x] T1 — Migración `0050_binance_sapi_cobro_unico.sql` (payments.note_code + CHECK, tabla `binance_sapi_sync_state`, índice de matching, `store_settings.reservation_ttl_minutes = 15`) + regenerar índice de esquema + tests de migración. Rollback: `dbmate down` de la migración (esquema/estado; valor TTL se ajusta en admin si hace falta) y revertir commit.
- [x] T2 — Módulos puros/aislados SAPI: config server-only, firmador HMAC-SHA256 y cliente HTTP con timeout/validación, generador de monto único (3 extra, BigInt) y código (alfabeto exacto), parser de transacciones + tests unitarios (incluye property-based del monto y vector de firma). Rollback: revertir commit (sin efectos en runtime).
- [x] T3 — Backend de aplicación: asignación transaccional de monto/código único (lock + 24 h/activos + no repetición), cambio de `startPaymentInTx` fixed_qr, disponibilidad fail-closed con SAPI, `PaymentView.noteCode` y `amountExpected` exacto, `syncBinanceSapiPayments` + matching/confirmación (idempotente, tardío, note/mismatch, ventana/paginación, guarda 55/60 y enfriamientos, lock) + tests de integración BD real (concurrencia y replay incluidos). Rollback: revertir commit; los pagos abiertos viejos venzan por TTL (sin DROP de columnas en caliente; columnas nullable).
- [x] T4 — Ruta `POST /api/orders/[token]/binance/sync` (auth por token, validación estricta, rate limit, respuesta con `binanceSync`) + tests de ruta/seguridad (IDOR, 404, 429, sin secretos/PII). Rollback: revertir commit (la UI aún no la llama).
- [x] T5 — UI: `BinancePaymentView` (QR admin, monto exacto + copiar, código + copiar, contador 15 min, Verificar, poll 10 s con visibility/pageshow, redirect al pagar), rama en `/checkout/pago/[token]/qr`, componentes/estilos existentes + tests frontend (timer, poll, copiar, estático de secretos) y ajustes de tests declarados (S1/S5). Rollback: revertir commit; la pantalla vuelve a `QrPaymentView` legacy.
- [x] T6 — Verificación: `npm run sdd:verify` (gates + gatesSensibles con BD real/build), verificación independiente por alto riesgo (skill `verificacion`), mutation de pagos si aplica, documentar en Log el recibo y la deuda [NO VERIFICADO]. Rollback: no aplica (verificación).

## Log

- L1 (2026-12-22): Pedido original del dev (textual resumido): «OK VAMOS A INTEGARAR BINANCE NOMAS EL COMPRAR — GET https://api.binance.com/sapi/v1/pay/transactions — Header X-MBX-APIKEY, Firma HMAC-SHA256 del query string con el secret enviada como signature, API key solo lectura restringida a la IP del servidor nunca en el frontend — VAMOS A CONSULTAR LOS COBROS CADA 10S EN EL FRONTEND — startTime última sincronización exitosa - 10 min, endTime ahora, limit 100, timestamp ahora — Fechas ms UTC, límite 60 llamadas/min por cuenta — Campos: transactionId, transactionTime, amount (positivo = ingreso), currency, note, orderId — note y orderId no están en la documentación oficial, confirmarlos con un pago real antes de programar — El cliente elige Binance, pedido PENDIENTE con monto único precio + decimales ej. 10.0037 no repetido entre activos ni 24 h, código de 5 caracteres ej. PX7K2 aleatorio y único con alfabeto ABCDEFGHJKMNPQRSTVWXYZ23456789, se muestra QR, monto exacto con botón de copiar, código para la nota y contador de 15 min — El frontend consultando cada 10 s con botón Verificar y botón Copiar código, pantalla 15 min con contador — ¿qué pasa si el usuario se vuelve atrás o refresca o se recargó la página? — antes de código, dudas».
- L2 (2026-12-22): Verificación de solo lectura contra la API real con las credenciales entregadas por el dev (guardadas en `.env` local, ignorado por git; sin secreto en logs ni docs): HTTP 200 `code=000000`; 200 transacciones históricas; claves reales presentes `note` (presente y **vacío** en las 200) y `orderId` (numérico interno de Binance, siempre presente); moneda siempre `USDT`; `orderType` C2C (99) y DEPAY_QR_CODE (1, negativo, no documentado en el enum oficial); orden `transactionTime DESC`; `amount` string con hasta 5 decimales; `totalPaymentFee=0`; weight 3000/call. Conclusión: no se puede exigir `note` para confirmar; matching por monto exacto + `transactionId`; `note` no vacío como control extra; sin pago real de prueba (deuda S13).
- L3 (2026-12-22): Decisiones del dev: credenciales se quedan (no se rotan; solo servidor), QR subido por admin reutilizado, moneda mostrada USD (API devuelve USDT), TTL global 15 min, 3 decimales extra (5 decimales totales), sin pago real de prueba (se documenta formato de respuesta oficial + verificado en solo lectura y queda deuda). Documento creado con `## Specs` pendiente de aprobación antes de codear.
- L4 (2026-12-22): Verificación T6 completada. `npm run sdd:verify` exit 0 con todos los gates y gatesSensibles verdes (typecheck, lint, arch, unit, sdd-self-test, build, test:pg-db-integration, test:cuenta, test:email, test:theme, test:vemper, test:pg, test:entrega, test:pagos, test:antifraude, test:admin, test:storefront, test:checkout, test:acceso, test:ops, test:paginas, test:home-editable, test:migrations, test:catalogo, test:pg-isolation). `npm run mutation:pagos` exit 0, score 95.99% (umbral 90; 592 matados, 7 timeout, 25 supervivientes documentados en `.sdd/salidas/20261222214717709-617866.log`). Verificador independiente read-only: APROBADO, S1–S13 conformes, sin bloqueantes; observaciones no bloqueantes: `retry_after_until` necesario para S2/S6, down de migración más seguro con guardia de datos existentes, repo sin token-lint visual, y passthrough de `binanceSync.result = "error"` cubierto a nivel de sync. Deuda vigente S13: primera confirmación con pago real end-to-end y allowlist de IP/QR↔cuenta SAPI a confirmar por el dev en producción. Aclaración de navegación: el estado del cobro (monto, código, QR, vencimiento) vive en BD y se resuelve por token; refrescar/atrás/recargar devuelve el mismo pago abierto sin generar códigos nuevos ni pedidos duplicados (test de refresh/retry en `binance-sapi-charge.test.ts`). Feature cerrada.
  ```
  === RECIBO SDD ===
  tree 0b93a46dd34a040039efa08320857e1fea3e22c4
  head cc64a15096c0d90582cc839477758808ce9206e9
  schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
  typecheck: exit 0 · npm run typecheck
  lint: exit 0 · npm run lint
  arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
  unit: exit 0 · npm run test:unit
  sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
  build: exit 0 · npm run build
  test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
  test:cuenta: exit 0 · npm run test:cuenta
  test:email: exit 0 · npm run test:email
  test:theme: exit 0 · npm run test:theme
  test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
  test:pg: exit 0 · npm run test:pg
  test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
  test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
  test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
  test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
  test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
  test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
  test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
  test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
  test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
  test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
  test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
  test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
  test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
  ```

- L5 (2026-12-23): Merge a `main` en `3af9dab` junto con `recarga-billetera-binance` y `catalogo-pedidos-base-usd` (`git merge --no-ff --no-commit feat/catalogo-pedidos-base-usd`); documento reabierto durante el merge para el gate y cerrado en `main` en el commit docs-only siguiente. `npm run sdd:verify` → exit 0, 25/25 gates (`sensible: true`), recibo `tree 99cd465f2808`, `head cc64a15`. Push y deploy a producción pendientes.
