/**
 * Base dedicada para los flujos de Google: valida un nombre lógico
 * `playnex_google_<flow>_test`, deriva el label `google_<flow>` y crea una base
 * efímera con sufijo único de sesión para que dos worktrees no compartan BD.
 * Las suites registran sus URLs aquí y las dropean en `after()` vía dropGoogleTestDbs().
 */
import { randomBytes } from "node:crypto";
import {
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";

const LOGICAL_GOOGLE_DB_RE = /^playnex_google_([a-z0-9]+)_test$/;
const SESSION_SUFFIX = `u${randomBytes(4).toString("hex")}`;
const createdUrls = new Set<string>();

export async function bootstrapGoogleTestDb(name: string): Promise<string> {
  const match = LOGICAL_GOOGLE_DB_RE.exec(name);
  if (!match) {
    throw new Error(
      `nombre lógico Google inválido: ${String(name)} (esperado playnex_google_<flow>_test)`,
    );
  }
  const base = resolveTestDatabaseUrl();
  if (!base) throw new Error("falta DATABASE_URL_TEST");
  const label = `google_${match[1]}`;
  const { url } = await createEphemeralTestDatabase(label, {
    baseUrl: base,
    suffix: SESSION_SUFFIX,
  });
  createdUrls.add(url);
  return url;
}

export async function dropGoogleTestDbs(): Promise<void> {
  const urls = [...createdUrls];
  createdUrls.clear();
  for (const url of urls) {
    await dropEphemeralTestDatabase(url);
  }
}
