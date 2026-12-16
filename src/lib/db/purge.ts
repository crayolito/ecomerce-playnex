/**
 * Infra de datos del `purge-tick`: invoca las 5 funciones SQL de retención tal
 * cual (0002 / 0010 / 0007 / 0017 / 0034). No duplica el `DELETE` en TS y no
 * edita las funciones (spec §7). Cada función corre en su **propia**
 * transacción con `SET LOCAL statement_timeout` acotado al remanente del
 * presupuesto.
 */
export type PurgeQueryable = {
  query(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
};

/** Presupuesto de pared de la corrida (`durationBudgetSeconds` del registro). */
export const PURGE_BUDGET_MS = 30_000;
/** Techo por función: deja margen bajo el timeout del scheduler. */
export const PURGE_FUNCTION_CAP_MS = 25_000;

export const PURGE_FUNCTIONS = [
  { fn: "purge_expired_sessions", key: "sessions" },
  { fn: "purge_expired_user_tokens", key: "userTokens" },
  { fn: "purge_refund_guest_contact", key: "guestContact" },
  // 0017: el cuerpo del webhook ya no se guarda, pero la fila (hash + resumen)
  // tampoco tiene por qué vivir para siempre: misma ventana de 90 días.
  { fn: "purge_webhook_events", key: "webhookEvents" },
  // 0034: fallos de autenticación (lockout persistente) con retención fija 24 h.
  { fn: "purge_expired_auth_attempts", key: "authAttempts" },
] as const;

export type PurgeCounters = {
  sessions: number | null;
  userTokens: number | null;
  guestContact: number | null;
  webhookEvents: number | null;
  authAttempts: number | null;
};

export type PurgeRunData = PurgeCounters & {
  /** Funciones **no ejecutadas** por presupuesto (nombre de la función SQL). */
  skippedFunctions: string[];
  durationMs: number;
  correlationId: string;
};

export type PurgeRun = {
  data: PurgeRunData;
  /** Primer error de una función; el resto igual corre (AC-OPS37). */
  error: unknown | null;
};

/**
 * Un fallo no corta la corrida: la función siguiente se ejecuta igual y el
 * error se devuelve para que el handler responda 500 con `errorCode`.
 */
export async function runRetentionPurge(input: {
  client: PurgeQueryable;
  correlationId: string;
  budgetMs?: number;
  clock?: () => number;
}): Promise<PurgeRun> {
  const clock = input.clock ?? Date.now;
  const budget = input.budgetMs ?? PURGE_BUDGET_MS;
  const startedAt = clock();
  const data: PurgeRunData = {
    sessions: null,
    userTokens: null,
    guestContact: null,
    webhookEvents: null,
    authAttempts: null,
    skippedFunctions: [],
    durationMs: 0,
    correlationId: input.correlationId,
  };
  let error: unknown = null;

  for (const { fn, key } of PURGE_FUNCTIONS) {
    const remaining = budget - (clock() - startedAt);
    if (remaining <= 0) {
      data.skippedFunctions.push(fn);
      continue;
    }
    try {
      await input.client.query("BEGIN");
      await input.client.query(
        `SET LOCAL statement_timeout = ${Math.min(PURGE_FUNCTION_CAP_MS, remaining)}`,
      );
      const result = await input.client.query(`SELECT ${fn}() AS n`);
      await input.client.query("COMMIT");
      data[key] = Number(result.rows[0]?.n ?? 0);
    } catch (err) {
      try {
        await input.client.query("ROLLBACK");
      } catch {
        /* la sesión ya quedó inutilizable: el error original manda */
      }
      if (error === null) error = err;
    }
  }

  data.durationMs = clock() - startedAt;
  return { data, error };
}
