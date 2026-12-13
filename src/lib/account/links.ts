import "server-only";
import { assertPublicAppUrl } from "../email/app-url";

/**
 * URLs absolutas de los correos de Cuenta. El base es público
 * (`NEXT_PUBLIC_APP_URL`), nunca un secreto. Estos links salen en correos
 * reales, por eso pasan por el guard: en producción sin la variable es un error
 * explícito y nunca un `localhost`; en desarrollo se mantiene el fallback
 * documentado.
 */
export function appBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return assertPublicAppUrl(env, { mode: "runtime" });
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
