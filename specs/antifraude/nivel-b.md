# Nivel B — capas tempranas (ACTIVO)

> Feature: `antifraude` · Documento del nivel B integrado a la fase.  
> Fecha: 2026-12-03 (enmienda)  
> **Estado: ACTIVO** — Must de `spec.md` / `design.md` / `tasks.md` / migración `0006`.  
> Origen de ideas: capas 1–2 de Vemper (`docs/referencia/antifraude-vemper.md`). Adaptar a PlayNex; no copiar Nest module ni FingerprintJS a ciegas.  
> KYC con documentos y DevTools detection: **FUERA**.

---

## Activación

Confirmado por stakeholders (enmienda 2026-12-03): el nivel B **entra** completo (B1–B4).  
Ya no es condicional ni diferido. Tasks de implementación viven en `tasks.md` (U1 DDL + U4 bordes + U6 admin listas).

---

## Qué incluye

### B1 — Lista negra de IP

- Tabla `antifraud_blocked_ips` (inet, reason, created_by, created_at).  
- Check en **registro, login, checkout guest y checkout cuenta**.  
- Gate post-pago: si `orders.created_ip` está listada → fuerza `retencion`.  
- Admin CRUD. Evento append-only de bloqueo (sin body de password).  
- Rate limit + authz admin.  
- Toggle `block_ip_enabled` (default off).

### B2 — Correos desechables

- Tabla `antifraud_blocked_domains` (dominio citext).  
- Toggle `block_disposable_email_enabled`.  
- Rechazo en **registro** y **checkout guest** si el dominio está listado.  
- Login **no** revalida el correo ya aceptado.  
- Gate: dominio del correo del pedido listado → fuerza `retencion`.  
- Error genérico `ACCESS_NOT_ALLOWED` (sin filtrar enumerativo abusivo).

### B3 — Límites multi-cuenta

- Caps editables: `max_accounts_per_ip_24h` (default **3**), ventana `multi_account_window_hours` (default **24**); `max_accounts_per_fingerprint` (default **1**).  
- Multi-IP: evaluación **solo en registro** (ahí nace la cuenta).  
- Observaciones en `registration_ip_observations` (purgables).  
- Señales admin: grupos IP → cuentas (solo admin).

### B4 — Fingerprint de dispositivo

- Cliente envía header `X-Device-Fingerprint`; servidor **hashea** SHA-256 y **nunca** confía como única frontera.  
- Persistencia `user_device_fingerprints` (hash, user_id, first/last seen) — **sin** UA/país.  
- Contexto checkout: `checkout_device_context` (order_id + hash).  
- Dónde: registro, login, checkout guest.  
- Toggle off → header ausente no bloquea. Toggle on → header ausente **rechaza**.  
- Invitado: si el hash ya alcanzó el tope de cuentas → rechazo checkout.  
- Dependencia: verificar `@fingerprintjs/fingerprintjs` (o API real) en **apply** antes de `package.json`; sin stub ni versión inventada en specs.

---

## Combinación con el gate A

| Momento | Efecto |
|---|---|
| Borde (registro/login/checkout) | Deny → no hay pedido pagado; code genérico; evento interno |
| Gate post-pago | Hit duro (IP / dominio / fingerprint tope) → `hardHold` → outcome `retencion` (gana a bandas) |
| Puntos | Controles B **no** suman puntos por default (knobs nacen en 0) |
| Fallo I/O listas | Borde: rechazar + alerta. Gate: fail-closed retención |

Nivel B **añade** fricción temprana; **no** reemplaza el puntaje A.

---

## Qué NO entra aunque B esté activo

- DevTools detection.  
- PayPal mismatch.  
- KYC documental.  
- Antifraude de referidos.  
- Cambiar el núcleo de puntaje A (salvo knobs ya editables).  
- Mailer de alerta (alerta = cola + audit + log).

---

## Privacidad (resumen)

- No copiar email/IP/hash a `fraud_decisions` ni a meta de eventos.  
- Purga: observaciones IP fuera de ventana; fingerprints de users soft-deleted; contexto checkout post-terminal o expire/cancel sin decisión.  
- Listas admin: delete explícito + audit (+ dump si agente).  
- Cliente nunca ve score, razones ni fingerprint.

Detalle: `design.md` §PII + `spec.md` Must #15.

---

## Migración

Misma `0006_antifraude.sql` que el nivel A (tablas B incluidas). Orden: … → Pagos `0005` → Antifraude `0006`.

---

📚 Referencias: [antifraude-vemper.md capas 1–2, explore/spec/design enmienda, constitution seguridad, data-safety, error-contract]
