/**
 * T5 — núcleo de Server Actions de recarga sin Next ni DB: el `userId` sale
 * de la sesión resuelta en servidor, el monto entra crudo, los rechazos de
 * negocio se mapean a `code` y el resume reemite el token de la recarga
 * abierta llamando al refresh (misma recarga, nunca otra).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Pool } from "pg";
import {
  UNAUTHENTICATED,
  WALLET_TOPUP_DAILY_LIMIT,
  WALLET_TOPUP_NOT_FOUND,
  WALLET_TOPUP_REVIEW_PENDING,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  runResumeOpenWalletTopupAction,
  runStartWalletTopupAction,
  type WalletTopupActionDeps,
} from "../../src/features/cuenta/lib/wallet-topup-actions-core.ts";
import type {
  CreateWalletTopupInput,
  CreateWalletTopupResult,
  WalletTopupView,
} from "../../src/features/payments/lib/wallet-topup.ts";

type CreateFn = NonNullable<WalletTopupActionDeps["createTopup"]>;
type GetOpenFn = NonNullable<WalletTopupActionDeps["getOpenTopup"]>;

const unusedPool = new Pool({
  connectionString: "postgresql://unused:unused@127.0.0.1:1/unused",
  connectionTimeoutMillis: 1,
});

const view: WalletTopupView = {
  status: "created",
  amountBob: "100.00",
  baseUsdt: "14.37",
  amountUsdtExpected: "14.37000",
  fxRateToBob: "6.960000",
  noteCode: "AAAAA",
  expiresAt: "2026-12-23T20:15:00.000Z",
  createdAt: "2026-12-23T20:00:00.000Z",
  confirmedAt: null,
  fixedQr: null,
  failureReason: null,
  reviewReason: null,
};

test("T5 actions: start usa userId de sesión e IP del servidor, nunca del cliente", async () => {
  const captured: CreateWalletTopupInput[] = [];
  const resolveUserCalls: number[] = [];
  const resolveIpCalls: number[] = [];
  const deps: WalletTopupActionDeps = {
    resolveUserId: async () => {
      resolveUserCalls.push(1);
      return "session-user-1";
    },
    resolveIp: async () => {
      resolveIpCalls.push(1);
      return "203.0.113.5";
    },
    pool: unusedPool,
    correlationId: "corr-action-1",
    createTopup: (async (_deps, input): Promise<CreateWalletTopupResult> => {
      captured.push(input);
      return { topup: view, token: "tok-created", created: true };
    }) as CreateFn,
  };

  const result = await runStartWalletTopupAction({ amountRaw: "100.00" }, deps);
  assert.deepEqual(result, { ok: true, token: "tok-created" });
  assert.equal(resolveUserCalls.length, 1);
  assert.equal(resolveIpCalls.length, 1);
  assert.equal(captured.length, 1);
  assert.equal(captured[0]!.userId, "session-user-1");
  assert.equal(captured[0]!.amountBobRaw, "100.00");
  assert.equal(captured[0]!.ip, "203.0.113.5");
  assert.equal(captured[0]!.correlationId, "corr-action-1");
});

test("T5 actions: start sin sesión → UNAUTHENTICATED sin crear ni resolver IP", async () => {
  let createCalls = 0;
  let ipCalls = 0;
  const result = await runStartWalletTopupAction(
    { amountRaw: "100.00" },
    {
      resolveUserId: async () => null,
      resolveIp: async () => {
        ipCalls += 1;
        return "203.0.113.5";
      },
      pool: unusedPool,
      createTopup: (async () => {
        createCalls += 1;
        return { topup: view, token: "nope", created: true };
      }) as CreateFn,
    },
  );
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.error.code, UNAUTHENTICATED);
  assert.equal(createCalls, 0);
  assert.equal(ipCalls, 0);
});

test("T5 actions: rechazos de negocio se devuelven como code legible; inesperado se relanza", async () => {
  for (const code of [
    WALLET_TOPUP_DAILY_LIMIT,
    WALLET_TOPUP_REVIEW_PENDING,
    "WALLET_TOPUP_INVALID_AMOUNT",
  ]) {
    const result = await runStartWalletTopupAction(
      { amountRaw: "100.00" },
      {
        resolveUserId: async () => "session-user-1",
        resolveIp: async () => null,
        pool: unusedPool,
        correlationId: "corr-map",
        createTopup: (async () => {
          throw new BusinessError(code, undefined, "corr-map");
        }) as CreateFn,
      },
    );
    assert.equal(result.ok, false, code);
    assert.equal(!result.ok && result.error.code, code);
    assert.equal(!result.ok && result.error.correlationId, "corr-map");
  }

  await assert.rejects(
    () =>
      runStartWalletTopupAction(
        { amountRaw: "100.00" },
        {
          resolveUserId: async () => "session-user-1",
          resolveIp: async () => null,
          pool: unusedPool,
          createTopup: (async () => {
            throw new Error("boom inesperado");
          }) as CreateFn,
        },
      ),
    /boom inesperado/,
  );
});

test("T5 actions: resume reemite token de la recarga abierta de la sesión (refresh mismo monto)", async () => {
  const getOpenCalls: { userId: string }[] = [];
  const captured: CreateWalletTopupInput[] = [];
  const deps: WalletTopupActionDeps = {
    resolveUserId: async () => "session-user-2",
    resolveIp: async () => "203.0.113.6",
    pool: unusedPool,
    correlationId: "corr-resume",
    getOpenTopup: (async (_db, userId) => {
      getOpenCalls.push({ userId });
      return view;
    }) as GetOpenFn,
    createTopup: (async (_deps, input): Promise<CreateWalletTopupResult> => {
      captured.push(input);
      return { topup: view, token: "tok-refreshed", created: false };
    }) as CreateFn,
  };

  const result = await runResumeOpenWalletTopupAction(deps);
  assert.deepEqual(result, { ok: true, token: "tok-refreshed" });
  assert.deepEqual(getOpenCalls, [{ userId: "session-user-2" }]);
  assert.equal(captured.length, 1);
  assert.equal(captured[0]!.userId, "session-user-2");
  assert.equal(captured[0]!.amountBobRaw, "100.00");
  assert.equal(captured[0]!.ip, "203.0.113.6");
  assert.equal(captured[0]!.correlationId, "corr-resume");
});

test("T5 actions: resume sin sesión → UNAUTHENTICATED; sin recarga abierta → WALLET_TOPUP_NOT_FOUND", async () => {
  let getOpenCalls = 0;
  let createCalls = 0;
  const noSession = await runResumeOpenWalletTopupAction({
    resolveUserId: async () => null,
    resolveIp: async () => null,
    pool: unusedPool,
    getOpenTopup: (async () => {
      getOpenCalls += 1;
      return view;
    }) as GetOpenFn,
    createTopup: (async () => {
      createCalls += 1;
      return { topup: view, token: "nope", created: false };
    }) as CreateFn,
  });
  assert.equal(noSession.ok, false);
  assert.equal(!noSession.ok && noSession.error.code, UNAUTHENTICATED);
  assert.equal(getOpenCalls, 0);

  const noOpen = await runResumeOpenWalletTopupAction({
    resolveUserId: async () => "session-user-3",
    resolveIp: async () => null,
    pool: unusedPool,
    getOpenTopup: (async () => {
      getOpenCalls += 1;
      return null;
    }) as GetOpenFn,
    createTopup: (async () => {
      createCalls += 1;
      return { topup: view, token: "nope", created: false };
    }) as CreateFn,
  });
  assert.equal(noOpen.ok, false);
  assert.equal(!noOpen.ok && noOpen.error.code, WALLET_TOPUP_NOT_FOUND);
  assert.equal(getOpenCalls, 1);
  assert.equal(createCalls, 0);
});
