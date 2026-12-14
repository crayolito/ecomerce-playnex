import assert from "node:assert/strict";
import test from "node:test";
import { buildSupportChannels } from "../../src/features/support/lib/support-channels.ts";

test("buildSupportChannels: WhatsApp y email reales normalizados", () => {
  assert.deepEqual(
    buildSupportChannels({
      email: "  soporte@playnexstore.com ",
      whatsapp: "+591 712-34567",
    }),
    {
      whatsappHref: "https://wa.me/59171234567",
      emailHref: "mailto:soporte@playnexstore.com",
    },
  );
});

test("buildSupportChannels: NULL/vacío oculta el canal sin inventar URL", () => {
  assert.deepEqual(buildSupportChannels({ email: null, whatsapp: null }), {
    whatsappHref: null,
    emailHref: null,
  });
  assert.deepEqual(
    buildSupportChannels({ email: "   ", whatsapp: "sin-digitos" }),
    { whatsappHref: null, emailHref: null },
  );
  assert.deepEqual(
    buildSupportChannels({ email: "solo@correo.test", whatsapp: null }),
    {
      whatsappHref: null,
      emailHref: "mailto:solo@correo.test",
    },
  );
});
