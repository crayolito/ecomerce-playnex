# STATUS — specs/cuenta

> Feature: Cuenta del cliente + verificacion de correo + recuperacion de contrasena
> Proyecto: PlayNexStore ecommerce · Fecha: 2026-12-03
> Fase: SOLO SPECS + enmienda corta correo/captcha.
> Aprobacion DEV: PENDIENTE · Gate sin sellar (sdd-gate.mjs approve NO se ejecuto).

---

## 1. Estado de los artefactos

| Artefacto | Path | Estado | Contenido |
|---|---|---|---|
| Explore | specs/cuenta/explore.md | escrito + enmienda | Schema real, Acceso, front mock, blast radius, riesgo ALTO, Gmail SMTP + Turnstile cerrados |
| Spec | specs/cuenta/spec.md | escrito + enmienda 3 | D1-D15, E1-E2, MoSCoW, AC (AC-S6 con headers delegados), diferidos, NO VERIFICADO |
| Design | specs/cuenta/design.md | escrito + enmienda 3 | DDL 0010, puerto correo (Gmail), Turnstile siteverify, §11.2 con proxy de Storefront |
| Tasks | specs/cuenta/tasks.md | escrito + enmienda 3 | U0-U14 (+U0.10 headers, U4/U5 con evidencia de headers), preflight Turnstile/Gmail, tests captcha |
| Status | specs/cuenta/STATUS.md | este archivo | Cierre + tabla de cruce correo/captcha |

No se escribio codigo de aplicacion. Sin cambios en package.json, schema.sql, .cursor/, Dokploy, ni specs fuera de checkout+cuenta.

---

## 2. Decisiones fijadas (detalle en spec.md)

| # | Decision | Estado |
|---|---|---|
| D1 | Login sin verificar permitido; verificacion gatea solo vinculo pedidos invitado | Fijada |
| D2 | Cambio de correo diferido (#1) | Fijada |
| D3 | Giftcards = contenido digital entregado de items own_stock/provider_code/provider_topup completed | Fijada |
| D4 | Registro entra en scope; reusa primitivas de Acceso | Fijada |
| D5 | Reset: revokeAllSessions + sesion nueva | Fijada |
| D6 | Cambio password: revoca todas menos la actual (revokeAllSessionsExcept) | Fijada |
| D7 | Tokens en user_tokens (0010), no en sessions | Fijada |
| D8 | Politica password 8..128, sin composicion | Fijada |
| D9 | Envio de correo post-commit, nunca en TX | Fijada |
| D10 | Registro no auto-loguea: 202 { ok: true } sin cookie | Fijada |
| D11 | Correo = Gmail SMTP sobre TransactionalEmail; captcha = Cloudflare Turnstile | Fijada (enmienda) |
| D12 | Registro: `assertRegistrationAllowed` (Antifraude) **antes** de Argon2/INSERT; `recordRegistrationFacts` **post-commit** | Fijada (enmienda 2026-12-08) |
| D13 | Reset/complete: `assertLoginAllowed` dentro de la TX, **antes** de `createSession`; deny ⇒ rollback (sin cookie) | Fijada (enmienda 2026-12-08) |
| D14 | V9 giftcards: reveal autorizado con `canRevealOrderContent` de Entrega, **sin** filtro propio | Fijada (enmienda 2026-12-08) |
| D15 | Orden de apply: V1–V8, V10, V12 primero; **V9 y V11** después de que Entrega cierre content-envelope + chat | Fijada (enmienda 2026-12-08) |

---

## 3. Riesgos y puntos de atencion

| # | Riesgo | Mitigacion |
|---|---|---|
| R1 | Account takeover via reset | Token 32 bytes, hash BD, TTL 30 min, un solo uso, generico, revoke-all, mutation |
| R2 | Consumo por escaner de correo | Confirmacion POST; render no consume |
| R3 | IDOR/BOLA en lecturas | Filtro session.userId; RESOURCE_NOT_FOUND |
| R4 | Fuga contenido entregado | Listado sin contenido; reveal on demand; no-store |
| R5 | Cache compartida | force-dynamic + no-store |
| R11 | Rutas con token sin `no-referrer`/`no-store` (enmienda 3) | Dependencia de Storefront: `/verificar-correo` y `/recuperar-contrasena` van al matcher de su `src/proxy.ts` (AC-SF-18); Cuenta **no** crea middleware propio. Test HTTP en HTML y `?_rsc=` (U0.10/U4/U5) |
| R6 | Llamada externa en TX | Envio post-commit |
| R7 | Puerto TransactionalEmail sin codigo | Firma alineada; mapper; RECONCILIAR |
| R8 | Tocar Acceso | Solo agrega revokeAllSessionsExcept |
| R9 | Gmail SMTP (topes, app password, entregabilidad) | Riesgo aceptado; diferido #2 |
| R10 | Registro sin puerto de borde (multicuenta por IP/fingerprint) | `assertRegistrationAllowed` antes de Argon2/INSERT; deny ⇒ `ACCESS_NOT_ALLOWED` sin usuario ni token |

---

## 4. Diferidos (3 / maximo 3)

| # | Item | Motivo | Fase duena | Disparador |
|---|---|---|---|---|
| 1 | Cambio de correo | Sub-flujo completo | cuenta (ciclo 2) | Pedido explicito del DEV |
| 2 | Migrar Gmail SMTP a proveedor transaccional (Postmark/Resend/SES) | Gmail no es transaccional: tope 500/2000 msgs/dia, app password, entregabilidad debil | ops + cuenta | Volumen cerca del tope, fallos repetidos de enlaces, o pedido DEV |
| 3 | Vinculo masivo/retroactivo de pedidos de invitado | Bulk necesita criterio anti-abuso | checkout | Definicion de Link/claim en Checkout |

Sin mas diferidos.

---

## 5. Preguntas abiertas / NO VERIFICADO

| ID | Pregunta | Estado | Dueno |
|---|---|---|---|
| Q-CHECKOUT-EMAIL-PORT | Firma alineada en specs; codigo del puerto aun no existe | NO VERIFICADO (codigo) | Checkout / apply |
| Q-CHECKOUT-LINK-CLAIM | Contrato Link/claim y EMAIL_NOT_VERIFIED | NO VERIFICADO | Checkout |
| Q-MIGRATION-0009 | Slot 0009 sin asignar | NO VERIFICADO | DEV |
| Q-ORDERS-CURRENCY | orders.currency BOB\|USD (Checkout 0004) | NO VERIFICADO | Checkout |
| Q-ENTREGA-FLATTEN-EXPORT | Si `flattenForView` **y** `canRevealOrderContent` de Entrega son importables | **CERRADO en specs** (routes fijas en Entrega: `content-envelope.ts` + `access-policy.ts`); en apply se verifica el export | Entrega / apply |
| Q-ACCESO-HTTP-LOGIN | **`src/app/api/auth/` no existe**: no hay Route Handler ni Server Action de login; `/login` es UI mock | **NO BLOQUEANTE** (reset usa `createSession`; `/cuenta` usa `getSession`) | Acceso |
| Q-ANTIFRAUDE-EDGE-ORDER | Orden de los puertos de borde (`assertRegistrationAllowed` pre-hash, `assertLoginAllowed` pre-`createSession`) | **VERIFICADO en repo** (firmas en `src/features/antifraud/application/*`) | Antifraude / apply |

Resueltas (quitadas): Q-EMAIL-VENDOR, Q-TURNSTILE-KEYS.

Nombres env Turnstile site/secret = NO VERIFICADO (tabla de cruce; no es pregunta abierta de vendor).

---

## 6. Desalineaciones / reconciliaciones

1. Checkout — firma TransactionalEmail alineada; codigo aun no existe → RECONCILIAR en apply.
2. Checkout recover — comparte Turnstile; modulo unico.
3. Entrega-chat — reusa flattenForView y la superficie `/cuenta/soporte-garantias`; **`/chat/[id]` no existe** (enmienda 2).
4. Pagos — billetera solo lectura.
5. Acceso — unico cambio aditivo: revokeAllSessionsExcept. **Verificado 2026-12-08:** use cases `login`/`createSession`/`getSession`/`revokeAllSessions` existen; **no** existe transporte HTTP de login (`src/app/api/auth/` ausente, `/login` mock) → deuda de Acceso, no bloqueante para Cuenta.
6. sdd.paths.json — falta senal features/cuenta (apply).
7. schema.sql canonico — no se actualiza en esta fase.
8. Deuda Acceso (rate-limit multi-replica) — sigue de Acceso.

---

## 7. Tabla de cruce final (correo + captcha · Checkout ↔ Cuenta)

| Tema | Valor cerrado |
|---|---|
| Correo | Gmail SMTP implementa el puerto TransactionalEmail. Envio post-commit (nunca en TX). Variables verificadas en .env.example: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS. From distinto de SMTP_USER = NO VERIFICADO. |
| Riesgo Gmail | Aceptado. Topes (ventana 24 h): 500 msgs (Gmail personal / Workspace trial) o 2000 (Workspace pago); 100 destinatarios por mensaje SMTP. SMTP_PASS = app password (2FA). Entregabilidad debil de enlaces verificacion/reset/credencial. Tipo de cuenta real = NO VERIFICADO. Fuentes: Google IMAP/SMTP docs (2026-11-03), limites Workspace. |
| Diferido migrar vendor | Diferido #2 de specs/cuenta: cambiar a Postmark/Resend/SES. Dueno ops + cuenta. Disparador: volumen cerca del tope, fallos repetidos de enlaces (rebote/spam), o pedido DEV antes de escalar. |
| Captcha | Cloudflare Turnstile. Modulo unico dueno Checkout: src/features/checkout/lib/turnstile/verify.ts. Endpoint: POST https://challenges.cloudflare.com/turnstile/v0/siteverify (secret + response; remoteip opcional). Fallo → CAPTCHA_FAILED (422). Superficies: Checkout guest create + recover; Cuenta registro + olvide contrasena. Nombres env site/secret = NO VERIFICADO; sin secret ⇒ falla cerrada, sin bypass. |
| Puerto | Firma de specs/cuenta/design.md §5, copiada en specs/checkout/design.md. Un solo puerto; Cuenta consume (mapper si hace falta; sin fork). |

---

## 8. Verificacion de la fase

| Check | Resultado |
|---|---|
| Solo specs/cuenta (+ specs/checkout en esta enmienda) | OK |
| package.json / db / schema.sql / .cursor / Dokploy intactos | OK |
| Gate sellado | NO (lo sella el DEV) |
| sdd-apply | NO (sesion nueva) |

---

## 9. Proximos pasos (fuera de esta sesion)

1. DEV revisa explore → spec → design → tasks y responde §5.
2. DEV aprueba y sella: node .cursor/scripts/sdd/sdd-gate.mjs approve specs/cuenta.
3. Sesion nueva de apply (U0 → U1).
4. Cierre: sdd-verify + mutation + STATUS con evidencia.

---

## 11. Enmienda (2026-12-08) — puertos de borde, orden de apply, V9

- **D12 (AC-G7/G8):** el registro llama `assertRegistrationAllowed` **antes** de Argon2 y del `INSERT` (deny ⇒ `ACCESS_NOT_ALLOWED` 403, sin usuario/token/correo) y `recordRegistrationFacts` **post-commit** (su fallo no revierte el alta). design §6.2/tasks U6.
- **D13 (AC-R7/R8):** `reset/complete` llama `assertLoginAllowed` dentro de la TX, **antes** de `createSession`; deny ⇒ rollback (token no consumido, hash sin cambiar, sin cookie). `request` nunca consulta el puerto de login.
- **D14 (AC-P6b):** el reveal de giftcards autoriza con `canRevealOrderContent(order, {kind:'user',userId})` de Entrega — sin `JOIN ... o.user_id` propio.
- **D15 (AC-PROC.2):** orden de apply V1–V8, V10, V12 primero; **V9 y V11 después** de que Entrega cierre content-envelope + chat (PR-9/PR-10). tasks §4.
- **Estado de Acceso (verificado):** use cases existen; sin transporte HTTP de login → deuda de Acceso, **no** bloqueante (reset usa `createSession`, `/cuenta` usa `getSession`).
- Aprobación DEV: **PENDIENTE**. Gate: **sin sellar**. Sin `Co-authored-by`, sin `--no-verify`.

---

## 13. Enmienda 2 (2026-12-08) — WhatsApp no es canal, recorte de UI, WalletDTO

- **E1 (AC-P8, AC-P10):** `/cuenta/*` **no** tiene canal WhatsApp. El WhatsApp es solo dato de contacto del reembolso del invitado (Entrega-Chat, E.164, visible solo en Admin ORD, purgado a 30 días, `Q-REFUND-GUEST-CONTACT` ya resuelta) y `store_settings.support_whatsapp` visible en `/pedido` y `/soporte`. Corregidas `spec.md` (~6, ~79, V11, Won't, AC-P8), `design.md` §10.6 y §16.
- **E2 (AC-P7, AC-P10):** se **retiran de la UI** recarga de billetera, 2FA, avatar y el mock de “crear ticket”; **crear ticket queda fuera de alcance** (la creación de solicitudes es de Entrega-Chat). La billetera consume `WalletDTO` (`balance` **string** + `ledger[]`) — `design.md` §10.5. Nueva unidad **U14b** (retiro de UI) y U10/U11 actualizadas; matriz §3 y pronóstico §5 alineados.
- Sin cambios en `/chat/[id]`: esa ruta **no existe** tras la enmienda 1h; `/cuenta/soporte-garantias` abre el detalle en la superficie de Entrega-Chat (U11).
- Aprobación DEV: **PENDIENTE**. Gate: **sin sellar**.

---

## 14. Enmienda 3 (2026-12-08) — headers de rutas con token

- **C1 (AC-S6, AC-V6, §Dependencias, design §7.3/§11.2):** `/verificar-correo` y `/recuperar-contrasena` (el reset vive ahí; no hay `/reset`) se agregan al matcher del **único `src/proxy.ts` de Storefront** (`/verificar-correo/:path*`, `/recuperar-contrasena/:path*`), que emite `Cache-Control: no-store` + `Referrer-Policy: no-referrer` en HTML y RSC. Cuenta **no** crea `middleware.ts`, ni `headers()` en `next.config.ts`, ni declara `headers` como segment config (no existe; se retiró de design §7.3).
- **Dependencia declarada:** Storefront es dueño del archivo; Cuenta solo verifica el matcher y que su página no pise headers. Si falta, `BLOQUEADO-U7-U8-headers` (U0.10), sin mecanismo alternativo.
- **Tensión declarada:** estas rutas llevan el token en **query string** (link del correo), a diferencia del token-en-segmento de `/pedido`; se compensa con `no-referrer`, matcher propio y prohibición de loguear el query string.
- Aprobación DEV: **PENDIENTE**. Gate: **sin sellar**.

---

## 12. Lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Referencias: specs/cuenta/{explore,spec,design,tasks}.md, specs/checkout/{spec,design,STATUS}.md, .env.example.
