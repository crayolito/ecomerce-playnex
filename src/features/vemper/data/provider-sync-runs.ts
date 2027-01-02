import type { Queryable } from "../../entrega";

/** Historial de corridas por proveedor (INV-9: una fila por intento de sync). */
export type ProviderSyncRun = {
  id: string;
  provider: string;
  status: "running" | "ok" | "failed";
  /** `manual` = botón del admin; `cron` = scheduler externo (AC-SYNC-3). */
  trigger: "cron" | "manual";
  requestedBy: string | null;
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
  trigger: ProviderSyncRun["trigger"];
  requested_by: string | null;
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
    trigger: row.trigger,
    requestedBy: row.requested_by,
    itemsSeen: row.items_seen,
    itemsChanged: row.items_changed,
    balance: row.balance,
    error: row.error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export async function startSyncRun(
  db: Queryable,
  provider: string,
  options: { trigger?: "cron" | "manual"; requestedBy?: string | null } = {},
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO provider_sync_runs (provider, status, "trigger", requested_by)
     VALUES ($1, 'running', $2, $3) RETURNING id`,
    [provider, options.trigger ?? "cron", options.requestedBy ?? null],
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
    `SELECT id, provider, status, "trigger", requested_by, items_seen, items_changed,
            balance, error, started_at, finished_at
     FROM provider_sync_runs
     WHERE provider = $1
     ORDER BY started_at DESC
     LIMIT $2`,
    [provider, Math.min(50, Math.max(1, limit))],
  );
  return result.rows.map(toRun);
}

/** Corridas fallidas del proveedor para su pestaña de fallos (sin mezclar otros). */
export async function listFailedSyncRuns(
  db: Queryable,
  provider: string,
  limit = 20,
): Promise<ProviderSyncRun[]> {
  const result = await db.query<Row>(
    `SELECT id, provider, status, "trigger", requested_by, items_seen, items_changed,
            balance, error, started_at, finished_at
     FROM provider_sync_runs
     WHERE provider = $1 AND status = 'failed'
     ORDER BY started_at DESC
     LIMIT $2`,
    [provider, Math.min(50, Math.max(1, limit))],
  );
  return result.rows.map(toRun);
}

/** `started_at` de la última corrida `ok`; `null` = el proveedor nunca sincronizó bien. */
export async function lastOkSyncAt(db: Queryable, provider: string): Promise<Date | null> {
  const result = await db.query<{ started_at: string | null }>(
    `SELECT started_at FROM provider_sync_runs
     WHERE provider = $1 AND status = 'ok'
     ORDER BY started_at DESC
     LIMIT 1`,
    [provider],
  );
  const raw = result.rows[0]?.started_at;
  return raw === null || raw === undefined ? null : new Date(raw);
}

/** ¿Ya hubo un sync `ok`? El primero es el baseline y no auto-importa (AC-CAT-5). */
export async function hasOkSyncRun(db: Queryable, provider: string): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM provider_sync_runs WHERE provider = $1 AND status = 'ok'
     ) AS exists`,
    [provider],
  );
  return result.rows[0]?.exists === true;
}

/** Último intento (cualquier estado) — cooldown de 5 min del sync forzado (AC-SYNC-3). */
export async function lastSyncAttemptAt(db: Queryable, provider: string): Promise<Date | null> {
  const result = await db.query<{ started_at: string }>(
    `SELECT started_at FROM provider_sync_runs
     WHERE provider = $1
     ORDER BY started_at DESC
     LIMIT 1`,
    [provider],
  );
  const raw = result.rows[0]?.started_at;
  return raw === undefined ? null : new Date(raw);
}

/** Syncs forzados por un admin dentro de la ventana (rate limit 10/h, AC-SYNC-3). */
export async function countForcedSyncsSince(
  db: Queryable,
  input: { requestedBy: string; since: Date },
): Promise<number> {
  const result = await db.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM provider_sync_runs
     WHERE "trigger" = 'manual' AND requested_by = $1 AND started_at >= $2`,
    [input.requestedBy, input.since],
  );
  return Number(result.rows[0]?.count ?? "0");
}
