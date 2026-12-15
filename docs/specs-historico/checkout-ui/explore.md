# Explore — checkout-ui

> Maquetar **`/checkout`** (UI + mock). Reutilizar Header/Footer, `CartItem` en solo lectura, strip `PaymentMethods` de Home. Aside sticky: AccountStep (logueado / invitado) + código DEMO10 + resumen + banner + CTA → `/checkout/pago` stub. Sin pago real, sin emails reales. Tipo `Order` con `email` y `userId` opcional + TODO de vinculación.

## Memoria previa consultada

- Engram no respondió en la sesión de plan; evidencia del repo + plan aprobado `checkout_ui_mock`.
- Explore/spec de `cart-view` (archivado): grid `lg:grid-cols-[1fr_380px]`, `OrderSummary` propio, `cart-totals`, CTA noop → ahora cablear a `/checkout`.
- `schema.sql` `orders`: `user_id` nullable + `guest_email` + check buyer guest. **No** migrar ni renombrar columnas.
- Tokens en `globals.css`: ya existen `--color-success` y `--color-warning` (post cart-view). Descuento checkout usa `text-success`.

---

## Qué existe hoy (evidencia)

| Pieza | Estado |
|---|---|
| Ruta `/checkout` | **No existe** |
| Feature `features/checkout` | **No existe** |
| `/carrito` | Existe; CTA «Proceder al pago» es button noop (desktop + mobile bar) |
| `CartItem` | Editable: stepper + trash + Editar; **sin** modo readOnly |
| `OrderSummary` (cart) | Subtotal / descuento `text-action` / fee / Total + CTA cart |
| `PaymentMethods` | Home; props `label` + `methods` desde `shopHomeMocks.paymentMethods` |
| Auth pages | Login/Register mock; Google outline; **no** leen `?redirect=` |
| `accountMocks.user.email` | `alex@ejemplo.com` |
| Footer legal | Términos / Privacidad → `href: "#"` |
| Tipo `Order` checkout | No existe (sí `AccountOrder` / `AdminOrderRow` con otros roles) |
| Tests | Smoke node en account/admin/catalog; sin Vitest |

### Patrones a seguir

1. Page Server: Header + main + Footer con `shopHomeMocks` + `cartViewMocks.filled`.
2. Client leaf para estado mock (sesión toggle, guest email, cupón).
3. Grid 2 cols idéntico al carrito; aside `lg:sticky lg:top-20 h-fit`.
4. Botones: outline Google = login; CTA `bg-action` + `disabled:opacity-40`.
5. Inputs: mismas clases que `login-form` (`border-surface` / `border-action`, `role="alert"`).
6. Iconos SVG stroke inline (info / warning), cero emoji.

### Tensiones

- Extender `CartItem` con unión discriminada `readOnly` vs callbacks vs duplicar componente checkout → **extender** (plan).
- Reusar `OrderSummary` del carrito (CTA distinto + descuento verde + sin fee + cupón aparte) vs resumen checkout propio → **propio** (plan).
- `MOCK_IS_LOGGED_IN` constante vs query preview → constante + «Cerrar sesión» local (plan).

---

## Blast radius (codegraph)

| Símbolo / path | Impacto | Tests |
|---|---|---|
| Nuevo `app/(shop)/checkout/**` + `features/checkout/**` | Feature nueva; gate `sdd.paths.json` exige spec | n/a |
| `CartItem` + props unión | Callers: `CartViewClient` — debe seguir compilando editable | sin |
| `OrderSummary` / `CartBottomBar` CTA → Link `/checkout` | Solo cart CTA; no lógica de totales | sin |
| `PaymentMethods` | Import-only | sin |
| `computeCartTotals` | Reuso import-only; cupón 10% en lib checkout | sin |
| `store-header` / `store-footer` / login / register | **Sin diff** (solo Links outbound) | — |
| `schema.sql` / migraciones | **Sin diff** | — |

**Resumen:** blast acotado a checkout nuevo + extensión tipada de `CartItem` + cablear CTA carrito. Riesgo: romper carrito editable si la unión de props queda mal.

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Sí — UI + mocks; stub pago; sin BD |
| **Quién consume** | Solo browser; sin API pública |
| **Cuándo corre** | Bajo demanda (page) |
| **Qué volumen** | Fixture carrito filled (~3 disponibles + 1 OOS) |
| **Dinero / auth / sensibles** | UI mock: cupón display-only; sesión simulada; CTA no cobra; sin emails |
| **Infra** | No |

---

## Flujos conectados

1. Carrito → CTA → `/checkout` (nuevo cableado).
2. Checkout AccountStep → Links `/login?redirect=/checkout` y `/register?redirect=/checkout` (páginas no leen redirect aún).
3. Checkout CTA → `/checkout/pago` stub.
4. Home `PaymentMethods` reusado visualmente.
5. Pedidos guest→cuenta por email: **solo tipo + TODO**; sin lógica.

## Riesgo

**MEDIO** (área checkout en `sdd.paths` + UI dinero display + auth mock). Mitigación: sin pasarela, sin mutación servidor, smoke aritmética DEMO10, verify build + browser.

## Nivel de tests de flujos afectados

- Carrito editable: sin suite; cambio tipado + Link CTA.
- Checkout nuevo: smoke node del 10% / código inválido + browser estados.
- Auth pages: no tocadas.

## Conclusión explore

Ruta mediana: explore → spec → apply → verify. Sin propose/design/tasks aparte (plan ya fija AccountStep apilado, DEMO10, Order.email). Conformidad elevada; tokens existentes.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
