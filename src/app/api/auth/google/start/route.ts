import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { BusinessError } from "../../../../../lib/errors/problem";
import { RATE_LIMITED } from "../../../../../lib/errors/codes";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { getSession } from "../../../../../lib/session/get-session";
import { requireGoogleOAuthConfig } from "../../../../../lib/auth/google/config";
import {
  buildAuthorizationUrl,
  safeReturnTo,
  type OAuthIntent,
} from "../../../../../lib/auth/google/authorize-url";
import {
  codeChallengeS256,
  createCodeVerifier,
  createOAuthNonce,
  createOAuthState,
} from "../../../../../lib/auth/google/pkce";
import { writeOAuthStateCookie } from "../../../../../lib/auth/google/state-cookie";
import {
  checkGoogleRateLimit,
  googleLinkUserSpec,
  googleStartIpSpec,
} from "../../../../../lib/auth/google/rate-limit";
import { logSecurityEvent } from "../../../../../lib/account/security-log";

export const runtime = "nodejs";

const INSTANCE = "/api/auth/google/start";

function rateLimited(request: Request, retryAfterSec: number): Response {
  return toProblemResponseForRequest({
    error: new BusinessError(RATE_LIMITED, undefined, undefined, undefined, retryAfterSec),
    request,
    instance: INSTANCE,
    event: "auth.google.start.failed",
  });
}

/**
 * AC-OAUTH-1/2/AC-SEG-2/3: genera state/nonce/verifier con CSPRNG, los guarda
 * en una cookie HttpOnly firmada (10 min) y redirige a Google. El
 * `client_secret` nunca viaja en la URL. Sin configuración falla cerrado.
 */
export async function GET(req: Request): Promise<Response> {
  const ip = resolveClientIp(req);
  const startRate = checkGoogleRateLimit(googleStartIpSpec(ip));
  if (!startRate.allowed) return rateLimited(req, startRate.retryAfterSec);

  let config;
  try {
    config = requireGoogleOAuthConfig();
  } catch (error) {
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "auth.google.start.failed",
    });
  }

  const requestUrl = new URL(req.url);
  const intent: OAuthIntent =
    requestUrl.searchParams.get("intent") === "link" ? "link" : "login";

  let sessionUserId: string | null = null;
  if (intent === "link") {
    const session = await getSession();
    if (!session) {
      return withRequestCorrelation(
        Response.redirect(
          new URL("/login?next=/cuenta/ajustes", req.url),
          302,
        ),
        req,
      );
    }
    const linkRate = checkGoogleRateLimit(googleLinkUserSpec(session.userId));
    if (!linkRate.allowed) return rateLimited(req, linkRate.retryAfterSec);
    sessionUserId = session.userId;
  }

  const state = createOAuthState();
  const nonce = createOAuthNonce();
  const verifier = createCodeVerifier();
  const returnTo = safeReturnTo(
    requestUrl.searchParams.get("returnTo"),
    intent === "link" ? "/cuenta/ajustes" : "/cuenta",
  );

  await writeOAuthStateCookie(
    {
      state,
      nonce,
      verifier,
      intent,
      userId: sessionUserId,
      returnTo,
      iat: Date.now(),
    },
    config.clientSecret,
  );

  logSecurityEvent({
    type: "oauth_start",
    correlationId: requestIdsFromRequest(req).correlationId,
    userId: sessionUserId,
    ip,
  });

  const authorizationUrl = buildAuthorizationUrl({
    config,
    state,
    nonce,
    codeChallenge: codeChallengeS256(verifier),
    intent,
  });
  return withRequestCorrelation(Response.redirect(authorizationUrl, 302), req);
}
