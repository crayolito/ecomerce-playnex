# Verify — auth-pages

> Fecha: 2026-12-01  
> Spec: `specs/auth-pages/spec.md` (aprobada 2026-12-01 sha256:ded7d0200cde)  
> Explore: `specs/auth-pages/explore.md` (riesgo BAJO; ruta mediana)  
> Design / tasks: omitidos (ruta mediana)  
> Opt-out: prototipo UI **sin auth runtime** → verify = `npm run build` + asserts estructurales (Won't Vitest).

## Prueba de lectura (constitución)

- `.cursor/rules/constitution-fases.mdc` — código **e3160314**
- `.cursor/rules/constitution-codigo.mdc` — código **2c261a0a**
- `frontend-reference/references/design-language.md` (modo **CONFORMIDAD**)

---

## Recibo / gates deterministas

| Gate | Resultado | Evidencia |
|---|---|---|
| `npm run sdd:verify` | ⚠️ **NO EJECUTADO** | `npm run sdd:verify` → **Missing script: "sdd:verify"**. Scripts presentes: `dev`, `build`, `start`, `lint`. Sin `sdd.receipt.json` cableado al npm script. |
| `npm run build` | ✅ **PASS** | Comando: `npm run build` → **exit 0**. Salida: `Compiled successfully in 4.1s`; `Finished TypeScript in 11.9s`; rutas incluyen `◐ /login` y `◐ /register`. |
| typecheck (vía build) | ✅ **PASS** | Incluido en `next build` (exit 0). |
| `npm run lint` | ⚠️ **PASS con ruido fuera de feature** | Comando: `npm run lint` → **exit 0**, pero reporta **1 error** en `categories-panel.tsx` (`setState` en effect) + warnings a11y/`sync-kit`. **Cero** errores bajo `src/features/auth-pages/` ni `src/app/(auth)/`. El error vive en chrome shop (dirty tree category-listing), no en paths Must de auth-pages. |
| token-lint / dependency-cruiser | ⚠️ **NO EJECUTADO** | No configurados. **Recomendación única:** token-lint (`design-lint.md`) en ciclo tooling. Inspección manual: cero `#hex`/`rgb`/`hsl` de producto ni `danger` en feature/pages auth. |
| Suite unit/e2e / Vitest / `test:pg` | ⚠️ **OPT-OUT** | Spec: Won't Vitest; frontera sin auth runtime; no camino crítico nivel 3. Deuda nivel 2 (carrusel/Password/Phone/forms) explícita en spec. |
| Runtime endpoint/query BD | ⚠️ **N/A** | Diff no toca Route Handlers ni queries; UI estática + mocks. |

---

## Criterios de aceptación (spec 1–22)

### 1. Rutas — ✅ PASS

**Assert:** existen `src/app/(auth)/login/page.tsx` y `src/app/(auth)/register/page.tsx`.  
**Evidencia build:** mapa de rutas `◐ /login` y `◐ /register` (route group `(auth)` no aparece en URL).

### 2. Layout auth — ✅ PASS

**Evidencia:** `src/app/(auth)/layout.tsx` existe; `min-h-dvh`; comentario + markup **sin** imports/`StoreHeader`/`StoreFooter`.  
**Grep:** cero matches de `StoreHeader`/`StoreFooter` bajo `src/app/(auth)/` salvo el comentario que los prohíbe.

### 3. Grid desktop — ✅ PASS

**Evidencia:** `AuthLayout` (`auth-layout.tsx:15`): `lg:grid-cols-[1.2fr_1fr]`. Fallback Suspense de pages replica la misma clase.

### 4. MarketingPanel móvil — ✅ PASS

**Evidencia:** `marketing-panel.tsx:96` — `className="… hidden … lg:flex lg:flex-col"`.

### 5. MarketingPanel contenido — ✅ PASS

| Requisito | Evidencia |
|---|---|
| ≥3 slides tipados (ahorro / recarga / historial) | `data/auth-pages.ts` slides: `Ahorrá…`, `Recarga instantánea`, `Historial siempre a mano` (3) |
| Autoplay 3000–4000 ms | `marketingAutoplayMs: 3500` + prop `autoplayMs` |
| Dots desktop | `role="tablist"` + buttons por slide |
| A sangre + overlay | Gradiente full-bleed con `var(--color-brand|action|bg)` (tokens); documentado: sin foto en `/public` |
| `prefers-reduced-motion` | `matchMedia("(prefers-reduced-motion: reduce)")` → early return sin interval |

### 6. Logo — ✅ PASS

**Evidencia:** `auth-brand-logo.tsx` → `src="/brand/logo.jpeg"`; asset `public/brand/logo.jpeg` presente. Usado en LoginForm y RegisterForm.

### 7. Login copy/controles — ✅ PASS

**Evidencia `login-form.tsx`:** `h1` «Iniciar sesión»; subtítulo con «PlayNexStore»; Google outline (`border` + `bg-transparent`) + `preventDefault`; divisor «o con tu correo»; Email; `PasswordInput` + «¿Olvidaste…?» `#`; submit full width; `<Link href="/register">`; `AuthSupportFooter` Help Center + Soporte → `/soporte`.

### 8. Register copy/controles — ✅ PASS

**Evidencia `register-form.tsx`:** `h1` «Registrarse»; Nombre; `PhoneInput`; Email; `PasswordInput`; submit; `<Link href="/login">`; mismo footer.

### 9. PhoneInput — ✅ PASS

**Evidencia:** `defaultCountryCode: "BO"` + `{ dialCode: "+591", label: "Bolivia" }`; UI select `BO +591` + span `{selected.dialCode}`; opciones desde `authPagesMocks.countries` (mock tipado).

### 10. Estados — ✅ PASS

| Estado | Evidencia |
|---|---|
| vacío → submit disabled | `submitDisabled = requiredEmpty \|\| isLoading` |
| loading → spinner + disabled | `preview.showLoading` → `SpinnerIcon` + `disabled` |
| field error | `border-action` + `text-action` + `role="alert"` (+ `aria-invalid` / `aria-describedby`) |
| submit error | banner `data-testid="submit-error"` con `border-action` / `text-action` / `role="alert"` |

**Preview URLs:** `/login?error=field\|submit\|loading` y `/register?error=field\|submit\|loading`.

### 11. Errores duales — ✅ PASS

**Evidencia:** `AUTH_ERROR_QUERY_VALUES = ["field","submit","loading"]`; flags `forceFieldError|forceSubmitError|forceLoading`; `resolveAuthUiPreviewState` documenta precedence query → flags; pages pasan `params.error` + `authPagesMocks.forceFlags`.

### 12. Sin token danger — ✅ PASS

**Grep** `danger` / `--color-danger` en feature + `(auth)` + data → **sin matches** (salvo comentarios de frontera). Errores usan `action`.

### 13. Feature files — ✅ PASS

Existen kebab-case bajo `src/features/auth-pages/components/`:  
`auth-layout.tsx`, `marketing-panel.tsx`, `password-input.tsx`, `phone-input.tsx`, `login-form.tsx`, `register-form.tsx`, `auth-brand-logo.tsx` (+ `auth-support-footer.tsx`).

### 14. Mocks — ✅ PASS

Existen `data/auth-pages.types.ts` + `data/auth-pages.ts` con slides, países, flags tipados. Sin segunda lista hardcodeada en componentes (`rg slides=` → vacío).

### 15. Header Login — ✅ PASS

**Evidencia `store-header.tsx`:** Login desktop L102 `href="/login"`; Login móvil L152 `href="/login"`. Controles Login sin `href="#"`.

### 16. Tokens / deps — ✅ PASS

- Feature/pages: tokens `bg`/`surface`/`text`/`muted`/`action`/`brand` (+ Sora vía RootLayout). Cero hex/rgb/hsl de producto en auth-pages.  
- `package.json` deps UI: solo `next`/`react`/`react-dom` (sin lucide/libs form). Diff package vacío.  
- Íconos SVG inline.

### 17. Frontera runtime — ✅ PASS

**Asserts:** sin `middleware.ts`; sin `cookies`/`bcrypt`/`argon2`/`use server`/Route Handlers auth en feature/(auth); submit solo local. Diff auth-pages no agrega sesión.

### 18. Submit mock — ✅ PASS

`login-form` / `register-form`: `event.preventDefault()`; comentarios frontera; sin `fetch`/action.

### 19. Google — ✅ PASS

Botón presentacional `type="button"` + `onClick` `preventDefault`; sin OAuth/URL proveedor.

### 20. Sin chrome shop en auth pages — ✅ PASS

Pages `(auth)` componen `AuthLayout` + `MarketingPanel` + forms; **cero** import `StoreHeader`/`StoreFooter`.

### 21. Build — ✅ PASS

`npm run build` → **exit 0** (recorrido en esta fase verify).

### 22. Asserts estructurales — ✅ PASS

Checklist pedido verify (grep/lectura):

| Assert | Resultado |
|---|---|
| rutas `(auth)/login` y `register` | ✅ |
| layout sin StoreHeader/StoreFooter | ✅ |
| grid `1.2fr_1fr` | ✅ |
| MarketingPanel `hidden lg:` | ✅ |
| logo `/brand/logo.jpeg` | ✅ |
| copy Iniciar sesión / Registrarse / PlayNexStore / +591 | ✅ |
| `border-action` + `role="alert"` | ✅ |
| Links `/login`↔`/register` | ✅ |
| StoreHeader Login → `/login` (ambos) | ✅ |
| sin danger token | ✅ |
| sin deps UI nuevas | ✅ |
| preventDefault / sin auth runtime | ✅ |

---

## Design-language (CONFORMIDAD)

| Chequeo | Resultado |
|---|---|
| Modo conformidad (tokens existentes, sin paleta ajena) | ✅ |
| Oficio error = `border-action` / `text-action` / `role="alert"` (opción A) | ✅ |
| CTA `hover:brightness-125` / `active:brightness-90` / `focus-visible:outline-action` | ✅ |
| SVG inline; cero emoji-como-ícono | ✅ |
| `prefers-reduced-motion` en MarketingPanel | ✅ |
| `caret-action` / `tabular-nums` en phone | ✅ |
| Literales hex de producto en feature | ✅ ausentes |
| token-lint determinista | ⚠️ no configurado (recomendación única) |

---

## Flujos conectados (disposición)

| Flujo | Disposición | Evidencia verify |
|---|---|---|
| Rutas + layout auth | EN SCOPE | Build + archivos ✅ |
| Feature auth-pages | EN SCOPE | Componentes + asserts ✅ |
| Mocks `data/auth-pages*` | EN SCOPE | Tipado + fuente única ✅ |
| StoreHeader Login | EN SCOPE | Ambos href `/login` ✅ |
| ShopLayout / RootLayout / globals / HeroCarousel / RequiredFieldsForm / admin / auth runtime | FUERA | Paths Must auth-pages no los editan. **Nota worktree:** hay diffs sucios concurrentes en `globals.css`, PDP, shop-home data (otros ciclos) — **no** se atribuyen a auth-pages Must. |

### Hallazgo de scope (no bloquea AC 1–22)

El diff de `store-header.tsx` vs HEAD **también** reemplaza el dropdown inline de Categorías por `CategoriesPanel` / `CategoriesMobileList` (+ `tabular-nums` en badge). Spec Must #10 pide **no refactor** del Header (solo Login href). Eso coincide con dirty tree de category-listing (`categories-panel.tsx` untracked; lint error ahí).

**Fix concreto (apply / commit unit):** al sellar auth-pages, aislar el cambio atribuible a Login `href="/login"` (desktop+móvil). El wiring CategoriesPanel queda en la unidad category-listing / worktree paralelo — no mezclar en el sello auth-pages si el gate de paths lo exige.

---

## Seguridad (base + situacional)

| Señal | Aplica | Resultado |
|---|---|---|
| Auth runtime / cookies / JWT / rate limit login | **No** (Won't / frontera) | N/A este ciclo |
| XSS (`dangerouslySetInnerHTML`) | Sí (UI) | ✅ ausente en feature |
| Valores críticos servidor | No hay mutación real | N/A |
| Logging eventos seguridad | No hay login real | N/A |

---

## Testing (escala)

- Nivel 3 / 2º eje: **ausente** (declarado en spec).  
- Opt-out prototipo: **válido** (DEV + sin camino crítico cableado).  
- Deuda: Vitest nivel 2 (MarketingPanel / Password / Phone / forms) — **aceptada**.

---

## Preview URLs (errores forzables)

| URL | Estado |
|---|---|
| `/login?error=field` | errores de campo |
| `/login?error=submit` | banner submit |
| `/login?error=loading` | spinner + disabled |
| `/register?error=field` | errores de campo |
| `/register?error=submit` | banner submit |
| `/register?error=loading` | spinner + disabled |
| `/login` · `/register` | happy path vacío (submit disabled) |

---

## Fixes concretos (si apply retoca)

1. **Header unit:** separar diff CategoriesPanel del cambio Login (Must #10) al armar el commit/stage de auth-pages.  
2. **Opcional (Should):** `categories-panel.tsx` lint `set-state-in-effect` — fuera de auth-pages; arreglar en ciclo chrome/listing.  
3. **Deuda ya aceptada:** Vitest nivel 2; token `danger`; señal `sdd.paths.json` para `auth-pages`/(auth); auth runtime.

**No se implementaron fixes en esta fase** (verify solo reporta).

---

## Veredicto

**PASS** — listo para archivar bajo opt-out prototipo.

Los **22/22** criterios de aceptación de la spec están en ✅ con evidencia de build + asserts estructurales. Frontera sin auth runtime intacta. Design-language conformidad OK (opción A `action`). Hallazgo Header/CategoriesPanel = higiene de unidad de commit, no falla de AC numerado.

📚 Referencias cargadas: [constitution-fases.mdc e3160314, constitution-codigo.mdc 2c261a0a, specs/auth-pages/spec.md, specs/auth-pages/explore.md, frontend-reference/design-language.md (conformidad)]
