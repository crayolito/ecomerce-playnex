# Spec — Antifraude (nivel A + nivel B)

> Feature: `antifraude` · Fecha: 2026-12-03 (enmienda nivel B)  
> Blast: `specs/antifraude/explore.md`.  
> Camino crítico nivel 3. Opt-out prototipo **prohibido**.  
> Nivel B: **Must** de esta fase — ver también `nivel-b.md` (ACTIVO).
>
> **Enmienda «reembolso por ítem» (2026-12-09, decisión DEV — vinculante).** (1) **Rechazo de hold (§7 / AC-A3):** `createRefund` reembolsa **todos los ítems no reembolsados** del pedido (una fila `done` por `order_item_id`, monto prorrateado de la línea — AC-R-21/22 de `specs/pagos-reembolsos`), **exento** del tope por solicitud (excepción declarada). La firma de `createRefund(db, {orderId, paymentId, requestedBy})` **no cambia**. (2) **Configuración por Admin, nunca por env (contradicción de código corregida):** los umbrales **y las reglas** del antifraude viven en **`fraud_settings`** (singleton DB) y se editan desde el **Admin** (AC-A5 + AC-CFG-7 de `specs/admin`). **La ventana de retención de la purga NO es excepción**: hoy el código la lee del env (`process.env.ANTIFRAUD_PURGE_DAYS` en `src/app/api/internal/jobs/fraud-tick/route.ts:19-23` y placeholder `ANTIFRAUD_PURGE_DAYS` en `.env.example:34` — contradicción REAL con la decisión DEV, corregida aquí) ⇒ la enmienda **ordena**: (a) migración **`0012_fraud_settings_purge_window.sql`** (dueño antifraude, aditiva) que agrega `purge_window_days integer NULL CHECK (purge_window_days IS NULL OR purge_window_days > 0)` a `fraud_settings`, seed `NULL` (la purga **no corre** hasta que el admin la configure — fail-closed, mismo patrón que los montos seed `NULL`); (b) **eliminar** `purgeDaysFromEnv()` y el placeholder de `.env.example`; `runFraudTick` toma `purgeDays` de `fraud_settings.purge_window_days` (NULL ⇒ purga saltada con log, sin error); (c) knob editable en la pantalla de settings de Antifraude (AC-A5) y expuesto en CFG (AC-CFG-7 admin, solo lectura). Ninguna variable de entorno de antifraude queda en uso. Unidad nueva **APPLY-A2** en `tasks.md` (código post-cierre, requiere re-sello DEV primero). Sello previo `sha256:5ef46ef42cb4` quedó invalidado; re-sellado 2026-12-09 (autorización explícita del DEV a este agente). **Cierre de huecos 2026-12-10:** decisiones DP-1 y DP-4 **cerradas**; spec **sellada 2026-12-10** (`sha256:af66ff99eab4`).
>
> **Enmienda «cierre de huecos» (2026-12-10, SOLO SPECS):** Antifraude implementa el adapter del puerto **`OrderReleasePort`** de Pagos (`isReleasedForRefund`), que `requestRefund` usa como compuerta (AC-A9). **`rejectHold` con un ítem que ya tiene solicitud activa queda CERRADO (DP-1, decisión DEV 2026-12-10):** reutiliza la fila activa en la misma TX con lock `orders → refunds` (`requested`⇒`done` + ledger del usuario; `approved`⇒`done` sin ledger; `done`⇒no-op), exenta del tope (AC-A3). El orden de locks `orders → refunds` es único y obligatorio en todos los paths (DP-4 cerrada). La configuración por Admin cubre **cada columna editable** de `fraud_settings` (AC-A5, AC-CFG-7 de `specs/admin`).

## Paths en scope

- `db/migrations/0006*`
- `.cursor/skills/database/schema/schema.sql`
- `.cursor/skills/database/schema/notes.md`
- `src/features/antifraud/**`
- `src/features/checkout/lib/stock.ts`
- `src/features/checkout/lib/expire-order.ts`
- `src/features/payments/lib/confirm-payment.ts`
- `src/app/api/internal/jobs/fraud-tick/**`
- `src/app/admin/**/fraud*/**`
- `src/lib/errors/**`
- `src/lib/db/**`
- `src/lib/jobs/**`
- `src/lib/rate-limit/**`
- `tests/antifraud/**`
- `tests/checkout/release-stock-paid.test.ts`
- `tests/checkout/expire-paid-sweep.test.ts`
- `scripts/run-antifraud-tests.mjs`
- `scripts/run-antifraud-mutation-tests.mjs`
- `scripts/pg-test-harness.mjs`
- `docs/mutation-antifraud.md`
- `docs/pg-test-local.md`
- `./.env.example`
- `specs/antifraude/**`

## ⚠️ FLUJOS SIN COBERTURA

- Gate post-pago, puntaje, demora, retención, approve/reject→refund, controles B: **sin código hoy** → suite nivel 3 nueva.  
- Consumir `order.release` / entrega / Vemper: **fuera** (Entrega).  
- Crear pedido / cobro / webhooks: **fuera** (Checkout / Pagos) salvo puertos que esas fases deben llamar.  
- Cron Dokploy que dispara `fraud-tick`: **fuera** (ops); la ruta HTTP sí es Must.

---

## Problema

PlayNex captura el pago y encola `order.paid`, pero no hay gate de riesgo antes de la entrega ni controles tempranos de abuso (IP, dominios desechables, multi-cuenta, fingerprint). Sin esto se entrega a ciegas o se copia el gap Virtumall. Hace falta antifraude unificado: puntaje testeable, demora/retención **antes** de entrega, capas B en registro/login/checkout, fail-closed, umbrales editables, privacidad y cero exposición de score al cliente.

---

## Scope (MoSCoW)

### Must

1. **Puntaje puro (sin I/O)**  
   Función pura con señales: alto valor, monto revisión manual, cuenta/correo nuevo, primera compra, ráfaga, pago cripto (`binance_pay`).  
   Defaults de puntos: 30 / 20 / 20 / 10 / 15 / 5 (todos editables).  
   Bandas editables: demora default ≥ 31; retención default ≥ 51.  
   Retención también si monto (en BOB ref) ≥ umbral revisión manual.  
   Demora solo si **no** hay retención, score ≥ banda media **y** `delay_minutes > 0`. Si minutos = 0 → outcome `normal`.  
   «Solo alto valor» con defaults (30 pts) **no** demora sola.  
   Controles B **no** suman puntos inventados (knobs de puntos B nacen en 0; admin puede subirlos). Hit duro B en gate **fuerza** `retencion` (override), igual que monto revisión manual.

2. **Moneda de referencia + tasa congelada**  
   Umbrales en **BOB**. Monto del pedido (`orders.total`) → BOB con la tasa **congelada en el pedido** al comprar: **`orders.fx_rate_to_bob`** (columna única, NOT NULL, creada por Checkout `0004`; se congela también en pedidos BOB).  
   Pedido BOB → el monto ya está en BOB (no se multiplica); pedido USD → `orders.total × orders.fx_rate_to_bob`; la tasa se persiste en la decisión.  
   **No** leer último `exchange_rates` al evaluar. **No** usar `payments.rate_to_bob` para umbrales.  
   Sin `orders.fx_rate_to_bob` en el pedido → fail-closed (retención / `ASSESSMENT_FAILED` o `CURRENCY_RATE_MISSING`).

3. **Señales por tipo de comprador**  
   - **Guest:** antigüedad / primera compra / ráfaga por `guest_email` (citext).  
   - **Customer / reseller:** por `user_id` + `users.created_at`; historial **incluye** pedidos guest previos con el mismo email.  
   - Reseller: sin exención.  
   - Ráfaga: ventana default 60 min, count default 3; status ≠ `expired`; incluye pedido actual.  
   - Primera compra previa: status ∈ `paid|fulfilling|completed` excluyendo actual.  
   - Cuenta/correo nuevo: edad &lt; umbral horas (default 24).

4. **Gate al pasar a `paid`**  
   Consumir job Pagos: `queue=post_payment`, `type=order.paid`, `dedup_key=order.paid:<orderId>`, payload `{ orderId, paymentId, paidAt, currency, amount }` (**interfaz estable — no cambiarla**).  
   Resultado: `normal` | `demora` | `retención`.  
   **Antes** de iniciar entrega: no `fulfilling`, no proveedor, no liquidar.  
   - `normal` → `order.release` (`dedup_key=order.release:<orderId>`).  
   - `demora` → job `fraud.delay` con `run_at`; al vencer, si sigue demora y no rechazado → `order.release`.  
   - `retención` → sin job de entrega; espera admin.  
   Pedido permanece `paid` en demora/retención. Stock `reserved` **no** se libera. **Apply bloqueado** hasta que Checkout/Pagos dejen el stock de `paid` no-liberable por TTL (ver AC-G5).

5. **FAIL-CLOSED del puntaje**  
   - `enabled=false` explícito → outcome `normal` + decisión `SKIPPED` + `order.release` (apagar ≠ fallo).  
   - Error, timeout, config inválida/ausente, tasa USD ausente → **no** encolar `order.release`. Reintentar job solo si aún no hay decisión terminal.  
   - Al timeout / max attempts → fila `assessment_failed`, outcome `retencion`, entra cola admin; log de seguridad + `audit_log` (sin email/IP comprador).  
   - Tras `assessment_failed`, reintentos **no** liberan. Solo approve admin → `order.release`.  
   - Alerta = cola + audit + log (sin inventar mailer).  
   - Job demora **no** corre sobre hold por fallo.

6. **Config en BD + admin**  
   Singleton `fraud_settings`. **Todos** los umbrales/puntos/bandas/`enabled`/`delay_minutes` **y** toggles/caps nivel B editables desde admin.  
   Seed: `enabled=false`; umbrales de monto **NULL** (no inventar 100/500); no `enabled=true` sin ambos montos y `manual_review >= high_value`.  
   Toggles B default **apagados**; caps defaults documentados Vemper: `max_accounts_per_ip_24h=3`, `max_accounts_per_fingerprint=1`.  
   Validación en frontera; `audit_log` en cada cambio.  
   **Ventana de retención de la purga (enmienda 2026-12-09):** `fraud_settings.purge_window_days` (knob editable por Admin; seed `NULL` ⇒ purga no corre — fail-closed). **Nunca** por env (`ANTIFRAUD_PURGE_DAYS` eliminado — AC-P3/AC-TCK1/AC-A6/AC-A7).  
   **Requisito salida a producción:** antifraude `enabled=true` **con** umbrales de monto cargados (ambos NOT NULL y `manual_review >= high_value`). Mientras `enabled=false`, aviso visible en admin (mismo patrón que `FX_RATE_MISSING` / aviso admin Checkout-Catálogo): no silencioso.

7. **Cola admin separada**  
   Lista demoras y retenciones antifraude (incl. `assessment_failed` y holds por hit B).  
   **No** mezclar con `fulfillment_status=failed` ni `needs_attention` Pagos.  
   - **Aprobar** (retención): `order.release` + audit + evento.  
   - **Rechazar** (motivo obligatorio): misma TX del llamador (`FOR UPDATE` + `createRefund(PoolClient,…)` de Pagos) — `paid→cancelled`, liberar stock (puerto Checkout), ítems `cancelled`, refund:
     - **Usuario con `user_id`:** refund wallet BOB (pedido USD convertido con `orders.fx_rate_to_bob`; pedido BOB `orders.total`). Una entrada ledger por refund.
     - **Invitado sin `user_id`:** refund `destination='original_method'` (devolución manual por el método original) + alerta/registro al admin; **sin** ledger de billetera; el admin lo cierra con `processed_by`/`processed_at`/`external_ref`.
   Idempotencia: segundo approve/reject no duplica job ni crédito/refund.
   Rate limit + `role===admin`. Allowlist de campos.

8. **Eventos append-only + audit**  
   Assessment / skip / approve / reject / delay-release / assessment_failed / bloqueos B escriben filas append-only (`forbid_mutation`).  
   Contenido: códigos, score, montos BOB, foto umbrales, tasa, actor, `order_id`. **Sin** email, IP ni fingerprint del comprador.

9. **Cliente**  
   DTO pedido sin score, señales, `release_at`, motivos, hash.  
   Gate no liberó → label **«Procesando»**.  
   Cancelado/reembolsado: sin copy de “fraude”.

10. **Nivel B — listas IP**  
    Tabla `antifraud_blocked_ips`. Check en **registro, login, checkout guest y checkout cuenta**.  
    Gate: si `orders.created_ip` ∈ lista → fuerza `retencion`.  
    Admin CRUD + audit + rate limit. Evento de bloqueo sin password body.

11. **Nivel B — dominios desechables**  
    Tabla `antifraud_blocked_domains` (citext). Toggle en settings.  
    Check en **registro y checkout guest**. Login **no** revalida dominio ya aceptado.  
    Gate: dominio del correo del pedido listado → fuerza `retencion`.  
    Rechazo borde: error genérico `ACCESS_NOT_ALLOWED` (sin enumerar “está en blacklist”).

12. **Nivel B — multi-cuenta**  
    Caps editables: max cuentas por IP / ventana (default 24 h, default max 3); max cuentas por fingerprint (default 1).  
    Evaluación multi-IP **solo en registro**.  
    Fingerprint tope: registro, login, checkout guest (invitado: rechazar si hash ya en tope de cuentas).  
    Señales admin: grupos IP → cuentas (solo admin).

13. **Nivel B — fingerprint**  
    Header `X-Device-Fingerprint`; servidor hashea SHA-256; allowlist charset/longitud.  
    Persistencia cuenta: hash + `user_id` + first/last seen (**sin** UA/país).  
    Toggle off → ausencia de header no bloquea. Toggle on → header ausente **rechaza** (fail-closed del control).  
    Nunca única frontera de confianza.  
    Dependencia cliente: `@fingerprintjs/fingerprintjs` — **verificado 2026-12-07** en fuente oficial: licencia **MIT** desde v5.0.0 ([licensing.md](https://github.com/fingerprintjs/fingerprintjs/blob/master/docs/licensing.md), [LICENSE](https://github.com/fingerprintjs/fingerprintjs/blob/master/LICENSE)); API actual `FingerprintJS.load({ monitoring?: boolean })` → `agent.get()` → `visitorId` ([api.md](https://github.com/fingerprintjs/fingerprintjs/blob/master/docs/api.md)). Preferir `monitoring: false` en prod. Specs **no** fijan versión ni tocan `package.json` (install = APPLY-B).

14. **Nivel B — fail-closed en borde**  
    Si lectura de lista/settings falla o timeout en registro/login/checkout → **rechazar** la acción + alerta admin. Distinto de toggle apagado (skip).

15. **Privacidad / retención / purga**  
    Ver tabla explore + design. Correo solo en tablas de negocio.  
    Purga vía `fraud-tick`: observaciones IP fuera de ventana; fingerprints de users soft-deleted; contexto checkout tras decisión terminal o expire/cancel sin decisión.  
    Hard-delete solo tablas operativas B (grant DELETE explícito). `fraud_decisions`/eventos: nunca DELETE.  
    `orders.created_ip` no se anonimiza en esta fase.  
    Go-live dump diario 7–14 d no se relaja.

16. **Tick dedicado**  
    `POST /api/internal/jobs/fraud-tick` + `CRON_SECRET` timingSafeEqual + advisory lock propio.  
    Consume `post_payment` (`order.paid`) y `fraud` (`fraud.delay`) + purga operativa.  
    **No** consume `fulfillment`. **No** modifica el tick de Pagos.  
    Presupuesto ≤20 queries, ≤30 s; lote acotado; autenticado, idempotente, sin solapamiento, observable + heartbeat.  
    Motivo: contrato Pagos (`tick` no consume `post_payment`); evita mezclar expire/poll con señales.

17. **Migración aditiva**  
    `db/migrations/0006_antifraude.sql` (A+B) después de Pagos `0005`.  
    Orden fijo: Acceso `0002` → Catálogo `0003` → Checkout `0004` → Pagos `0005` → Antifraude `0006`.  
    Sin editar `0001`/`0002`/`schema.sql` a mano (regenerar vía dbmate en apply). Sin CASCADE de historial. Sin nuevos valores en CHECK `orders.status`.

18. **Seguridad**  
    Rate limit mutaciones admin y bordes auth/checkout; authz admin; allowlist; montos/umbrales solo servidor; logs sin PII comprador ni secretos; errores RFC 9457 / Actions con `code` + `correlationId`; UTC.

19. **Testing nivel 3**  
    Mutation (Stryker) acotada a: puntaje puro, `decide` (bandas, monto, enabled, fail-closed, timeout, override B), controles puros B (IP, dominio, tope). **«Mutante vivo = ❌» aplica solo a sobrevivientes REALES**; mutantes **equivalentes** se documentan con justificación por mutante (mismo criterio que Pagos U8 / `specs/pagos/STATUS.md`).  
    Plus: guest vs account, tasa congelada, race approve vs delay, reject sin doble crédito, DTO sin score, rate limit, retención/purga, append-only, tick lock, bordes B.  
    Sin TODO, stubs ni mocks de producción que fingen `paid` o refund.

### Should

- Codes `FRAUD_*` / `ACCESS_NOT_ALLOWED` en catálogo.  
- Admin UI cola + settings + CRUD listas B (tokens existentes).  
- Heartbeat / métricas mínimas (count delay / hold / bloqueos).

### Won't

- DevTools detection.  
- PayPal / mismatch.  
- KYC con documentos.  
- Antifraude de referidos.  
- Recargas wallet / score en login (más allá de checks B).  
- Consumir `order.release` / Vemper / chat.  
- Editar `specs/pagos`, `specs/catalogo`, `specs/acceso` o inventar `specs/checkout` en esta sesión.  
- Extender tick Pagos.  
- Cron Dokploy desde el agente.  
- Inventar montos seed de umbral.  
- Mailer de alerta.

---

## Criterios de aceptación (verificables)

### Puntaje / moneda

1. **AC-S1** Inputs dados → score = suma exacta; codes estables.  
2. **AC-S2** Monto ≥ high_value → +pts; ≥ manual_review → +pts + retención aunque score &lt; banda alta.  
3. **AC-S3** Score ∈ [banda_media, banda_alta) y delay_minutes&gt;0 → `demora`; delay=0 → `normal`.  
4. **AC-S4** Score ≥ banda_alta → `retención`.  
5. **AC-S5** Solo high_value (30) defaults → `normal`.  
6. **AC-S6** `binance_pay` → +crypto; `qr_bob`/`wallet` → 0 crypto.  
7. **AC-S7** Monto USD + `orders.fx_rate_to_bob` **congelada** inyectada → comparación BOB; tasa persistida; **no** lee `exchange_rates` vigente ni `payments.rate_to_bob`.  
8. **AC-S8** Guest usa email; customer/reseller usan cuenta + guest histórico.  
9. **AC-S9** Hit duro B (IP/dominio/tope fingerprint) en gate → `retencion` aunque score bajo.

### Gate / fail-closed

10. **AC-G1** Tras `order.paid`, sin `order.release` hasta normal / delay vencido / approve.  
11. **AC-G2** `enabled=false` → `order.release` + SKIPPED.  
12. **AC-G3** Error/timeout/tasa ausente → no release; tras max attempts → `assessment_failed` retención; reintento posterior no libera.  
13. **AC-G4** Idempotencia **en base** (no solo jobs): índice único parcial `fraud_decisions(order_id)` donde `kind` ∈ decisiones terminales (`assessment` con outcome terminal, `skipped`, `approved`, `rejected`, `assessment_failed`, `delay_released` — una fila terminal viva por pedido según design). Más `SELECT … FOR UPDATE` del pedido en **approve**, **reject** y **delay-release**. Reprocess no duplica `order.release` ni decisiones contradictorias. **Prohibido** depender de `uq_jobs_dedup` (solo cubre `pending`/`processing`).  
14. **AC-G5** Pedido `paid` en demora/retención; stock `reserved` intacto. **Dependencia BLOQUEANTE de apply:** hoy `releaseStockForOrder` no filtra `orders.status` y `paid` no limpia/`null` `reserved_until` ni pasa unidades a estado no-liberable (`stock.ts` / `confirm-payment.ts`). Arreglo esperado **en Checkout/Pagos** (sesión dueña; no editar esas specs aquí): en transición a `paid`, fijar stock no-liberable por TTL (`reserved_until=NULL` o status `allocated`/`sold`) y exigir que cualquier release una `orders.status ∈ ('expired','cancelled')` o solo se invoque desde expire/reject. Sin ese arreglo, demora/retención > TTL default (15 min) deja reserved vencido vulnerable.  
15. **AC-G6** Delay job no-op si hold por `assessment_failed` o rejected/approved.

### Admin / refund

16. **AC-A1** Cola solo fraud delay/hold; 0 filas fulfillment failed / needs_attention.  
17. **AC-A2** Approve → un `order.release`; audit + event.  
18. **AC-A3** Reject atómico en **la misma TX del llamador**: `createRefund(db: PoolClient, …)` de Pagos **acepta** la transacción abierta (no abre pool propio) → cancel `paid→cancelled` + liberar stock (puerto Checkout) + `createRefund` + cancel delay + audit/evento en **una** TX; motivo required; idempotente vía AC-G4 (FOR UPDATE + índice terminal). Guest → refund `original_method` manual (sin ledger) + alerta admin; user → wallet BOB (USD con `orders.fx_rate_to_bob`). Si en el futuro el puerto dejara de aceptar TX → **saga** idempotente con estados explícitos y criterio de reintento (no aplica hoy).
    **Ítem con solicitud activa al rechazar el hold (decisión DEV 2026-12-10 — DP-1 cerrada).** Regla determinista: dentro de la misma TX y con lock en orden **`orders → refunds`** (`SELECT … FROM orders WHERE id=$1 FOR UPDATE` y luego `SELECT … FROM refunds WHERE order_item_id = ANY($items) AND status IN ('requested','approved','done') FOR UPDATE`), por cada `order_item`:
    - **Sin** fila de refund ⇒ inserta `refunds(status='done')` (`destination` según usuario, AC-R-22).
    - Con fila **`requested`** ⇒ **reutilizar**: `UPDATE … SET status='done', processed_at=now()` + ledger `refund_credit` (`idempotency_key='refund:<id>'`) si el pedido tiene usuario; **no** inserta una segunda fila. Invitado: sin ledger.
    - Con fila **`approved`** (ya se coordinó `original_method`) ⇒ `UPDATE … SET status='done', processed_at=now()` **sin** ledger (no se acredita dos veces ni se duplica la devolución manual; el admin coordina fuera del sistema).
    - Con fila **`done`** ⇒ no-op.
    - Todas las transiciones escriben `audit_log` `refund.done` con `actor_type='system'` (sin montos del cliente ni datos personales) y encolan el job de correo `refund:<id>:done` en la misma TX.
    Exento del tope por solicitud (excepción declarada, igual que AC-R-22). **Invariante:** ningún ítem queda con dos filas ni recibe doble crédito; la red es `uq_refunds_one_active_per_item` (Pagos `0011`).  
19. **AC-A4** Non-admin → `FORBIDDEN`; rate limit → `RATE_LIMITED`.  
20. **AC-A5** PUT settings: no enable sin montos; manual_review &lt; high_value → 422; knobs A+B visibles. **Cada columna editable de `fraud_settings` tiene exactamente un control** (mismo inventario que AC-CFG-7 de `specs/admin`): `enabled`, `high_value_threshold_bob`, `manual_review_threshold_bob`, `delay_minutes`, `score_delay_at`, `score_hold_at`, los 9 `points_*`, `new_account_max_hours`, `burst_window_minutes`, `burst_count`, `fingerprint_enabled`, `max_accounts_per_fingerprint`, `multi_account_enabled`, `max_accounts_per_ip_24h`, `multi_account_window_hours`, `block_ip_enabled`, `block_disposable_email_enabled` y `purge_window_days` (enmienda 2026-12-09); el texto de cada control coincide con su `CHECK`/regla real; `id`/`updated_by`/`updated_at` nunca vienen del cliente. Test de contrato por `information_schema.columns`: columna editable sin control ⇒ falla. **Nada de umbrales solo-BD ni solo-env** (`grep -R "process.env.*FRAUD" src/features/antifraud` vacío).
20b. **AC-A9 (adapter `OrderReleasePort` — cierre 2026-12-10)** Antifraude implementa `src/features/antifraud/adapters/order-release-port.ts` para la interfaz **de Pagos** (`isReleasedForRefund(db: PoolClient, orderId): Promise<boolean>`), leyendo la **decisión efectiva** del pedido: la última fila de `fraud_decisions` por `created_at DESC, id DESC` (`SELECT kind, outcome FROM fraud_decisions WHERE order_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1`, bajo el `PoolClient` de la TX del llamador). Regla **pura** en `src/features/antifraud/domain/is-released.ts`: `sin fila ⇒ false`; `kind ∈ {approved, delay_released} ⇒ true`; `kind='skipped'` o (`kind='assessment'` con `outcome='normal'`) ⇒ `true`; cualquier otra cosa (`demora`, `retencion`, `assessment_failed`, `rejected`) ⇒ `false`. **No** escribe nada, **no** importa `features/payments` (el adapter implementa la interfaz, no la importa al revés) y **no** hay ciclo (`no-circular`). Es la misma función que usa Pagos como compuerta de `requestRefund` (AC-R-24) — una sola fuente de verdad. Tests: unit de la regla (todas las combinaciones) + contract test contra la interfaz de Pagos; el copy del error (en Pagos) no menciona antifraude.

### Nivel B

21. **AC-B1** IP listada → rechazo registro/login/checkout con `ACCESS_NOT_ALLOWED`; evento admin con code interno.  
22. **AC-B2** Dominio listado + toggle on → rechazo registro/checkout guest.  
23. **AC-B3** Registro con IP que ya alcanzó cap en ventana → rechazo.  
24. **AC-B4** Fingerprint toggle on + header ausente → rechazo; toggle off + ausente → pasa.  
25. **AC-B5** Checkout guest con fingerprint en tope de cuentas → rechazo.  
26. **AC-B6** Fallo/timeout lectura listas en borde → rechazo + alerta (no allow).  
27. **AC-B7** Admin CRUD IP/dominios: authz + RL + audit.

### Cliente / PII / purga

28. **AC-C1** Respuesta comprador sin `fraudScore` / signals / reasons / releaseAt / fingerprint.  
29. **AC-C2** Label «Procesando» en paid+hold/delay.  
30. **AC-P1** `fraud_decisions` / eventos sin email/IP/hash; job payload solo ids.  
31. **AC-P2** UPDATE/DELETE en `fraud_decisions` falla.  
32. **AC-P3** Purga: observaciones IP fuera de ventana eliminadas; fingerprint de user soft-deleted eliminado; contexto checkout post-terminal eliminado; dump-policy documentada. **Ventana de la purga (enmienda 2026-12-09):** configurable **solo** desde Admin sobre `fraud_settings.purge_window_days` (seed `NULL` ⇒ purga **no corre**, fail-closed); cero lecturas de env (`ANTIFRAUD_PURGE_DAYS` eliminado de `route.ts` y `.env.example`; test: grep de `process.env.ANTIFRAUD` en `src/` vacío).

### Tick / migración / tests

33. **AC-TCK1** `fraud-tick` consume `post_payment`+`fraud`; no `fulfillment`; lock; CRON_SECRET; ≤20q/≤30s. **Purga con ventana por DB (enmienda 2026-12-09):** `runFraudTick` lee `purgeDays` de `fraud_settings.purge_window_days` (NULL ⇒ purga saltada con log; nunca env).  
34. **AC-TCK2** Tick Pagos **sin** cambio de contrato (sigue sin consumir `post_payment`).  
35. **AC-M1** `0006_antifraude.sql` up/down en `playnex_test` (gated); tablas A+B; sin tocar baseline.  
36. **AC-T1** Suite nivel 3 verde.  
37. **AC-T2** Stryker mutate score+decide+controles B: sobreviviente **real** = ❌; equivalentes documentados con justificación por mutante (como Pagos).  
38. **AC-T3** Assert negativo: cero DevTools/PayPal/KYC docs/referrals en diff.  
39. **AC-GO1** Go-live: `enabled=true` + umbrales monto cargados; admin muestra aviso mientras `enabled=false` (patrón `FX_RATE_MISSING`).
40. **AC-A6 (migración purga — enmienda 2026-12-09)** `0012_fraud_settings_purge_window.sql` (dueño antifraude, aditiva, reversible): agrega `purge_window_days integer NULL` con `CHECK (purge_window_days IS NULL OR purge_window_days > 0)` a `fraud_settings`; **sin** tocar otras columnas ni tablas; `down` = `ALTER TABLE fraud_settings DROP COLUMN purge_window_days` (sin datos destructivos: columna nueva sin dependencias). Up/down en `playnex_test` (gated, AC-M1 mismo estándar).
41. **AC-A7 (settings admin — enmienda 2026-12-09)** La pantalla de settings de Antifraude edita `purge_window_days` (validación `> 0` entero o vacío ⇒ `NULL`), escribe `audit_log` (mismo estándar AC-A5), y `GET`/`PUT` settings incluyen el campo en su allowlist. Ningún knob de antifraude viaja por env: test negativo `grep "ANTIFRAUD_" src/ .env.example` vacío tras apply.

---

## Escala de testing

| Flujo | Nivel |
|---|---|
| `assessFraudScore` / `decideOutcome` | **3** + mutation |
| Controles B puros | **3** + mutation |
| Gate worker `order.paid` | **3** |
| Delay vs approve / assessment_failed | **3** |
| Reject → refund | **3** |
| Bordes registro/login/checkout | **3** |
| Admin settings / cola / listas | 2–3 |
| DTO cliente | 2 |
| Tick + purga | 2–3 |

---

## Diferidos (máx. 3)

| # | Ítem | Fase dueña | Disparador |
|---|---|---|---|
| 1 | Consumir `order.release` e iniciar entrega | `entrega` | Abrir ciclo Entrega |
| 2 | Cron Dokploy que llama `fraud-tick` | `ops/deploy` | Go-live del cron (ruta+secreto sí en tasks) |

Sin más diferidos. Nivel B **incluido**. Número migración `0006` **fijo**.

---

## Decisiones cerradas por el DEV (cierre 2026-12-10)

| ID | Decisión | Regla adoptada | Dónde vive |
|---|---|---|---|
| **DP-1** | **`rejectHold` cuando un ítem ya tiene solicitud activa (`requested\|approved`)** | **CERRADA — se reutiliza la fila activa**, no se inserta otra: misma TX, lock `orders → refunds`; `requested` ⇒ `done` + ledger del usuario (invitado sin ledger); `approved` ⇒ `done` sin ledger (ya coordinada); `done` ⇒ no-op. Exenta del tope. Nunca doble crédito | AC-A3, design §TX-Reject, `tasks` A3.6 |
| **DP-4** | **Orden de lock entre `rejectHold` y `adminMarkRefundDone`** | **CERRADA — `orders → refunds`**, nunca al revés, en `rejectHold`, `approve`/`reject`/`adminMarkRefundDone` y `createRefund`. Es lo que evita el deadlock sobre el mismo ítem | AC-A3, design §TX-Reject, `specs/pagos-reembolsos` DEC-10 |

**No queda ninguna decisión abierta que bloquee el apply de esta spec.**

---

## Pedido incompleto / deuda

Ninguna deuda aceptada en Must.  
Alineación con vecinos (resuelta en enmienda 2026-12-03, no deuda):  
- Catálogo = migración **`0003`** (manual/derivado).  
- Pagos = `0005`; evento `order.paid` estable; refund automático del rechazo (`rejectHold`): registrado ⇒ `wallet` BOB, invitado ⇒ `original_method` (el destino de una solicitud manual lo elige el admin al aprobar).  
- Checkout = `0004`; crea `orders.fx_rate_to_bob` (congelada siempre) + `orders.currency` BOB|USD + puerto `assertCheckoutAllowed`.  
- Acceso: cablear puertos B en apply sin reescribir `specs/acceso/`.

---

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: [constitution-codigo, constitution-fases, explore antifraude enmienda, specs/pagos evento, error-contract, data-safety, mutation-testing, jobs-scheduling]

Aprobado por dev: 2026-12-10 sha256:d02851950a5e
