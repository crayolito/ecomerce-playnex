/**
 * Marca de frescura de la pantalla del proveedor: la última corrida ok vale
 * `intervalo × tolerancia`. Sin corrida ok el proveedor está vencido.
 */
export function isSyncStale(
  lastOkAt: string | null,
  syncIntervalMinutes: number,
  staleAfterIntervals: number,
  now: number = Date.now(),
): boolean {
  if (!lastOkAt) return true;
  const parsed = new Date(lastOkAt).getTime();
  if (Number.isNaN(parsed)) return true;
  return now - parsed > syncIntervalMinutes * staleAfterIntervals * 60_000;
}
