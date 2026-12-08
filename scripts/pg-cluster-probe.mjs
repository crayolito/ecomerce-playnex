#!/usr/bin/env node
import pg from "pg";
const url = process.argv[2];
const expected = process.argv[3];
if (!url || !expected) {
  console.error("Uso: pg-cluster-probe.mjs dsn expectedClusterName");
  process.exit(2);
}
const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
try {
  await client.connect();
  const { rows } = await client.query("SHOW cluster_name");
  const got = rows[0]?.cluster_name ?? "";
  if (got !== expected) {
    console.error("TEST_CLUSTER_REFUSED: cluster_name=" + got + " esperado=" + expected);
    process.exit(3);
  }
  console.log("OK cluster_name=" + got);
  process.exit(0);
} catch (err) {
  console.error("TEST_CLUSTER_PROBE_FAIL: " + (err instanceof Error ? err.message : String(err)));
  process.exit(1);
} finally {
  try { await client.end(); } catch { /* ignore */ }
}
