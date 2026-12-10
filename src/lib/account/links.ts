import "server-only";

/**
 * URLs absolutas de los correos de Cuenta. El base es público
 * (`NEXT_PUBLIC_APP_URL`), nunca un secreto.
 */
export function appBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.NEXT_PUBLIC_APP_URL?.trim();
  return (raw && raw.length > 0 ? raw : "http://localhost:3000").replace(/\/$/, "");
}

export function verifyEmailUrl(token: string, env?: NodeJS.ProcessEnv): string {
  return `${appBaseUrl(env)}/verificar-correo?token=${encodeURIComponent(token)}`;
}

export function resetPasswordUrl(token: string, env?: NodeJS.ProcessEnv): string {
  return `${appBaseUrl(env)}/recuperar-contrasena?token=${encodeURIComponent(token)}`;
}

export function loginUrl(env?: NodeJS.ProcessEnv): string {
  return `${appBaseUrl(env)}/login`;
}

export function forgotPasswordUrl(env?: NodeJS.ProcessEnv): string {
  return `${appBaseUrl(env)}/recuperar-contrasena`;
}
