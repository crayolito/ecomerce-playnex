import { GOOGLE_SCOPE, type GoogleOAuthConfig } from "./config";

export type OAuthIntent = "login" | "link";

/**
 * Destinos permitidos tras el callback (AC-OAUTH-7). Solo rutas internas
 * relativas: un `returnTo` absoluto, protocol-relative (`//evil`) o con
 * backslashes se descarta y cae al default. Nunca se refleja el valor crudo.
 */
export const ALLOWED_RETURN_PATHS = [
  "/",
  "/cuenta",
  "/cuenta/ajustes",
] as const;

export function safeReturnTo(raw: string | null | undefined, fallback = "/cuenta"): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (value.includes("\\") || /[\u0000-\u001f]/.test(value)) return fallback;
  const [path] = value.split(/[?#]/, 1);
  return (ALLOWED_RETURN_PATHS as readonly string[]).includes(path)
    ? value
    : fallback;
}

/**
 * URL de autorización (AC-OAUTH-2). `response_type=code` exacto, `scope`
 * mínimo, `state`/`nonce` del CSPRNG y `prompt` distinto por intención.
 * El `client_secret` jamás viaja acá.
 */
export function buildAuthorizationUrl(input: {
  config: GoogleOAuthConfig;
  state: string;
  nonce: string;
  codeChallenge: string;
  intent: OAuthIntent;
}): string {
  const url = new URL(input.config.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.config.clientId);
  url.searchParams.set("redirect_uri", input.config.redirectUri);
  url.searchParams.set("scope", GOOGLE_SCOPE);
  url.searchParams.set("state", input.state);
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set(
    "prompt",
    input.intent === "link" ? "login" : "select_account",
  );
  return url.toString();
}
