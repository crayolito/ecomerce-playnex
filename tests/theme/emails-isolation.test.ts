import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { emailBrand } from "../../src/lib/email/brand.ts";
import { renderEmail } from "../../src/lib/email/render.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function collectEmails(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) collectEmails(absolute, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(absolute);
  }
  return acc;
}

test("C6/AC-17: emails/** no importa tema, globals.css ni fuentes del sitio", () => {
  const files = collectEmails(join(root, "emails"));
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /lib\/theme\//, `${file} no importa el tema`);
    assert.doesNotMatch(source, /globals\.css/, `${file} no importa globals.css`);
    assert.doesNotMatch(source, /next\/font/, `${file} no usa next/font`);
    assert.ok(!source.includes("var(--"), `${file} no usa CSS vars`);
    assert.ok(!source.includes("--color-"), `${file} no usa tokens CSS`);
  }
});

test("C6/AC-17: emailBrand conserva sus 7 literales exactos", () => {
  assert.deepEqual(emailBrand, {
    pageBg: "#F4F7FB",
    cardBg: "#FFFFFF",
    text: "#0B0F19",
    muted: "#3D4A5C",
    action: "#2563EB",
    actionText: "#FFFFFF",
    border: "#E2E8F0",
    fontFamily:
      'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  });
});

test("C6/AC-17: snapshot de render del email sin cambios", () => {
  const result = renderEmail({
    eventId: "cuenta.email_verify",
    subject: "Verificá tu email",
    bodyText: "Hola {{fullName}},\n\nVerificá tu email acá:\n{{verifyUrl}}",
    variables: {
      fullName: "Ana Pérez",
      verifyUrl:
        "https://playnexstore.com/verificar-correo?token=PRUEBA-NO-REAL",
      expiresInHours: "24",
    },
    context: {
      appUrl: "https://playnexstore.com",
      storeName: "PlayNexStore",
      supportEmail: "soporte@playnexstore.com",
      supportUrl: "https://playnexstore.com/soporte",
      year: 2026,
    },
  });
  assert.ok(result.ok, "el render del correo debe seguir funcionando");
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        subject: result.subject,
        html: result.html,
        text: result.text,
      }),
    )
    .digest("hex");
  assert.equal(
    digest,
    "e33e568d2cdeaf8eb26dcf851baf3e101b3cf8d37b66d5878820e66bc81a0420",
  );
  assert.ok(result.html.includes("background:#F4F7FB"));
  assert.ok(result.html.includes("#2563EB"));
});
