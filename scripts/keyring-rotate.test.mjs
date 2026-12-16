/**
 * AC-S5 — rotación de keyring: dry-run, apply, verify, idempotencia y blob corrupto.
 * Claves efímeras de test (nunca material de despliegue).
 * node --test scripts/keyring-rotate.test.mjs
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import {
  decodeKeyringBlob,
  encodeKeyringBlob,
} from "./keyring-blob.mjs";
import {
  parseKeyringEnv,
  runKeyringRotation,
} from "./keyring-rotate.mjs";
import {
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scriptPath = join(root, "scripts/keyring-rotate.mjs");
const hasDb = isHappyPathAvailable();

function key() {
  return randomBytes(32);
}

function keyringEnv(entries, activeVersion) {
  const parts = [Buffer.from([activeVersion])];
  for (const [version, bytes] of entries) {
    parts.push(Buffer.from([version]), bytes);
  }
  return Buffer.concat(parts).toString("base64");
}

function summaryOf(stdout) {
  const line = stdout
    .split("\n")
    .find((l) => l.startsWith("SUMMARY "));
  assert.ok(line, `falta SUMMARY en salida: ${stdout}`);
  return Object.fromEntries(
    line
      .slice("SUMMARY ".length)
      .split(/\s+/)
      .map((pair) => {
        const i = pair.indexOf("=");
        return [pair.slice(0, i), pair.slice(i + 1)];
      }),
  );
}

function runCli(mode, url, kr) {
  return spawnSync(process.execPath, [scriptPath, mode], {
    cwd: root,
    env: {
      ...process.env,
      DATABASE_URL: url,
      PLAYNEX_DATA_KEYRING: kr,
    },
    encoding: "utf8",
  });
}

async function createMinimalDb(url) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`
      CREATE TABLE deliveries (
        id uuid PRIMARY KEY,
        content_enc bytea,
        untouched text NOT NULL DEFAULT 'keep'
      );
      CREATE TABLE stock_units (
        id uuid PRIMARY KEY,
        payload_enc bytea NOT NULL,
        untouched text NOT NULL DEFAULT 'keep'
      );
      CREATE TABLE payment_method_credentials (
        id uuid PRIMARY KEY,
        value_enc bytea NOT NULL,
        untouched text NOT NULL DEFAULT 'keep'
      );
    `);
  } finally {
    await client.end();
  }
}

test("S5: parseKeyringEnv rechaza valores inválidos sin filtrar el contenido", () => {
  assert.throws(() => parseKeyringEnv(""), /inválido/);
  assert.throws(() => parseKeyringEnv("no-es-base64!"), /inválido/);
  const valid = keyringEnv(
    [
      [2, key()],
      [1, key()],
    ],
    2,
  );
  const parsed = parseKeyringEnv(valid);
  assert.equal(parsed.activeVersion, 2);
  assert.deepEqual([...parsed.keys.keys()].sort(), [1, 2]);
});

test("S5: dry-run, apply, verify, idempotencia y corrupto contra PG local", { skip: !hasDb }, async () => {
  const eph = await createEphemeralTestDatabase("krotate", {
    bootstrap: false,
  });
  const url = eph.url;
  let client = null;
  try {
    await createMinimalDb(url);
    client = new Client({ connectionString: url });
    await client.connect();

    const k1 = key();
    const k2 = key();
    const kr = keyringEnv(
      [
        [2, k2],
        [1, k1],
      ],
      2,
    );

    const plaintexts = {
      deliveries: JSON.stringify({
        Usuario: "u-test",
        "Contraseña": "p-secreta-123",
      }),
      stock_units: "stock-secreto-123:pass-456:host.test",
      payment_method_credentials: "api-key-secreta-789",
    };
    const ids = {};
    for (const [table, column, plaintext] of [
      ["deliveries", "content_enc", plaintexts.deliveries],
      ["stock_units", "payload_enc", plaintexts.stock_units],
      [
        "payment_method_credentials",
        "value_enc",
        plaintexts.payment_method_credentials,
      ],
    ]) {
      const id = randomUUID();
      ids[table] = id;
      await client.query(
        `INSERT INTO ${table} (id, ${column}, untouched) VALUES ($1, $2, 'sentinela')`,
        [id, encodeKeyringBlob(Buffer.from(plaintext, "utf8"), k1)],
      );
    }

    const initialRows = {};
    for (const [table, column] of [
      ["deliveries", "content_enc"],
      ["stock_units", "payload_enc"],
      ["payment_method_credentials", "value_enc"],
    ]) {
      const r = await client.query(
        `SELECT ${column} AS blob, untouched FROM ${table} WHERE id = $1`,
        [ids[table]],
      );
      initialRows[table] = r.rows[0];
    }

    const secrets = [
      k1.toString("base64"),
      k2.toString("base64"),
      kr,
      url,
      ...Object.values(plaintexts),
    ];
    const assertNoLeak = (result) => {
      const out = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
      for (const secret of secrets) {
        assert.equal(
          out.includes(secret),
          false,
          `la salida no debe contener secreto/DSN/plaintext (${secret.slice(0, 6)}…)`,
        );
      }
    };

    // dry-run: 3 filas viejas, 0 corrupción, sin escribir.
    const dry = runCli("--dry-run", url, kr);
    assert.equal(dry.status, 0, dry.stdout + dry.stderr);
    assertNoLeak(dry);
    assert.deepEqual(
      {
        total: summaryOf(dry.stdout).total,
        active: summaryOf(dry.stdout).active,
        old: summaryOf(dry.stdout).old,
        updated: summaryOf(dry.stdout).updated,
        corrupt: summaryOf(dry.stdout).corrupt,
      },
      { total: "3", active: "0", old: "3", updated: "0", corrupt: "0" },
    );
    for (const [table, column] of [
      ["deliveries", "content_enc"],
      ["stock_units", "payload_enc"],
      ["payment_method_credentials", "value_enc"],
    ]) {
      const r = await client.query(
        `SELECT ${column} AS blob FROM ${table} WHERE id = $1`,
        [ids[table]],
      );
      assert.deepEqual(r.rows[0].blob, initialRows[table].blob);
    }

    // verify con viejas presentes: falla (old_references > 0).
    const verifyOld = runCli("--verify", url, kr);
    assert.notEqual(verifyOld.status, 0);
    assertNoLeak(verifyOld);
    assert.equal(summaryOf(verifyOld.stdout).old_references, "3");

    // apply: re-cifra las 3, preserva plaintext exacto y resto de columnas.
    const apply = runCli("--apply", url, kr);
    assert.equal(apply.status, 0, apply.stdout + apply.stderr);
    assertNoLeak(apply);
    assert.deepEqual(
      {
        total: summaryOf(apply.stdout).total,
        updated: summaryOf(apply.stdout).updated,
        corrupt: summaryOf(apply.stdout).corrupt,
      },
      { total: "3", updated: "3", corrupt: "0" },
    );
    const afterApply = {};
    for (const [table, column, plaintext] of [
      ["deliveries", "content_enc", plaintexts.deliveries],
      ["stock_units", "payload_enc", plaintexts.stock_units],
      [
        "payment_method_credentials",
        "value_enc",
        plaintexts.payment_method_credentials,
      ],
    ]) {
      const r = await client.query(
        `SELECT ${column} AS blob, untouched FROM ${table} WHERE id = $1`,
        [ids[table]],
      );
      afterApply[table] = r.rows[0].blob;
      assert.equal(r.rows[0].untouched, "sentinela");
      assert.deepEqual(
        decodeKeyringBlob(r.rows[0].blob, k2),
        Buffer.from(plaintext, "utf8"),
      );
      assert.notDeepEqual(
        r.rows[0].blob.subarray(1, 13),
        initialRows[table].blob.subarray(1, 13),
        "nonce nuevo por fila",
      );
      assert.notDeepEqual(r.rows[0].blob, initialRows[table].blob);
    }

    // Segunda corrida apply: idempotente, no modifica blobs.
    const apply2 = runCli("--apply", url, kr);
    assert.equal(apply2.status, 0, apply2.stdout + apply2.stderr);
    assertNoLeak(apply2);
    assert.equal(summaryOf(apply2.stdout).updated, "0");
    assert.equal(summaryOf(apply2.stdout).old, "0");
    assert.equal(summaryOf(apply2.stdout).active, "3");
    for (const [table, column] of [
      ["deliveries", "content_enc"],
      ["stock_units", "payload_enc"],
      ["payment_method_credentials", "value_enc"],
    ]) {
      const r = await client.query(
        `SELECT ${column} AS blob FROM ${table} WHERE id = $1`,
        [ids[table]],
      );
      assert.deepEqual(r.rows[0].blob, afterApply[table]);
    }

    // verify con activa: 0 referencias viejas y 0 corruptos.
    const verify = runCli("--verify", url, kr);
    assert.equal(verify.status, 0, verify.stdout + verify.stderr);
    assertNoLeak(verify);
    assert.equal(summaryOf(verify.stdout).old_references, "0");
    assert.equal(summaryOf(verify.stdout).corrupt, "0");
    assert.equal(summaryOf(verify.stdout).active, "3");

    // Fila corrupta: no se actualiza, hace fallar apply y no filtra contenido.
    const corruptId = randomUUID();
    const corruptBlob = Buffer.from("blob-corrupto-sin-formato", "utf8");
    await client.query(
      `INSERT INTO deliveries (id, content_enc, untouched) VALUES ($1, $2, 'sentinela')`,
      [corruptId, corruptBlob],
    );
    const oldId = randomUUID();
    await client.query(
      `INSERT INTO stock_units (id, payload_enc, untouched) VALUES ($1, $2, 'sentinela')`,
      [oldId, encodeKeyringBlob(Buffer.from("otro-secreto-xyz", "utf8"), k1)],
    );
    const applyCorrupt = runCli("--apply", url, kr);
    assert.notEqual(applyCorrupt.status, 0);
    assertNoLeak(applyCorrupt);
    assert.equal(summaryOf(applyCorrupt.stdout).corrupt, "1");
    assert.match(applyCorrupt.stdout, new RegExp(corruptId));
    const corruptRow = await client.query(
      `SELECT content_enc AS blob FROM deliveries WHERE id = $1`,
      [corruptId],
    );
    assert.deepEqual(corruptRow.rows[0].blob, corruptBlob);
    const oldRow = await client.query(
      `SELECT payload_enc AS blob FROM stock_units WHERE id = $1`,
      [oldId],
    );
    assert.deepEqual(
      decodeKeyringBlob(oldRow.rows[0].blob, k2),
      Buffer.from("otro-secreto-xyz", "utf8"),
    );

    // verify falla mientras exista el corrupto.
    const verifyCorrupt = runCli("--verify", url, kr);
    assert.notEqual(verifyCorrupt.status, 0);
    assert.equal(summaryOf(verifyCorrupt.stdout).corrupt, "1");

    // runKeyringRotation directamente (sin CLI) también falla con corrupto.
    const direct = await runKeyringRotation({
      client,
      keyringEnv: kr,
      mode: "dry-run",
      write: () => {},
    });
    assert.equal(direct.failed, true);
    assert.equal(direct.corrupt, 1);
  } finally {
    if (client) await client.end().catch(() => {});
    await dropEphemeralTestDatabase(url).catch(() => {});
  }
});
