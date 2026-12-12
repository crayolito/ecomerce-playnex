import { describeError, logEvent } from "../log/app-log";

/**
 * Una línea `tick.finished` / `tick.failed` por corrida (AC-OPS22).
 *
 * Vive en el **handler** y no en el worker: la corrida incluye el lock, la
 * validación de `?provider=` y el trabajo completo. `finish`/`fail` son
 * idempotentes para que ningún camino (skipped, lock perdido, error) emita
 * dos líneas de la misma corrida.
 *
 * `counters` es JSON plano de los numéricos del payload: el log es plano por
 * diseño, así el filtro sigue funcionando sin anidar objetos.
 */
export type TickCounters = Record<string, number>;

export type TickRunLogger = {
  finish(data?: unknown): void;
  fail(error: unknown): void;
};

export function numericCounters(data: unknown): TickCounters {
  const counters: TickCounters = {};
  if (!data || typeof data !== "object") return counters;
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      counters[key] = value;
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [nestedKey, nestedValue] of Object.entries(
        value as Record<string, unknown>,
      )) {
        if (typeof nestedValue === "number" && Number.isFinite(nestedValue)) {
          counters[`${key}.${nestedKey}`] = nestedValue;
        }
      }
    }
  }
  return counters;
}

export function startTickRun(input: {
  tick: string;
  correlationId: string;
  clock?: () => number;
}): TickRunLogger {
  const clock = input.clock ?? Date.now;
  const startedAt = clock();
  let emitted = false;

  const emit = (
    ok: boolean,
    fields: { counters?: TickCounters; error?: unknown },
  ): void => {
    if (emitted) return;
    emitted = true;
    logEvent(ok ? "info" : "error", ok ? "tick.finished" : "tick.failed", {
      tick: input.tick,
      ok,
      durationMs: clock() - startedAt,
      correlationId: input.correlationId,
      counters: JSON.stringify(fields.counters ?? {}),
      error: fields.error === undefined ? undefined : describeError(fields.error),
    });
  };

  return {
    finish(data) {
      emit(true, { counters: numericCounters(data) });
    },
    fail(error) {
      emit(false, { error });
    },
  };
}
