import { StatusBadge } from "@/features/account/components/status-badge";
import { BadgeClockIcon } from "@/features/account/components/status-badge-icons";

type ManualDeliveryPendingProps = {
  testId?: string;
};

export function ManualDeliveryPending({
  testId = "manual-delivery-pending",
}: ManualDeliveryPendingProps) {
  return (
    <div
      data-testid={testId}
      className="flex flex-col gap-3 rounded-xl border border-surface bg-bg px-4 py-4"
      style={{
        borderColor:
          "color-mix(in srgb, var(--color-warning) 35%, var(--color-surface))",
        backgroundColor:
          "color-mix(in srgb, var(--color-warning) 10%, var(--color-bg))",
      }}
    >
      <StatusBadge
        label="Pendiente"
        tone="warning"
        icon={<BadgeClockIcon />}
        testId={`${testId}-badge`}
      />
      <p className="text-sm leading-relaxed text-muted">
        Nuestro equipo te contactará con tus credenciales en menos de 24h.
      </p>
    </div>
  );
}
