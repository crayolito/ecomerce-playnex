import { TipCheckIcon } from "./order-confirmation-icons";

type UsageChecklistProps = {
  tips: string[];
};

export function UsageChecklist({ tips }: UsageChecklistProps) {
  return (
    <section
      data-testid="usage-checklist"
      aria-labelledby="usage-checklist-heading"
      className="rounded-2xl border border-surface bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <h2
        id="usage-checklist-heading"
        className="text-base font-semibold text-text sm:text-lg"
      >
        Indicaciones de uso
      </h2>
      <ul className="mt-4 flex flex-col gap-3">
        {tips.map((tip, index) => (
          <li key={index} className="flex gap-3">
            <span className="mt-0.5 shrink-0 text-success" aria-hidden="true">
              <TipCheckIcon />
            </span>
            <p className="text-sm leading-relaxed text-muted">{tip}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
