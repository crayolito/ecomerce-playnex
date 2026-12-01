# Spec — auth-pages

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- Rutas `/login` + `/register` + layout `(auth)`: tocados, sin Vitest → **deuda explícita / opt-out prototipo** (verify = `npm run build` + asserts estructurales)
- Feature `src/features/auth-pages/*` (MarketingPanel autoplay, PasswordInput, PhoneInput, forms con estados): tocado, flujos UI nivel 2 sin suite → **misma deuda**
- Mocks `data/auth-pages*`: tipado en build; sin suite de fixtures
- `StoreHeader` Login `href` → `/login` (4 pages shop): tocado, sin Vitest → **deuda explícita** (smoke visual; riesgo candidato #1 explore)

## Problema

No existen rutas App Router `/login` ni `/register`, ni layout auth independiente, ni feature de pantallas de autenticación. El chrome del shop (`StoreHeader`) muestra «Login» con `href="#"` (placeholder). Falta maquetar las pantallas de **Iniciar sesión** y **Registrarse** como rutas reales (grid marketing + form), reutilizando logo PlayNexStore + tokens/Sora existentes, con estados visuales de error/loading forzables, **sin** cablear sesión, cookies, Server Actions, DAL, bcrypt, middleware ni endpoints.

Fuente de blast radius: `specs/auth-pages/explore.md` (riesgo **BAJO**, tamaño mediano).

## Decisiones cerradas (checkpoint explore → DEV «ok»)

| # | Decisión | Valor cerrado |
|---|---|---|
| 1 | Route group | `(auth)` con **layout propio**; **no** monta `StoreHeader` / `StoreFooter` |
| 2 | Feature folder | `src/features/auth-pages/` (**no** `auth`) |
| 3 | Compartidos | `src/features/auth-pages/components/` — AuthLayout, MarketingPanel, PasswordInput, PhoneInput, forms, logo wrapper |
| 4 | Errores forzables | **ambos**: query `?error=field\|submit\|…` **y** flags tipados en mock `/data` |
| 5 | Scope Header | **SÍ** cablear `StoreHeader` Login `href="#"` → `/login` (desktop + móvil) |
| 6 | Opt-out prototipo | verify = `npm run build` + asserts estructurales; frontera **SIN auth runtime** |
| 7 | Color de error | **Opción A** — oficio existente `border-action` / `text-action` / `role="alert"`; **NO** token `danger`. Pedido dijo «rojo»; repo no tiene danger; DEV aceptó conformidad |

## Scope (MoSCoW)

### Must

1. **Route group `(auth)`**
   - `src/app/(auth)/layout.tsx` — layout auth propio (`min-h-screen` / `min-h-dvh`); **prohibido** importar o renderizar `StoreHeader` / `StoreFooter`.
   - `src/app/(auth)/login/page.tsx` → URL pública `/login`.
   - `src/app/(auth)/register/page.tsx` → URL pública `/register`.
   - Navegación entre ambas con `<Link>` de Next (no `<a>` crudo a rutas internas).

2. **Layout visual**
   - Contenedor a pantalla completa (`min-h-screen` o `min-h-dvh`).
   - Desktop (`lg+`): grid equilibrado `lg:grid-cols-[1.2fr_1fr]` (o equivalente documentado 1.2fr / 1fr).
   - Móvil: **solo** AuthPanel; MarketingPanel **oculto completo** (`hidden lg:flex` o `hidden lg:block` — decisión DEV por espacio).

3. **MarketingPanel** (client leaf)
   - Imagen a sangre + overlay gradiente (tokens existentes; sin hex de producto nuevos).
   - Carrusel autoplay **3–4 s** (intervalo fijo documentado en prop/constante; respeta `prefers-reduced-motion` → sin autoplay forzado).
   - Cada slide: ícono (SVG inline) + título + subtítulo.
   - Copy propio PlayNexStore (temas): **ahorro**, **recarga instantánea**, **historial** (3 slides mín.; hasta 4 OK).
   - Dots de navegación visibles en desktop.
   - **No** reutilizar/acoplar `HeroCarousel` de shop-home (patrón aprendido, pieza nueva).

4. **AuthPanel**
   - Logo real `public/brand/logo.jpeg` (PlayNexStore) vía wrapper compartido.
   - Form centrado verticalmente en su columna.

5. **Login**
   - Título: «Iniciar sesión».
   - Subtítulo que mencione **PlayNexStore**.
   - Botón «Continuar con Google» estilo **outline** (visual only — sin OAuth).
   - Divisor «o con tu correo».
   - Campo Email.
   - Password + toggle ojo (`PasswordInput`) + link «¿Olvidaste…?» (stub/`#` — ver deuda).
   - Submit ancho completo.
   - Link a `/register`.
   - Footer links: Help Center / Soporte (href stub o rutas existentes si ya hay; sin inventar CMS).

6. **Register**
   - Título: «Registrarse».
   - Campos: Nombre; `PhoneInput` (Bolivia **+591** default + bandera/código visible); Email; Password+ojo.
   - Submit ancho completo; link a `/login`; mismo footer Help Center/Soporte.

7. **Estados UI (forzables)**
   - Error de **campo**: borde `border-action` + mensaje `text-action` + `role="alert"` (+ `aria-invalid` / `aria-describedby` como en `RequiredFieldsForm`).
   - Banner error de **submit** (mismo oficio action; visible cuando el modo error lo dispare).
   - Botón submit **loading**: spinner SVG inline + `disabled`.
   - Botón submit **disabled** si campos requeridos vacíos (validación visual, no formato real email/tel).
   - Mecanismo dual:
     - Query: `?error=field|submit|…` (valores tipados; allowlist en types).
     - Flags tipados en fixtures `data/auth-pages*` (p. ej. `forceFieldError`, `forceSubmitError`, `forceLoading` o shape equivalente explícita).
   - Precedencia: documentar en código/comments mínimos — query puede overridear flags de mock para preview; ambos deben poder forzar el mismo resultado visual.

8. **Feature folder** `src/features/auth-pages/components/` con al menos:
   - `auth-layout.tsx` (AuthLayout)
   - `marketing-panel.tsx` (MarketingPanel)
   - `password-input.tsx` (PasswordInput)
   - `phone-input.tsx` (PhoneInput)
   - forms de login/register (archivos dedicados o equivalentes kebab-case)
   - logo wrapper (componente/wrapper que apunta a `/brand/logo.jpeg`)
   - kebab-case archivos → export PascalCase.

9. **Mocks tipados**
   - `data/auth-pages.types.ts` + `data/auth-pages.ts`.
   - Slides del MarketingPanel + lista de países (allowlist; Bolivia +591 presente y **default**).
   - Flags de error/loading tipados.
   - Tipos en inglés; campos inciertos → `null`. Fuente única: **prohibido** segunda lista de slides/países hardcodeada en componentes.

10. **Header shop**
    - En `src/features/shop-home/components/store-header.tsx`: ambos enlaces «Login» (desktop ~L101–106 y móvil ~L151–156) pasan de `href="#"` a `href="/login"` (o `<Link href="/login">`).
    - **No** refactor del Header; **no** agregar link Register salvo que ya exista placeholder (solo Login pedido).

11. **Conformidad visual / deps**
    - Tokens only: `brand` / `bg` / `surface` / `text` / `muted` / `action` + tipografía Sora (RootLayout).
    - Cero paleta verde / referencia externa; cero literales hex/rgb/hsl de producto en feature.
    - Sin deps UI nuevas (`package.json` intacto en deps); íconos **SVG inline** (cero emoji-como-ícono; cero lucide).

12. **Frontera sin auth runtime (no negociable en este ciclo)**
    - Cero cookies de sesión, `Session`, Server Actions de auth, Route Handlers de auth, DAL, bcrypt/argon2, middleware/proxy de auth, endpoints de login/register.
    - Submit = `preventDefault` (o botón sin red); estado loading/error solo local/mock.
    - Google = presentacional.

### Should

- Oficio CTA: `text-action` + `hover:brightness-125` / `active:brightness-90` + `focus-visible:outline-action`.
- Touch targets ≥ 24px en toggles ojo, select país, submit, dots.
- `data-testid` en: layout auth, marketing panel, login form, register form, password toggle, phone input, field error, submit error banner, submit button (para asserts estructurales).
- Semántica: un solo `h1` por page; labels asociados a inputs; teclado operable en dots/toggle password.
- Carrusel: pausa en hover/focus (oficio HeroCarousel) si no complica el Must.

### Could

- Link «¿Olvidaste…?» a stub page futura (sigue Won't de forgot real).
- Más países en allowlist (siempre mock tipado).
- Microcopy adicional en subtítulos de slides.

### Won't

- Auth real / sesión / cookies / roles / JWT / CSRF / rate limit de login.
- API, DAL, Server Actions, Route Handlers, middleware, bcrypt.
- Validación de formato real de email/teléfono (solo vacío + errores forzados).
- OAuth Google funcional.
- Forgot-password real / reset flow.
- Token CSS `danger` / rojo nuevo.
- Instalar Vitest / Playwright / Jest (**opt-out prototipo**).
- Editar `ShopLayout`, `RootLayout`, `globals.css` (tokens), admin, deploy/schema.
- Acoplar `HeroCarousel` o importar `RequiredFieldsForm` (solo imitar oficio).
- Dependencias UI nuevas.

## Disposición de flujos conectados

| Flujo (desde explore) | Disposición | Evidencia / plan |
|---|---|---|
| Rutas `/login`, `/register` + layout auth | **EN SCOPE** | Nacen bajo `(auth)/`; AC rutas + layout sin Header/Footer. Sin Vitest → deuda opt-out. |
| Feature `src/features/auth-pages/*` | **EN SCOPE** | AuthLayout, MarketingPanel, AuthPanel/forms, PhoneInput, PasswordInput, logo. AC Must + asserts. Caracterización Vitest = deuda (opt-out). |
| Mocks `data/auth-pages*` | **EN SCOPE** | Slides, países, flags error; tipado en build. |
| `StoreHeader` link Login | **EN SCOPE** | `href="#"` → `/login` (desktop + móvil). AC grep/assert; sin suite → deuda. |
| `ShopLayout` / pages shop (Home, PDP, categorías, pedido) | **FUERA DE SCOPE / no afectado** (salvo Header) | No se editan pages shop ni `ShopLayout`; solo `store-header.tsx` por el href Login. |
| `RootLayout` + tokens/Sora | **FUERA DE SCOPE / no afectado** | Solo consumo de tokens/clases; **sin** diff en `layout.tsx` / `globals.css`. |
| `HeroCarousel` / Home | **FUERA DE SCOPE / no afectado** | MarketingPanel es pieza nueva; **cero** import/edit de `hero-carousel.tsx`. |
| `RequiredFieldsForm` / PDP | **FUERA DE SCOPE / no afectado** | Solo patrón visual (`border-action` / `text-action` / `role="alert"`); **cero** import del form PDP. |
| Admin `/admin` | **FUERA DE SCOPE / no afectado** | Cero imports/edits bajo `(admin)/`. |
| Auth real (sesión, cookies, actions, DAL, middleware) | **FUERA DE SCOPE / no afectado** | Frontera explícita Won't; futuro = nivel 3 + 2º eje, **sin** opt-out. |
| Catálogo / checkout / pagos / pedidos | **FUERA DE SCOPE / no afectado** | Sin símbolos de dinero/pedidos. |
| Deploy / schema skill | **FUERA DE SCOPE / no afectado** | Pedido no los incluye. |

## Testing — escala y segundo eje

### Clasificación de flujos nuevos / tocados

| Flujo | Nivel | Justificación |
|---|---|---|
| Pages `/login` `/register` + AuthLayout composición | **1** | Presentación / routing. |
| Cableado `StoreHeader` Login → `/login` | **1** | Cambio de href. |
| MarketingPanel (autoplay, dots, reduced-motion, hidden móvil) | **2** | Estado local + a11y/tiempo UI. |
| PasswordInput (toggle visibilidad) | **2** | Estado local. |
| PhoneInput (país default +591, select) | **2** | Estado local + allowlist. |
| Forms (disabled vacío, loading, error field/submit forzados) | **2** | Lógica UI de estados. |

**Camino crítico (nivel 3):** ninguno en este ciclo — **no** hay auth runtime. El día del login real → nivel 3 + 2º eje; este opt-out **caduca**.

### Opt-out de harness de tests (declarado)

Prototipo UI **sin camino crítico cableado**. El DEV declara **Won't Vitest** + frontera sin auth runtime. Happy path verificable = **`npm run build` exit 0** + asserts estructurales abajo. Eso **no** cierra la escala nivel 2 de carrusel/inputs/forms: queda **deuda explícita** (ver 🛑).

### Segundo eje (camino crítico)

No hay flujo nivel 3 en scope. Señales ausentes (declaradas):

- sin concurrencia
- no cruza contrato HTTP (nadie externo consume API auth; HTML solo browser)
- no depende del tiempo de negocio (autoplay 3–4 s es UI cliente, no invariante de sesión/TTL)
- no muta invariante de dinero/estado en runtime

### Propiedades del cambio (explore) → criterios derivados

- **Recurrente:** no — N/A.
- **Consumidor externo:** no — N/A (sin OpenAPI ni paridad).
- **Volumen que crece:** fixtures N fijo (slides ~3–4; países allowlist chica). Criterio: slides y países viven **solo** en `data/auth-pages.ts`; no segunda lista en componentes.

## Criterios de aceptación (verificables)

1. **Rutas:** existen `src/app/(auth)/login/page.tsx` y `src/app/(auth)/register/page.tsx`; URLs públicas `/login` y `/register` (route group no aparece en URL).
2. **Layout auth:** existe `src/app/(auth)/layout.tsx`; **no** importa `StoreHeader` ni `StoreFooter`; usa `min-h-screen` o `min-h-dvh`.
3. **Grid desktop:** markup del layout/composición incluye `lg:grid-cols-[1.2fr_1fr]` (o clase equivalente 1.2fr/1fr documentada en el mismo archivo).
4. **MarketingPanel móvil:** el panel (o su wrapper) tiene clase que lo oculta bajo `lg` (`hidden lg:flex` o `hidden lg:block`); verificable por grep en el componente.
5. **MarketingPanel contenido:** ≥3 slides tipados con copy de ahorro / recarga instantánea / historial; autoplay con intervalo en rango **3000–4000 ms**; dots presentes en markup desktop; imagen a sangre + overlay; respeta `prefers-reduced-motion` (sin autoplay cuando reduced).
6. **Logo:** AuthPanel/logo wrapper referencia `public/brand/logo.jpeg` (path `/brand/logo.jpeg`).
7. **Login copy/controles:** título «Iniciar sesión»; subtítulo con «PlayNexStore»; botón Google outline; divisor «o con tu correo»; Email; PasswordInput con toggle; link olvidaste; submit full width; `<Link href="/register">`; footer Help Center y Soporte.
8. **Register copy/controles:** título «Registrarse»; Nombre; PhoneInput; Email; PasswordInput; submit; `<Link href="/login">`; mismo footer.
9. **PhoneInput:** default país Bolivia código `+591`; UI muestra bandera/código; opciones desde mock tipado de países.
10. **Estados:**
    - vacío → submit `disabled`;
    - loading (flag mock y/o query) → spinner + submit `disabled`;
    - `?error=field` (o flag mock) → al menos un campo con `border-action` + mensaje `role="alert"` / `text-action`;
    - `?error=submit` (o flag mock) → banner de error de submit visible.
11. **Errores duales:** types exportan allowlist de `error` query **y** flags de mock; ambos caminos documentados/usados en la feature (no solo uno).
12. **Sin token danger:** archivos de la feature **no** introducen `--color-danger` ni utilidades `danger`; errores usan `action`.
13. **Feature files:** existen bajo `src/features/auth-pages/components/` al menos AuthLayout, MarketingPanel, PasswordInput, PhoneInput, forms login/register, logo wrapper (nombres de archivo kebab-case).
14. **Mocks:** existen `data/auth-pages.types.ts` y `data/auth-pages.ts` con slides + países + flags tipados.
15. **Header Login:** en `store-header.tsx`, los dos «Login» apuntan a `/login` (cero `href="#"` restante en esos controles Login).
16. **Tokens / deps:** feature + pages auth sin hex/rgb/hsl de producto; `package.json` sin deps UI nuevas; SVG inline only.
17. **Frontera runtime:** diff del ciclo **no** agrega middleware de auth, cookies de sesión, Server Actions/Route Handlers de auth, DAL, ni hashing de passwords.
18. **Submit mock:** handlers de form hacen `preventDefault` (o equivalente sin `fetch`/action); sin red.
19. **Google:** botón presente y no dispara OAuth/redirección real a proveedor.
20. **Sin chrome shop en auth pages:** pages `(auth)` no importan `StoreHeader`/`StoreFooter`.
21. **Build:** `npm run build` termina con exit code 0.
22. **Asserts estructurales (verify):** existencia de rutas/archivos Must + strings/clases clave (`Iniciar sesión`, `Registrarse`, `PlayNexStore`, `+591`, `hidden lg:`, `border-action`, `role="alert"`, links `/login`↔`/register`, Header `/login`) comprobables por lectura/grep en verify.

## 🛑 El pedido tal cual deja deuda

- **Falta / se saltea:** suite Vitest nivel 2 (carrusel 3–4 s / reduced-motion / hidden móvil; PasswordInput; PhoneInput +591; disabled vacío; errores query+flags; loading) | **Costo después:** regresiones UI silenciosas | **Para cerrarlo bien:** runner + tests de bordes de islas cliente.
- **Falta / se saltea:** validación de formato email/tel real | **Costo después:** UX engañosa hasta auth real | **Para cerrarlo bien:** validación en frontera al cablear auth (nivel 3).
- **Falta / se saltea:** submit/OAuth/forgot reales | **Costo después:** pantallas callejón presentacional | **Para cerrarlo bien:** ciclo auth runtime (sesión, rate limit, CSRF/cookies según señales) **sin** opt-out.
- **Falta / se saltea:** token `danger` dedicado (pedido «rojo») | **Costo después:** errores visualmente iguales a CTA `action` | **Para cerrarlo bien:** si el diseño lo exige, agregar token en foundation + Conformidad; **este ciclo = opción A aceptada**.
- **Falta / se saltea:** globs en `.cursor/sdd.paths.json` para `**/features/auth-pages/**` y route group `(auth)` (hoy solo `features/auth/**` y `app/**/auth/**`) | **Costo después:** ediciones fuera de esta spec-aprobada podrían no disparar gate por glob literal | **Para cerrarlo bien:** ampliar señales al archivar o al cablear auth real. **Paths en scope de esta spec** siguen cruzando el diff del feature.

**Disposición pedida por el DEV:** dejar Vitest / validación formato / auth runtime / token danger / señal paths como **deuda explícita / Won't / diferida**. El checkpoint de aprobación de esta spec confirma esa elección.

¿Lo cerramos bien, o lo dejo como deuda explícita? → **Deuda explícita** (DEV ya selló dirección «ok»).

## Deuda explícita

| Ítem | Estado | Nota |
|---|---|---|
| Suite Vitest / tests nivel 2 | **Aceptada (prototipo)** | Opt-out DEV; verify = build + asserts. |
| Validación formato email/tel | **Aceptada** | Solo vacío + errores forzados. |
| Submit mock (`preventDefault`), sin red | **Aceptada** | Frontera sin auth runtime. |
| Google button visual only | **Aceptada** | Sin OAuth. |
| Forgot password → `#` o stub | **Aceptada** | Documentado; sin flujo reset. |
| Token CSS `danger` / rojo nuevo | Won't | Opción A `action` aprobada. |
| Auth runtime (cookies, Session, Actions, DAL, bcrypt, middleware, endpoints) | Won't | Frontera explícita; futuro nivel 3. |
| Señal `sdd.paths.json` auth-pages / `(auth)` | Diferida | Globs actuales apuntan a `auth` literal; naming `auth-pages` deliberado. |
| Acoplar HeroCarousel / shared inputs a `src/components/` | Won't | Rule of Three; viven en feature. |

## Paths en scope

- `src/app/(auth)/layout.tsx`
- `src/app/(auth)/login/page.tsx`
- `src/app/(auth)/register/page.tsx`
- `src/features/auth-pages/components/**`
- `src/features/auth-pages/lib/**`
- `data/auth-pages.ts`
- `data/auth-pages.types.ts`
- `src/features/shop-home/components/store-header.tsx`

> `ShopLayout`, `RootLayout`, `globals.css`, `HeroCarousel`, `RequiredFieldsForm`, admin y deploy **explícitamente fuera** del diff permitido. Glob de más = ruido.

📚 Referencias cargadas: [constitution-codigo.mdc, constitution-fases.mdc, specs/auth-pages/explore.md, specs/_done/shop-home/spec.md (plantilla), specs/category-listing/spec.md (plantilla), sdd.readproof.json, frontend-reference/design-language (conformidad tokens), required-fields-form.tsx (oficio error)]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-01 sha256:ded7d0200cde
