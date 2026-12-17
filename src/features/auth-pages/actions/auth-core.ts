import { z } from "zod";
import type { Pool } from "pg";
import { login, type LoginResult } from "../../../lib/auth/login";
import { CAPTCHA_FAILED, CONFIG_MISSING, VALIDATION_FAILED } from "../../../lib/errors/codes";
import type { ActionErrorShape } from "../../../lib/errors/action-error";
import { toActionError } from "../../../lib/errors/action-error";
import { BusinessError } from "../../../lib/errors/problem";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { revokeSession } from "../../../lib/session/revoke-session";
import type { assertLoginAllowed } from "../../antifraud/application/assert-login-allowed";
import { toAccesoError } from "../../cuenta/lib/errors";
import { registerUser, type RegisterUserResult } from "../../cuenta/application/register-user";
import { logEvent } from "../../../lib/log/app-log";
import {
  decideLoginCaptcha,
  verifyLoginCaptcha,
  type LoginCaptchaEnv,
} from "../../checkout/lib/turnstile/login-mode";
import { DEFAULT_POST_LOGIN_PATH, resolvePostLoginTarget } from "../lib/post-login-target";

/**
 * Núcleo testeable de las Server Actions de auth (`V-auth`). No importa
 * `next/headers`: el borde (`auth-actions.ts`) inyecta cookies, headers e IP.
 * Así el núcleo se prueba con `node --test` sin runtime de Next.
 */

export type AuthActionOk = { ok: true };
export type AuthActionResult = AuthActionOk | ActionErrorShape;
/** Login/registro exitoso: `redirectTo` es un destino de navegación, nunca un valor de sesión. */
export type LoginActionOk = AuthActionOk & { redirectTo: string };
export type LoginActionResult = LoginActionOk | ActionErrorShape;
export type RegisterActionOk = AuthActionOk & { redirectTo: string };
export type RegisterActionResult = RegisterActionOk | ActionErrorShape;

function businessFailure(error: unknown): ActionErrorShape | null {
  if (error instanceof BusinessError) return toActionError(toAccesoError(error));
  return null;
}

async function safeIp(resolveIp: () => Promise<string | null>): Promise<string | null> {
  try {
    return await resolveIp();
  } catch {
    return null; // fail-closed: sin IP confiable se usa null
  }
}

export type LoginActionDeps = {
  resolveIp: () => Promise<string | null>;
  readCookie: () => Promise<string | null>;
  setCookie: (plaintext: string) => Promise<void>;
  clearCookie: () => Promise<void>;
  loginFn?: typeof login;
  assertLoginAllowedFn: typeof assertLoginAllowed;
  db: Parameters<typeof assertLoginAllowed>[0];
  revokeSessionFn?: typeof revokeSession;
  fingerprintHeader?: string | null;
  /**
   * Asegura el acceso a la zona admin para un login `admin`: `true` si la puerta
   * está apagada, ya hay cookie válida o se emitió la cookie firmada en este request.
   */
  ensureAdminGateAccess?: () => Promise<boolean> | boolean;
  /** Env de esta petición. Sin cachear el modo ni el puerto. */
  env?: LoginCaptchaEnv;
  verifyCaptcha?: (input: { token: string; remoteIp: string | null }) => Promise<void>;
};

async function safeEnsureAdminGateAccess(
  dep: LoginActionDeps["ensureAdminGateAccess"],
): Promise<boolean> {
  if (!dep) return false;
  try {
    return Boolean(await dep());
  } catch {
    return false; // fail-closed: sin puerta asegurada no se manda al panel admin
  }
}

/**
 * `loginAction` (AC-A2/A3/A4): borde pre-credenciales → `login()` → borde por
 * usuario → cookie post-commit. Un deny nunca se disfraza de credencial
 * inválida y nunca deja cookie escrita.
 */
export async function runLoginAction(
  input: { email: string; password: string; nextPath?: string | null; turnstileToken?: string | null },
  deps: LoginActionDeps,
): Promise<LoginActionResult> {
  const ip = await safeIp(deps.resolveIp);
  const fingerprintHeader = deps.fingerprintHeader ?? null;
  const loginFn = deps.loginFn ?? login;
  const revoke = deps.revokeSessionFn ?? revokeSession;
  const captcha = decideLoginCaptcha(deps.env ?? process.env);
  if (captcha.status === "skip" && captcha.reason === "off") {
    logEvent("warn", "turnstile.login_mode_off", {});
  }
  if (captcha.status === "misconfigured") {
    logEvent("error", "turnstile.login_config_missing", { variables: captcha.missing.join(",") });
    return toActionError(toAccesoError(new BusinessError(CONFIG_MISSING)));
  }
  if (captcha.status === "required") {
    const token = input.turnstileToken?.trim() ?? "";
    if (!token || token.length > 2048) {
      return toActionError(
        toAccesoError(
          new BusinessError(VALIDATION_FAILED, undefined, newCorrelationId(), {
            turnstileToken: ["required"],
          }),
        ),
      );
    }
    try {
      if (deps.verifyCaptcha) await deps.verifyCaptcha({ token, remoteIp: ip });
      else await verifyLoginCaptcha(deps.env ?? process.env, { token, remoteIp: ip });
    } catch (error) {
      logEvent("warn", "captcha_failed", { flow: "login" });
      const mapped = businessFailure(error);
      if (mapped) return mapped;
      return toActionError(toAccesoError(new BusinessError(CAPTCHA_FAILED)));
    }
  }

  try {
    await deps.assertLoginAllowedFn(deps.db, { userId: null, ip, fingerprintHeader });
  } catch (error) {
    const mapped = businessFailure(error);
    if (mapped) return mapped;
    throw error;
  }

  let existingToken: string | null = null;
  try {
    existingToken = await deps.readCookie();
  } catch {
    existingToken = null;
  }

  const result: LoginResult = await loginFn({
    email: input.email,
    password: input.password,
    ip,
    existingToken,
  });
  if (!result.ok) return toActionError(result.error);

  const plaintext = result.data.setCookie.value;
  try {
    await deps.assertLoginAllowedFn(deps.db, {
      userId: result.data.session.userId,
      ip,
      fingerprintHeader,
    });
  } catch (error) {
    const mapped = businessFailure(error);
    if (!mapped) throw error;
    // Deny por usuario: la sesión recién creada se revoca y NUNCA se escribe cookie.
    try {
      await revoke({ plaintext });
    } catch {
      /* la revocación no puede convertir el deny en allow */
    }
    try {
      await deps.clearCookie();
    } catch {
      /* idem */
    }
    return mapped;
  }

  await deps.setCookie(plaintext);
  const role = result.data.session.role;
  const canViewAdminArea =
    role === "admin"
      ? await safeEnsureAdminGateAccess(deps.ensureAdminGateAccess)
      : false;
  const redirectTo = resolvePostLoginTarget({
    role,
    nextPath: input.nextPath ?? null,
    canViewAdminArea,
  });
  return { ok: true, redirectTo };
}

export type LogoutActionDeps = {
  readCookie: () => Promise<string | null>;
  clearCookie: () => Promise<void>;
  revokeSessionFn?: typeof revokeSession;
};

/** `logoutAction` (AC-A5): idempotente, revoca la sesión actual y limpia cookie. */
export async function runLogoutAction(deps: LogoutActionDeps): Promise<AuthActionOk> {
  const revoke = deps.revokeSessionFn ?? revokeSession;
  let plaintext: string | null = null;
  try {
    plaintext = await deps.readCookie();
  } catch {
    plaintext = null;
  }
  if (plaintext) {
    try {
      await revoke({ plaintext });
    } catch {
      /* se limpia la cookie igual: el logout no falla por la BD */
    }
  }
  try {
    await deps.clearCookie();
  } catch {
    /* el borde limpia igual */
  }
  return { ok: true };
}

export const RegisterInputSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z
    .string()
    .trim()
    .min(6)
    .max(20)
    .regex(/^[+0-9()\s-]+$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  password: z.string().min(8).max(128),
  turnstileToken: z.string().trim().min(1).max(2048),
  deviceFingerprint: z.string().trim().max(128).optional(),
});

export type RegisterActionInput = z.input<typeof RegisterInputSchema>;

export type RegisterActionDeps = {
  resolveIp: () => Promise<string | null>;
  readCookie: () => Promise<string | null>;
  setCookie: (plaintext: string) => Promise<void>;
  registerUserFn?: typeof registerUser;
  pool?: Pool;
};

/**
 * `registerAction`: Zod → UC de registro. Alta nueva escribe cookie de sesión;
 * correo existente no. Ambas ramas responden `{ ok: true, redirectTo }` (home).
 */
export async function runRegisterAction(
  input: RegisterActionInput,
  deps: RegisterActionDeps,
): Promise<RegisterActionResult> {
  const parsed = RegisterInputSchema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() || "_";
      if (!fields[key]) fields[key] = [];
      fields[key].push(issue.code);
    }
    return toActionError({ code: VALIDATION_FAILED, correlationId: newCorrelationId(), fields });
  }

  const ip = await safeIp(deps.resolveIp);
  const register = deps.registerUserFn ?? registerUser;

  let existingToken: string | null = null;
  try {
    existingToken = await deps.readCookie();
  } catch {
    existingToken = null;
  }

  try {
    const result: RegisterUserResult = await register(
      {
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        phone: parsed.data.phone ?? null,
        password: parsed.data.password,
        turnstileToken: parsed.data.turnstileToken,
        ip,
        fingerprintHeader: parsed.data.deviceFingerprint ?? null,
        existingToken,
      },
      deps.pool ? { pool: deps.pool } : {},
    );
    if (result.sessionPlaintext) {
      await deps.setCookie(result.sessionPlaintext);
    }
    return { ok: true, redirectTo: DEFAULT_POST_LOGIN_PATH };
  } catch (error) {
    const mapped = businessFailure(error);
    if (mapped) return mapped;
    throw error;
  }
}
