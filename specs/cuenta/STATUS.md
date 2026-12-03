# STATUS — `specs/cuenta`

> Feature: **Cuenta del cliente + verificación de correo + recuperación de contraseña**
> Proyecto: PlayNexStore `ecommerce` · Fecha: 2026-12-03
> Fase ejecutada: **SOLO SPECS** (`explore → spec → design → tasks → STATUS`).
> **Aprobación DEV: PENDIENTE** · **Gate sin sellar** (`sdd-gate.mjs approve` NO se ejecutó).

---

## 1. Estado de los artefactos

| Artefacto | Path | Estado | Contenido |
|---|---|---|---|
| Explore | `specs/cuenta/explore.md` | ✅ escrito | Schema real, código de Acceso, front mock, blast radius, riesgo ALTO, NO VERIFICADO |
| Spec | `specs/cuenta/spec.md` | ✅ escrito | Problema, D1–D10, MoSCoW, AC verificables por flujo, códigos, rate limits, DTO allowlist, diferidos, NO VERIFICADO |
| Design | `specs/cuenta/design.md` | ✅ escrito | DDL exacto `0010`, dominio de tokens, puerto de correo, TX boundaries, contratos, queries, seguridad, testing/mutation |
| Tasks | `specs/cuenta/tasks.md` | ✅ escrito | U0–U14, matriz de migración, mapa tarea→AC, PRs encadenados, pronóstico |
| Status | `specs/cuenta/STATUS.md` | ✅ este archivo | Cierre de la fase y traspaso a apply |

**No se escribió código de aplicación.** Sin cambios en `package.json`, `schema.sql`, `.cursor/`, Dokploy, ni en specs vecinas.

---

## 2. Decisiones fijadas (detalle en `spec.md`)

| # | Decisión | Estado |
|---|---|---|
| D1 | **Login sin verificar permitido**; la verificación gatea sólo el vínculo de pedidos de invitado (banner persistente) | Fijada |
| D2 | **Cambio de correo diferido** (#1) | Fijada |
| D3 | **Giftcards = contenido digital entregado** de ítems `own_stock`/`provider_code`/`provider_topup` de pedidos `completed` | Fijada |
| D4 | **Registro entra en scope** como disparador de la verificación; reusa primitivas de Acceso | Fijada |
| D5 | Reset de contraseña: `revokeAllSessions` + **sesión nueva** | Fijada |
| D6 | Cambio de contraseña: revoca **todas menos la actual** (`revokeAllSessionsExcept`) | Fijada |
| D7 | Tokens en tabla nueva `user_tokens` (`0010`), no en `sessions` | Fijada |
| D8 | Política de contraseña: **8..128**, sin composición | Fijada |
| D9 | Envío de correo **post-commit**, nunca en TX | Fijada |
| D10 | **Registro no auto-loguea**: `202 { ok: true }` uniforme (sin cookie) para no romper la anti-enumeración | Fijada |

---

## 3. Riesgos y puntos de atención

| # | Riesgo | Mitigación en el diseño |
|---|---|---|
| R1 | **Account takeover** vía reset (token débil, enumeración, reuso) | Token 32 bytes, hash en BD, TTL 30 min, un solo uso atómico, respuesta genérica, revoke-all, mutation |
| R2 | **Consumo por escáner de correo** (link GET) | La confirmación es **POST** desde una página con botón; el render no consume (AC-V3) |
| R3 | **IDOR/BOLA** en 6 lecturas de cuenta | Toda query filtra por `session.userId`; ajeno ⇒ `RESOURCE_NOT_FOUND`; tests por fila |
| R4 | **Fuga de contenido entregado** (códigos) en listado/caché/logs | Listado sin contenido; reveal on demand; allowlist de Entrega; `no-store`; sin logs |
| R5 | **Caché compartida** sirviendo datos de otro usuario | `force-dynamic` + `no-store`; prohibido `'use cache'`/`revalidate` |
| R6 | **Llamada externa dentro de TX** (correo) | Envío post-commit; fallo no revierte el token |
| R7 | **Puerto `TransactionalEmail` inexistente** | Se consume la forma documentada; mapper; **RECONCILIAR** (no fork) |
| R8 | **Tocar Acceso** | Único cambio: se **agrega** `revokeAllSessionsExcept` a `src/lib/session/revoke-all-sessions.ts` (aditivo, sin cambiar firmas existentes ni `getSession`) |

---

## 4. Diferidos (3 / máximo 3)

| # | Ítem | Motivo | Fase dueña | Disparador |
|---|---|---|---|---|
| 1 | Cambio de correo | Sub-flujo completo (verificar correo nuevo + confirmación dual + impacto en pedidos vinculados) | `cuenta` (ciclo 2) | Pedido explícito del DEV |
| 2 | Adapter real del proveedor de correo | Vendor sin decidir y sin credenciales; el puerto aísla | ops + `cuenta` | Decisión DEV del vendor |
| 3 | Vínculo masivo/retroactivo de pedidos de invitado | El mecanismo de Checkout vincula por pedido; el bulk necesita criterio anti-abuso | `checkout` | Definición de `Link`/`claim` en Checkout |

Sin más diferidos. Ninguno bloquea el mecanismo (el puerto permite probar con doble y el vínculo por pedido funciona cuando Checkout lo entregue).

---

## 5. Preguntas abiertas / NO VERIFICADO

| ID | Pregunta | Estado | Dueño |
|---|---|---|---|
| `Q-CHECKOUT-EMAIL-PORT` | Firma exacta de `TransactionalEmail` (no existe en el repo) | NO VERIFICADO | Checkout / apply |
| `Q-CHECKOUT-LINK-CLAIM` | Contrato del `Link`/`claim` de pedidos de invitado y `EMAIL_NOT_VERIFIED` | NO VERIFICADO | Checkout |
| `Q-EMAIL-VENDOR` | Postmark / Resend / SES + credenciales | NO VERIFICADO | DEV |
| `Q-TURNSTILE-KEYS` | Site/secret keys | NO VERIFICADO | DEV / ops |
| `Q-MIGRATION-0009` | Slot `0009` sin asignar | NO VERIFICADO | DEV |
| `Q-ORDERS-CURRENCY` | `orders.currency` BOB\|USD (depende de Checkout `0004`) | NO VERIFICADO | Checkout |
| `Q-ENTREGA-FLATTEN-EXPORT` | Si `flattenForView` de Entrega es importable | NO VERIFICADO | Entrega |

Ninguna se inventó: se documentaron como tareas de verificación en U0.

---

## 6. Desalineaciones / reconciliaciones (no se editaron specs vecinas)

1. **Checkout** — su `spec.md`/`design.md` anuncian `TransactionalEmail`, Turnstile y `Link`, pero el código no existe y el puerto no está definido en el repo. Esta feature lo **consume** y deja RECONCILIAR documentado. No se duplica el puerto ni el vínculo.
2. **Checkout `recover`** — comparte Turnstile y respuesta genérica. Si su contrato final difiere, se adapta el mapper de solicitud (no se copia lógica).
3. **Entrega-chat** — se reusa el descifrado + `flattenForView` y la ruta `/chat/[id]`. Esta feature **no** reimplementa chat ni entrega.
4. **Pagos** — billetera en **solo lectura**; sin recarga ni mutación de saldo. No se toca la lógica de Pagos.
5. **Acceso** — se cierran sus deudas (verificación, recuperación, cambio de password con revocación). Único cambio aditivo: `revokeAllSessionsExcept` en `src/lib/session/revoke-all-sessions.ts`. **No** se modifica `getSession`, `login`, `cookie` ni TTLs. Se recomienda que el dueño de Acceso revise ese archivo en el PR-3.
6. **`sdd.paths.json`** — falta la señal `**/features/cuenta/**`. No se edita en SOLO SPECS; se agrega en el PR-1 de apply (el gate igual dispara por `db/migrations/**`).
7. **`schema.sql` canónico** — no se actualiza en esta fase (dump regenerado = chore aparte).
8. **Deuda de Acceso (rate-limit multi-réplica)** — sigue siendo de Acceso; esta feature usa el mismo `Map` in-process y **no** la resuelve.

---

## 7. Verificación de la fase

| Check | Resultado |
|---|---|
| Sólo se escribieron archivos en `specs/cuenta/` | ✅ |
| `package.json` intacto | ✅ |
| `db/` y `schema.sql` intactos | ✅ |
| `.cursor/` intacto | ✅ |
| Dokploy intacto | ✅ |
| Specs vecinas intactas | ✅ |
| Gate sellado | ❌ **NO** (correcto: lo sella el DEV) |
| `sdd-apply` ejecutado | ❌ **NO** (correcto: sesión nueva) |

### Cómo lo verifica el DEV

```bash
git status --porcelain          # sólo specs/cuenta/*
git diff --stat -- package.json db .cursor
npm run sdd:verify              # sin cambios de app, no debe romper
```

---

## 8. Próximos pasos (fuera de esta sesión)

1. DEV revisa `explore → spec → design → tasks` y responde las preguntas de §5.
2. DEV aprueba la spec y sella: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/cuenta`.
3. Sesión nueva de **apply**, empezando por **U0 (preflight)** y **U1 (migración)**.
4. Cierre: `sdd-verify` + mutation + `STATUS` con evidencia real.

---

## 9. Lectura

Lectura: `.cursor/rules/constitution-codigo.mdc` **2c261a0a**
Lectura: `.cursor/rules/constitution-fases.mdc` **e3160314**

📚 Referencias: `specs/cuenta/{explore,spec,design,tasks}.md`, `specs/acceso/{spec,design,tasks,archive}.md`, `specs/checkout/{spec,design,STATUS}.md`, `specs/pagos/{spec,design,STATUS}.md`, `specs/entrega-chat/{spec,design,STATUS}.md`, `db/migrations/{0001,0002}`, `src/lib/**`, `tests/acceso/**`.
