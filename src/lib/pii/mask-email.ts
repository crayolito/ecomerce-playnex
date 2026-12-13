/**
 * Enmascarado de contacto para usuarios anonimizados (AC-CLI-2 / design §8).
 * No es seguridad: el dato ya no existe en claro en `users.email`. Es solo para
 * que el panel no muestre un valor que el usuario pidió borrar.
 *
 * Vive en `src/lib` para que features distintas de Admin (chat, soporte) lo
 * consuman sin invertir la dependencia `src/lib` → `src/features`.
 */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "•••";
  const local = email.slice(0, at);
  const domain = email.slice(at);
  return `${local.slice(0, 1)}${"•".repeat(Math.max(3, local.length - 1))}${domain}`;
}
