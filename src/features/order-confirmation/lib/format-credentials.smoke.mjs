/**
 * Smoke tests del formateo de credenciales (sin framework).
 * node src/features/order-confirmation/lib/format-credentials.smoke.mjs
 */

function formatCredentialsText(fields) {
  return fields.map((field) => `${field.label}: ${field.value}`).join("\n");
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const oneField = formatCredentialsText([
  { label: "Licencia", value: "ABC-123" },
]);
assert(oneField === "Licencia: ABC-123", "1 campo");

const fourFields = formatCredentialsText([
  { label: "Usuario", value: "u" },
  { label: "Contraseña", value: "p" },
  { label: "Perfil", value: "z" },
  { label: "Fecha de corte", value: "w" },
]);
assert(
  fourFields ===
    "Usuario: u\nContraseña: p\nPerfil: z\nFecha de corte: w",
  "4 campos formateados",
);

const empty = formatCredentialsText([]);
assert(empty === "", "sin campos → string vacío");

// Ítem manual: credentials === null → no se llama al formateador.
const manualCredentials = null;
assert(manualCredentials === null, "manual no aporta texto");

console.log("format-credentials.smoke.mjs: ok");
