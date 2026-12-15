import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { BusinessError } from "../../../../../lib/errors/problem";
import {
  GOOGLE_EMAIL_NOT_VERIFIED,
  OAUTH_FAILED,
  RATE_LIMITED,
} from "../../../../../lib/errors/codes";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { getSession } from "../../../../../lib/session/get-session";
import {
  readSessionCookie,
  setSessionCookie,
} from "../../../../../lib/session/cookie";
import { requireGoogleOAuthConfig } from "../../../../../lib/auth/google/config";
import {
  clearOAuthStateCookie,
  readOAuthStateCookie,
} from "../../../../../lib/auth/google/state-cookie";
import { verifyOAuthState } from "../../../../../lib/auth/google/state";
import { timingSafeEqualString } from "../../../../../lib/auth/google/pkce";
import { exchangeAuthorizationCode } from "../../../../../lib/auth/google/token-exchange";
import {
  GoogleClaimError,
} from "../../../../../lib/auth/google/id-token";
import { verifyGoogleIdTokenWithJwks } from "../../../../../lib/auth/google/jwks";
import { completeGoogleAuth } from "../../../../../features/cuenta/application/google-auth";
import {
  checkGoogleRateLimit,
  googleCallbackIpSpec,
  googleLinkUserSpec,
} from "../../../../../lib/auth/google/rate-limit";
import { logSecurityEvent } from "../../../../../lib/account/security-log";

export const runtime = "nodejs";

const INSTANCE = "/api/auth/google/callback";

function failure(
  reason: string,
  ip: string | null,
  request: Request,
  userId: string | null = null,
): Response {
  const ids = requestIdsFromRequest(request);
  const correlationId = ids.correlationId;
  console.info(
    JSON.stringify({
      level: "security",
      type: "oauth_callback_failed",
      reason,
      correlationId,
      userId,
      ip,
      at: new Date().toISOString(),
    }),
  );
  logSecurityEvent({
    type: "oauth_callback_failed",
    correlationId,
    userId,
    ip,
    outcome: "denied",
  });
  return toProblemResponseForRequest({
    error: new BusinessError(OAUTH_FAILED),
    request,
    ids,
    instance: INSTANCE,
    event: "auth.google.callback.failed",
  });
}

function rateLimited(request: Request, retryAfterSec: number): Response {
  return toProblemResponseForRequest({
    error: new BusinessError(RATE_LIMITED, undefined, undefined, undefined, retryAfterSec),
    request,
    instance: INSTANCE,
    event: "auth.google.callback.failed",
  });
}

/**
 * AC-OAUTH-3/4/5/7/8: consume el state antes del intercambio, valida firma del
 * ID token y hace login/vinculación. Todos los rechazos son `OAUTH_FAILED`
 * salvo el correo de Google no verificado, que tiene copy propio.
 */
export async function GET(req: Request): Promise<Response> {
  const ip = resolveClientIp(req);
  const callbackRate = checkGoogleRateLimit(googleCallbackIpSpec(ip));
  if (!callbackRate.allowed) return rateLimited(req, callbackRate.retryAfterSec);

  let config;
  try {
    config = requireGoogleOAuthConfig();
  } catch (error) {
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "auth.google.callback.failed",
    });
  }

  const requestUrl = new URL(req.url);
  const code = requestUrl.searchParams.get("code");
  const rawState = requestUrl.searchParams.get("state");
  const oauthError = requestUrl.searchParams.get("error");

  const signedState = await readOAuthStateCookie();
  // Consumo antes del intercambio: un replay no encuentra state.
  await clearOAuthStateCookie();

  if (oauthError !== null || !code || !rawState || !signedState) {
    return failure("missing_code_state_or_error", ip, req);
  }

  const payload = verifyOAuthState(signedState, config.clientSecret);
  if (!payload || !timingSafeEqualString(payload.state, rawState)) {
    return failure("state_mismatch_or_expired", ip, req, payload?.userId ?? null);
  }

  if (payload.intent === "link") {
    const session = await getSession();
    if (!session || session.userId !== payload.userId) {
      return failure("link_csrf_session_mismatch", ip, req, session?.userId ?? null);
    }
    const linkRate = checkGoogleRateLimit(googleLinkUserSpec(session.userId));
    if (!linkRate.allowed) return rateLimited(req, linkRate.retryAfterSec);
  }

  let idToken: string;
  try {
    const exchanged = await exchangeAuthorizationCode({
      code,
      codeVerifier: payload.verifier,
      config,
    });
    idToken = exchanged.idToken;
  } catch (error) {
    if (error instanceof BusinessError) return failure("token_exchange_failed", ip, req);
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "auth.google.callback.failed",
    });
  }

  let claims;
  try {
    claims = await verifyGoogleIdTokenWithJwks({
      idToken,
      clientId: config.clientId,
      nonce: payload.nonce,
    });
  } catch (error) {
    if (error instanceof GoogleClaimError) {
      if (error.reason === "EMAIL_UNVERIFIED") {
        return toProblemResponseForRequest({
          error: new BusinessError(GOOGLE_EMAIL_NOT_VERIFIED),
          request: req,
          instance: INSTANCE,
          event: "auth.google.callback.failed",
        });
      }
      return failure(`id_token_${error.reason.toLowerCase()}`, ip, req, payload.userId);
    }
    if (error instanceof BusinessError) return failure("jwks_failed", ip, req);
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "auth.google.callback.failed",
    });
  }

  let existingToken: string | null = null;
  try {
    existingToken = await readSessionCookie();
  } catch {
    existingToken = null;
  }

  try {
    const requestIds = requestIdsFromRequest(req);
    const result = await completeGoogleAuth({
      claims,
      intent: payload.intent,
      sessionUserId: payload.intent === "link" ? payload.userId : null,
      existingToken,
      ip,
      returnTo: payload.returnTo,
      correlationId: requestIds.correlationId,
    });
    if (result.setCookie) await setSessionCookie(result.setCookie.value);
    logSecurityEvent({
      type: "oauth_login",
      correlationId: requestIds.correlationId,
      userId: result.userId,
      ip,
    });
    return withRequestCorrelation(
      Response.redirect(new URL(result.redirectTo, req.url), 303),
      req,
    );
  } catch (error) {
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "auth.google.callback.failed",
    });
  }
}
