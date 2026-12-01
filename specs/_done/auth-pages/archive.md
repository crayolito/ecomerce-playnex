# Archive — auth-pages

> Fecha de cierre: 2026-12-01  
> Verify: `verify.md` → **PASS** (22/22)  
> Spec aprobada: sha256:ded7d0200cde  
> Destino: `specs/_done/auth-pages/`  
> Design / tasks: omitidos (ruta mediana)

## Qué cambió

Pantallas estáticas de autenticación (solo UI, **sin** auth runtime):

1. **Route group `(auth)`** — `layout.tsx` propio (`min-h-dvh`), sin `StoreHeader`/`StoreFooter`; pages `/login` y `/register`.
2. **Mocks tipados** — `data/auth-pages.types.ts` + `data/auth-pages.ts` (slides marketing, países allowlist con Bolivia `+591` default, flags `forceFieldError` / `forceSubmitError` / `forceLoading`, allowlist query `error=field|submit|loading`).
3. **Feature `auth-pages`** — `AuthLayout`, `MarketingPanel` (autoplay 3500 ms + reduced-motion), `PasswordInput`, `PhoneInput`, `LoginForm`, `RegisterForm`, `AuthBrandLogo`, `AuthSupportFooter`.
4. **Estados forzables** — query `?error=…` overridea flags de mock (`resolveAuthUiPreviewState`); errores con oficio `border-action` / `text-action` / `role="alert"` (opción A; sin token `danger`).
5. **Header shop** — Login desktop + móvil: `href="#"` → `/login` en `store-header.tsx`.

Verify: `npm run build` exit 0; rutas `◐ /login` y `◐ /register`. Frontera sin cookies/sesión/Actions/DAL/bcrypt/middleware intacta.

## Por qué

No existían rutas ni feature de login/register. El ciclo maqueta las pantallas (grid marketing + form) y cablea el link Login del chrome shop, sin tocar auth real ni tokens/layout global.

## Cómo probar

```bash
npm run build          # debe exit 0
npm run dev
```

| URL | Qué ver |
|---|---|
| http://localhost:3000/login | Happy path: submit disabled si vacío; Google outline presentacional; link a `/register` |
| http://localhost:3000/register | Happy path: Nombre, Phone `+591`, Email, Password; link a `/login` |
| http://localhost:3000/login?error=field | Errores de campo (`border-action` + `role="alert"`) |
| http://localhost:3000/login?error=submit | Banner de error de submit |
| http://localhost:3000/login?error=loading | Spinner + submit disabled |
| http://localhost:3000/register?error=field | Errores de campo |
| http://localhost:3000/register?error=submit | Banner de error de submit |
| http://localhost:3000/register?error=loading | Spinner + submit disabled |

Smoke adicional:

- Desktop `lg+`: grid `1.2fr / 1fr` + MarketingPanel visible (dots; autoplay ~3.5 s).
- Móvil: MarketingPanel oculto (`hidden lg:flex`); solo AuthPanel.
- Desde shop: Header «Login» → `/login` (desktop y móvil).
- Tokens only; sin `danger`; SVG inline; sin deps UI nuevas.

## Deuda anotada (explícita, aceptada en spec)

| Ítem | Estado | Cierre esperado |
|---|---|---|
| Suite Vitest / tests nivel 2 (MarketingPanel, Password, Phone, forms) | **Aceptada (prototipo)** | Runner + tests de bordes |
| Validación formato email/tel real | **Aceptada** | Al cablear auth (nivel 3) |
| Submit mock (`preventDefault`), sin red | **Aceptada** | Auth runtime |
| Google button visual only | **Aceptada** | OAuth real en ciclo auth |
| Forgot password → `#` / stub | **Aceptada** | Flujo reset dedicado |
| Token CSS `danger` / rojo nuevo | Won't | Opción A `action` aprobada |
| Auth runtime (cookies, Session, Actions, DAL, bcrypt, middleware, endpoints) | Won't | Ciclo futuro nivel 3 + 2º eje; opt-out caduca |
| Señal `sdd.paths.json` para `auth-pages` / `(auth)` | Diferida | Ampliar globs (hoy literal `auth`) |
| Acoplar HeroCarousel / shared inputs a `src/components/` | Won't | Rule of Three |
| `npm run sdd:verify` / token-lint ausentes | Tooling | Ciclo tooling |
| Diff Header mezcla CategoriesPanel (category-listing) | Hallazgo verify | Aislar `href="/login"` al commitear auth-pages |

## Commits / unidades

Design/tasks omitidos (ruta mediana). Paths auth-pages en index/staging o working tree; **sin commits de esta feature** en `git log`.

| Unidad lógica | Contenido | Commit | Hallazgo |
|---|---|---|---|
| 1 — Mocks tipados | `data/auth-pages*` | — | Sin commit por unidad |
| 2 — Feature UI | `src/features/auth-pages/**` | — | Sin commit |
| 3 — Routes `(auth)` | `layout` + `/login` + `/register` | — | Sin commit |
| 4 — Header Login | `store-header.tsx` href `/login` | — | Sin commit; **mezclado** con CategoriesPanel en el mismo archivo staged |
| Verify | 22/22 + build | N/A | PASS |
| Archive | mover a `_done` | — | Pedido: **NO commit** en este cierre |

**Hallazgo:** no hay commits por unidad. Al sellar, no mezclar WIP ajeno (PDP, `globals.css`, cart/account/support untracked, CategoriesPanel). Presupuesto: agrupar en commits/PRs encadenados (mocks → feature → routes → header Login aislado → docs archive) si el diff app/data crece sobre ~400 líneas.

## Commits sugeridos (cuando el DEV lo pida)

No incluir secretos, `.env*`, ni archivos de debug. No mezclar category-listing / PDP / cart.

```
feat(auth-pages): tipos y fixtures tipados con flags de preview
feat(auth-pages): MarketingPanel, PasswordInput, PhoneInput y forms
feat(auth): rutas /login y /register con layout propio
fix(shop-home): cablear Login del StoreHeader a /login
docs(sdd): archivar auth-pages en specs/_done
```

Cierre de carpeta: `specs/auth-pages` → `specs/_done/auth-pages` (hecho en archive; **sin commit** por pedido explícito).

## Paths tocados (referencia)

- `src/app/(auth)/layout.tsx`
- `src/app/(auth)/login/page.tsx`
- `src/app/(auth)/register/page.tsx`
- `src/features/auth-pages/components/**`
- `data/auth-pages.ts`
- `data/auth-pages.types.ts`
- `src/features/shop-home/components/store-header.tsx` (solo Login href en Must)

Fuera de scope intacto (Must): `ShopLayout`, `RootLayout`, `globals.css`, `HeroCarousel`, `RequiredFieldsForm`, `(admin)/**`, auth runtime.

📚 Referencias: verify.md PASS 22/22, spec.md, explore.md, constitution (fases/código).
