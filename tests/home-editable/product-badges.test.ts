import assert from "node:assert/strict";
import { test } from "node:test";
import {
  resolveAutoProductBadge,
  resolvePromoBadge,
} from "../../src/features/shop-home/lib/product-badges";

const now = new Date("2026-12-20T12:00:00.000Z");

test("badges: Top en ventas (top 3), Nueva (<=14 días), Popular (4-8), sin saturar", () => {
  const recent = "2026-12-10T12:00:00.000Z";
  const old = "2026-12-01T12:00:00.000Z";

  assert.equal(
    resolveAutoProductBadge({ createdAt: old, salesRank30d: 1, now }),
    "Top en ventas",
  );
  assert.equal(
    resolveAutoProductBadge({ createdAt: recent, salesRank30d: 3, now }),
    "Top en ventas",
    "ventas ganan a Nueva",
  );
  assert.equal(
    resolveAutoProductBadge({ createdAt: recent, salesRank30d: null, now }),
    "Nueva",
  );
  assert.equal(
    resolveAutoProductBadge({ createdAt: recent, salesRank30d: 4, now }),
    "Nueva",
    "Nueva gana a Popular",
  );
  assert.equal(
    resolveAutoProductBadge({ createdAt: old, salesRank30d: 4, now }),
    "Popular",
  );
  assert.equal(
    resolveAutoProductBadge({ createdAt: old, salesRank30d: 8, now }),
    "Popular",
  );
  assert.equal(
    resolveAutoProductBadge({ createdAt: old, salesRank30d: 9, now }),
    null,
  );
  assert.equal(
    resolveAutoProductBadge({ createdAt: old, salesRank30d: null, now }),
    null,
  );
  assert.equal(
    resolveAutoProductBadge({ createdAt: null, salesRank30d: null, now }),
    null,
  );
});

test("badges: borde de 14 días y ribbon manual tiene prioridad", () => {
  assert.equal(
    resolveAutoProductBadge({
      createdAt: "2026-12-06T12:00:00.000Z",
      salesRank30d: null,
      now,
    }),
    "Nueva",
  );
  assert.equal(
    resolveAutoProductBadge({
      createdAt: "2026-12-06T11:59:59.999Z",
      salesRank30d: null,
      now,
    }),
    null,
  );
  assert.equal(
    resolvePromoBadge({
      manualRibbon: "Oferta",
      createdAt: "2026-12-19T12:00:00.000Z",
      salesRank30d: 1,
      now,
    }),
    null,
    "el ribbon manual se muestra en lugar del badge automático",
  );
  assert.equal(
    resolvePromoBadge({
      manualRibbon: "   ",
      createdAt: "2026-12-19T12:00:00.000Z",
      salesRank30d: 1,
      now,
    }),
    "Top en ventas",
  );
});
