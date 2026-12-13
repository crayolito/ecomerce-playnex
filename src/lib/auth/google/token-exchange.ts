import "server-only";
import { OAUTH_FAILED } from "../../errors/codes";
import { BusinessError } from "../../errors/problem";
import type { GoogleOAuthConfig } from "./config";

/**
 * Intercambio `authorization_code` (AC-OAUTH-4). POST form-encoded al token
 * endpoint con `client_secret` en el body (nunca en la URL), timeout ≤5 s y
 * sin reintentos: el code es de un solo uso. Cualquier fallo es `OAUTH_FAILED`.
 */
export type ExchangeAuthorizationCodeResult = {
  idToken: string;
  accessToken: string | null;
};

export async function exchangeAuthorizationCode(
  input: {
    code: string;
    codeVerifier: string;
    config: GoogleOAuthConfig;
  },
  deps: { fetchFn?: typeof fetch; timeoutMs?: number } = {},
): Promise<ExchangeAuthorizationCodeResult> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.config.redirectUri,
    client_id: input.config.clientId,
    client_secret: input.config.clientSecret,
    code_verifier: input.codeVerifier,
  });

  const fetchFn = deps.fetchFn ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(input.config.tokenEndpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body,
      signal: AbortSignal.timeout(deps.timeoutMs ?? 5_000),
      cache: "no-store",
    });
  } catch {
    throw new BusinessError(OAUTH_FAILED);
  }
  if (!response.ok) throw new BusinessError(OAUTH_FAILED);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new BusinessError(OAUTH_FAILED);
  }
  if (typeof payload !== "object" || payload === null) {
    throw new BusinessError(OAUTH_FAILED);
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.id_token !== "string" || record.id_token.trim() === "") {
    throw new BusinessError(OAUTH_FAILED);
  }
  return {
    idToken: record.id_token,
    accessToken:
      typeof record.access_token === "string" ? record.access_token : null,
  };
}
