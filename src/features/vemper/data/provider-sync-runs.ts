import type { Queryable } from "../../entrega/data/db";

/** Historial de corridas por proveedor (INV-9: una fila por intento de sync). */
export type ProviderSyncRun = {
  id: string;
  provider: string;
  status: "running" | "ok" | "failed";
  itemsSeen: number | null;
  itemsChanged: number | null;
  balance: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
};

type Row = {
  id: string;
  provider: string;
  status: ProviderSyncRun["status"];
  items_seen: number | null;
  items_changed: number | null;
  balance: string | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
};

function toRun(row: Row): ProviderSyncRun {
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    itemsSeen: row.items_seen,
    itemsChanged: row.items_changed,
    balance: row.balance,
    error: row.error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export async function startSyncRun(db: Queryable, provider: string): Promise<string> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO provider_sync_runs (provider, status) VALUES ($1, 'running') RETURNING id`,
    [provider],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error("provider_sync_run sin id");
  return id;
}

export async function finishSyncRun(
  db: Queryable,
  input: {
    id: string;
    status: "ok" | "failed";
    itemsSeen?: number | null;
    itemsChanged?: number | null;
    balance?: string | null;
    /** Motivo redactado: nunca el body ni credenciales del proveedor. */
    error?: string | null;
    finishedAt?: Date;
  },
): Promise<void> {
  await db.query(
    `UPDATE provider_sync_runs
     SET status = $2, items_seen = $3, items_changed = $4, balance = $5,
         error = $6, finished_at = $7
     WHERE id = $1`,
    [
      input.id,
      input.status,
      input.itemsSeen ?? null,
      input.itemsChanged ?? null,
      input.balance ?? null,
      input.error ?? null,
      input.finishedAt ?? new Date(),
    ],
  );
}

export async function listRecentSyncRuns(
  db: Queryable,
  provider: string,
  limit = 10,
): Promise<ProviderSyncRun[]> {
  const result = await db.query<Row>(
    `SELECT id, provider, status, items_seen, items_changed, balance, error,
            started_at, finished_at
     FROM provider_sync_runs
     WHERE provider = $1
     ORDER BY started_at DESC
     LIMIT $2`,
    [provider, Math.min(50, Math.max(1, limit))],
  );
  return result.rows.map(toRun);
}
