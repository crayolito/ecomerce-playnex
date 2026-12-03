# Spec — Antifraude (nivel A)

> Feature: `antifraude` · Fecha: 2026-12-03  
> Blast: `specs/antifraude/explore.md`.  
> **🔔 Checkpoint aprobación DEV: PENDIENTE** (gate **sin sellar**).  
> Camino crítico nivel 3. Opt-out prototipo **prohibido**.  
> Nivel B: documento `nivel-b.md` — **condicional**, no Must de esta spec.

---

## ⚠️ FLUJOS SIN COBERTURA

- Gate post-pago, puntaje, demora, retención, approve/reject→refund: **sin código hoy** → suite nivel 3 nueva.  
- Consumir `order.release` / entrega / Vemper: **fuera** (Entrega).  
- Listas negras / fingerprint / multi-cuenta: **fuera** salvo activación Nivel B.  
- Crear pedido / cobro / webhooks: **fuera** (Checkout / Pagos).

---

## Problema

PlayNex captura el pago y encola `order.paid`, pero no hay gate de riesgo antes de la entrega. Sin esto, o se entrega a ciegas o se copia el gap de Virtumall (entregar/liquidar y mezclar fallos operativos con fraude). Hace falta un antifraude unificado: puntaje testeable, demora o retención **antes** de iniciar entrega, cola admin separada, umbrales todos editables, y cero exposición de score al cliente.

---

## Scope (MoSCoW)

### Must

1. **Puntaje puro (sin I/O)**  
   Función pura con señales comunes: alto valor, monto revisión manual, cuenta/correo nuevo, primera compra, ráfaga, pago cripto (`binance_pay`).  
   Defaults de puntos: 30 / 20 / 20 / 10 / 15 / 5 (todos editables en config).  
   Bandas editables: demora default ≥ 31; retención default ≥ 51.  
   Retención también si monto (en BOB ref) ≥ umbral revisión manual.  
   Demora solo si **no** hay retención, score ≥ banda media **y** `delay_minutes > 0`. Si minutos = 0 → outcome `normal` (admin ve el knob).  
   «Solo alto valor» con defaults (30 pts) **no** demora sola; para demorar por alto valor el admin baja la banda media (p.ej. a 30).  
   No copiar la regla oculta de Vemper “monto alto ⇒ delay aparte del score”.

2. **Moneda de referencia**  
   Umbrales en **BOB**. El monto del pedido (`payload.amount` / `orders.total`) se convierte a BOB con tasa inyectada; se persiste la tasa usada en la decisión.  
   Pedido ya en BOB → tasa 1. Pedido USD → tasa vigente `exchange_rates` (USD→BOB) inyectada por el caso de uso.  
   No usar el nominal crudo de pasarela como umbral.

3. **Señales por tipo de comprador**  
   - **Guest:** antigüedad / primera compra / ráfaga por `guest_email` (citext), no por `users`.  
   - **Customer / reseller:** por `user_id` + `users.created_at`; el historial **incluye** pedidos guest previos con el mismo email del usuario (vincular cuenta no “borra” primera compra).  
   - Reseller: sin exención; monto = total servidor (ya con descuento).  
   - Ráfaga: ventana default 60 min, umbral count default 3; status ≠ `expired`; incluye el pedido actual.  
   - Primera compra “previa”: status ∈ `paid|fulfilling|completed` **excluyendo** el pedido actual.  
   - Cuenta/correo nuevo: edad &lt; umbral horas (default 24).

4. **Gate al pasar a `paid`**  
   Consumir job Pagos: `queue=post_payment`, `type=order.paid`, `dedup_key=order.paid:<orderId>`, payload `{ orderId, paymentId, paidAt, currency, amount }` (**interfaz estable Pagos — no cambiarla**).  
   Resultado: `normal` | `demora` | `retención`.  
   **Antes** de iniciar entrega: no escribir `fulfilling`, no llamar proveedor, no liquidar.  
   - `normal` → encolar `order.release` (`dedup_key=order.release:<orderId>`).  
   - `demora` → job `fraud.delay` con `run_at = now + delay_minutes`; al vencer, si sigue en demora y no rechazado → `order.release`.  
   - `retención` → sin job de entrega; espera admin.  
   Pedido permanece `paid` durante demora/retención. Stock `reserved` **no** se libera (expire Checkout solo toca `pending_payment`).

5. **Config en BD + admin**  
   Singleton `fraud_settings` (o equivalente). **Todos** los umbrales/puntos/bandas/`enabled`/`delay_minutes` editables desde admin.  
   Seed: `enabled=false`; umbrales de monto **NULL** (no inventar 100/500); no se puede `enabled=true` sin ambos montos y con `manual_review >= high_value`.  
   Resto de knobs: defaults del núcleo compartido.  
   Validación en frontera; `audit_log` en cada cambio.

6. **Fail-closed vs skip**  
   - `enabled=false` explícito → outcome `normal` + decisión `SKIPPED` (no traba ventas).  
   - Config ausente / inválida / error de evaluación → **no** encolar entrega; reintentar job; al agotar intentos → retención operativa con señal `ASSESSMENT_FAILED` (cola antifraude; **no** marcar ítems `failed`).

7. **Cola admin separada**  
   Lista solo demoras y retenciones antifraude (tabla `fraud_decisions` / vistas sobre ella).  
   **No** mezclar con `fulfillment_status=failed` ni con `needs_attention` de Pagos.  
   Acciones:  
   - **Aprobar** (retención): encolar `order.release` + audit + evento decisión.  
   - **Rechazar** (motivo obligatorio): misma TX — order `paid→cancelled`, liberar stock reservado (puerto Checkout), ítems → `cancelled`, disparar reembolso Pagos (wallet si `user_id` + BOB; guest / USD → `original_method` requested según contrato Pagos).  
   Idempotencia: segundo approve/reject no duplica job ni crédito ledger.  
   Rate limit + `role===admin`. Allowlist de campos.

8. **Eventos append-only + audit**  
   Cada assessment / skip / approve / reject / delay-release escribe fila append-only (trigger `forbid_mutation`).  
   Contenido: códigos de señal, score, montos BOB, foto de umbrales, tasa, actor, `order_id`. **Sin** email ni IP del comprador.

9. **Cliente**  
   DTO pedido sin score, señales, `release_at`, motivos.  
   Mientras gate no liberó entrega: label genérico **«Procesando»** (cubre `paid` en demora/retención y `fulfilling`).  
   Cancelado/reembolsado: sin copy de “fraude”.

10. **Migración aditiva**  
    Provisional `db/migrations/0006_antifraude.sql` (después de Pagos `0005`). Orden: Acceso → Catálogo-precios → Checkout → Pagos → **Antifraude**.  
    Sin editar `0001`/`0002`/`schema.sql` a mano en apply (regenerar vía dbmate). Sin CASCADE de historial. Sin nuevos valores en CHECK `orders.status`.

11. **Seguridad**  
    Rate limit mutaciones admin; authz admin; allowlist lectura/escritura; montos/umbrales solo servidor; logs sin PII comprador ni secretos; errores RFC 9457 / Actions con `code` + `correlationId`; UTC.

12. **Testing nivel 3**  
    Mutation (Stryker) acotada a puntaje puro + decide gate (bandas, monto revisión, enabled, fail-closed).  
    Plus: guest vs account, conversión moneda, race approve vs delay, reject sin entrega / sin doble crédito, assert DTO sin score, rate limit admin, retención (evento sin email/IP; append-only), limpieza (payload jobs solo ids; decisiones no se borran).  
    Sin TODO, stubs ni mocks de producción que fingen `paid` o refund.

### Should

- Codes `FRAUD_*` en catálogo Acceso/errors.  
- Admin UI cola + settings (conformidad tokens existentes).  
- Heartbeat / métricas mínimas de cola (count delay / hold).  
- Extender tick existente o tick dedicado documentado para `post_payment` + `fraud` (lock, ≤20 queries, ≤30 s).

### Won't

- DevTools detection.  
- PayPal / mismatch.  
- KYC con documentos.  
- Antifraude de referidos.  
- Listas IP/dominios, multi-cuenta, fingerprint (**Nivel B**).  
- Recargas wallet / score en login.  
- Consumir `order.release` / Vemper / chat.  
- Editar `specs/pagos` o `specs/checkout` en esta sesión (solo RECONCILIAR documentado).  
- Cron Dokploy desde el agente.  
- Inventar montos seed de umbral.

---

## Criterios de aceptación (verificables)

### Puntaje / moneda

1. **AC-S1** Inputs dados → score = suma exacta de factores activos; reasons/códigos estables.  
2. **AC-S2** Monto ≥ high_value → +pts high_value; ≥ manual_review → +pts manual + outcome retención aunque score &lt; banda alta.  
3. **AC-S3** Score ∈ [banda_media, banda_alta) y delay_minutes&gt;0 → `demora`; delay_minutes=0 → `normal`.  
4. **AC-S4** Score ≥ banda_alta → `retención`.  
5. **AC-S5** Solo high_value (30) con defaults → `normal` (no demora).  
6. **AC-S6** `binance_pay` → +crypto; `qr_bob`/`wallet` → 0 crypto.  
7. **AC-S7** Monto USD + tasa inyectada → comparación en BOB; tasa persistida en decisión.  
8. **AC-S8** Guest usa email; customer/reseller usan cuenta + guest histórico mismo email.

### Gate

9. **AC-G1** Tras `order.paid`, sin `order.release` hasta normal / delay vencido / approve.  
10. **AC-G2** `enabled=false` → `order.release` + decisión SKIPPED.  
11. **AC-G3** Config inválida → no release; tras max attempts → retención `ASSESSMENT_FAILED`.  
12. **AC-G4** Dedup: reprocess `order.paid` no duplica `order.release` ni decisiones contradictorias.  
13. **AC-G5** Pedido permanece `paid` en demora/retención; stock reserved intacto.

### Admin / refund

14. **AC-A1** Cola lista solo fraud delay/hold; 0 filas de fulfillment failed / needs_attention Pagos.  
15. **AC-A2** Approve hold → un `order.release`; audit + decision event.  
16. **AC-A3** Reject → cancelled + stock released + refund path Pagos; motivo required; idempotente.  
17. **AC-A4** Non-admin → `FORBIDDEN`; rate limit → `RATE_LIMITED` (o code Acceso vigente).  
18. **AC-A5** PUT settings: no enable sin montos; manual_review &lt; high_value → 422; todos los knobs visibles/editables.

### Cliente / PII

19. **AC-C1** Respuesta comprador sin `fraudScore` / signals / reasons / releaseAt.  
20. **AC-C2** Label «Procesando» en paid+hold/delay.  
21. **AC-P1** Filas `fraud_decisions` sin email/IP; job payload solo ids.  
22. **AC-P2** UPDATE/DELETE en `fraud_decisions` falla (append-only).

### Migración / tests

23. **AC-M1** `0006_antifraude.sql` up/down en `playnex_test` (gated); sin tocar baseline.  
24. **AC-T1** Suite nivel 3 verde (unit + integración gated).  
25. **AC-T2** Stryker mutate score+gate: mutante vivo = ❌ verify.  
26. **AC-T3** Assert negativo: cero DevTools/PayPal/KYC/referrals/fingerprint en diff de nivel A.

---

## Escala de testing (constitución)

| Flujo | Nivel |
|---|---|
| `assessFraudScore` / decide outcome | **3** + mutation |
| Gate worker `order.paid` | **3** (idempotencia + fail-closed) |
| Delay job vs approve race | **3** (tiempo + concurrencia) |
| Reject → refund | **3** (invariante un crédito) |
| Admin settings / cola | 2–3 |
| DTO cliente | 2 (contrato / assert negativo) |
| Tick | 2 |

---

## Diferidos (máx. 3)

| # | Ítem | Fase dueña | Disparador |
|---|---|---|---|
| 1 | Consumir `order.release` e iniciar entrega | `entrega` | Abrir ciclo Entrega |
| 2 | Nivel B (IP/dominios/multi-cuenta/fingerprint) | `antifraude` | Stakeholders confirman en STATUS |
| 3 | Renumerar `0006` si chocan migraciones | `antifraude` | Al apply de la migración |

Sin más diferidos silenciosos.

---

## Pedido incompleto / deuda

Ninguna deuda aceptada en Must. Si DEV pide activar Nivel B sin ciclo nuevo → 🛑 y abrir enmienda.  
RECONCILIAR documentado (no deuda de esta fase): Checkout/Catálogo en disco aún BOB/`unit_price`; Pagos ya define BOB\|USD — antifraude implementa conversión y no redefine columnas de precio.

---

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: [constitution-codigo, constitution-fases, explore antifraude, specs/pagos evento post_payment, error-contract señal, data-safety, mutation-testing señal, jobs-scheduling señal]
