# Spec — checkout-ui

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- UI AccountStep / cupón / CTA: sin Vitest → **deuda explícita** (opt-out prototipo; verify = build + smoke DEMO10 + browser)
- `/checkout/pago` stub presentacional → **deuda** hasta pasarela
- Login/Register no consumen `?redirect=` → **deuda** (solo enlaces)

## Problema

No existe `/checkout`. El carrito termina en CTA noop. Falta maquetar revisión de pedido + AccountStep (sesión mock / invitado) + cupón DEMO10 + resumen + advertencia de correo + CTA a stub de pago, reutilizando chrome y `CartItem` readOnly, **sin** cobro ni emails reales.

Fuente de blast radius: `specs/checkout-ui/explore.md`.

## Scope (MoSCoW)

### Must

1. **Ruta** `src/app/(shop)/checkout/page.tsx` — Server: `StoreHeader` + main + `StoreFooter`; ítems `cartViewMocks.filled`; chrome desde `shopHomeMocks`.
2. **Feature** `src/features/checkout/` (kebab → PascalCase):
   - `components/checkout-view-client.tsx` — orquesta estado mock.
   - `components/account-step.tsx` — dos estados según mock sesión.
   - `components/discount-code.tsx` — input + Aplicar.
   - `components/checkout-order-summary.tsx` — Subtotal / Descuento success / Total (sin fee; **no** extender OrderSummary del carrito ni PriceBreakdown).
   - `components/checkout-warning-banner.tsx` — banner arriba del CTA.
   - `lib/checkout-discount.ts` — DEMO10 10% en centavos enteros.
   - `lib/checkout-discount.smoke.mjs` — asserts DEMO10 / inválido.
3. **Layout:** mismo grid `lg:grid-cols-[1fr_380px]`; izq lista readOnly; der sticky AccountStep → cupón → resumen → banner → CTA; debajo a ancho completo `PaymentMethods` + legal Términos/Privacidad (`href` del footer `#`).
4. **AccountStep — no logueado** (`MOCK_IS_LOGGED_IN = false` default):
   - Dos cards **apiladas** (aside 380px).
   - «Accede o crea tu cuenta»: Google mock (outline login, noop); «Ingresa con correo» → `/login?redirect=/checkout`; «¿No tienes cuenta? Crea una» → `/register?redirect=/checkout`.
   - «Salida como invitado»: email obligatorio + formato; «Continuar como invitado»; copy info de envío; al confirmar → `guestEmail` resuelto.
5. **AccountStep — logueado** (constante `true` o tras no cerrar sesión): card «Comprando como {email}» con `alex@ejemplo.com` de `accountMocks`; link «¿No eres tú? Cerrar sesión» → estado local invitado (no sesión real).
6. **CTA** «Continuar con el pago»: disabled si no hay email resuelto o hay OOS; click → navega `/checkout/pago` (mock in-memory Order draft ok).
7. **Cupón:** `DEMO10` (trim, case-sensitive) → 10% del subtotal disponible `Math.round(subtotal * 10 / 100)`; otro/vacío → «Código inválido» y **no** limpia DEMO10 ya aplicado.
8. **Resumen:** Subtotal; Descuento en `text-success` solo si cupón aplicado; Total = subtotal − descuento. Sin cargo de servicio.
9. **Banner** siempre visible arriba del CTA con el copy de revisar correo; ícono warning SVG `text-warning`.
10. **`CartItem` readOnly:** unión discriminada; sin stepper/trash/Editar; cantidad como texto.
11. **Carrito CTA** desktop + mobile: cuando enabled, Link/nav a `/checkout`.
12. **Stub** `src/app/(shop)/checkout/pago/page.tsx` — Header/Footer + título + copy «pago real no está en este mock»; sin formulario.
13. **Tipo** `data/checkout.types.ts`:
    ```ts
    export type Order = {
      email: string;
      userId?: string | null;
    };
    // TODO: vincular pedidos de invitado a la cuenta por email al registrarse (requiere backend).
    ```
14. **Sin** pago real, emails, migraciones, edits a login/register/schema.sql/Header/Footer.

### Should

- Conformidad: tokens `bg|surface|text|muted|action|success|warning|danger`; focus `outline-action`; CTA disabled opacity-40.
- `data-testid`: `checkout-view`, `account-step`, `discount-code`, `checkout-order-summary`, `checkout-warning`, `checkout-pay-cta`.
- Script npm `test:checkout-discount` opcional o documentado vía node path.

### Won't

- Pasarela / webhooks / precios servidor.
- Auth real / cookies / OAuth Google real.
- Consumir `redirect` en login/register.
- Vincular guest orders a cuenta (solo TODO + tipo).
- Vitest/Playwright (opt-out prototipo).
- Páginas legales con contenido.
- Cambiar color de descuento del carrito (`text-action`).

## Decisiones (plan aprobado)

| # | Decisión |
|---|---|
| 1 | AccountStep bloques **apilados** en aside |
| 2 | `MOCK_IS_LOGGED_IN` constante; Cerrar sesión = estado local |
| 3 | Descuento checkout `text-success` |
| 4 | Resumen checkout propio |
| 5 | Extender `CartItem` con `readOnly` |
| 6 | schema.sql sin diff |

## Disposición de flujos conectados

| Flujo | Disposición |
|---|---|
| Nueva `/checkout` + feature | EN SCOPE |
| CartItem readOnly | EN SCOPE |
| CTA carrito → `/checkout` | EN SCOPE |
| PaymentMethods / legal | EN SCOPE (reuso) |
| `/checkout/pago` stub | EN SCOPE (mínimo) |
| Order type + TODO | EN SCOPE |
| Login/Register redirect consume | FUERA (solo Links) |
| schema / pagos reales | FUERA |

## Testing

| Flujo | Nivel |
|---|---|
| Page + stub + presentacionales | 1 |
| Cupón DEMO10 / inválido | 2 → smoke node |
| AccountStep email / CTA enable | 2 → browser + lógica local |

Camino crítico nivel 3: **ninguno** (CTA no cobra).

Opt-out Vitest: prototipo; verify = `npm run build` + smoke DEMO10 + asserts estructurales + browser 2 estados + banner.

## Criterios de aceptación

1. Existe `/checkout` con Header/main/Footer y grid 2 cols.
2. AccountStep no logueado: 2 cards apiladas; links redirect; Google noop; guest confirma email.
3. AccountStep logueado: card email + cerrar sesión local; CTA enabled (si no OOS).
4. DEMO10 aplica 10%; inválido muestra mensaje; no limpia aplicado.
5. Resumen: Subtotal, Descuento success si aplica, Total.
6. Banner visible arriba del CTA con copy de correo.
7. CTA disabled sin email resuelto o con OOS; click → `/checkout/pago`.
8. Lista usa `CartItem` readOnly (sin stepper/trash/editar).
9. PaymentMethods + legal debajo.
10. `Order` en `data/checkout.types.ts` con `email` y `userId?` + TODO.
11. Carrito CTA navega a `/checkout` cuando enabled.
12. `npm run build` exit 0; smoke discount exit 0.
13. Sin diffs en `schema.sql`, login-form, register-form, store-header, store-footer (salvo que ya no se toquen).

## 🛑 Deuda explícita

- Vitest AccountStep/CTA | Costo: regresiones UI | Cerrar: runner + tests.
- Login/Register leen `redirect` | Costo: vuelve a home tras auth mock | Cerrar: leer searchParam.
- Pasarela `/checkout/pago` | Costo: callejón | Cerrar: feature pagos.
- Vincular guest→cuenta | Costo: pedidos huérfanos | Cerrar: backend (TODO en tipo).

**Disposición:** deuda explícita (plan).

## Paths en scope

- `src/app/(shop)/checkout/page.tsx`
- `src/app/(shop)/checkout/pago/page.tsx`
- `src/features/checkout/components/**`
- `src/features/checkout/lib/**`
- `data/checkout.types.ts`
- `src/features/cart-view/components/cart-item.tsx`
- `src/features/cart-view/components/order-summary.tsx`
- `src/features/cart-view/components/cart-bottom-bar.tsx`
- `src/features/cart-view/components/cart-view-client.tsx`
- package.json
- `specs/checkout-ui/**`
- `src/lib/currency/money.ts`
- `tests/checkout/**`

> Añadido por la enmienda 1 (2026-12-10): piezas que el spec real consumía sin estar en el scope — el tipo de línea vive en `data/cart-view.types.ts` (cubierto por la enmienda 8 de Storefront) y el resumen de checkout formatea dinero con `formatCents` de `src/lib/currency/money.ts` (`checkout-order-summary.tsx:1`); `tests/checkout/**` ya corre dentro del recibo `sdd:verify` y es la red de regresión de checkout.

## Aprobación

```
Gate: PENDIENTE — sellar solo con `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/checkout-ui` (lo hace el DEV, no el agente)
```

> **Enmienda 1 (2026-12-10) — fundida desde `specs/checkout-ui/ENMIENDA-01-sello.md` (auditoría A-02; APROBADA por el dev, se funde como enmienda).** La spec no tenía línea `Aprobado por dev` y el gate la trataba como no aprobada: se deja el estado explícito **PENDIENTE** en el formato vigente. El sello real lo emite **solo el DEV**; esta sesión de enmiendas **no sella** nada.

> El DEV sella con: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/checkout-ui`

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## Enmiendas (reconciliación 2026-12-14)

> Se registran las enmiendas ya descritas por `specs/paginas-html` y `specs/home-editable` (R8), sin agregar contrato nuevo. Re-sello autorizado por escrito por el dev.

| Origen | Sección / línea afectada | Enmienda |
|---|---|---|
| `specs/paginas-html` | `:27`, `:63` | Los links legales dejan de ser `#` y salen de páginas publicadas vía el footer de `home-editable`/helper; "Páginas legales con contenido" sale de Won't. |
| `specs/home-editable` | chrome/checkout | Sin enmienda de contrato del checkout: el chrome pasa al layout; tests de no regresión de `/checkout` y `/pedido`. (`checkout-ui` sí recibe la enmienda de links legales de `paginas-html`/R2.) |

## Enmiendas (checkout-turnstile)

> Enmienda autorizada por escrito por el dev (2026-12-14). Detalle completo:
> `specs/checkout-turnstile/spec.md`. Re-sello autorizado en la misma sesión.

| Sección / AC original | Enmienda |
|---|---|
| `## Scope` → Must 12 (stub `/checkout/pago` sin formulario), `## Won't` y `## Criterios de aceptación` 1/12 | El stub histórico de `/checkout/pago` fue reemplazado en ciclos posteriores (`specs/checkout`, `specs/storefront`); esta enmienda no reabre el mock ni agrega pasarela. En el checkout real de invitado y en `/pedido/recuperar`, `GuestTurnstileSlot` monta el widget real de Cloudflare Turnstile y entrega el token al mismo contrato HTTP existente. |
| `## Scope` (Turnstile) / `## Testing` (opt-out) | La lógica nueva de Turnstile (site key server-side, estados, guard de producción) queda cubierta por tests automatizados en `tests/checkout/**` dentro de `test:checkout`; no se ampara en el opt-out histórico de Vitest de esta spec. |
| `## Paths en scope` / `## Won't` (auth real/cookies) | `/checkout/pago` lee `TURNSTILE_SITE_KEY` en servidor en runtime (no `NEXT_PUBLIC_*`) y la pasa como prop a `CheckoutPaymentClient`; `/pedido/recuperar` hace el equivalente para `OrderRecoverClient` (request-time vía `connection()` o equivalente). En `NODE_ENV === "production"` no se renderiza `turnstile-dev-token` / `turnstile-token-input`; sin site key se muestra error claro y se bloquea el submit; en no-producción sin site key se conserva el input manual de desarrollo. |
| `## Paths en scope` (aclaración de cobertura) | Los paths de recuperación y del slot quedan cubiertos por `specs/checkout-turnstile/spec.md` (`src/app/(shop)/pedido/recuperar/page.tsx`, `src/features/checkout/components/order-recover-client.tsx`, `src/features/checkout/components/guest-turnstile-slot.tsx`); no se amplía el alcance histórico de esta spec. |

Aprobado por dev: 2026-12-14 sha256:417451573515
