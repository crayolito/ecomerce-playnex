import assert from "node:assert/strict";
import { test } from "node:test";
import { assertDbmateTargetPolicy } from "./dbmate.mjs";
import {
  HarnessError,
  PLAYNEX_TEST_PORT,
  PLAYNEX_LEGACY_TEST_PORT,
  TEST_PORT_REFUSED,
  TEST_REMOTE_REFUSED,
} from "./pg-test-harness.mjs";

test("dbmate test DSN: rechaza host remoto", () => {
  const url = "postgresql://playnex_test@8.8.8.8:" + PLAYNEX_TEST_PORT + "/playnex_test";
  assert.throws(
    () => assertDbmateTargetPolicy(url, ["up"], {}, { skipCluster: true }),
    (err) => err instanceof HarnessError && err.code === TEST_REMOTE_REFUSED,
  );
});

test("dbmate test DSN: rechaza puerto legacy 15437 sin flag", () => {
  const url = "postgresql://playnex_test@127.0.0.1:" + PLAYNEX_LEGACY_TEST_PORT + "/playnex_test";
  assert.throws(
    () => assertDbmateTargetPolicy(url, ["up"], {}, { skipCluster: true }),
    (err) => err instanceof HarnessError && err.code === TEST_PORT_REFUSED,
  );
});

test("dbmate test DSN: acepta :5433 con skipCluster (sin PG)", () => {
  const url = "postgresql://playnex_test@127.0.0.1:" + PLAYNEX_TEST_PORT + "/playnex_test";
  const out = assertDbmateTargetPolicy(url, ["up"], {}, { skipCluster: true });
  assert.equal(out.mode, "test");
  assert.equal(out.info.database, "playnex_test");
});

test("dbmate ops: up sin confirmacion refuse (destino simulado)", () => {
  const url = "postgresql://playnex_migrator_prod@127.0.0.1:5432/playnexstore";
  assert.throws(
    () => assertDbmateTargetPolicy(url, ["up"], {}),
    (err) => err instanceof Error && /DBMATE_CONFIRM_REQUIRED/.test(err.message),
  );
});

test("dbmate ops: up con DBMATE_CONFIRM_DATABASE=playnexstore OK (simulado)", () => {
  const url = "postgresql://playnex_migrator_prod@127.0.0.1:5432/playnexstore";
  const out = assertDbmateTargetPolicy(url, ["up"], { DBMATE_CONFIRM_DATABASE: "playnexstore" });
  assert.equal(out.mode, "ops");
  assert.equal(out.info.database, "playnexstore");
});

test("dbmate ops: down exige DBMATE_ALLOW_DOWN ademas de confirm", () => {
  const url = "postgresql://playnex_migrator_qa@127.0.0.1:5432/playnexstore_qa";
  assert.throws(
    () => assertDbmateTargetPolicy(url, ["down"], { DBMATE_CONFIRM_DATABASE: "playnexstore_qa" }),
    (err) => err instanceof Error && /DBMATE_DOWN_REFUSED/.test(err.message),
  );
  const out = assertDbmateTargetPolicy(url, ["down"], {
    DBMATE_CONFIRM_DATABASE: "playnexstore_qa",
    DBMATE_ALLOW_DOWN: "playnexstore_qa",
  });
  assert.equal(out.mode, "ops");
});

test("dbmate ops: confirm con nombre distinto a BD refuse", () => {
  const url = "postgresql://playnex_migrator_prod@10.0.0.5:5432/playnexstore";
  assert.throws(
    () => assertDbmateTargetPolicy(url, ["up"], { DBMATE_CONFIRM_DATABASE: "playnexstore_qa" }),
    (err) => err instanceof Error && /DBMATE_CONFIRM_REQUIRED/.test(err.message),
  );
});
