#!/usr/bin/env node
/**
 * Rotación de `PLAYNEX_DATA_KEYRING` con re-cifrado de blobs (AC-S5).
 *
 * Contrato del keyring (mismo que `src/lib/crypto/data-keyring.ts`):
 *   base64( [u8 versión activa] + N × ( [u8 versión] + 32 bytes AES-256 ) )
 *
 * Modos (uno por invocación):
 *   --dry-run  cuenta blobs por estado (activa / requiere re-cifrado / corrupto), sin escribir
 *   --apply    re-cifra por lotes keyset con la clave activa y nonce nuevo
 *   --verify   exige 0 referencias a claves viejas y 0 blobs corruptos
 *
 * Seguridad: nunca imprime claves, DSN, plaintext ni valores de columnas. Los
 * blobs se descifran probando las claves del keyring; el primer byte del blob
 * es la versión de layout, NO la versión de la clave.
 */
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { Client } from "pg";
import {
  KEYRING_AES_KEY_LENGTH,
  decodeKeyringBlob,
  encodeKeyringBlob,
} from "./keyring-blob.mjs";

export const KEYRING_ROTATE_BATCH_SIZE = 500;
const MAX_VERSION = 255;
const ENTRY_LENGTH = 1 + KEYRING_AES_KEY_LENGTH;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** Tablas/columnas cifradas con `PLAYNEX_DATA_KEYRING` (allowlist fija). */
export const ROTATION_TARGETS = Object.freeze([
  { table: "deliveries", column: "content_enc" },
  { table: "stock_units", column: "payload_enc" },
  { table: "payment_method_credentials", column: "value_enc" },
]);

export class KeyringRotateError extends Error {
  /**
   * @param {string} message
   * @param {{ cause?: unknown }} [opts]
   */
  constructor(message, opts = {}) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = "KeyringRotateError";
  }
}

/**
 * Parsea el env del keyring. Nunca incluye el valor recibido en errores.
 * @param {string | null | undefined} raw
 */
export function parseKeyringEnv(raw) {
  const value = String(raw ?? "").trim();
  if (!value || value.length % 4 !== 0 || !BASE64_RE.test(value)) {
    throw new KeyringRotateError("PLAYNEX_DATA_KEYRING inválido");
  }
  const blob = Buffer.from(value, "base64");
  if (blob.length < 1 + ENTRY_LENGTH) {
    throw new KeyringRotateError("PLAYNEX_DATA_KEYRING inválido");
  }
  if ((blob.length - 1) % ENTRY_LENGTH !== 0) {
    throw new KeyringRotateError("PLAYNEX_DATA_KEYRING inválido");
  }
  const activeVersion = blob[0];
  if (activeVersion < 1 || activeVersion > MAX_VERSION) {
    throw new KeyringRotateError("PLAYNEX_DATA_KEYRING inválido");
  }
  /** @type {Map<number, Buffer>} */
  const keys = new Map();
  for (let offset = 1; offset < blob.length; offset += ENTRY_LENGTH) {
    const version = blob[offset];
    if (version < 1 || version > MAX_VERSION || keys.has(version)) {
      throw new KeyringRotateError("PLAYNEX_DATA_KEYRING inválido");
    }
    keys.set(
      version,
      Buffer.from(blob.subarray(offset + 1, offset + ENTRY_LENGTH)),
    );
  }
  const activeKey = keys.get(activeVersion);
  if (!activeKey) {
    throw new KeyringRotateError("PLAYNEX_DATA_KEYRING inválido");
  }
  return { activeVersion, activeKey, keys };
}

/**
 * Clasifica un blob descifrándolo con la clave activa y luego con las viejas.
 * @param {unknown} blob
 * @param {{ activeVersion: number, activeKey: Buffer, keys: Map<number, Buffer> }} keyring
 * @returns {{ status: "active" | "old" | "corrupt", plaintext?: Buffer }}
 */
export function classifyBlob(blob, keyring) {
  if (!(blob instanceof Uint8Array) || blob.length === 0) {
    return { status: "corrupt" };
  }
  const bytes = Buffer.from(blob);
  try {
    return {
      status: "active",
      plaintext: decodeKeyringBlob(bytes, keyring.activeKey),
    };
  } catch {
    // Probar versiones viejas (la versión de clave no está en el blob).
  }
  for (const [version, key] of keyring.keys) {
    if (version === keyring.activeVersion) continue;
    try {
      return {
        status: "old",
        plaintext: decodeKeyringBlob(bytes, key),
      };
    } catch {
      // Siguiente versión.
    }
  }
  return { status: "corrupt" };
}

/**
 * Re-cifra un blob con la clave activa y nonce nuevo.
 * @param {Buffer} plaintext
 * @param {Buffer} activeKey
 */
export function reencryptBlob(plaintext, activeKey) {
  const blob = encodeKeyringBlob(plaintext, activeKey, {
    nonce: randomBytes(12),
  });
  return blob;
}

/** @param {"dry-run" | "apply" | "verify"} mode */
function emptyTableStats(table, mode) {
  return {
    table,
    mode,
    total: 0,
    active: 0,
    old: 0,
    corrupt: 0,
    updated: 0,
    corruptIds: [],
  };
}

/**
 * @param {Client} client
 * @param {{ table: string, column: string }} target
 * @param {"dry-run" | "apply" | "verify"} mode
 * @param {ReturnType<typeof parseKeyringEnv>} keyring
 * @param {number} batchSize
 */
async function processTarget(client, target, mode, keyring, batchSize) {
  const stats = emptyTableStats(target.table, mode);
  let cursor = "00000000-0000-0000-0000-000000000000";
  const selectSql = `SELECT id, ${target.column} AS blob
                       FROM ${target.table}
                      WHERE id > $1::uuid AND ${target.column} IS NOT NULL
                      ORDER BY id ASC
                      LIMIT $2`;

  for (;;) {
    await client.query("BEGIN");
    let rows;
    try {
      const result = await client.query(selectSql, [cursor, batchSize]);
      rows = result.rows;
      if (rows.length === 0) {
        await client.query("COMMIT");
        break;
      }
      for (const row of rows) {
        const id = String(row.id);
        const blob = row.blob;
        const classified = classifyBlob(blob, keyring);
        stats.total += 1;
        if (classified.status === "active") {
          stats.active += 1;
        } else if (classified.status === "old") {
          stats.old += 1;
          if (mode === "apply") {
            const next = reencryptBlob(
              classified.plaintext,
              keyring.activeKey,
            );
            await client.query(
              `UPDATE ${target.table} SET ${target.column} = $1 WHERE id = $2::uuid`,
              [next, id],
            );
            stats.updated += 1;
          }
        } else {
          stats.corrupt += 1;
          stats.corruptIds.push(id);
        }
      }
      await client.query("COMMIT");
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // La sesión ya quedó inutilizable: manda el error original.
      }
      throw err;
    }
    cursor = String(rows[rows.length - 1].id);
    if (rows.length < batchSize) break;
  }
  return stats;
}

/**
 * Ejecuta la rotación completa contra un `Client` ya conectado (testeable).
 * @param {{ client: Client, keyringEnv?: string | null, mode: "dry-run" | "apply" | "verify", batchSize?: number, write?: (line: string) => void }} input
 */
export async function runKeyringRotation(input) {
  const { client, mode } = input;
  const write = input.write ?? ((line) => console.log(line));
  const batchSize = Math.max(
    1,
    Math.min(
      5000,
      Number.isFinite(input.batchSize)
        ? Math.trunc(Number(input.batchSize))
        : KEYRING_ROTATE_BATCH_SIZE,
    ),
  );
  const keyring = parseKeyringEnv(input.keyringEnv ?? process.env.PLAYNEX_DATA_KEYRING);
  write(`mode=${mode} active_version=${keyring.activeVersion}`);

  const results = [];
  for (const target of ROTATION_TARGETS) {
    const stats = await processTarget(
      client,
      target,
      mode,
      keyring,
      batchSize,
    );
    results.push(stats);
    write(
      `table=${stats.table} total=${stats.total} active=${stats.active} old=${stats.old} updated=${stats.updated} corrupt=${stats.corrupt}` +
        (stats.corruptIds.length > 0
          ? ` corrupt_ids=${stats.corruptIds.join(",")}`
          : ""),
    );
  }

  const summary = results.reduce(
    (acc, s) => ({
      total: acc.total + s.total,
      active: acc.active + s.active,
      old: acc.old + s.old,
      updated: acc.updated + s.updated,
      corrupt: acc.corrupt + s.corrupt,
    }),
    { total: 0, active: 0, old: 0, updated: 0, corrupt: 0 },
  );
  const oldReferences = summary.old;
  write(
    `SUMMARY mode=${mode} active_version=${keyring.activeVersion} total=${summary.total} active=${summary.active} old=${summary.old} updated=${summary.updated} corrupt=${summary.corrupt} old_references=${oldReferences}`,
  );

  const failed =
    summary.corrupt > 0 || (mode === "verify" && oldReferences > 0);
  return { ...summary, oldReferences, failed };
}

function parseMode(argv) {
  const modes = argv.filter((arg) =>
    ["--dry-run", "--apply", "--verify"].includes(arg),
  );
  const unknown = argv.filter(
    (arg) => !["--dry-run", "--apply", "--verify"].includes(arg),
  );
  if (unknown.length > 0 || modes.length !== 1) return null;
  if (modes[0] === "--dry-run") return "dry-run";
  if (modes[0] === "--apply") return "apply";
  return "verify";
}

function usage() {
  return "Uso: node scripts/keyring-rotate.mjs (--dry-run | --apply | --verify)";
}

async function main(argv) {
  const mode = parseMode(argv);
  if (!mode) {
    console.error(usage());
    return 2;
  }
  const keyringEnv = process.env.PLAYNEX_DATA_KEYRING;
  if (!keyringEnv || !keyringEnv.trim()) {
    console.error("ERROR falta PLAYNEX_DATA_KEYRING");
    return 1;
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !databaseUrl.trim()) {
    console.error("ERROR falta DATABASE_URL");
    return 1;
  }

  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10_000,
  });
  try {
    // Valida el keyring antes de abrir conexión (falla sin tocar la BD).
    parseKeyringEnv(keyringEnv);
    await client.connect();
    const result = await runKeyringRotation({
      client,
      keyringEnv,
      mode,
    });
    return result.failed ? 1 : 0;
  } catch (err) {
    if (err instanceof KeyringRotateError) {
      console.error(`ERROR ${err.message}`);
    } else {
      // Nunca imprimir err.message/stack de pg: podría incluir detalles del DSN.
      const code =
        err && typeof err === "object" && "code" in err ? String(err.code) : "unknown";
      console.error(`ERROR operación de BD falló code=${code}`);
    }
    return 1;
  } finally {
    try {
      await client.end();
    } catch {
      // ignore
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
