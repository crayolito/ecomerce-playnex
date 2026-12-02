/**
 * Guards DSN — puro (sin server-only).
 * Runtime app: rol app, nunca playnex_test.
 * Contexto test/harness: jamás QA/prod como target de suites.
 */

export const CONFIG_MISSING = "CONFIG_MISSING";
export const APP_DSN_FORBIDDEN = "APP_DSN_FORBIDDEN";
export const TEST_DSN_FORBIDDEN = "TEST_DSN_FORBIDDEN";
export const TEST_DB_REFUSED = "TEST_DB_REFUSED";

export const FORBIDDEN_TEST_DATABASES = Object.freeze([
  "playnexstore",
  "playnexstore_qa",
] as const);

export class DbConfigError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "DbConfigError";
    this.code = code;
  }
}

export type ParsedDatabaseUrl = {
  href: string;
  user: string;
  database: string;
  hostname: string;
  port: string;
};

export type EnvLike = Record<string, string | undefined>;

export function isTestOrHarnessContext(env: EnvLike = process.env): boolean {
  return env.NODE_ENV === "test" || env.PLAYNEX_DB_HARNESS === "1";
}

export function parseDatabaseUrl(connectionString: string): ParsedDatabaseUrl {
  if (!connectionString || typeof connectionString !== "string") {
    throw new DbConfigError(TEST_DSN_FORBIDDEN, `${TEST_DSN_FORBIDDEN}: DSN vacío o inválido`);
  }
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new DbConfigError(TEST_DSN_FORBIDDEN, `${TEST_DSN_FORBIDDEN}: DSN no parseable`);
  }
  if (!/^postgres(ql)?:$/i.test(parsed.protocol)) {
    throw new DbConfigError(TEST_DSN_FORBIDDEN, `${TEST_DSN_FORBIDDEN}: protocolo no postgres`);
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  const user = decodeURIComponent(parsed.username || "");
  return { href: connectionString, user, database, hostname: parsed.hostname, port: parsed.port || "5432" };
}

export function assertTestHarnessDsn(connectionString: string): ParsedDatabaseUrl {
  const info = parseDatabaseUrl(connectionString);
  const db = info.database;
  if ((FORBIDDEN_TEST_DATABASES as readonly string[]).includes(db) || /^playnexstore(_qa)?$/i.test(db)) {
    throw new DbConfigError(TEST_DSN_FORBIDDEN, `${TEST_DSN_FORBIDDEN}: DSN apunta a ${db || "(vacío)"} — solo *_test`);
  }
  if (!db || !db.endsWith("_test")) {
    throw new DbConfigError(TEST_DB_REFUSED, `${TEST_DB_REFUSED}: nombre DB debe terminar en _test (recibió ${db || "(vacío)"})`);
  }
  return info;
}

export function assertRuntimeDatabaseUrl(connectionString: string, env: EnvLike = process.env): ParsedDatabaseUrl {
  if (isTestOrHarnessContext(env)) return assertTestHarnessDsn(connectionString);
  const info = parseDatabaseUrl(connectionString);
  if (!info.database) {
    throw new DbConfigError(APP_DSN_FORBIDDEN, `${APP_DSN_FORBIDDEN}: DATABASE_URL sin nombre de base`);
  }
  if (info.database === "playnex_test" || /_test$/i.test(info.database)) {
    throw new DbConfigError(APP_DSN_FORBIDDEN, `${APP_DSN_FORBIDDEN}: runtime app no usa DB de test (${info.database})`);
  }
  return info;
}

export function resolveAppDatabaseUrl(env: EnvLike = process.env): string {
  const url = (env.DATABASE_URL || "").trim();
  if (!url) throw new DbConfigError(CONFIG_MISSING, `${CONFIG_MISSING}: falta DATABASE_URL (rol app)`);
  return url;
}
