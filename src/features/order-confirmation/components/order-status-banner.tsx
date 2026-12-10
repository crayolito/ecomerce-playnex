import { orderStatusCopy, type OrderStatusTone } from "../lib/order-status-copy";
import {
  BannerAlertIcon,
  BannerCheckIcon,
  BannerClockIcon,
} from "./order-confirmation-icons";

type OrderStatusBannerProps = {
  /** `orders.status` crudo: el mapeo a copy vive en `order-status-copy.ts`. */
  status: string;
};

const TONE_VAR: Record<OrderStatusTone, string> = {
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  danger: "var(--color-danger)",
  neutral: "var(--color-muted)",
};

const TONE_CLASS: Record<OrderStatusTone, string> = {
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  neutral: "text-muted",
};

/**
 * Banner del estado real del pedido (AC-SF-16). Server-safe: sin estado ni timers.
 * Mismo lenguaje visual que el banner de confirmación previo (tokens, no literales).
 */
export function OrderStatusBanner({ status }: OrderStatusBannerProps) {
  const copy = orderStatusCopy(status);
  const toneVar = TONE_VAR[copy.tone];
  const toneClass = TONE_CLASS[copy.tone];

  return (
    <section
      data-testid="order-status-banner"
      data-status={status}
      data-tone={copy.tone}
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
          className={["inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full", toneClass].join(" ")}
          style={{
            backgroundColor: `color-mix(in srgb, ${toneVar} 22%, transparent)`,
          }}
          aria-hidden="true"
        >
          {copy.tone === "success" ? (
            <BannerCheckIcon />
          ) : copy.tone === "warning" ? (
            <BannerClockIcon />
          ) : (
            <BannerAlertIcon />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h1
            id="order-status-title"
            className={["text-lg font-semibold sm:text-xl", toneClass].join(" ")}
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
