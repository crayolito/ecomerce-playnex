import { createPublicKey, verify as verifySignature, type JsonWebKey } from "node:crypto";
import { timingSafeEqualString } from "./pkce";

/**
 * Verificación local del ID token de Google (AC-OAUTH-5). No llama a Google:
 * recibe el JWKS ya resuelto (cacheado por `jwks.ts`) y valida firma y claims.
 * Cualquier desvío lanza `GoogleClaimError`; el caller decide el copy.
 */
export type GoogleJwk = JsonWebKey & {
  kid?: string;
  alg?: string;
  use?: string;
};

export type GoogleIdTokenClaims = {
  sub: string;
  email: string;
  emailVerified: true;
  name: string | null;
};

export type GoogleClaimReason =
  | "MALFORMED"
  | "ALG"
  | "KID"
  | "SIGNATURE"
  | "ISS"
  | "AUD"
  | "AZP"
  | "EXP"
  | "IAT"
  | "NONCE"
  | "SUB"
  | "EMAIL"
  | "EMAIL_UNVERIFIED";

export class GoogleClaimError extends Error {
  readonly reason: GoogleClaimReason;

  constructor(reason: GoogleClaimReason) {
    super(`google_id_token_invalid:${reason}`);
    this.name = "GoogleClaimError";
    this.reason = reason;
  }
}

const GOOGLE_ISSUERS = new Set([
  "https://accounts.google.com",
  "accounts.google.com",
]);
const CLOCK_SKEW_SEC = 60;

function decodeJson(segment: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(segment, "base64url").toString("utf8"),
    );
    if (typeof parsed !== "object" || parsed === null) {
      throw new Error("no-object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new GoogleClaimError("MALFORMED");
  }
}

export function verifyGoogleIdToken(input: {
  idToken: string;
  clientId: string;
  nonce: string;
  keys: GoogleJwk[];
  now?: Date;
}): GoogleIdTokenClaims {
  const parts = input.idToken.split(".");
  if (parts.length !== 3) throw new GoogleClaimError("MALFORMED");
  const [rawHeader, rawPayload, rawSignature] = parts;
  if (!rawHeader || !rawPayload || !rawSignature) {
    throw new GoogleClaimError("MALFORMED");
  }

  const header = decodeJson(rawHeader);
  if (header.alg !== "RS256") throw new GoogleClaimError("ALG");
  const kid = header.kid;
  if (typeof kid !== "string" || kid === "") {
    throw new GoogleClaimError("KID");
  }

  const jwk = input.keys.find(
    (key) => key.kid === kid && (key.alg === undefined || key.alg === "RS256"),
  );
  if (!jwk) throw new GoogleClaimError("KID");

  let publicKey: ReturnType<typeof createPublicKey>;
  try {
    publicKey = createPublicKey({ key: jwk, format: "jwk" });
  } catch {
    throw new GoogleClaimError("KID");
  }

  let validSignature = false;
  try {
    validSignature = verifySignature(
      "RSA-SHA256",
      Buffer.from(`${rawHeader}.${rawPayload}`, "utf8"),
      publicKey,
      Buffer.from(rawSignature, "base64url"),
    );
  } catch {
    validSignature = false;
  }
  if (!validSignature) throw new GoogleClaimError("SIGNATURE");

  const claims = decodeJson(rawPayload);
  const nowSec = Math.floor((input.now ?? new Date()).getTime() / 1000);

  if (typeof claims.iss !== "string" || !GOOGLE_ISSUERS.has(claims.iss)) {
    throw new GoogleClaimError("ISS");
  }
  if (claims.aud !== input.clientId) throw new GoogleClaimError("AUD");
  if (claims.azp !== undefined && claims.azp !== input.clientId) {
    throw new GoogleClaimError("AZP");
  }
  if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) {
    throw new GoogleClaimError("EXP");
  }
  if (claims.exp + CLOCK_SKEW_SEC < nowSec) throw new GoogleClaimError("EXP");
  if (typeof claims.iat !== "number" || !Number.isFinite(claims.iat)) {
    throw new GoogleClaimError("IAT");
  }
  if (claims.iat - CLOCK_SKEW_SEC > nowSec) throw new GoogleClaimError("IAT");
  if (claims.nbf !== undefined) {
    if (typeof claims.nbf !== "number" || claims.nbf - CLOCK_SKEW_SEC > nowSec) {
      throw new GoogleClaimError("IAT");
    }
  }
  if (typeof claims.nonce !== "string" || !timingSafeEqualString(claims.nonce, input.nonce)) {
    throw new GoogleClaimError("NONCE");
  }
  if (typeof claims.sub !== "string" || claims.sub.trim() === "") {
    throw new GoogleClaimError("SUB");
  }
  if (typeof claims.email !== "string" || claims.email.trim() === "") {
    throw new GoogleClaimError("EMAIL");
  }
  // Booleano estricto: `"true"`, `1` o ausente se rechazan (AC-OAUTH-5/6).
  if (claims.email_verified !== true) {
    throw new GoogleClaimError("EMAIL_UNVERIFIED");
  }

  return {
    sub: claims.sub,
    email: claims.email.trim().toLowerCase(),
    emailVerified: true,
    name: typeof claims.name === "string" && claims.name.trim() !== "" ? claims.name.trim() : null,
  };
}
