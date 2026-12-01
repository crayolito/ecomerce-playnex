import type { SupportChannelIconId } from "../../../../data/support.types";
import { SupportChannelIcon } from "./support-channel-icon";

const CTA_CLASS =
  "elevate-interactive inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

type SupportChannelCardBase = {
  icon: SupportChannelIconId;
  tag: string;
  title: string;
  description: string;
  buttonLabel: string;
};

type SupportChannelCardProps =
  | (SupportChannelCardBase & {
      variant: "external-link";
      href: string;
    })
  | (SupportChannelCardBase & {
      variant: "action";
      onAction: () => void;
    });

/**
 * Tarjeta de canal de soporte.
 * `variant` decide si el CTA es un `<a>` externo o un `<button>` de acción local.
 */
export function SupportChannelCard(props: SupportChannelCardProps) {
  const { icon, tag, title, description, buttonLabel, variant } = props;

  return (
    <article className="flex h-full flex-col rounded-xl bg-surface p-4 shadow-elevate-md sm:p-7">
      <div className="flex items-start justify-between gap-3">
        <div className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-bg text-action sm:h-14 sm:w-14">
          <SupportChannelIcon id={icon} className="h-5 w-5 sm:h-6 sm:w-6" />
        </div>
        <span className="rounded-full bg-bg px-3 py-1 text-xs font-medium text-muted">
          {tag}
        </span>
      </div>

      <div className="mt-5 flex flex-1 flex-col gap-2">
        <h2 className="text-lg font-semibold tracking-tight text-text sm:text-xl">
          {title}
        </h2>
        <p className="max-w-prose text-sm leading-relaxed text-muted">
          {description}
        </p>
      </div>

      <div className="mt-6">
        {variant === "external-link" ? (
          <a
            href={props.href}
            target="_blank"
            rel="noopener noreferrer"
            className={CTA_CLASS}
          >
            {buttonLabel}
          </a>
        ) : (
          <button type="button" onClick={props.onAction} className={CTA_CLASS}>
            {buttonLabel}
          </button>
        )}
      </div>
    </article>
  );
}
