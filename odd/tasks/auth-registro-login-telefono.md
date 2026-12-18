# auth-registro-login-telefono — registro fácil, login a home, teléfono

Objetivo: quitar verificación de correo del registro (auto-login a `/`); cliente/revendedor post-login a `/`; admin a `/admin`; quitar +591 duplicado y anteponer dial code. Branch: `feat/auth-registro-login-telefono`. Runner: `npm run test:cuenta` + `test:acceso`.

Paths: src/features/auth-pages/**, src/features/cuenta/application/register-user.ts, src/app/(auth)/register/**, src/app/(auth)/login/**, tests/cuenta/**, odd/tasks/login-destino-por-rol.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-17 sha256:8adfc780001f (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido: registro fácil sin verificación de correo; al registrarse inicia sesión y va al home. Mantener `/verificar-correo` para tokens existentes.
- **S2** — Login: cliente/revendedor → `/`; admin → `/admin` (no a comprar). Actualizar `post-login-target.ts` y tests de destino por rol.
- **S3** — Teléfono: quitar span duplicado del dialCode; selector de país se mantiene; enviar número con dial code antepuesto.
- **S4** — Google sin cambios. No tocar turnstile. `Risk: item 2 (auth)`.

## Tasks

- [x] T1 — S1–S4 — delegated — hecho — Implementación + tests. `test:cuenta` 92/92; `typecheck` exit 0.

## Log

- L1 (2026-12-17): Plan autorizado «Implement the plan as specified» F7.
- L2 (2026-12-17): Implementación T1. Registro: `register-user` deja de emitir `email_verify`/mail de verificación; alta nueva rota sesión en la misma TX y `runRegisterAction` setea cookie + `redirectTo` `/` (DEFAULT_POST_LOGIN_PATH). Correo existente sigue enviando `account_exists` sin cookie. Form de registro: replace+refresh a `redirectTo`, sin «Revisá tu correo». Login destino: DEFAULT `/`. Teléfono: sin span duplicado; form antepone dial code. Google/turnstile intactos. Specs cerradas de `login-destino-por-rol.md` no tocadas (solo tests). Verificación: `npm run test:cuenta` 92/92; `auth-actions` 29/29; `npm run typecheck` exit 0. `Risk: item 2 (auth)`. Estado sigue abierta (sin commit / cierre).

- L3 (2026-12-17): Merge a main. Estado: cerrada.
