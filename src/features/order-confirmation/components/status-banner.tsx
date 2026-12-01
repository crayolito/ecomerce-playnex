import type { OrderConfirmationStatus } from "../../../../data/order-confirmation.types";
import { statusBannerCopy } from "../lib/order-status";
import { BannerCheckIcon, BannerClockIcon } from "./order-confirmation-icons";

type StatusBannerProps = {
  status: OrderConfirmationStatus;
};

export function StatusBanner({ status }: StatusBannerProps) {
  const copy = statusBannerCopy(status);
  const isSuccess = copy.tone === "success";
  const toneVar = isSuccess ? "var(--color-success)" : "var(--color-warning)";

  return (
    <section
      data-testid="order-status-banner"
      data-status={status}
      aria-labelledby="order-status-title"
      className="relative overflow-hidden rounded-2xl border px-4 py-4 shadow-elevate-sm sm:items-center sm:px-5 sm:py-5"
      style={{
        borderColor: `color-mix(in srgb, ${toneVar} 40%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${toneVar} 14%, var(--color-bg))`,
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(ellipse 80% 120% at 0% 0%, color-mix(in srgb, ${toneVar} 22%, transparent), transparent 65%), radial-gradient(ellipse 55% 90% at 100% 100%, color-mix(in srgb, ${toneVar} 12%, transparent), transparent 60%)`,
        }}
      />
      <div className="relative z-10 flex gap-4 sm:items-center">
        <span
          className={[
            "inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full",
            isSuccess ? "text-success" : "text-warning",
          ].join(" ")}
          style={{
            backgroundColor: `color-mix(in srgb, ${toneVar} 22%, transparent)`,
          }}
          aria-hidden="true"
        >
          {isSuccess ? <BannerCheckIcon /> : <BannerClockIcon />}
        </span>
        <div className="min-w-0 flex-1">
          <h1
            id="order-status-title"
            className={[
              "text-lg font-semibold sm:text-xl",
              isSuccess ? "text-success" : "text-warning",
            ].join(" ")}
          >
            {copy.title}
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-muted sm:text-base">
            {copy.description}
          </p>
        </div>
      </div>
    </section>
  );
}
