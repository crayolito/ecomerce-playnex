/**
 * Borrador de pedido en checkout (UI mock).
 * `email` es el correo resuelto (sesión o invitado). `userId` no es obligatorio.
 */
export type Order = {
  email: string;
  userId?: string | null;
};

// TODO: vincular pedidos de invitado a la cuenta por email al registrarse (requiere backend).
