/**
 * Base dedicada para los flujos de Google: los tests de migración (down/up)
 * corren sobre la base compartida del worktree, así que las suites de flujos
 * usan su propia base (`playnex_<slug>_test`) para no pelearse con ese DDL.
 */
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ensureTestDatabase,
  resolveTestDatabaseUrl,
  withDatabaseName,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export async function bootstrapGoogleTestDb(name: string): Promise<string> {
  const base = resolveTestDatabaseUrl();
  if (!base) throw new Error("falta DATABASE_URL_TEST");
  const url = withDatabaseName(base, name);
  await ensureTestDatabase(url);
  const boot = spawnSync(process.execPath, [join(root, "scripts/pg-test-bootstrap.mjs")], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
    encoding: "utf8",
  });
  if (boot.status !== 0) {
    throw new Error(`bootstrap ${name} falló: ${boot.stderr || boot.stdout}`);
  }
  return url;
}
