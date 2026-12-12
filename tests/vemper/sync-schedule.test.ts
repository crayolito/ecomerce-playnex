import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FORCED_SYNC_COOLDOWN_MS,
  FORCED_SYNC_RATE_LIMIT,
  isSyncDue,
} from "../../src/features/vemper/domain/sync-schedule.ts";

const lastOk = new Date("2026-12-12T10:00:00.000Z");
const at = (minutes: number) => new Date(lastOk.getTime() + minutes * 60_000);

test("AC-SYNC-2: sin corrida ok previa siempre toca (baseline)", () => {
  assert.equal(isSyncDue({ now: at(0), lastOkAt: null, syncIntervalMinutes: 30 }), true);
});

test("AC-SYNC-2: a los 29 min no toca; a los 30 sí", () => {
  assert.equal(isSyncDue({ now: at(29), lastOkAt: lastOk, syncIntervalMinutes: 30 }), false);
  assert.equal(isSyncDue({ now: at(30), lastOkAt: lastOk, syncIntervalMinutes: 30 }), true);
});

test("AC-SYNC-2: intervalo 8 h no dispara a los 7 h 59", () => {
  assert.equal(isSyncDue({ now: at(479), lastOkAt: lastOk, syncIntervalMinutes: 480 }), false);
  assert.equal(isSyncDue({ now: at(480), lastOkAt: lastOk, syncIntervalMinutes: 480 }), true);
});

test("AC-SYNC-2: el botón forzado salta el intervalo", () => {
  assert.equal(
    isSyncDue({ now: at(1), lastOkAt: lastOk, syncIntervalMinutes: 480, forced: true }),
    true,
  );
});

test("AC-SYNC-2: la cadencia se mide desde el inicio de la última corrida ok", () => {
  assert.equal(
    isSyncDue({ now: at(29.5), lastOkAt: lastOk, syncIntervalMinutes: 30 }),
    false,
  );
  assert.equal(isSyncDue({ now: at(30), lastOkAt: lastOk, syncIntervalMinutes: 30 }), true);
});

test("AC-SYNC-3: cooldown y rate limit tienen los valores de la spec", () => {
  assert.equal(FORCED_SYNC_COOLDOWN_MS, 5 * 60_000);
  assert.equal(FORCED_SYNC_RATE_LIMIT, 10);
});
