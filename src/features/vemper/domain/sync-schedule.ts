/**
 * Due-check del sync (AC-SYNC-2): la decisión de "toca llamar al proveedor" vive
 * acá, no en el cron. Puro y determinista — el reloj lo inyecta el llamador.
 *
 * Reglas:
 * - Sin corrida `ok` previa → toca (baseline).
 * - Una corrida forzada por el admin ignora el intervalo, pero el lock y el
 *   cooldown de 5 min viven en la Server Action.
 */
export type SyncDueInput = {
  now: Date;
  /** `started_at` de la última corrida `ok`; `null` = nunca hubo. Se usa el inicio
   * (no el fin) para que la cadencia no se corra la duración del sync. */
  lastOkAt: Date | null;
  syncIntervalMinutes: number;
  /** Botón "Sincronizar ahora": salta el intervalo, nunca el lock. */
  forced?: boolean;
};

export function isSyncDue(input: SyncDueInput): boolean {
  if (input.forced) return true;
  if (input.lastOkAt === null) return true;
  const dueAt = input.lastOkAt.getTime() + input.syncIntervalMinutes * 60_000;
  return input.now.getTime() >= dueAt;
}

/** ¿Puede el admin forzar un nuevo sync? Cooldown de 5 min desde el último intento. */
export const FORCED_SYNC_COOLDOWN_MS = 5 * 60_000;
/** Rate limit por admin: 10 syncs forzados por hora (ventana deslizante). */
export const FORCED_SYNC_RATE_LIMIT = 10;
export const FORCED_SYNC_RATE_WINDOW_MS = 60 * 60_000;
