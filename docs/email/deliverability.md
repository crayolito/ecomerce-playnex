# Runbook — Entregabilidad del correo transaccional

AC-EM-22 de `specs/plantillas-correo`. Es configuración de DNS + reputación, no
código: nada de esto corre en CI y **no hay DNS en el repo**. Lo verifica el dev
una vez por entorno y lo firma en el recibo de la unidad.

> Estado: este documento describe los registros **a crear** y cómo se verifican.
> No afirma que ya existan ni pega valores de cuenta; los publica el dev y los
> confirma con el checklist de §7. El límite exacto de la cuenta de envío también
> lo confirma el dev (§6).

## 1. Remitente (confirmado por el dev el 2026-12-13)

| Dato | Valor confirmado |
| --- | --- |
| Dominio de la tienda | `playnexstore.com` |
| `From` de los correos | `pedidos@playnexstore.com` |
| `SMTP_FROM_NAME` | `PlayNexStore` |
| `SMTP_HELO` | `mail.playnexstore.com` |
| `Reply-To` | `SMTP_REPLY_TO` (soporte real, p. ej. `soporte@playnexstore.com`) |

- El `From` es un **alias** sobre la cuenta que autentica (`SMTP_USER`, una
  cuenta Gmail/Workspace). El alias tiene que estar **verificado** en Google
  (“Enviar como”, §2) antes de usarlo como remitente: sin verificar, un `From`
  del dominio es spoofing y el servidor destino lo rechaza o lo marca.
- `SMTP_FROM` sin valor cae a `SMTP_USER`; `SMTP_FROM_NAME` tiene default en
  `src/lib/email/smtp-config.ts`; `SMTP_HELO` sin valor cae al dominio del
  `From` y **nunca** a `localhost`; `SMTP_REPLY_TO` vacío = correo sin
  `Reply-To`. La lectura vive en `readSmtpConfig`, no en este documento.

## 2. Alias verificado “Enviar como” (Google)

1. Cuenta que autentica (`SMTP_USER`) → Configuración → **Ver todos los
   ajustes** → Cuentas → “Enviar mensaje como”.
2. Agregar `pedidos@playnexstore.com` como dirección. Google envía un código de
   confirmación al destino o a la cuenta; completarlo.
3. Verificar que el `From` que arma la app (`From: PlayNexStore
   <pedidos@playnexstore.com>`) coincida exactamente con el alias verificado.
4. Si la cuenta es Workspace, el administrador puede requerir el alias desde el
   panel (Usuarios → Alias) en vez del flujo de “Enviar como”.

## 3. SPF

- Registro **TXT** en `playnexstore.com` (raíz), uno solo:
  `v=spf1 include:_spf.google.com ~all`
- Si además envía otro proveedor, se **agrega su `include`** a este mismo
  registro. Nunca dos registros SPF en el dominio: los receptores descartan el
  resultado.
- `~all` (softfail) mientras se valida; no pasar a `-all` hasta que todos los
  orígenes legítimos estén listados.

## 4. DKIM

- Google Admin → Apps → Google Workspace → Gmail → **Autenticar correo** →
  generar la clave con longitud **2048-bit**.
- Publicar el selector como **TXT** en `google._domainkey.playnexstore.com`
  (Google entrega el valor completo `v=DKIM1; k=rsa; p=...`).
- El selector tiene que coincidir con el que firma Google (`google`). Si se
  cambia o rota la clave, se republica el registro y se revisa el selector;
  una firma con selector sin registro es `DKIM=neutral/fail`.
- Una clave 2048-bit entra cómoda en un TXT (varios strings de 255 bytes); no
  partir el registro en registros separados.

## 5. DMARC

Registro **TXT** en `_dmarc.playnexstore.com`, con progresión por etapas:

1. **Observación** (1–2 semanas):
   `v=DMARC1; p=none; rua=mailto:dmarc@playnexstore.com; adkim=r; aspf=r; pct=100`
   Revisar los reportes `rua`: si aparece tráfico legítimo sin alinear, se
   corrige SPF/DKIM antes de endurecer.
2. **Cuarentena**: `p=quarantine` (mismo `rua`), otras 1–2 semanas.
3. **Rechazo**: `p=reject` cuando los reportes no muestran fallos legítimos.
4. Alineación `r` (relajada) para que el `From` del dominio valide con
   subdominios del proveedor; no se endurece a `s` sin revisar los reportes.

El buzón `rua` tiene que existir y ser real (lo confirma el dev); los reportes
llegan comprimidos en XML y se leen con cualquier analizador de DMARC.

## 6. PTR / HELO y reputación

- **PTR:** lo controla el proveedor del envío (Google). No se puede “arreglar”
  desde el repo ni desde Dokploy; no se toca.
- **HELO:** el cliente saluda con `SMTP_HELO=mail.playnexstore.com`. Ese nombre
  debe resolver (A/AAAA) en el DNS público; si no resuelve, el saludo queda
  inconsistente. El registro concreto lo crea el dev y lo confirma en §7.
- **Reputación:** `From` estable (siempre `pedidos@…`), `Reply-To` real, asunto
  sin mayúsculas gritadas ni “GRATIS”, HTML liviano, versión `text/plain`
  siempre presente y footer con el motivo del correo y el contacto. Los
  transaccionales no llevan `List-Unsubscribe`; si el dev lo pide, se evalúa
  aparte.
- **Límites de Gmail/Workspace:** la referencia pública es ~500
  destinatarios/día en Gmail personal y ~2.000 en Workspace. **El número exacto
  de esta cuenta lo confirma el dev**; el código no hardcodea el límite. Se
  monitorea el volumen de los jobs de correo y se alerta al 80% del cupo
  confirmado.

## 7. Verificación externa (manual del dev)

No corre en CI: no hay DNS en el repo. Se ejecuta una vez por entorno y se
firma en el recibo.

1. `node scripts/check-public-env.mjs` → exit 0 (la base pública está cargada
   antes del build; sin ella `next build` falla a propósito).
2. Enviar el **test-send del Admin** (`/admin/plantillas-email`) a
   `check-auth@verifier.port25.com` y a la dirección de mail-tester.
3. Exigir en el reporte: **`SPF=pass`**, **`DKIM=pass`**, **`DMARC=pass`** con
   dominio alineado `playnexstore.com`, y spam score bajo.
4. Revisar el `From` (`pedidos@playnexstore.com`), el `Reply-To`
   (`soporte@…`) y que el `EHLO` registrado sea `mail.playnexstore.com`.
5. Guardar el resultado (captura o texto) junto a la firma del recibo; el
   `spam score` no se fija como número del documento: lo reporta cada
   herramienta.

## 8. Checklist para cerrar AC-EM-22

- [ ] Alias `pedidos@playnexstore.com` verificado como “Enviar como”.
- [ ] SPF publicado (un solo TXT, con `include` de cada proveedor).
- [ ] DKIM `google._domainkey` publicado en 2048-bit y mismo selector.
- [ ] DMARC `_dmarc` publicado en `p=none` con `rua` real y plan de subida a
      `quarantine` → `reject`.
- [ ] `mail.playnexstore.com` resuelve y `SMTP_HELO` lo usa.
- [ ] `NEXT_PUBLIC_APP_URL` cargada antes del build (guard en `next.config.ts` y
      `scripts/check-public-env.mjs`); sin ella los links del correo no salen.
- [ ] `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_HELO`, `SMTP_REPLY_TO` definidas en el
      entorno de deploy (nombres en `.env.example` y
      `docs/ops/env-produccion.md`; los valores, solo en el entorno).
- [ ] Test-send a `check-auth@verifier.port25.com` y mail-tester con
      `SPF=pass`, `DKIM=pass`, `DMARC=pass`.
- [ ] Cupo diario de la cuenta confirmado por el dev y monitoreo al 80%.
- [ ] Resultado de la verificación firmado en el recibo de AC-EM-22.
