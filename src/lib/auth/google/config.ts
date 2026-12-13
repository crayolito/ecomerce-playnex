import "server-only";
import { appBaseUrl } from "../../account/links";
import { CONFIG_MISSING } from "../../errors/codes";
import { BusinessError } from "../../errors/problem";

/**
 * Configuración OAuth de Google (AC-SEG-2). Solo dos variables, nunca
 * `NEXT_PUBLIC_*` para el secreto. Si falta alguna, el flujo falla cerrado con
 * `CONFIG_MISSING` y sin filtrar valores.
 */
export type GoogleOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
};

export const GOOGLE_AUTHORIZATION_ENDPOINT =
  "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs";
/** Scopes mínimos: perfil y correo; nada de APIs de Google (Won't de la spec). */
export const GOOGLE_SCOPE = "openid email profile";

export function googleOAuthConfig(
  env: NodeJS.ProcessEnv = process.env,
): GoogleOAuthConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    redirectUri: `${appBaseUrl(env)}/api/auth/google/callback`,
    authorizationEndpoint: GOOGLE_AUTHORIZATION_ENDPOINT,
    tokenEndpoint: GOOGLE_TOKEN_ENDPOINT,
    jwksUri: GOOGLE_JWKS_URI,
  };
}

export function requireGoogleOAuthConfig(
  env: NodeJS.ProcessEnv = process.env,
): GoogleOAuthConfig {
  const config = googleOAuthConfig(env);
  if (!config) throw new BusinessError(CONFIG_MISSING);
  return config;
}
