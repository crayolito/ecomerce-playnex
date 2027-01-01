# admin-pagos-qr-env — QR de Binance visible en pagos y credenciales Binance solo desde `.env`

Objetivo: que en `/admin/configuracion/pagos` (producción) se vea directamente el QR de Binance publicado vigente y que la pantalla deje de pedir al admin las credenciales de Binance Pay, que viven solo en el entorno (`.env`) y las carga únicamente el desarrollador. No cambia el contrato de checkout, authz, guardado de credenciales ni QR.

Paths: src/features/admin/application/get-payment-config-view.ts, src/features/admin/components/admin-payment-config-view.tsx, tests/admin/payment-config-view.test.ts, tests/admin/payment-config-credential.test.ts
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:4ab165a58443 (sellado por agente; dev dijo: "arregke eso lo que se pueda")

## Specs

### S1 — QR publicado visible de entrada en la configuración de pagos

- Pedido: «te pedí subir la imagen de QR que tenía, te di el nombre y todo, te pedí subirla; no la veo en configuración de pagos en producción».
- En `/admin/configuracion/pagos`, la sección «QR fijo de Binance Pay» muestra la imagen del QR publicado vigente sin requerir pulsar «Previsualizar».
- La imagen se sigue sirviendo por la ruta admin-only existente (`paymentQrPreviewUrl("binance_pay", versiónPublicada)` → `/api/admin/payment-config/qr/preview`), sin URLs externas en el DOM.
- El historial paginado y el botón «Previsualizar» por versión se conservan sin cambios.
- En producción el QR publicado v1 (`playnexstore/payments/e52ehwrlrlom3c73lh9v`, sha256 `e4b1099c…`) corresponde exactamente a `qr-binance.jpeg`; no se re-sube ni se duplica el asset.

### S2 — Credenciales de Binance solo en `.env` (dev), no en el admin

- Pedido: «por qué me pide Binance Pay credencial; todo eso vive .env, no aquí; no lo va a agregar el admin, solo el dev, nada más .env, por favor».
- En modo `fixed_qr` (modo actual de `binance_pay`), la pantalla de pagos NO muestra el formulario editable de credenciales legadas (`API Key`, `API Secret`, `Merchant ID`, `Clave pública del webhook`, `URL base de la API`) ni el estado peyorativo «Sin configurar».
- En su lugar muestra un aviso claro de que las credenciales de Binance se configuran solo en el entorno del servidor (`.env`) por el desarrollador, y el estado booleano de la API SAPI (configurada / no configurada) resuelto en servidor.
- El formulario de credenciales y su flujo de guardado en DB se conservan para el modo `api` futuro; no se borran actions, validaciones ni tests del backend.

### S3 — Sin fuga de secretos y contrato aditivo

- `PaymentConfigView` agrega únicamente un booleano `binanceSapiConfigured`; nunca expone valores de `BINANCE_SAPI_*` ni `BINANCE_PAY_*`.
- El DTO HTTP/Server Action existente no cambia en forma incompatible; los campos `fields`, `source`, `mode`, `available`, `qr` quedan igual.

### S4 — Conservación de avisos, tests y flujos existentes

- Se conservan los textos y comportamientos cubiertos hoy (`Agregar un método nuevo requiere desarrollo`, modo Binance, re-auth, historial, publicar/rollback, preview admin-only).
- No se debilita ni borra ningún assert existente; se agregan tests para S1 y S2/S3.

### S5 — Riesgo y verificación

- Riesgo: ítem 2 (superficie admin de pagos y secretos) e ítem 3 (DTO interno de vista admin consumido por el componente).
- Verificación: test de `binanceSapiConfigured` (true/false, sin sentinelas de secreto en el DTO) sobre BD real; tests de vista para QR publicado inline y aviso de credenciales `.env`/ocultamiento en `fixed_qr`; suite admin/pagos/typecheck/lint/build vía `npm run sdd:verify`; deploy a producción Dokploy y verificación de estado.

## Tasks

- [x] **T1** (S1) — Mostrar inline el QR publicado vigente en la vista admin de pagos; test.
- [x] **T2** (S2, S3) — Agregar `binanceSapiConfigured` al DTO y ocultar credenciales legadas en `fixed_qr` con aviso `.env`; tests.
- [ ] **T3** (S4, S5) — Correr tests y `sdd:verify`, merge a `main`, deploy y verificación en producción.

## Log

- **L1** — Pedido del dev (2027-01-01): «- te pedii subir la imagne de qr que tenia te di el nombre y todo te pedi subir a no l veo en configiao de apgos en poradcuon iagual aparte de eso otra cosas or que mpide binian pay credni todo eso vive .env no aqui no lo va agragre el adm solo el dev nadaie mas .env por fao creo que yo al tengo arregke eso lo que se pueda ve rcuanto tipo de pago se hicei binain o qr cuano de gnan pro ear espeico hayu produco eseio talba todo eos no comoe ta actualmten por favor».
- **L2** — T1/T2 implementados con RED observado y GREEN: `tests/admin/payment-config-view.test.ts` (nuevo caso falló por ausencia de `admin-payment-qr-published`/`binanceSapiConfigured`) y `tests/admin/payment-config-credential.test.ts` (nuevo caso falló con `binanceSapiConfigured` `undefined`); tras el cambio, 14/14 view+ui y 4/4 credential en verde. La vista muestra el QR publicado vigente inline por la ruta admin protegida y, en `fixed_qr`, oculta el formulario legado de credenciales con aviso de `.env` + estado booleano SAPI. `typecheck` exit 0 y `lint` exit 0 (solo warnings preexistentes).
