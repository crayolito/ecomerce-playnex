# Explore — Moneda por región (USD por defecto · BOB por IP · selector explícito)

> Feature: `moneda-region` · Fecha: 2026-12-12 · Base: `origin/main` (`57e3abd`).
> Esta sesión escribe **solo** `specs/moneda-region/**`. No toca `src/**`, `db/**`, `tests/**`,
> `.env*`, `.cursor/**` ni el gate. La evidencia de abajo es de lectura de código/specs y de
> medición del deploy; lo no verificado se declara en §NO VERIFICADO.

## Memoria previa consultada

- `mem_search "moneda region BOB USD geolocalizacion IP FX"` → **sin memorias** (2026-12-12).
- No hay `specs/moneda-region` previa.

## Blast radius (codegraph)

| Área | Pieza real (verificada) | Qué toca el cambio |
|---|---|---|
| Moneda de display | `src/lib/currency/store-currency.ts`, `read-currency.ts`, `src/features/shop-home/lib/currency-preference.ts`, `store-header.tsx` | Default, cookie, precedencia, label SSR |
| Precio | `src/features/product-detail/lib/price-resolver.ts`, `price-fx.ts`, `request-price-context.ts`, `request-prices.ts` | Slot por moneda, redondeo, audiencia |
| Listados / PDP / carrito | `src/features/category-listing/**`, `product-detail/**`, `cart-view/**`, `src/app/(shop)/**` | Lectura request-time y caché |
| Checkout | `src/features/checkout/lib/quote-order.ts`, `create-order.ts`, `fx-freeze.ts`, `contract.ts`, `src/app/api/orders/**` | FX condicional, contrato, idempotencia |
| Pagos | `src/features/payments/lib/create-payment.ts`, `money.ts`, `start-payment.ts`, `src/features/checkout/lib/method-matrix.ts` | `amount_bob`, rieles, enabled |
| Antifraude | `src/features/antifraud/**` (`orders.created_ip`, `registration_ip_observations`, `blocked_ips`) | Umbral BOB y almacenamiento de IP |
| IP | `src/lib/net/client-ip.ts`, `src/proxy.ts`, `.env.example` | `TRUST_PROXY_HOPS`, fuente única |
| Schema | `db/migrations/0001_baseline.sql`, `0004_checkout.sql`, `0005_pagos.sql` | `orders.fx_rate_to_bob`, `payments.amount_bob`, `refunds.amount_bob` |
| Ops | `Dockerfile`, `docs/ops/env-produccion.md`, Dokploy/Traefik | Hops, DB offline, imagen |

## Propiedades del cambio

| Propiedad | Pregunta | Respuesta (evidencia de este explore) |
|---|---|---|
| **Reversible** | ¿Se vuelve atrás con un revert? | **Sí** para el default y la precedencia; los snapshots de FX ya congelados por pedido no se reinterpretan. |
| **Quién consume** | ¿Dependencia externa? | Storefront (PDP/listados/carrito), checkout, pagos, antifraude (IP) y ops (env). |
| **Cuándo corre** | ¿Sin humano? | Lectura por request; el default lo fija Admin (humano). |
| **Volumen** | Filas hoy / 12 meses | Declarado en `spec.md`; este explore no midió volumen nuevo. |
| **Dinero / auth / PII** | ¿Toca? | **Sí**: precios/FX, contrato de checkout e IP del comprador (geolocalización). |
| **Infra** | ¿Migración/deploy? | **Sí**: schema y variables de deploy listados en `## Blast radius`. |

**Nivel de riesgo: ALTO** (dinero, contrato y caché). Ver `## Riesgo`.

## Cómo funciona hoy (verificado)

### 1. Precedencia y default

- `DEFAULT_STORE_CURRENCY = "BOB"` y `parseStoreCurrency()` cae a BOB
  (`src/lib/currency/store-currency.ts:6,17`). **La tienda hoy es BOB por defecto**, no USD.
- Cookie `playnex_currency` (1 año, `SameSite=Lax`, escrita por JS) en
  `store-currency.ts` / `currency-preference.ts`. El servidor la revalida.
- `getRequestPriceContext()` = `getSession()` + `readCurrencyPreference()`; se usa en
  catálogo/PDP. El header recibe `currencyLabel` por props; hoy sale de
  `data/shop-home.ts` (`currencyLabel: "BOB"`) y el cliente lo sobreescribe si hay cookie
  (`store-header.tsx`: `storedCurrency ?? parseStoreCurrency(currencyLabel)`).
- `POST /api/orders/quote` y `POST /api/orders` reciben `currency` en el body
  (`contract.ts:61`), validada BOB|USD. No hay default server-side: el cliente la envía.
- El resolver **no** convierte para display: elige el slot `client|reseller × BOB|USD`
  (`price-resolver.ts:47-51`). Audiencia: `session?.role === "reseller"` → reseller; el resto → client.

### 2. FX y congelamiento (el punto más sensible)

- `quoteOrder` carga la tasa **antes** de resolver líneas y, si es `null`, lanza
  `FX_RATE_MISSING` **para cualquier moneda** (`quote-order.ts:67-68`).
- `createOrder` llama `freezeFxRateToBob(await loadLatestUsdToBobRate(...))` **pre-TX**, sin
  mirar la moneda (`create-order.ts:222`; `fx-freeze.ts`). Sin tasa, USD y BOB fallan igual.
- Invariantes selladas que sostienen el freeze:
  - `orders.fx_rate_to_bob numeric(14,6) NOT NULL` + `ck_orders_fx_rate_to_bob CHECK (> 0)`
    (`db/migrations/0004_checkout.sql:46-49`).
  - `payments.amount_bob numeric(14,2) NOT NULL` (`0001_baseline.sql`), calculado con
    `amountBobFromOrder` (`money.ts`): BOB = total; USD = half-up(total × fx).
  - `refunds.amount_bob numeric(14,2) NOT NULL CHECK (> 0)`.
  - Contratos: `QuoteResult.fxRateToBob: string` (`contract.ts:109`),
    `CreateOrderResult.fxRateToBob: string`, `PaymentView.amountBob: string`.
  - Antifraude: umbrales en BOB con `orders.fx_rate_to_bob`; sin tasa → fail-closed
    (`specs/antifraude/spec.md` §Must 2).
- **Conclusión medida:** “que falle solo en BOB” en **create** no es un cambio de `if`:
  choca con `NOT NULL` en `orders`, `payments` y `refunds`, con el contrato y con antifraude.
  En **quote** sí es un cambio local (no escribir nada): solo cargar la tasa si alguna línea
  la necesita (costo en moneda distinta del slot) o si la moneda es BOB.

### 3. IP real y geolocalización

- Fuente única: `resolveClientIp({ headers }, TRUST_PROXY_HOPS)` cuenta hops **desde la
  derecha** y devuelve `null` si falta/ es inválido (`src/lib/net/client-ip.ts:40-56`).
  Fail-closed: sin hops no hay IP (ni geo, ni rate limit por IP confiable).
- `TRUST_PROXY_HOPS` está **comentada** en `.env.example:29` y **ausente en todos los archivos
  de valores** (`docs/ops/env-produccion.md:43`). Hoy `resolveClientIp` devuelve `null` en prod.
- Los consumidores usan `resolveClientIp(request) ?? "unknown"` (`src/app/api/orders/route.ts:92`,
  `quote/route.ts:80`). Eso **contradice** AC-SF-28 de `specs/storefront` (“nunca `"unknown"`
  compartido”): con la variable ausente, todos comparten el mismo bucket de rate limit.
- Deploy real (Dokploy): app `web` (`playnexstore-web-jomfk5`), dominios `playnexstore.com` y
  `www.playnexstore.com`, Traefik + Let's Encrypt. DNS A → `187.127.17.128`; la respuesta HTTP
  del deploy actual **no** trae `cf-ray`/`server: cloudflare`. **No hay CDN delante.**
- No hay paquete de geo en `package.json` ni en `node_modules` (`maxmind`, `geoip-lite`, etc.:
  cero). Agregar dependencia requiere OK del dev (constitución → anti-invención).

### 4. Caché

- `src/proxy.ts` aplica `Cache-Control: no-store` + `Referrer-Policy: no-referrer` solo a
  `/pedido`, `/checkout/pago`, `/api/orders`, `/verificar-correo`, `/recuperar-contrasena`.
  **`/carrito`, `/`, `/catalogo`, `/categoria/*`, `/productos/*` quedan fuera del matcher.**
- Ningún camino de precio lleva `'use cache'` (grep vacío en `src/features/product-detail`,
  `category-listing`, `shop-home`); `category-listing/data.ts` usa `connection()` para sacar
  la lectura del prerender.
- Medición del deploy actual (`curl -I https://playnexstore.com`): `cache-control:
  s-maxage=31536000`, `x-nextjs-cache: HIT`, `x-nextjs-prerender: 1`; `vary` **no** incluye
  `Cookie`. Es un build del 2026-12-02, no necesariamente `main`; igual demuestra el riesgo de
  servir HTML cacheado con moneda/importes.
- PPR/cacheComponents (`next.config.ts:6`) permite shell estático + hueco dinámico; el label de
  moneda del header hoy sale de mocks, no del request.

### 5. Rieles de pago

- Matriz real (`method-matrix.ts`): `BOB → {qr_bob, wallet}`; `USD → {binance_pay}`.
  `wallet` no-guest; mismatch `CURRENCY_METHOD_MISMATCH`; guest+wallet `WALLET_NOT_FOR_GUEST`.
- `payment_methods.is_enabled` nace `false` en el seed (`0001_baseline.sql:396-399`).
  `create-payment.ts` rechaza `is_enabled=false` con `PAYMENT_METHOD_DISABLED`.
- `startPaymentInTx` **auto-habilita** `binance_pay` si hay credenciales y la **deshabilita** si
  faltan (`start-payment.ts:54-66`). `qr_bob`/`wallet` **no** se auto-habilitan: dependen del
  admin. `qr_bob` es manual (`ManualQrBobAdapter`), confirmación admin; Binance crea orden
  `fiatAmount` + `fiatCurrency=USD`; settlement **NO VERIFICADO** (P5).

### 6. Privacidad (IP)

- Se persiste IP en: `orders.created_ip` (Checkout `create-order.ts:317,336`),
  `registration_ip_observations` (Antifraude), `antifraud_blocked_ips` (lista admin) y logs de
  seguridad (`auth_events`/`security-log`). La constitución exige IP en eventos de seguridad
  (“login fallido, authz denegada, cambio de rol, admin — IP, timestamp, userId”).
- **“No guardar la IP” global choca** con la constitución y con specs selladas (Antifraude,
  Acceso). El alcance viable es: **cero persistencia en el camino de geolocalización** (la IP
  se usa en memoria y se descarta); el almacenamiento existente de Antifraude/Seguridad no se
  toca en esta feature.

### 7. Redondeo

- `store_settings.price_rounding_step numeric(6,2) DEFAULT 0.50` (`0001:114`).
- `deriveAmount` aplica `round_up_to_step(x, step)` **a cualquier moneda**
  (`price-resolver.ts:95-104`). Si el step es 0.50 Bs, un derivado USD se redondea a múltiplos
  de 0.50 USD: no es lo que el negocio pide.
- Los slots `manual` devuelven el monto almacenado sin re-redondear.

### 8. Revendedor

- `getSession` lee `users.role` de la DB en cada request (`get-session.ts:21-28`), así que un
  cambio de rol aplica en el siguiente request. `users.role` incluye `reseller` y
  `ck_reseller_authorized` exige `reseller_authorized_by/at`.
- `resolveUnitPrice` decide audiencia solo por `session?.role`; no lee rol de body/query/header.
  El snapshot `orders.price_audience` se congela en create.
- “Sin sesión se ve como cliente normal” ya es el comportamiento del resolver; el riesgo es de
  **fuga por caché** (AC 14 de Catálogo) y de una UI que insinúe un “modo revendedor”.

## Riesgo

- **ALTO**: dinero (precio/FX), contrato de API, schema, caché y datos personales. Aplica el
  segundo eje (concurrencia de idempotencia, contrato, tiempo/TTL de quote, invariante de
  redondeo) y mutation en el resolver/precedencia.

## NO VERIFICADO (no se inventa)

- Config exacta de Traefik/Dokploy que agrega `X-Forwarded-For` (append vs overwrite). Se
  verifica en deploy antes de confiar en `TRUST_PROXY_HOPS=1`.
- Que el build de `main` conserve el `s-maxage=31536000` medido en el deploy actual; se
  re-mide post-apply.
- Cobertura/calidad real del dataset offline de países para IPs bolivianas (VPN, CGNAT,
  datacenter). Se mide con una muestra antes de prometer precisión.
- Licencia y cadencia de actualización del dataset elegido (GeoLite2 vs DB-IP Lite): se
  confirma al instalar.
- Settlement de Binance Pay (P5, sigue NO VERIFICADO).
- Volumen de tráfico y tasa de IPs sin geo (para dimensionar el fail-open a USD).

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias: `specs/catalogo/spec.md`, `specs/checkout/spec.md`, `specs/pagos/spec.md`,
`specs/storefront/spec.md`, `specs/antifraude/spec.md`, `specs/admin-proveedores/spec.md`,
`src/lib/currency/**`, `src/lib/net/client-ip.ts`, `src/features/product-detail/lib/**`,
`src/features/checkout/lib/**`, `src/features/payments/lib/**`, `src/features/antifraud/**`,
`src/app/api/orders/**`, `src/proxy.ts`, `db/migrations/0001,0004,0005`, `docs/auditoria/INFORME-2.md`,
`docs/ops/env-produccion.md`.

Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
