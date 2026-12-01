# Auth en Next — dónde se decide qué

> Política (IDOR/BOLA, rol por función, eventos de seguridad logueados): constitución + `backend-reference/references/security.md`. Acá solo dónde vive cada chequeo en Next.

## Tres capas, una sola que decide

| Capa | Qué hace | Qué NO hace |
|---|---|---|
| `proxy.ts` | Chequeo **optimista**: ¿hay cookie de sesión? → redirect a login. Headers de seguridad. Filtrado grueso | Autorizar. Nunca es la única barrera |
| Server Component / action / route | Obtiene la sesión y la pasa al DAL | Decidir permisos con `if` sueltos repetidos |
| DAL (`server-only`) | **Decide**: ESTE usuario puede ESTE recurso. Devuelve DTO | — |

Motivo de no confiar en el proxy: cada entry point de Next (página, action, route) es invocable por separado, y la autorización tiene que estar en un borde que TODOS atraviesan (OWASP Next.js Cheat Sheet). Precedente concreto: CVE-2025-29927 permitió saltear el middleware en versiones afectadas — quien autorizaba solo ahí quedó abierto.

## proxy.ts (Next 16)

- Next 16 renombró `middleware.ts` → `proxy.ts` (export `proxy`), corre en **Node.js** por defecto. `middleware.ts` sigue funcionando pero deprecado: en proyecto existente, migrarlo es cambio de alcance (codemod `@next/codemod`), no "de paso".
- Corre en cada request que matchea el `matcher`: nada de queries a BD ni llamadas lentas ahí. Acotá el `matcher` (excluí `_next/static`, imágenes, assets).

## Sesión

- Cookie `HttpOnly` + `Secure` + `SameSite` — nunca token en localStorage (ya es señal del gate en los presets).
- Server Actions tienen protección CSRF por comparación de Origin/Host del framework; Route Handlers que mutan con cookies NO: aplican los controles situacionales de la constitución (CSRF).
- Proveedor de auth (Auth.js, Clerk, Better Auth, propio): decisión de un solo sentido → ADR (`templates/adr.md`). No se elige por moda; se elige por: ¿necesitamos orgs/SSO?, ¿self-hosted obligatorio?, ¿ya existe auth en el backend Nest? (si existe, Next consume esa sesión, no crea otra).

## Tests obligatorios (constitución → Tests de seguridad)

Invocar la action/route **directo** (sin UI) con: sin sesión, sesión de otro usuario (IDOR), rol insuficiente. Los tres deben fallar. Un test que solo pasa por la UI no prueba authz.
