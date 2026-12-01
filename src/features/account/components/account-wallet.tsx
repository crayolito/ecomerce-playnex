"use client";

import { useState } from "react";
import type { AccountUser, AccountWalletMocks } from "../../../../data/account.types";
import { toast } from "@/components/toast";
import { formatBs } from "../lib/format-bs";
import { formatUsdtFromBs } from "../lib/format-usdt";
import {
  ACCOUNT_CTA_CLASS,
  ACCOUNT_INPUT_CLASS,
  ACCOUNT_PAGE_CLASS,
} from "../lib/account-ui";
import { AccountEmptyState } from "./account-empty-state";
import { NavWalletIcon } from "./account-nav-icons";
import { StatCard } from "./stat-card";

type AccountWalletProps = {
  user: AccountUser;
  wallet: AccountWalletMocks;
};

type CurrencyToggle = "bs" | "usdt";

function parseManualBsToCentavos(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (normalized === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [wholePart, fractionPart = ""] = normalized.split(".");
  const whole = Number(wholePart);
  const fraction = Number((fractionPart + "00").slice(0, 2));
  if (!Number.isInteger(whole) || whole < 0) return null;
  return whole * 100 + fraction;
}

export function AccountWallet({ user, wallet }: AccountWalletProps) {
  const [currency, setCurrency] = useState<CurrencyToggle>("bs");
  const [saldoCentavos, setSaldoCentavos] = useState(user.saldoCentavos);
  const [selectedDenom, setSelectedDenom] = useState<number | null>(
    wallet.denominationsCentavos[1] ?? wallet.denominationsCentavos[0] ?? null,
  );
  const [manualBs, setManualBs] = useState("");

  function formatBalance(centavos: number): string {
    return currency === "bs"
      ? formatBs(centavos)
      : formatUsdtFromBs(centavos, wallet.usdtBsCentavos);
  }

  function resolveRechargeCentavos(): number | null {
    if (manualBs.trim() !== "") {
      return parseManualBsToCentavos(manualBs);
    }
    return selectedDenom;
  }

  function handleRecharge() {
    const amount = resolveRechargeCentavos();
    if (amount === null || amount <= 0) {
      toast.error("Elegí un monto o escribí uno válido");
      return;
    }

    setSaldoCentavos((current) => current + amount);
    const whole = Math.trunc(amount / 100);
    const fraction = amount % 100;
    const fractionPad = fraction < 10 ? `0${fraction}` : String(fraction);
    toast.success(`Recarga procesada: +${whole}.${fractionPad} Bs`);
  }

  return (
    <main data-testid="account-wallet" className={ACCOUNT_PAGE_CLASS}>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Mi Billetera
        </h1>
        <p className="max-w-xl text-sm text-muted sm:text-base">
          Consultá tu saldo y simulá una recarga (mock).
        </p>
      </header>

      <StatCard
        label="Saldo disponible"
        value={saldoCentavos}
        formatValue={formatBalance}
        icon={<NavWalletIcon className="h-5 w-5" />}
        testId="wallet-balance"
        footer={
          <div
            role="group"
            aria-label="Moneda de visualización"
            className="inline-flex rounded-lg bg-bg p-1"
          >
            <ToggleChip
              label="Bs"
              selected={currency === "bs"}
              onClick={() => setCurrency("bs")}
              testId="wallet-toggle-bs"
            />
            <ToggleChip
              label="USDT"
              selected={currency === "usdt"}
              onClick={() => setCurrency("usdt")}
              testId="wallet-toggle-usdt"
            />
          </div>
        }
      />

      <section
        aria-labelledby="wallet-recharge-heading"
        className="space-y-4 rounded-xl bg-surface p-5 shadow-elevate-sm sm:p-6"
      >
        <h2
          id="wallet-recharge-heading"
          className="text-base font-semibold text-text"
        >
          Recargar saldo
        </h2>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Montos sugeridos">
          {wallet.denominationsCentavos.map((centavos) => {
            const selected = selectedDenom === centavos;
            return (
              <button
                key={centavos}
                type="button"
                data-testid={`wallet-denom-${centavos}`}
                aria-pressed={selected}
                onClick={() => {
                  setSelectedDenom(centavos);
                  setManualBs("");
                }}
                className={[
                  "inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2 text-sm font-medium tabular-nums transition-[filter,background-color,color] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                  selected
                    ? "bg-action text-text"
                    : "bg-bg text-muted hover:brightness-125 hover:text-text active:brightness-90",
                ].join(" ")}
              >
                Bs {Math.trunc(centavos / 100)}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <label htmlFor="wallet-manual-amount" className="text-sm font-medium text-text">
              Monto manual (Bs)
            </label>
            <input
              id="wallet-manual-amount"
              type="text"
              inputMode="decimal"
              placeholder="Ej. 150"
              value={manualBs}
              onChange={(event) => {
                setManualBs(event.target.value);
                setSelectedDenom(null);
              }}
              className={ACCOUNT_INPUT_CLASS}
            />
          </div>
          <button
            type="button"
            className={`${ACCOUNT_CTA_CLASS} w-fit shrink-0 self-start sm:self-auto`}
            data-testid="wallet-recharge-submit"
            onClick={handleRecharge}
          >
            Recargar
          </button>
        </div>
      </section>

      <section aria-labelledby="wallet-movements-heading" className="space-y-3">
        <h2
          id="wallet-movements-heading"
          className="text-base font-semibold text-text"
        >
          Movimientos
        </h2>
        <AccountEmptyState
          testId="wallet-movements-empty"
          title={wallet.movementsEmptyTitle}
          body={wallet.movementsEmptyBody}
        />
      </section>
    </main>
  );
}

function ToggleChip({
  label,
  selected,
  onClick,
  testId,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={selected}
      onClick={onClick}
      className={[
        "inline-flex min-h-11 min-w-16 items-center justify-center rounded-md px-3 text-sm font-medium transition-[filter,background-color,color] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
        selected
          ? "bg-action text-text"
          : "text-muted hover:text-text hover:brightness-125",
      ].join(" ")}
    >
      {label}
    </button>
  );
}
