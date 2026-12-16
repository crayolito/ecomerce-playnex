# canonical-host-www — redirección www→apex e iconos iOS

Objetivo: redirigir `www.playnexstore.com` al dominio canónico (`https://playnexstore.com`) conservando ruta y query (la cookie de state de OAuth es host-only y el callback vive en el apex), y agregar `icon.png`/`apple-icon.png` de marca para iOS/Android. Branch: `main` · Runner: `node --test` (`tests/security/canonical-host.test.ts`) + `npm run sdd:verify` (zona sensible: gates + gatesSensibles).

Paths: src/proxy.ts, src/lib/security/canonical-host.ts, src/app/icon.png, src/app/apple-icon.png, tests/security/canonical-host.test.ts
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-16 sha256:95f38094a24e (sellado por agente; dev dijo: "si")

## Specs

- **S1** — Redirección canónica `www` → apex en el proxy.
  - Hecho actual: Traefik enruta `playnexstore.com` y `www.playnexstore.com` al mismo servicio (`passHostHeader: true`); la app responde 200 en ambos hosts y `NEXT_PUBLIC_APP_URL` es `https://playnexstore.com` (verificado en producción con el `redirect_uri` de Google). No existe redirección de host en `src/proxy.ts`.
  - Decisión: función pura `canonicalHostRedirectUrl` en `src/lib/security/canonical-host.ts` (sin dependencias nuevas) e invocación temprana en `src/proxy.ts` (antes de la puerta admin y del resto de headers):
    - Normaliza el host entrante (minúsculas, sin puerto). Solo redirige si empieza con `www.` y el resto (apex) coincide con el host de `NEXT_PUBLIC_APP_URL`; si la variable no está definida, el apex se deriva quitando `www.`; si el host de `NEXT_PUBLIC_APP_URL` no coincide ni con el host ni con el apex (dominio ajeno), no redirige (fail-closed).
    - Respuesta HTTP **308** con `Location: <origin de NEXT_PUBLIC_APP_URL><pathname><search>` (ej. `https://playnexstore.com/login?a=1`), preservando ruta y query y método; aplica a todas las rutas que cubre el matcher vigente (HTML y API, incluido `/api/auth/google/start`).
    - La respuesta conserva la correlación (`x-correlation-id` y `x-request-id`) y la única CSP Report-Only del proxy; el apex y hosts ajenos no se redirigen.
  - AC: `tests/security/canonical-host.test.ts`: `www` en `/login?x=1` → 308 `Location: https://playnexstore.com/login?x=1`; `www` en `/api/auth/google/start?intent=login` → 308 al apex; apex → sin redirect; `www.otro-dominio.com` → sin redirect; host con mayúsculas y puerto se normaliza; headers de correlación presentes; `POST` preserva método (308).
- **S2** — Iconos de marca para iOS/Android.
  - Hecho actual: solo existe `src/app/favicon.ico` (logo de marca) y `public/brand/logo.jpeg` (1254×1254).
  - Decisión: generar `src/app/icon.png` (512×512) y `src/app/apple-icon.png` (180×180) desde `public/brand/logo.jpeg`, sin tocar `favicon.ico` ni `layout.tsx`.
  - AC: en producción `/login` emite `<link rel="apple-touch-icon" ...>` y `<link rel="icon" ... type="image/png">`; `GET /icon.png` y `GET /apple-icon.png` devuelven 200 `image/png` con tamaño esperado; `/favicon.ico` sigue sirviendo el ICO de marca (sha256 de `src/app/favicon.ico`).

## Tasks

- [ ] T1 (S1, inline): helper puro + integración en `src/proxy.ts` + test RED/GREEN `tests/security/canonical-host.test.ts`.
- [ ] T2 (S2, inline): generar `src/app/icon.png` y `src/app/apple-icon.png` desde `public/brand/logo.jpeg`.
- [ ] T3 (S1-S2, inline): `npm run sdd:verify` (gates + gatesSensibles), commit, push, deploy Dokploy y verificación en producción; cerrar documento.

## Log

- **L1** (2026-12-16, dev): "si" — respuesta a la pregunta previa del agente: "¿Querés que también agregue `icon.png`/`apple-icon.png` para iOS, o que resuelva el redirect `www → apex`?": autoriza ambas.
