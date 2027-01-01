import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const VIEW = read("src/features/admin/components/admin-payment-config-view.tsx");
const MODAL = read("src/features/admin/components/admin-reauth-modal.tsx");
const DTO = read("src/features/admin/application/get-payment-config-view.ts");

test("S1: la vista quita avisos fijos de alcance/modo y conserva alertas condicionales", () => {
  assert.doesNotMatch(VIEW, /Agregar un método nuevo requiere desarrollo/);
  assert.doesNotMatch(VIEW, /API Binance Pay: apagada por defecto \(no verificada\)/);
  assert.match(VIEW, /!config\.supportEmailConfigured \|\| !config\.cloudinaryConfigured/);
  assert.match(VIEW, /Falta configurar el correo de soporte/);
  assert.match(VIEW, /Cloudinary no está configurado/);
});

test("credenciales: allowlist de metadata, sin prefills/reveal/copiar y password+autocomplete off", () => {
  assert.match(VIEW, /maskedHint/);
  assert.match(VIEW, /updatedAt/);
  assert.match(VIEW, /updatedBy/);
  assert.match(VIEW, /SOURCE_LABEL/);
  assert.match(VIEW, /environment/);
  assert.match(VIEW, /unavailable/);
  assert.match(VIEW, /type="password"/);
  assert.match(VIEW, /autoComplete="off"/);
  assert.doesNotMatch(VIEW, /defaultValue/);
  assert.doesNotMatch(VIEW, /value_enc|apiSecret|password_hash/);
  assert.doesNotMatch(VIEW, /localStorage|sessionStorage/);
  assert.doesNotMatch(VIEW, /reveal|mostrar contraseña|copiar/i);
  assert.match(VIEW, /expectedVersion: field\.version/);
  assert.match(VIEW, /savePaymentCredential\(\{/);
});

test("flujo re-auth: proof en memoria, reabre en expirado/requerido y refresca en conflicto", () => {
  assert.match(VIEW, /waiterRef = useRef/);
  assert.match(VIEW, /runWithReauth/);
  assert.match(VIEW, /REAUTH_EXPIRED/);
  assert.match(VIEW, /REAUTH_REQUIRED/);
  assert.match(VIEW, /freshReauthCopyForScope\("payment_credential:write"\)/);
  assert.match(VIEW, /PAYMENT_CONFIG_CONFLICT/);
  assert.match(VIEW, /router\.refresh\(\)/);
  assert.match(VIEW, /role="alert"/);
  assert.match(VIEW, /correlationId/);
  assert.match(VIEW, /\/recuperar-contrasena/);
  assert.match(MODAL, /AdminReauthModal/);
});

test("QR: ImageField cloudinary-only con constraints de Enmienda 2 y sin WebP", () => {
  const start = VIEW.indexOf("<ImageField");
  assert.notEqual(start, -1);
  const block = VIEW.slice(start, VIEW.indexOf("/>", start) + 2);
  assert.match(block, /mode="cloudinary-only"/);
  assert.match(block, /requireAlt=\{false\}/);
  assert.match(block, /signUpload=\{handleSignUpload\}/);
  assert.match(block, /onBusyChange=\{setQrUploadBusy\}/);
  assert.match(block, /onValidityChange=\{setQrImageValid\}/);
  assert.match(VIEW, /allowedFormats: \["jpg", "png"\]/);
  assert.match(VIEW, /maxBytes: 5_242_880/);
  assert.match(VIEW, /minWidth: 256/);
  assert.match(VIEW, /maxWidth: 4_096/);
  assert.match(VIEW, /minHeight: 256/);
  assert.match(VIEW, /maxHeight: 4_096/);
  assert.match(VIEW, /maxPixels: 16_777_216/);
  assert.doesNotMatch(VIEW, /webp/i);
  assert.match(VIEW, /signPaymentQrUpload\(\{ reauthProofId: proofId \}\)/);
  assert.match(VIEW, /attachPaymentQrVersion\(\{/);
  assert.match(VIEW, /qrDisabled \|\| !qrImageValid/);
});

test("historial paginado, preview admin-only, publicar y rollback con re-auth", () => {
  assert.match(VIEW, /listPaymentQrVersions\(/);
  assert.match(VIEW, /cursor/);
  assert.match(VIEW, /Ver más/);
  assert.match(VIEW, /paymentQrPreviewUrl\("binance_pay", item\.version\)/);
  assert.match(VIEW, /"Publicar"/);
  assert.match(VIEW, /"Restaurar esta versión"/);
  assert.match(VIEW, /publishPaymentQrVersion\(\{/);
  assert.match(VIEW, /rollbackPaymentQrVersion\(\{/);
  assert.match(VIEW, /expectedVersion: publishedVersion/);
  assert.match(VIEW, /PAYMENT_QR_INVALID/);
  assert.match(VIEW, /freshReauthCopyForScope\("payment_qr:publish"\)/);
  assert.match(VIEW, /freshReauthCopyForScope\("payment_qr:rollback"\)/);
  assert.match(VIEW, /Sin versiones todavía/);
});

test("seguridad: sin HTML crudo, sin data layer ni server-only en cliente, sin URL externa editable", () => {
  assert.doesNotMatch(VIEW, /dangerouslySetInnerHTML|__html|innerHTML/);
  assert.doesNotMatch(MODAL, /dangerouslySetInnerHTML|__html|innerHTML/);
  assert.doesNotMatch(VIEW, /^import "server-only"|from "server-only"/m);
  assert.doesNotMatch(MODAL, /^import "server-only"|from "server-only"/m);
  assert.doesNotMatch(VIEW, /features\/admin\/data\//);
  assert.doesNotMatch(MODAL, /features\/admin\/data\//);
  assert.doesNotMatch(VIEW, /kind:\s*"external"|ExternalImageValue/);
});

test("DTO expone versión optimista para expectedVersion", () => {
  assert.match(DTO, /version: number/);
  assert.match(DTO, /version: row\?\.version \?\? 0/);
});

test("QR publicado visible inline y credenciales Binance solo en .env en fixed_qr", () => {
  assert.match(VIEW, /data-testid="admin-payment-qr-published"/);
  assert.match(VIEW, /paymentQrPreviewUrl\("binance_pay", publishedVersion\)/);
  assert.match(VIEW, /se configuran solo en el entorno del servidor \(\.env\)/);
  assert.match(VIEW, /binanceSapiConfigured/);
  assert.match(VIEW, /method\.methodCode === "binance_pay" && method\.mode === "fixed_qr"/);
  assert.match(DTO, /binanceSapiConfigured: boolean/);
  assert.match(DTO, /isBinanceSapiConfigured\(env\)/);
});
