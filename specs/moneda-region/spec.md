# Spec — Moneda por región (default configurable por Admin · BOB al lanzar · selector explícito · sugerencia por IP en v2)

> Feature: `moneda-region` · Fecha: 2026-12-12 · Base: `origin/main` (`57e3abd`).
> Evidencia y medición: `specs/moneda-region/explore.md`.
> **Estado: PENDIENTE DE APROBACIÓN DEL DEV. Esta spec NO está sellada. NO pasa a apply.**
> **Ajuste 2026-12-13 (sesión de spec):** el default deja de ser una constante del código y pasa a
> `store_settings.default_currency`, editable por el Admin (auditoría + allowlist), con **BOB al
> lanzar** y USD después de habilitar/probar Binance. Una moneda **sin ningún riel habilitado no
> aparece en el selector y no puede ser el default efectivo** (cae a la otra). La sugerencia por
> país queda como **deuda v2**. Reconciliación de dueño: `specs/admin-core` (D10 y enmiendas).
> Esta sesión solo escribe `specs/moneda-region/`. **No toca `src/**`, `db/**`, `tests/**`,
> `.env*`, `.cursor/**` ni el gate.**
> Fuentes leídas: `specs/catalogo`, `specs/checkout`, `specs/pagos`, `specs/storefront`,
> `specs/antifraude`, `specs/admin-proveedores`, `specs/ops`, `TRUST_PROXY_HOPS`
> (`src/lib/net/client-ip.ts` + `docs/ops/env-produccion.md`), `docs/auditoria/INFORME-2.md`,
> `src/lib/currency/**`, `src/features/product-detail/lib/**`, `src/features/checkout/lib/**`,
> `src/features/payments/lib/**`, `src/proxy.ts`, `db/migrations/0001,0004,0005`.

## Paths en scope

- `src/lib/currency/**`
- `src/lib/net/**`
- `src/features/product-detail/**`
- `src/features/category-listing/**`
- `src/features/shop-home/**`
- `src/features/cart-view/**`
- `src/features/checkout/**`
- `src/features/admin/**`
- `src/features/payments/**`
- `src/features/antifraud/**`
- `src/app/(shop)/**`
- `src/app/api/orders/**`
- `src/proxy.ts`
- `data/shop-home.ts`
- `data/shop-home.types.ts`
- `db/migrations/**`
- `tests/catalogo/**`
- `tests/storefront/**`
- `tests/checkout/**`
- `specs/moneda-region/**`

> `src/features/admin/**` acá es solo la tarjeta “Moneda de la tienda”/lectura del setting; el contrato de edición es de `specs/admin-core`. `src/features/payments/**` y `src/features/antifraud/**` son solo lectura (vendibilidad D10 y `orders.created_ip`). `Dockerfile`, `.env.example` y `docs/ops/env-produccion.md` quedan fuera de v1 (deuda v2 por DB offline de países).

> **No** se tocan `specs/catalogo`, `checkout`, `pagos`, `storefront`, `antifraude` ni
> `admin-proveedores` en esta sesión: las enmiendas se listan acá y las aplica la sesión que el
> DEV autorice, con su propio re-sello.

## Problema

La tienda funciona hoy en **BOB por defecto** fijo en código (`DEFAULT_STORE_CURRENCY`), con un
selector BOB/USD que lee una cookie. El negocio necesita que el **default sea una decisión del
Admin** (no una constante) y que dependa de los **rieles realmente habilitados**: el primer
release vende en **BOB** (`qr_bob` + `wallet`); USD/Binance se activa recién cuando existan las
credenciales y el DEV lo pruebe. Hoy no existe ese ajuste ni una regla que impida ofrecer o
default-ear una moneda que no se puede cobrar. Al mismo tiempo:

- `quoteOrder` y `createOrder` exigen una tasa USD→BOB **para cualquier moneda**; sin tasa,
  la tienda no cotiza ni vende **ni siquiera en USD** (`quote-order.ts:67-68`,
  `create-order.ts:222`).
- El redondeo comercial `price_rounding_step` (0.50 Bs) se aplica **también a los derivados
  USD**, distorsionando el precio en dólares.
- Las respuestas con precios no tienen una regla única de no-caché compartida: el deploy actual
  sirve el home con `s-maxage=31536000` y `x-nextjs-cache: HIT` sin `Vary: Cookie`.
- La IP real no se resuelve en prod (`TRUST_PROXY_HOPS` ausente) y el fallback `"unknown"`
  comparte el rate limit entre todos (contradice AC-SF-28).
- No hay una fuente de país: sin CDN, sin base offline, sin API externa.

Outcome: **default configurable por el Admin** (`store_settings.default_currency`, BOB al
lanzar); **solo las monedas con al menos un riel habilitado** son seleccionables y pueden ser
default efectivo (si no, cae a la otra); **la cookie explícita manda** sobre el default cuando
su moneda está disponible; la moneda del pedido es la efectiva y se congela con su tasa; ninguna
respuesta con importes se comparte entre monedas; el precio de revendedor exige sesión
revendedor; y el camino de moneda **no persiste la IP**. La sugerencia por país queda como
**deuda v2**.

## Decisiones de diseño (evaluadas)

### D1 — Precedencia y congelamiento (cerrada)

Orden de resolución de la **moneda efectiva**, por request (solo monedas **disponibles**, ver
D10: una moneda sin riel habilitado no es seleccionable ni default efectivo):

1. **Cookie explícita** `playnex_currency` válida (`BOB|USD`) **y disponible** → manda.
   Cookie de una moneda que quedó sin riel se ignora (no se ofrece lo que no se puede cobrar).
2. Sin cookie (o cookie inválida/no disponible) → **default efectivo**: `default_currency` si
   está disponible; si no, **la otra** moneda disponible (D10).
3. *(v2)* La sugerencia por país corre **solo sin cookie** y **no escribe cookie**; en v1
   `country` es siempre `null` y no participa.

**Cookie de una moneda no disponible:** no cambia el render ni se "repara" escribiendo cookie;
se resuelve el default efectivo del paso 2. La disponibilidad se valida **server-side**.

Reglas:

- La IP **solo sugiere**. No se escribe cookie por detección, no se bloquea, no se redirige,
  no se altera la sesión. El usuario puede elegir USD desde Bolivia y BOB desde cualquier país.
- El **pedido** congela `orders.currency` = moneda efectiva de esa compra y
  `orders.fx_rate_to_bob` = tasa vigente **al crear** (nunca la del cliente, nunca el centinela
  `1`). Un cambio posterior de tasa no muta el pedido.
- La **audiencia** (client/reseller) es independiente de la moneda: sale solo de la sesión.
  Sin sesión = client; reseller = solo con sesión `role='reseller'` vigente en DB.

### D2 — Fuente de geolocalización (evaluación con evidencia)

| Opción | Evidencia en el repo/deploy | Latencia | Privacidad | Licencia / mantenimiento | Veredicto |
|---|---|---|---|---|---|
| **Cabecera de CDN** (`CF-IPCountry`, `Fastly-Geo`) | **No hay CDN**: DNS directo a `187.127.17.128`, sin `cf-ray`/`server: cloudflare`; Traefik + Let's Encrypt de Dokploy. `CF-IPCountry` hoy sería un header **falsificable** por el cliente | 0 ms si existiera | Buena (no guarda IP) | Depende de contratar CDN; cambia los hops y el modelo de IP | **Descartada hoy.** Si el negocio mete Cloudflare, es otra spec: hops=2 + `CF-Connecting-IP` + `CF-IPCountry` verificado detrás de un proxy confiable |
| **Base offline de países** (MaxMind GeoLite2 / DB-IP Lite, MMDB) | No hay dependencia instalada (`package.json`/`node_modules`: cero geo). `Dockerfile` es standalone; la DB viaja en la imagen o volumen | ~µs en proceso | **La IP no sale del servidor**; no se persiste | GeoLite2: cuenta + EULA + atribución; DB-IP Lite: CC BY 4.0 + atribución. Actualización mensual (o al menos trimestral) | **v2.** Recomendada si/cuando la sugerencia automática pase a Must; detrás de un puerto `GeoCountryPort`; carga perezosa; fail-open al default efectivo |
| **API externa** (`ipapi.co`, `ipinfo.io`, MaxMind web) | No hay cliente ni env; sería una dependencia de red nueva | +50–300 ms en el primer request; rate limit y caídas del tercero | **Envía la IP del visitante a un tercero** (habría que declararlo y aceptarlo) | Contrato/plan del proveedor; sin control de datos | **Descartada** por latencia, dependencia y privacidad. Solo tendría sentido cliente-side, que empeora la privacidad y produce flash de moneda |

**Decisión del DEV (2026-12-12 / ajuste 2026-12-13): v1 sale SIN geo.** El default es el
configurado por el Admin (`store_settings.default_currency`, BOB al lanzar) y la moneda USD/BOB
la elige el usuario en el selector (que persiste en cookie). No se agrega dependencia, ni
dataset, ni llamada de red: cero superficie nueva. El contrato
`resolveEffectiveCurrency({cookie, country, adminDefault, sellable})` **existe
igual** con `country` siempre `null` en v1, para que v2 enchufe el `GeoCountryPort` sin
reescribir la precedencia. v2 (base offline) queda como deuda declarada, no como parte de esta
release.

Si en v2 se agrega la base offline: detrás de `GeoCountryPort`, `GEO_COUNTRY_DB_PATH`, fail-open
al default efectivo, devuelve **solo** `"BO" | null` (no ciudad, no región, no ASN). No se
inventa dataset ni precisión.

### D3 — IP real detrás de Dokploy/Traefik (cerrada, con verificación de deploy)

- Fuente única: `resolveClientIp({ headers }, TRUST_PROXY_HOPS)` (`src/lib/net/client-ip.ts`).
  **Prohibido** parsear `x-forwarded-for` en features o en el futuro adaptador de país.
- Con **un** proxy (Traefik de Dokploy), `TRUST_PROXY_HOPS=1`. El helper toma el hop **desde
  la derecha**; el extremo izquierdo lo controla el cliente. Un `X-Forwarded-For` inyectado por
  el visitante no gana: Traefik agrega el peer real al final.
- `TRUST_PROXY_HOPS` ausente/inválida ⇒ IP `null` ⇒ **sin geo** y default efectivo (D10). Es fail-closed,
  pero **degradado**: el rate limit no puede usar `"unknown"` compartido (AC-SF-28). Debe
  corregirse en el mismo ciclo (AC-MR-10).
- Si en el futuro se agrega Cloudflare u otro CDN: hops=2 y el geo lee `CF-IPCountry` **solo**
  si la cadena de proxies confiables lo respalda; se re-verifica.
- No se usa `x-real-ip` ni headers alternativos sin verificación.

### D4 — FX por moneda (DECIDIDA: variante C)

El pedido dice “`quoteOrder` y `createOrder` deben fallar **solo en BOB**”. La evaluación
encontró una **contradicción con las invariantes selladas**:

- `orders.fx_rate_to_bob` es `NOT NULL` + `CHECK (> 0)` (`0004_checkout.sql:46-49`).
- `payments.amount_bob` y `refunds.amount_bob` son `NOT NULL` y se calculan con la tasa.
- `QuoteResult.fxRateToBob`, `CreateOrderResult.fxRateToBob` y `PaymentView.amountBob` son
  `string` (no nullable).
- Antifraude convierte el total USD a BOB con `orders.fx_rate_to_bob`; sin tasa → fail-closed.

Por eso hay **dos variantes** documentadas. **El DEV eligió la variante C el 2026-12-12**; la
variante B se conserva abajo como referencia de lo que costaría cambiarla de rumbo.

#### Variante C — conservar la invariante (recomendada para el primer release)

- **Quote:** `quoteOrder` **no** carga la tasa si ninguna línea la necesita (slots
  manuales/USD-cost). Con una línea que sí necesita conversión y sin tasa → `FX_RATE_MISSING`
  (sigue siendo un fallo de servidor, no de la línea). `QuoteResult.fxRateToBob` pasa a
  `string | null`.
- **Create:** la tasa sigue siendo **prerrequisito de go-live**; sin tasa, BOB y USD fallan
  `FX_RATE_MISSING` sin escrituras (status quo). La moneda BOB **no se ofrece** en el selector
  si no hay tasa.
- **Qué se gana:** browsing/cotización USD sin tasa; el schema y las specs de Pagos/Antifraude
  **no cambian**.
- **Qué se pierde:** sin tasa publicada, la tienda USD **cotiza pero no vende**. La tasa ya era
  un requisito de go-live (`specs/checkout` §Tipo de cambio ausente (1)). El aviso admin de FX
  sigue siendo el recordatorio.

#### Variante B — USD sin tasa (cumple el pedido literal; cascade)

- `orders.fx_rate_to_bob` **nullable para USD**, `NOT NULL` para BOB:
  `CHECK ((currency = 'BOB' AND fx_rate_to_bob IS NOT NULL) OR currency = 'USD')` +
  `CHECK (fx_rate_to_bob IS NULL OR fx_rate_to_bob > 0)`.
- `createOrder` USD con tasa disponible **la congela**; sin tasa, crea el pedido con `NULL`.
  No lanza `FX_RATE_MISSING` para USD.
- `payments.amount_bob` y `refunds.amount_bob` **nullable** cuando el pedido USD no tiene tasa;
  `PaymentView.amountBob` y `CreateOrderResult.fxRateToBob` pasan a `string | null`.
- Reembolso de usuario con pedido USD sin tasa: **no** puede acreditarse a wallet BOB
  automáticamente → `destination='original_method'` manual (misma regla que invitado) hasta que
  exista una tasa; el admin lo cierra con `processed_by/processed_at/external_ref`.
- Antifraude: pedido USD sin tasa → `assessment_failed`/retención (fail-closed existente). No se
  lee la última `exchange_rates` (prohibido por la spec sellada).
- Costo: 3 tablas + 2 contratos + 2 specs selladas + 1 migración. **No se mezcla con el resto
  de la feature si el DEV no lo pide explícitamente.**

**Recomendación del agente:** **C** para el primer release (la tasa es un prerrequisito de
go-live y B abre un frente de dinero/refunds/antifraude que merece su propio ciclo). **Decisión
del DEV (2026-12-12): C.** Las AC de B quedan marcadas `[B]` y **no aplican** a esta release;
si el negocio confirma que la tienda **debe vender USD sin tasa publicada**, se abre un ciclo
propio con las enmiendas B.

### D5 — Rieles por moneda (declaración)

**Lanzamiento (ajuste 2026-12-13):** el primer release vende **solo BOB** (`qr_bob` + `wallet`);
**USD/Binance queda oculto y no es default** hasta que existan las 4 credenciales y el DEV
pruebe el cobro. "Riel habilitado" = fila en `payment_methods` con `is_enabled = true` (D10).

| Moneda | Rieles habilitados | Estado real verificado | Reglas |
|---|---|---|---|
| **BOB** | `qr_bob` (QR, **confirmación admin**) + `wallet` (solo usuario autenticado) | `payment_methods.is_enabled` nace `false`; `qr_bob`/`wallet` **requieren que el admin los habilite**; `qr_bob` es manual, sin proveedor automático | `wallet` no-guest; `amount_expected = orders.total` en BOB; `amount_bob = total`; confirmación admin idempotente + audit |
| **USD** | `binance_pay` **solamente** | `startPaymentInTx` **auto-habilita** `binance_pay` si están las 4 credenciales y la **deshabilita** si faltan; sin credenciales no hay riel USD | `fiatAmount` + `fiatCurrency=USD`; webhook/poll; settlement **NO VERIFICADO** (P5); nunca `totalFee` USDT contra `orders.total` USD |

- No hay PayPal, tarjeta ni otro riel. No se simula PAID. Si USD no tiene riel disponible, USD
  **no se ofrece** (D10); el checkout muestra un estado tipado y ofrece BOB **si** hay tasa;
  nunca cae a `qr_bob` en silencio.
- `CURRENCY_METHOD_MISMATCH` y `WALLET_NOT_FOR_GUEST` se mantienen. `PAYMENT_METHOD_DISABLED`
  cubre el método apagado.

### D6 — Caché (cerrada)

- **Ninguna respuesta con importes o label de moneda se sirve compartida entre monedas.**
- Se mantiene la regla “ningún export de precio con `'use cache'`”.
- Las páginas con precio (`/`, `/catalogo`, `/categoria/[slug]`, `/productos/[slug]`,
  `/carrito`) resuelven el label y los importes **request-time** (cookie/headers). El shell
  cacheado por PPR **no** contiene importes ni el label de moneda.
- `src/proxy.ts` (dueño Storefront) suma `/carrito` y las páginas de precio al `no-store`, o se
  demuestra con test HTTP/RSC que el hueco dinámico no se cachea. **`Vary: Cookie` no es
  suficiente**: muchos CDN no particionan por cookie; la regla es `no-store`/`private` o una
  clave de caché por moneda.
- Tests: misma URL con cookie USD vs BOB → importes y label distintos; `?_rsc=` incluido;
  `Cache-Control` no es `public`/`s-maxage` en la respuesta que contiene precios.
- El home medido hoy (`s-maxage=31536000`, `HIT`) es la línea base a corregir; se re-mide
  post-apply.

### D7 — Privacidad (alcance acotado)

- **Geolocalización:** la IP se usa **en memoria** y se descarta. No se persiste IP, ni país, ni
  ciudad; no se escribe cookie por detección; no se loguea la IP ni el `X-Forwarded-For`. Si el
  dataset falta, un **único** warning de arranque sin IP.
- **Lo existente no se toca:** `orders.created_ip`, `registration_ip_observations`,
  `antifraud_blocked_ips` y los logs de seguridad siguen siendo de Antifraude/Acceso. La
  constitución exige IP en eventos de seguridad; eliminarla **globalmente** es otra spec
  (rompe bloqueo por IP, multi-cuenta y auditoría). Esta feature **no** amplía el almacenamiento
  de IP; el alcance es “geo sin IP”.
- Si el DEV quiere “cero IP en todo el sistema”, se declara como pedido incompleto y se abre
  una spec aparte con Antifraude/Acceso; no se resuelve de paso acá.

### D8 — Redondeo (cerrada; ajuste 2026-12-13)

- `price_rounding_step` aplica **solo a derivados BOB**:
  `amount_bob = round_up_to_step(costo_en_BOB × (1 + margen/100), step)`.
- Derivados **USD**: **al centavo** (2 decimales) con **half-up** (misma semántica que el
  `amount_bob` de `money.ts`; en SQL `round(x, 2)`), independientes del step BOB. Un
  `round_up_to_step(x, 0.01)` **no** es lo pedido por el DEV (2026-12-13).
- Guarda de piso: `assertNotBelowCost` evalúa el monto **ya redondeado** contra el costo
  (`price-floor.ts`). Con half-up, un derivado con **margen 0** y costo de ≥3 decimales puede
  redondear **hacia abajo** por debajo del costo (ej. 47.384 → 47.38) y la guarda lanza
  `PRICE_BELOW_COST` (fail-closed): ese slot no resuelve hasta ajustar costo/margen. Con margen
  positivo suficiente el resultado queda ≥ costo. No se reintroduce el step BOB para “compensar”.
- La conversión FX `amount_bob` (USD→BOB) **conserva el half-up existente de `money.ts`**
  (`bobEquivalentFromUsd`), sin cambios.
- Slots **manual** (BOB o USD): se devuelven tal cual; **no** se re-redondean. La guarda
  `PRICE_MARGIN_AT_RISK` / `PRICE_BELOW_COST` sigue aplicando sobre el monto manual.
- El total del pedido no re-redondea: `line_total = unit_price × quantity`; el snapshot es el
  mismo monto resuelto.
- `price_rounding_step` sigue siendo dueño de `specs/admin-proveedores` (AC-PRECIOS-2/3); el
  cambio es semántico (BOB-only), no de propiedad.

### D9 — Revendedor (cerrada)

- `price_audience` sale **solo** de la sesión (`getSession` lee `users.role` de la DB en cada
  request). `reseller` = rol vigente + `reseller_authorized_*` (constraint `ck_reseller_authorized`).
- Guest/customer/admin-en-tienda → `client`. **Ningún** body/query/header puede pedir
  `reseller`. No hay “modo revendedor” en la UI.
- La moneda no cambia la audiencia: un revendedor elige BOB o USD y usa su slot correspondiente.
- Snapshot: `orders.price_audience` se congela; el total del pedido coincide con el slot
  resuelto. Sin fuga en HTML/RSC guest (AC 14 de Catálogo).

### D10 — Default configurable por Admin y disponibilidad por riel (ajuste 2026-12-13)

**Fuente de verdad del default:** `store_settings.default_currency char(3) NOT NULL DEFAULT
'BOB' CHECK (default_currency IN ('BOB','USD'))` (columna nueva, migración
`00xx_default_currency.sql`).
El dueño de la **superficie** es **`specs/admin-core`** (`/admin/configuracion`); el del
**contrato de edición** es `specs/admin` AC-CFG-1/2/4. Se edita en `/admin/configuracion` con
`runAdminMutation` (admin-only, rate limit, Zod allowlist `BOB|USD`, `audit_log`
`settings.update` con `{default_currency: {before, after}}` y sin PII). Esta spec **solo
consume** el valor.

**Disponibilidad (riel):** una moneda está **disponible** si tiene **al menos un método de pago
con `payment_methods.is_enabled = true`** para su matriz (`BOB → {qr_bob, wallet}`; `USD →
{binance_pay}`; `method-matrix.ts`). No se inventa un riel: `qr_bob`/`wallet` los habilita el
admin; `binance_pay` se auto-habilita solo con las credenciales (D5). Si **ninguna** moneda está
disponible, la tienda entra en estado "sin método de pago" (checkout bloqueado con el estado
tipado de AC-MR-22); no se simula una moneda.

**Reglas de resolución (server-side, request-time):**

1. `default_currency` **no** disponible → el **default efectivo** cae a **la otra** moneda si
   está disponible. El valor guardado **no se reescribe** (sigue siendo la intención del admin);
   el fallback es de lectura. El admin ve un aviso si guardó un default sin riel.
2. **Selector:** solo lista monedas **disponibles**; una moneda sin riel **no aparece**.
3. **Cookie:** manda sobre el default solo si su moneda está disponible (D1).
4. `resolveEffectiveCurrency({cookie, country, adminDefault, sellable})` es puro y
   recibe la disponibilidad ya calculada (no hace I/O); el caller lee `store_settings` +
   `payment_methods` en el request. En v1 `country` siempre es `null`.
5. **Lanzamiento:** `default_currency = 'BOB'`; solo BOB tiene riel (`qr_bob`/`wallet`) → el
   selector muestra solo BOB y USD queda oculto. USD/Binance se activa cuando haya credenciales
   y el DEV lo pruebe (D5); recién ahí el admin puede poner `default_currency = 'USD'`.

**Auditoría/allowlist:** el `audit_log` de la edición guarda `before/after` de la moneda, nunca
PII; el body del admin es allowlist exacto (`default_currency`), sin campos libres.

## Enmiendas a specs sellados (obligatorias)

### A. Obligatorias para cualquier variante

#### `specs/catalogo/spec.md` — sello `91634e756a8f`

1. **§Must precios/moneda:** la moneda por defecto es **configurable por el Admin**
   (`store_settings.default_currency`; BOB al lanzar, D10). v1: precedencia cookie vendible >
   default efectivo (sin detección). v2: cookie > país `BO` > default. El país **solo sugiere**;
   no se persiste.
2. **§Must slot derivado:** reemplazar la fórmula única por BOB/USD:
   - BOB: `round_up_to_step(costo_BOB × (1 + margen/100), price_rounding_step)`.
   - USD: `round(costo_USD × (1 + margen/100), 2)` (half-up de `money.ts`; nunca el step BOB).
3. **§A4:** `price_rounding_step` alimenta **solo derivados BOB**; no afecta manuales ni USD.
4. **§Must caché:** “ninguna respuesta con importes/label se sirve compartida entre monedas; el
   shell cacheado no contiene importes ni label; `Vary: Cookie` no alcanza”.
5. **AC 6 / 12:** el step se asserta en BOB; el derivado USD se asserta a 2 decimales
   independiente del step.
6. **AC 15:** se reescribe como test HTTP/RSC de dos monedas (cookie USD vs BOB) sobre home,
   catálogo, PDP y carrito; la respuesta con precios no es `public`/`s-maxage`.
7. **AC 19:** el selector muestra una moneda **solo si es disponible/vendible** (≥1 riel
   habilitado y sin bloqueo de release: BOB exige tasa vigente; USD exige `binance_pay` con
   credenciales y slot USD resoluble). Una moneda sin riel no se ofrece ni puede ser default
   efectivo (D10 de la spec de moneda). No se ofrece una moneda que el resolver no puede
   cotizar o cobrar.
8. **AC 27:** cambiar `price_rounding_step` afecta el **siguiente derivado BOB**; el derivado
   USD y los manuales **no** cambian (assert negativo).
9. **Outcome 1 / Must roles:** explicitar “sin sesión = client; reseller solo con sesión
   `role='reseller'` vigente; el rol no viaja en body/query/header”.

#### `specs/storefront/spec.md` — sello `1fc008122b26`

1. **§Carrito/moneda:** la moneda se decide en quote/create con **precedencia cookie vendible >
   default efectivo > país (v2)** (v1: `country` siempre `null`); la detección **no** escribe
   cookie; cambiar el selector re-cotiza sin vaciar el carrito (ya existe la regla; se amplía el
   default y, en v2, la sugerencia).
2. **AC-SF-01:** se agrega el caso “carrito lleno + cambio de moneda + BOB deja de estar
   disponible”: el carrito no se vacía; el display se rotula “estimado” hasta el quote; si BOB
   no es vendible, la UI ofrece la otra moneda vendible y **no** envía un quote BOB; si ninguna
   es vendible, muestra “sin método de pago” sin vaciar el carrito.
3. **AC-SF-06:** se reemplaza “sin tasa ⇒ quote y create 503 para BOB **y** USD” por:
   - `quote` USD: 200 si ninguna línea necesita conversión; `FX_RATE_MISSING` solo si una línea
     la necesita (variante C) o nunca para USD (variante B). `fxRateToBob` puede ser `null`.
   - `quote`/`create` BOB: `FX_RATE_MISSING` sin escrituras si no hay tasa.
4. **AC-SF-18:** el matcher de `src/proxy.ts` suma `/carrito` y las páginas de precio (o se
   demuestra el hueco dinámico); el test cubre HTML y `?_rsc=`.
5. **GL-SF-3:** la tasa es requisito **de BOB**; para USD rige D4.
6. **AC-SF-28:** se corrige el fallback `?? "unknown"`: sin IP confiable el rate limit usa una
   clave de respaldo **no compartida** (o rechaza request), nunca un bucket global; se verifica
   `TRUST_PROXY_HOPS=1` en el deploy.
7. **GL-SF-4:** se documenta `TRUST_PROXY_HOPS=1` (Traefik) y la verificación de spoofing.

#### `specs/admin-core/spec.md` y `specs/admin/spec.md` — dueños de la configuración

> Reconciliación 2026-12-13: `default_currency` es un ajuste de configuración, no una constante
> de storefront. El dueño de la **superficie** es `admin-core` (`/admin/configuracion`) y el del
> **contrato de edición** es `specs/admin` (AC-CFG-1/2/4). `moneda-region` consume el valor y es
> dueña de la precedencia/efectividad; no duplica el editor.

1. **AC-CFG-1 (propiedad):** agregar `store_settings.default_currency` → **Admin CFG**
   (tarjeta “Moneda de la tienda” en `/admin/configuracion`). Ninguna otra pantalla lo edita.
   No se tocan los otros settings/acciones fuera de alcance de `admin-core`.
2. **AC-CFG-2 (editable aquí):** sumar `default_currency char(3) NOT NULL DEFAULT 'BOB' CHECK
   (default_currency IN ('BOB','USD'))` a los campos de Admin CFG con el contrato de AC-CFG-4:
   validación server-side, `updated_by`/`updated_at`, rate limit y `audit_log settings.update`
   con `before/after` **allowlisted** a `{default_currency}`; mutación + audit en la misma TX.
3. **admin-core (superficie):** la tarjeta muestra el default guardado, qué monedas son
   vendibles y la advertencia “USD no vendible: se usará BOB” (D1), sin bloquear el guardado.
   No resuelve precedencia (dueño: `moneda-region`).
4. **Errores:** valor fuera de `BOB|USD` ⇒ `SETTINGS_INVALID` 422 y cero escrituras; sin sesión
   401; no-admin 403. Test de allowlist (no se acepta el body entero).

#### `specs/admin-proveedores/spec.md` — sello `7ff41a0f1fa8`

1. **AC-PRECIOS-2/3:** aclarar que `price_rounding_step` afecta **solo derivados BOB**; el test
   con step 5 y 10 se hace en BOB y se asserta que el derivado USD no cambia.
2. **Ayuda del campo:** “redondeo hacia arriba de precios derivados en Bs; no aplica a USD”.

#### `specs/ops/spec.md` — sello `07d52dddfcef` (y `docs/ops/env-produccion.md`)

1. `TRUST_PROXY_HOPS=1` **presente** en el entorno de producción y verificado (no solo
   comentado en `.env.example`); sin él, el rate limit se degrada (el geo es v2).
2. *(v2, no en esta release)* `GEO_COUNTRY_DB_PATH`, copia del MMDB en la imagen/volumen,
   actualización mensual documentada, atribución de licencia y fail-open al default efectivo si falta.
3. Si se agrega CDN en el futuro: hops y header de país se re-verifican; no se asume.

#### `specs/pagos/spec.md` — aclaración (sin cambio de matriz)

1. **§Must moneda y métodos:** documentar el ciclo de `is_enabled`: `binance_pay` se
   auto-habilita con credenciales y se deshabilita sin ellas; `qr_bob`/`wallet` se habilitan
   por admin (seed `false`). Sin esto, “riel habilitado” es ambiguo.
2. **Secuencia de lanzamiento (2026-12-13):** el primer release se vende **solo en BOB**
   (`qr_bob` + `wallet`). USD/Binance **no se activa** hasta que existan credenciales reales y
   el dev lo pruebe; mientras tanto USD no es vendible (D5) y no aparece en el selector ni es
   default efectivo, aunque `default_currency = 'USD'`.

#### `specs/checkout/spec.md` — aclaración (variante C)

1. La moneda del pedido es la **efectiva** de la compra, resuelta server-side (cookie vendible >
   default efectivo de `store_settings.default_currency` con fallback a la otra vendible; v2 suma
   país) y se congela; el `currency` del body se valida BOB|USD y **no** reemplaza la resolución
   server-side. Una moneda no vendible no puede ser la efectiva del pedido.
2. El `fx_rate_to_bob` congelado es el **último al crear**, no el del quote. Un cambio de tasa
   entre quote y create no muta el pedido ya creado; el create devuelve el total final.
3. La clave de idempotencia es por intento/moneda: misma key + moneda distinta →
   `IDEMPOTENCY_CONFLICT` (409); cambiar de moneda exige key nueva.
4. No se cambia el freeze `NOT NULL > 0` en C.

### B. NO APLICA — variante B descartada (se conserva como referencia)

#### `specs/checkout/spec.md` — sello `3b49d58fb32f`

1. **§Dominio cerrado (freeze):** `orders.fx_rate_to_bob` NOT NULL **para BOB**; **nullable para
   USD**. Se congela si hay tasa; `NULL` si no.
2. **§Tipo de cambio ausente:** crear pedido **BOB** sin tasa → `FX_RATE_MISSING`, cero
   escrituras. Crear pedido **USD** sin tasa → **201** con `fx_rate_to_bob = NULL`; no hay
   `FX_RATE_MISSING` para USD.
3. **AC-MIG:** `fx_rate_to_bob` nullable + CHECK condicional por moneda (BOB exige, USD no);
   `> 0` cuando no es null; backfill de los pedidos existentes intacto.
4. **AC-FX:** se reescribe por moneda (arriba).
5. **AC-G:** `cost_fx_rate`/`cost_bob` `NULL` en pedidos USD sin tasa cuando la conversión no
   ocurrió; el resto del snapshot no cambia.
6. **Contrato:** `CreateOrderResult.fxRateToBob: string | null`.

#### `specs/pagos/spec.md` — sello `8e045702acf0`

1. **§Must moneda y métodos:** sin cambio de matriz.
2. **§Must migración:** `payments.amount_bob` **nullable** para pedidos USD sin tasa (y
   `rate_to_bob` ya nullable); `refunds.amount_bob` **nullable** para ese caso.
3. **§Must reembolsos (usuario):** pedido USD con `fx_rate_to_bob` **null** → **no** hay crédito
   automático a wallet BOB; `destination='original_method'` manual, admin lo cierra con
   `processed_by/processed_at/external_ref`. Con tasa, se mantiene la regla actual.
4. **AC-R-WALLET:** se agrega el caso “USD sin tasa ⇒ manual, sin `wallet_ledger`”; con tasa, el
   test actual sigue.
5. **Contrato:** `PaymentView.amountBob: string | null`.

#### `specs/antifraude/spec.md` — sello `d02851950a5e`

1. **§Must 2:** `orders.fx_rate_to_bob` pasa de “columna única NOT NULL” a “NOT NULL para BOB;
   nullable para USD”. Pedido USD sin tasa → **fail-closed** (`assessment_failed`/retención,
   sin `order.release`). No se lee la última `exchange_rates`.
2. **AC:** pedido USD sin tasa no se libera; approve admin sigue siendo la única salida. El
   `fraud_decisions.fx_rate_to_bob` ya es nullable con CHECK `> 0`.

#### Migración nueva (solo B)

- `db/migrations/00xx_moneda_region.sql` (número a asignar en apply sobre `main`):
  `orders.fx_rate_to_bob` nullable + CHECK condicional; `payments.amount_bob` y
  `refunds.amount_bob` nullable con CHECK `(amount_bob IS NULL OR amount_bob > 0)`;
  no toca datos existentes. **Dump previo** si la migración toca filas (no debería: solo
  relaja NOT NULL).

### C. Sin enmienda

- `specs/cuenta`, `specs/acceso`: la IP y el rol no cambian; el geo no toca login/registro.
- `specs/admin`: se **enmienda** `AC-CFG-1` para sumar `default_currency` a la tabla de
  propiedad (Admin CFG); el resto no cambia.
- `specs/entrega-chat`, `specs/vemper`: fuera.

## Criterios de aceptación (medibles)

### Precedencia y geolocalización

1. **AC-MR-01 (tabla de precedencia)** `resolveEffectiveCurrency({cookie, country, adminDefault,
   sellable})`: cookie **vendible** manda (aunque country=BO); cookie inválida o **no vendible**
   se ignora; sin cookie → `country` (v2) → **default efectivo**
   (`resolveEffectiveDefaultCurrency`: `adminDefault` si es vendible; si no, la otra vendible; si
   no, `null`). Casos: cookie `USD` vendible + country=BO → USD; cookie `BOB` no vendible →
   default efectivo; `adminDefault=USD` pero USD no vendible → BOB; ambas no vendibles → `null`.
   Test de tabla, puro, sin I/O. **En v1 el caller pasa `country: null` siempre**; el caso `BO`
   cubre el contrato que v2 va a usar.
2. **AC-MR-02 (v1: la IP no sugiere ni se persiste)** primera visita sin cookie: render del
   **default efectivo configurado** (BOB al lanzar) y **ninguna** `Set-Cookie` de moneda por parte
   del server; misma IP `BO` y no-BO → mismo render. Con cookie vendible `BOB`/`USD`, el render
   la respeta. Test HTTP con `X-Forwarded-For` distinto y cookie jar vacío.
3. **AC-MR-03 (el selector manda)** con cookie `USD` **vendible**, una IP `BO` renderiza USD; con
   cookie `BOB` **vendible**, una IP no-BO renderiza BOB. Test HTTP.
3b. **AC-MR-03b (selector solo vendibles)** el selector lista **solo** monedas vendibles (D5);
   una moneda sin riel habilitado o con bloqueo de release **no** se muestra, aunque sea el
   `default_currency` guardado. Test de render con rails habilitados/deshabilitados.
4. **AC-MR-04 (IP desconocida)** `resolveClientIp` → `null` (sin header, header no-IP,
   `TRUST_PROXY_HOPS` ausente/ inválida): no hay geo, render del **default efectivo**, **sin
   500**, sin excepción, sin `country` inventado. Test unitario + HTTP.
5. **AC-MR-05 (IP/VPN no influyen en v1)** en v1 la moneda **no** se deriva de la IP: una IP de
   VPN, de datacenter o de Bolivia da el mismo resultado (**default efectivo** + selector). No
   se bloquea, no se fuerza, no se persiste. Test HTTP con XFF variados → mismo render. *(La
   sugerencia por país es v2.)*
6. **AC-MR-06 (v1 sin egress)** el camino de moneda no hace `fetch` ni DNS a terceros ni lee
   headers de país; test con spy de red que falla si hay salida. *(El adaptador offline es v2.)*
7. **AC-MR-07 (v1 sin geo no expone nada)** no existe adaptador de país en esta release; ningún
   DTO/log/DB gana `country` ni IP. Static assert + grep. *(v2: el puerto devuelve solo
   `"BO" | null`.)*

### IP real / Traefik

8. **AC-MR-08 (hops)** con `TRUST_PROXY_HOPS=1` y `X-Forwarded-For: "1.2.3.4, 9.9.9.9"`, la IP
   resuelta es `9.9.9.9` (el extremo izquierdo spoofeado se ignora). Test existente extendido.
9. **AC-MR-09 (headers de país ignorados)** un `CF-IPCountry: BO` (o cualquier header de geo)
   enviado por el cliente **no** cambia la moneda: en v1 no se leen headers de país. Test HTTP.
   *(Si en v2 se adopta CDN, se re-evalúa con proxy verificado.)*
10. **AC-MR-10 (prod, sin bucket compartido)** `TRUST_PROXY_HOPS=1` cargado en el deploy; sin
    IP confiable el rate limit usa una clave de respaldo **no compartida** (o rechaza), nunca
    `"unknown"` global (AC-SF-28). Verificación de deploy + test del helper.

### FX / pedido (variante C)

11. **AC-MR-11 (BOB no vendible no se ofrece)** sin fila en `exchange_rates` o sin riel BOB
    habilitado (`qr_bob`/`wallet` en `false`): el selector no muestra BOB; `POST /api/orders/quote`
    con `currency=BOB` → 503 `FX_RATE_MISSING` (o el código de riel que corresponda si falta el
    método); `POST /api/orders` BOB → 503, **cero** filas `orders`/`order_items`/stock reservado.
    Test con `exchange_rates` vacío y con rails apagados.
12. **AC-MR-12 (quote USD no exige tasa si no convierte)** sin tasa y con líneas manual/USD-cost:
    `quote` USD → 200, totales USD, `fxRateToBob=null`, cero escrituras. Con una línea que
    requiere conversión y sin tasa → 503 `FX_RATE_MISSING` (no se inventa tasa). Test.
13. **AC-MR-13 (create USD sin tasa, C; cuando USD sea vendible)** sin tasa y con USD vendible:
    `createOrder` USD → 503 `FX_RATE_MISSING`, cero escrituras; la UI muestra el estado tipado y
    el aviso de admin; no hay pedido a medias. En el primer release USD no es vendible y el
    checkout ni siquiera ofrece USD (AC-MR-03b/43/46). Test nivel 3 + HTTP.
14. **AC-MR-14 (freeze exacto)** con tasa R1: el pedido congela `fx_rate_to_bob=R1`; insertar
    R2 después **no** muta `orders`/`order_items`; BOB y USD congelan el último rate al crear.
    Test de inmutabilidad.
15. **AC-MR-15 (el cliente no fija FX)** un body con `fxRate`/`currency` manipulados no cambia
    el rate ni el total; el servidor resuelve. Test de mass assignment.
16. **AC-MR-16 (idempotencia + moneda)** misma `Idempotency-Key` + moneda distinta → 409
    `IDEMPOTENCY_CONFLICT`; cambiar de moneda exige key nueva; mismo key+misma request → mismo
    `orderId` y una sola fila. Test de concurrencia sobre PG real.
17. **AC-MR-17 (tasa vencida/superada)** quote con R1, insertar R2 y crear: el pedido usa R2;
    la respuesta devuelve el total final; el UI debe re-mostrar el total antes de pagar; no hay
    500, no se usa `1`, no se usa la tasa del quote. Test con reloj/rate controlados.
18. **AC-MR-18 (quote viejo)** el UI deshabilita “Pagar” si el quote tiene más de 5 min y
    re-cotiza; el server siempre re-resuelve en create (no confía en el quote). Test del hook
    con reloj inyectado.
19. **AC-MR-19 (contrato)** `QuoteResult.fxRateToBob` es `string | null`; `tsc` sin `any`;
    consumidores actualizados; no hay campos eliminados sin expand-contract. Test de contrato.

### FX / pedido (variante B — **NO APLICA**, elegida C)

20. **AC-MR-B1** sin tasa, `createOrder` USD con líneas manual/USD-cost → 201;
    `orders.fx_rate_to_bob IS NULL`; `payments.amount_bob IS NULL` para `binance_pay`;
    `refunds.amount_bob IS NULL` si se reembolsa; antifraude lo deja en retención/`assessment_failed`
    y **no** encola `order.release`. Cero `FX_RATE_MISSING` para USD.
21. **AC-MR-B2** BOB sin tasa sigue 503; BOB nunca crea con `NULL`; el selector oculta BOB.
22. **AC-MR-B3** reembolso de usuario con pedido USD sin tasa → `destination='original_method'`,
    sin `wallet_ledger`, admin lo cierra con `processed_by/processed_at/external_ref`; con tasa
    recuperada, el flujo actual (wallet BOB con fx congelado) no cambia.
23. **AC-MR-B4** migración aditiva: las filas existentes conservan su tasa; el CHECK condicional
    rechaza BOB con `NULL` y acepta USD con `NULL`; dump/rollback documentados.

### Rieles

24. **AC-MR-20 (matriz)** BOB+`binance_pay` → `CURRENCY_METHOD_MISMATCH`; USD+`qr_bob`/
    `wallet` → `CURRENCY_METHOD_MISMATCH`; guest+`wallet` → `WALLET_NOT_FOR_GUEST`; BOB+`qr_bob`
    y usuario BOB+`wallet` OK. Test de matriz.
25. **AC-MR-21 (enabled)** `is_enabled=false` → `PAYMENT_METHOD_DISABLED` y el método no se
    muestra; `binance_pay` sin credenciales queda deshabilitado; `qr_bob`/`wallet` requieren
    habilitación admin (seed `false`). Test con env vacío y con credenciales fake.
26. **AC-MR-22 (USD sin riel)** si `binance_pay` está deshabilitado, USD **no es vendible**: no
    aparece en el selector y el default efectivo cae a BOB (AC-MR-43/44). Si el request llega
    con `currency=USD` (cookie vieja o body), el servidor re-resuelve a la moneda vendible y
    **no** crea pedido sin método pagable ni cae a `qr_bob` en silencio. Si ninguna moneda es
    vendible, muestra “sin método disponible”. Test UI + API.
27. **AC-MR-23 (QR admin)** `qr_bob` crea `payments` `pending` con `qr_payload`; solo el admin
    confirma (`paid` + `order.paid`), idempotente y con audit; no hay auto-confirmación. Test
    nivel 3.

### Caché

28. **AC-MR-24 (dos monedas)** misma URL (`/`, `/catalogo`, `/categoria/[slug]`,
    `/productos/[slug]`, `/carrito`) con **ambas monedas vendibles** y cookie USD vs BOB
    devuelve importes/label distintos;
    `?_rsc=` también; la respuesta con precios **no** es `public`/`s-maxage` y no se sirve desde
    un cache compartido. Test HTTP con cookies + RSC.
29. **AC-MR-25 (sin `use cache`)** ningún export que resuelva/devuelva importe lleva
    `'use cache'`; el shell cacheado no contiene importes ni label de moneda. Static assert +
    test de respuesta.
30. **AC-MR-26 (`Vary` no alcanza)** el mecanismo elegido es `no-store`/`private` o una clave
    de caché por moneda; un test documenta que `Vary: Cookie` solo **no** se acepta. Revisión
    de arquitectura + test.
31. **AC-MR-27 (label SSR)** el label de moneda del header se resuelve request-time (Suspense)
    y coincide con la moneda efectiva; no hay mismatch de hidratación ni label BOB en un shell
    cacheado para USD. Test de render + HTTP.

### Privacidad

32. **AC-MR-28 (cero persistencia por moneda)** el camino de moneda (v1: cookie + default) no
    escribe IP ni país en ninguna tabla; no se agrega columna `country`; no hay adaptador que
    escriba. Snapshot de DB antes/después + grep del schema.
33. **AC-MR-29 (logs mínimos)** ninguna línea de log del camino de moneda contiene IP, XFF ni
    país crudo. En v1 no hay log de geo; en v2 el único es el warning de dataset faltante (sin
    IP). Test que captura stdout con una IP fake.
34. **AC-MR-30 (sin terceros)** v1 no agrega llamada de red al camino de moneda; test con spy
    que falla si hay egress. La IP no sale del servidor. (v2: el adaptador offline tampoco hace
    red; CDN se re-evalúa.)
35. **AC-MR-31 (alcance documentado)** `orders.created_ip`, `registration_ip_observations`,
    `antifraud_blocked_ips` y logs de seguridad **no cambian** en esta feature; si el DEV pide
    eliminarlos, se abre otra spec (choca con logging de seguridad y bloqueo por IP).

### Redondeo

36. **AC-MR-32 (BOB con step)** step 0.50: derivado BOB de costo 47.38 y margen 0 → 47.50;
    step 5 → 50.00; step 10 → 50.00; borde exacto (47.50 con step 0.50 → 47.50). Nunca por
    debajo del costo/margen. Test de tabla.
37. **AC-MR-33 (USD al centavo, half-up)** el derivado USD se redondea **half-up a 2
    decimales** con el step 5/10 configurado: `47.385 → 47.39`, `47.389 → 47.39`, y con costo
    47.38 + margen 10% → `52.118 → 52.12`; cambiar el step **no** lo mueve (assert negativo). La
    guarda de piso evalúa el monto redondeado: costo 47.384 + margen 0 → half-up 47.38 < costo ⇒
    `PRICE_BELOW_COST` (fail-closed, caso declarado en D8). Test de tabla con entrada de ≥3
    decimales.
38. **AC-MR-34 (manual intacto)** un slot manual BOB/USD devuelve el monto almacenado sin
    re-redondeo; la guarda de margen/costo sí evalúa. Test.
39. **AC-MR-35 (total del pedido)** `line_total = unit_price × quantity`; el total = suma; el
    snapshot es el monto resuelto; no hay re-redondeo en checkout. Test de invariante.
40. **AC-MR-36 (step inválido)** step ≤ 0 o con más de 2 decimales → 422 `SETTINGS_INVALID` en
    admin; el resolver nunca recibe 0. Test de validación.
41. **AC-MR-37 (mutation)** Stryker sobre la condición de moneda del redondeo y la precedencia/
    geo: mutantes vivos = fail. Suite nivel 3 + segundo eje (concurrencia de idempotencia,
    contrato, tiempo del quote, invariante de redondeo).

### Revendedor

42. **AC-MR-38 (audiencia solo sesión)** guest/customer/admin-en-tienda → `client`; reseller
    vigente → `reseller`; body/query/header con `role=reseller` se ignora; un usuario degradado
    en DB pierde reseller en el siguiente request; logout → client. Test de tabla + DB.
43. **AC-MR-39 (precio por moneda)** reseller_BOB vs reseller_USD; guest con cookie/header
    “reseller” **no** recibe el monto reseller; el HTML/RSC guest no contiene el precio
    reseller (AC 14 Catálogo). Test de fuga.
44. **AC-MR-40 (snapshot)** `orders.price_audience` = reseller solo con sesión reseller; el
    total coincide con el slot resuelto; client/guest no ven ni pagan reseller. Test nivel 3.

### Contratos / calidad

45. **AC-MR-41 (error contract)** `FX_RATE_MISSING` es 503 RFC 9457 con `code` +
    `correlationId`; no se agregan códigos públicos nuevos; el copy en español distingue “no
    disponible por ahora” de “moneda inválida”. Test.
46. **AC-MR-42 (sin regresión)** suites existentes verdes; sin campos eliminados sin
    expand-contract; `tsc`/lint/arch limpios; ningún `any` para tapar el contrato. Gate.

### Default configurable por Admin

47. **AC-MR-43 (setting editable con auditoría y allowlist)** `/admin/configuracion` edita
    `store_settings.default_currency` (`BOB|USD`) en la tarjeta “Moneda de la tienda” (D10).
    Servidor valida `BOB|USD` (Zod + CHECK), escribe `updated_by`/`updated_at` y `audit_log
    settings.update` con `before/after` **allowlisted** a `{default_currency}`; rate limit y
    admin-only (sin sesión 401, no-admin 403). Valor inválido ⇒ `SETTINGS_INVALID` 422, **cero**
    escrituras. El cambio afecta quotes/pedidos nuevos, no los existentes. Test nivel 3.
48. **AC-MR-44 (default no vendible cae a la otra)** con `default_currency='USD'` y
    `binance_pay` deshabilitado, el default efectivo es **BOB** (si BOB es vendible);
    `resolveEffectiveDefaultCurrency` devuelve BOB, el selector oculta USD y un pedido nuevo
    no puede nacer USD. Con `default_currency='BOB'` y BOB no vendible (sin tasa/riel) y USD
    vendible, cae a USD. Si **ninguna** es vendible → `null` (checkout “sin método disponible”,
    sin pedido). Test de tabla + HTTP.
49. **AC-MR-45 (vendibilidad = riel habilitado)** una moneda se muestra/es default efectivo
    **solo** si tiene ≥1 riel `is_enabled` y no arrastra bloqueo de release (BOB: tasa; USD:
    `binance_pay` con credenciales). Se usa la misma función de vendibilidad para selector y
    default (una sola fuente). Test con las 4 combinaciones de rails.
50. **AC-MR-46 (secuencia de lanzamiento BOB → USD)** release 1: solo `qr_bob`+`wallet`
    habilitados y sin credenciales Binance ⇒ el selector muestra **solo BOB** y el default
    efectivo es BOB, aunque `default_currency` se guarde como USD. Al habilitar `binance_pay`
    con credenciales (y probado por el dev) y guardar `default_currency='USD'`, USD pasa a ser
    vendible y default efectivo. Test de secuencia + verificación de deploy.

## Casos de borde (obligatorios)

| Caso | Comportamiento esperado | AC |
|---|---|---|
| **VPN** (IP de otro país o datacenter) | **v1: irrelevante** — la moneda no se deriva de la IP; da el default efectivo + selector. **v2:** la sugerencia sigue al dataset (puede errar); no bloquea; el selector explícito manda; no se persiste IP | AC-MR-05 |
| **IP desconocida** (sin XFF, hops inválidos, header no-IP) | Sin geo; default efectivo; sin error; rate limit sin bucket compartido | AC-MR-04, AC-MR-10 |
| **Cambio de moneda con carrito lleno** | No se vacía; el display viejo se rotula “estimado”; re-quote; si la moneda elegida deja de ser vendible, se ofrece la otra vendible y no se envía quote de la no vendible | AC-MR-02, AC-MR-11, AC-MR-24, AC-SF-01 |
| **Tasa vencida/superada** | El quote usa R1; el create usa R2; el total final se re-muestra antes de pagar; no hay pedido con tasa vieja ni `1` | AC-MR-17 |
| **Sin tasa + USD** | C: quote 200, create 503 sin escrituras; B: create 201 con fx null y retención antifraude | AC-MR-12/13, AC-MR-B1 |
| **Sin tasa + BOB** | BOB no se ofrece; quote/create BOB 503 sin escrituras | AC-MR-11 |
| **Binance sin credenciales** | `binance_pay` deshabilitado ⇒ USD no vendible; default efectivo cae a BOB; el selector no muestra USD; no cae a QR | AC-MR-21/22/44 |
| **Default guardado no vendible** | El setting puede quedar en USD, pero el default efectivo cae a la otra vendible; la tarjeta avisa; no se bloquea el guardado | AC-MR-43/44/45 |
| **QR BOB** | Pago `pending`; solo admin confirma; idempotente | AC-MR-23 |
| **Revendedor degradado/logout** | Pierde reseller en el siguiente request; el pedido usa client | AC-MR-38 |
| **Guest con header/body “reseller”** | Client; sin fuga de precio | AC-MR-39 |
| **Step 5/10** | BOB redondea; USD no; manual no | AC-MR-32/33/34 |
| **CDN futuro** | No se confía en `CF-IPCountry` sin proxy verificado; hops se recalcula | AC-MR-09 |

## Fuera de alcance (Won't)

- Implementar la sugerencia por país / base offline de geo (**v2**), CDN/Cloudflare o cambiar la
  topología de red.
- Eliminar **toda** la persistencia de IP (Antifraude/Acceso/seguridad). Si se pide, otra spec.
- Convertir precios entre monedas para display (el resolver elige slot; no convierte).
- Agregar rieles nuevos (PayPal, tarjeta, QR automático) o cambiar la liquidación de Binance.
- Cambiar la propiedad de `price_rounding_step` (sigue en Admin-Proveedores).
- Reembolsos automáticos de pedidos USD sin tasa (variante B: manual).
- Cambiar la política de reembolso de invitado (sigue `original_method`).
- `src/**`, `db/**`, `tests/**` en **esta** sesión.

## Dependencias y prerrequisitos de go-live

1. **Tasa USD→BOB publicada** antes de abrir ventas en BOB (y, cuando USD sea vendible, también
   para USD en la variante C). El admin de FX mantiene el aviso.
2. **`TRUST_PROXY_HOPS=1`** en Dokploy/Traefik, verificado; sin él el rate limit por IP se
   degrada (el geo es v2).
3. **Rieles del primer release (BOB):** `qr_bob` habilitado por admin y `wallet` habilitado para
   autenticados. **USD/Binance no se activa** hasta que existan las 4 credenciales reales y el dev
   lo pruebe; mientras tanto USD no es vendible (D5).
4. **`store_settings.default_currency`** creado por migración aditiva y editable en
   `/admin/configuracion` (D10); al lanzar queda en `BOB`.
5. **Slots USD resolubles:** hoy el backfill de `0003` deja USD sin monto; antes de **habilitar
   USD**, cada variante vendible debe tener slot USD manual o derivado con costo. Si no, el
   default USD mostraría “precio no disponible” en todo el catálogo.
6. *(v2)* **Base offline de países**: dependencia + MMDB + licencia/atribución + actualización
   mensual + copia en imagen/volumen. **No está en esta release.**
7. *(solo variante B, no aplica)* Dump/backup antes de la migración.

## Deuda declarada

1. **Variante B** (no elegida): USD sin tasa queda como frente separado; no se mezcla.
2. **`orders.currency` default `'BOB'`** en la DB: coincide con el lanzamiento BOB. La app
   siempre envía la moneda explícita y el default efectivo sale del setting; alinear el default
   de la columna a `'USD'` no es necesario y queda para otra migración si alguna vez se quiere.
3. **IP global:** `orders.created_ip` y el almacenamiento de Antifraude/seguridad quedan; la
   remoción total es otra spec.
4. **Sugerencia por país (v2):** en v1 no hay geo; queda declarada como deuda y el contrato de
   precedencia ya acepta `country` para enchufarla sin reescribir.
5. **`binance_pay` settlement** sigue NO VERIFICADO (P5).
6. **`qr_bob`** sigue manual (sin proveedor automático).
7. **El label de moneda del shell** puede requerir mover el header a un borde dinámico; si PPR
   no lo permite sin perder el shell, se acepta `no-store` en las páginas de precio (costo de
   performance).
8. **Tarjeta “Moneda de la tienda”** vive en `specs/admin-core`; su apply depende de esa spec (o
   de una sesión autorizada sobre `/admin/configuracion`). `moneda-region` no duplica el editor.

## NO VERIFICADO (no se inventa)

- Config exacta de Traefik/Dokploy para `X-Forwarded-For` (append vs overwrite).
- Que el build de `main` mantenga el `s-maxage`/`HIT` medido en el deploy actual.
- *(v2)* Precisión real del dataset offline para IPs bolivianas y VPN.
- *(v2)* Licencia/cadencia del dataset elegido (GeoLite2 vs DB-IP Lite).
- Settlement de Binance Pay (P5).
- Volumen/tasa de IPs sin país (solo relevante en v2).

## Decisiones del DEV

### 2026-12-12

1. **D4 — FX: variante C.** La tasa es prerrequisito de go-live; el quote USD puede ir sin tasa
   si no convierte; create sin tasa falla para BOB y USD sin escrituras. Sin migración de schema
   ni enmiendas a Checkout/Pagos/Antifraude.
2. **D2 — Geo: v1 sin geo.** Default configurable por el Admin (BOB al lanzar) + selector manual
   (cookie). `resolveEffectiveCurrency` acepta `country` para v2, pero en v1 siempre es `null`.
   Base offline = deuda declarada.
3. **D7 — Privacidad: “geo sin IP”.** Esta feature no persiste ni loguea IP para moneda;
   `orders.created_ip`, Antifraude y seguridad **no se tocan**. “Cero IP” global queda como spec
   aparte si el DEV la pide.

### 2026-12-13 (ajuste de default y cierre de preguntas)

4. **Default = ajuste del Admin.** La moneda por defecto es `store_settings.default_currency`
   (D10), editable en `/admin/configuracion` con auditoría y allowlist. **BOB al lanzar**; USD
   recién cuando existan credenciales y el dev lo pruebe. Una moneda sin riel habilitado no se
   ofrece ni es default efectivo (cae a la otra).
5. **La cookie manda** sobre el default cuando la moneda elegida es vendible; la detección por
   país (v2) **no** escribe cookie ni pisa la elección. El default afecta solo quotes/pedidos
   nuevos.
6. **Redondeo:** `price_rounding_step` **solo BOB**; USD **al centavo** con el **half-up
   existente** de `src/features/payments/lib/money.ts`; los manuales no se re-redondean.
7. **Rieles y secuencia:** `qr_bob`/`wallet` se habilitan a mano en el admin; `binance_pay` se
   auto-habilita con credenciales. **El primer release se vende en BOB**; USD/Binance se activa
   solo con credenciales reales y prueba del dev.
8. **Sugerencia por país = deuda v2** (sin dependencia, sin dataset, sin red en esta release).

## Preguntas abiertas — CERRADAS (2026-12-13)

4. ~~Tasa vencida~~ **CERRADA:** alcanza con **última tasa al crear + re-cotizar a los 5 min +
   re-mostrar el total**; **no** se agrega TTL duro ni `FX_RATE_STALE` en v1.
5. ~~Default USD~~ **CERRADA:** la precedencia es **cookie vendible > default efectivo del
   Admin**; la detección no escribe cookie. El default de lanzamiento es **BOB** (no USD fijo).
6. ~~Redondeo~~ **CERRADA:** step **solo BOB**; USD al centavo con el **half-up existente** en
   `money.ts`; manuales intactos.
7. ~~Rieles~~ **CERRADA:** `qr_bob`/`wallet` manuales por admin; `binance_pay` auto con
   credenciales; **primer release solo BOB**; USD después de probar credenciales.

## Enmiendas post-apply (INTEGRACIÓN 6 — 2026-12-13)

> Precisión de lectura sobre la spec ya aplicada. **No** cambia el texto de ningún AC ni el
> alcance aprobado; fija cómo se leen D6, D9 y AC-MR-22 para el cierre de integración.
> **AC-MR-22 no se implementa en esta sesión.**

### D6 — Caché (lectura post-apply)

- Las páginas con precio (`/`, `/catalogo`, `/categoria/[slug]`, `/productos/[slug]`,
  `/carrito`) se sirven `no-store` (o con clave de caché por moneda), y el label de moneda y
  los importes se resuelven **request-time**; el shell cacheado por PPR no contiene importes ni
  label.
- Se mantiene la prohibición de `'use cache'` en exports de precio; `Vary: Cookie` no alcanza.
- Costo aceptado: esas páginas dejan de servirse desde caché compartida; se re-mide post-deploy.

### D9 — Revendedor (lectura post-apply)

- `price_audience` sale **solo** de la sesión (`getSession` → rol vigente y
  `reseller_authorized_*` en DB).
- Ningún body, query param ni header puede pedir `reseller`; la moneda no altera la audiencia.
- El apply no agrega superficie de “modo revendedor”; la fuga guest↔reseller sigue cubierta por
  la suite de catálogo.

### AC-MR-22 — Lectura fail-closed (no implementada en esta sesión)

AC-MR-22 se lee, para el cierre de integración, así:

- Si la moneda solicitada no tiene **ningún** riel habilitado (`payment_methods.is_enabled =
  true` para su matriz), `createOrder` **rechaza antes del `INSERT`** con
  `PAYMENT_METHOD_DISABLED` (HTTP 422).
- No se crea pedido, no se cae a `qr_bob` en silencio y no se simula un método pagable.
- No se agregan códigos de error nuevos: se reutiliza `PAYMENT_METHOD_DISABLED`.
- Esta lectura queda como criterio de aceptación para el apply pendiente; **no** se implementa
  en INTEGRACIÓN 6.

## Aprobación

- [x] El DEV elige **D4 = C** (2026-12-12).
- [x] El DEV elige **D2 = v1 sin geo** (2026-12-12).
- [x] El DEV confirma **D7** (geo sin IP; no se toca Antifraude/seguridad) (2026-12-12).
- [x] El DEV confirma **D1** (precedencia; cookie manda; no se persiste la sugerencia) y **D8**
      (step solo BOB; USD al centavo half-up) (2026-12-13).
- [x] El DEV confirma **D5** (rieles; BOB al lanzar; USD después de credenciales/prueba)
      (2026-12-13).
- [ ] El DEV confirma **D9** (reseller solo con sesión).
- [ ] El DEV confirma **D6** (no-store/caché por moneda) y el costo de performance.
- [x] El DEV confirma **D10** (`default_currency` como ajuste del Admin, BOB al lanzar) (2026-12-13).
- [ ] El DEV confirma las **enmiendas** (incluye `admin-core`/`admin`) y autoriza la sesión que
      las aplique (con re-sello).
- [ ] El sellado lo hace el DEV con `sdd-gate approve`; **esta sesión no sella**.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: `specs/moneda-region/explore.md`, `specs/catalogo/spec.md`,
`specs/checkout/spec.md`, `specs/pagos/spec.md`, `specs/storefront/spec.md`,
`specs/antifraude/spec.md`, `specs/admin-proveedores/spec.md`, `specs/ops/spec.md`,
`docs/auditoria/INFORME-2.md`, `docs/ops/env-produccion.md`, `src/lib/currency/**`,
`src/lib/net/client-ip.ts`, `src/features/product-detail/lib/**`,
`src/features/checkout/lib/**`, `src/features/payments/lib/**`, `src/proxy.ts`,
`db/migrations/0001,0004,0005`, `constitution-fases` (nivel 3 + segundo eje),
`error-contract` (códigos tipados), `database/schema` (orders/payments/refunds).

## Enmiendas (reconciliación 2026-12-14)

> Se registran las enmiendas ya descritas por `specs/paginas-html` y `specs/home-editable` (R8) y la información de AC-MR-22 indicada en el pedido de reconciliación. Re-sello autorizado por escrito por el dev.

| Origen | Sección / línea afectada | Enmienda |
|---|---|---|
| `specs/home-editable` | Paths / D6 / AC-MR-24..27 | Ceder `src/features/shop-home/**`/`data/shop-home*` a `home-editable`; **mantener** D6 y AC-MR-24..27 aplicados al home editable: el `content` no guarda precio/label; el shell no los cachea; `/` al no-store. |
| `specs/home-editable` + R8 (autorización escrita del dev) | AC-MR-22 | AC-MR-22 se implementó (rama `feat/moneda-ac-mr-22`, aún sin integrar) con `loadOrderCurrencyRail` en `src/features/checkout/lib/order-currency-rail.ts` y la guarda en `create-order.ts` tras la idempotencia y antes de `freezeFxRateToBob`, porque `sellable` de `loadStoreCurrencyConfig` mezcla riel y FX y convertiría "riel ON sin tasa" (503 `FX_RATE_MISSING`, AC-MR-11) en 422. |

> **Re-sello:** se respeta la nota histórica de la spec (el sellado lo hace el DEV con `sdd-gate approve`); la autorización escrita del dev para esta reconciliación 2026-12-14 habilita ejecutar `node .cursor/scripts/sdd/sdd-gate approve specs/moneda-region` sobre este cuerpo enmendado.

Aprobado por dev: 2026-12-14 sha256:cd794c518d1e
