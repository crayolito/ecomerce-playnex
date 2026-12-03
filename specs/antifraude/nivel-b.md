# Nivel B — capas condicionales (NO activo)

> Feature: `antifraude` · Documento **separado** del nivel A.  
> Fecha: 2026-12-03  
> **Estado: INACTIVO** hasta confirmación explícita de stakeholders.  
> **No** hay tasks de implementación. **No** crear tablas/rutas/deps mientras esté inactivo.  
> Origen de ideas: capas 1–2 de Vemper (`docs/referencia/antifraude-vemper.md`). Adaptar a PlayNex; no copiar Nest module ni FingerprintJS a ciegas.

---

## Pregunta de activación

Ver `STATUS.md`: **¿entra el nivel B?**  
Respuestas válidas: `sí` (abrir enmienda SDD + tasks) · `no` (archivar este doc como Won’t) · `parcial` (listar cuáles capas).

Hasta entonces: cero código, cero migración, cero imports de fingerprint SDK.

---

## Qué incluiría (si se activa)

### B1 — Lista negra de IP

- Tabla `antifraud_blocked_ips` (inet, reason, created_by, created_at).  
- Check en **registro/login** (Acceso), no en el gate post-pago.  
- Admin CRUD. Evento append-only de bloqueo (sin body de password).  
- Rate limit + authz admin.

### B2 — Correos desechables

- Tabla `antifraud_blocked_domains` (dominio citext).  
- Toggle en settings.  
- Rechazo en registro / create order guest si el dominio está listado.  
- Error genérico (sin filtrar “está en blacklist” de forma enumerativa abusiva — design fino en enmienda).

### B3 — Límites multi-cuenta

- Caps editables: max cuentas por IP / 24h; max cuentas por fingerprint (si B4 on).  
- Evaluación en registro.  
- Señales admin: grupos IP → cuentas (solo admin).

### B4 — Fingerprint de dispositivo

- Cliente envía identificador; servidor **nunca** confía como única frontera.  
- Persistencia `user_device_fingerprints` (hash, IP, UA, user_id, seen_at).  
- Header tipado; allowlist; retención/purge **explícita** (PII) en la enmienda — distinto del historial de pedidos.  
- Evaluar librería solo con OK DEV (anti-invención: verificar paquete real antes de proponer install).

---

## Qué NO entra aunque se active B

- DevTools detection.  
- PayPal mismatch.  
- KYC documental.  
- Antifraude de referidos.  
- Cambiar el núcleo de puntaje del nivel A (salvo knobs ya editables).

---

## Relación con el gate A

Nivel B es **pre-auth / registro**. El gate A sigue siendo post-pago.  
Activar B no reemplaza A; añade fricción temprana.

---

## Activación (proceso)

1. DEV responde STATUS.  
2. Si sí/parcial: sesión SDD fresca → enmendar explore/spec/design + tasks B + migración provisional nueva.  
3. Gate approve antes de apply.  
4. Si no: marcar este archivo Won’t en archive del nivel A.

---

## Diferido formal

Ya contabilizado como diferido #2 en `spec.md` (fase `antifraude`, disparador = confirmación stakeholders).

📚 Referencias: [antifraude-vemper.md capas 1–2, explore/spec nivel A, constitution seguridad, data-safety]
