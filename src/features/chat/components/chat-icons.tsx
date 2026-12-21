import type { IconSize } from "@/components/ui/icons";

type ChatIconProps = {
  size?: IconSize;
  className?: string;
  title?: string;
};

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function baseProps({ size = 20, className, title }: ChatIconProps) {
  return {
    className,
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    "aria-hidden": title ? undefined : true,
    role: title ? ("img" as const) : undefined,
  };
}

/** Clip para adjuntar imagen (mismo trazo que los íconos de tienda). */
export function PaperclipIcon(props: ChatIconProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      {props.title ? <title>{props.title}</title> : null}
      <path d="M20 11.5 12.4 19a4.5 4.5 0 0 1-6.4-6.4l8-8a3 3 0 0 1 4.3 4.3l-7.9 7.9a1.5 1.5 0 0 1-2.2-2.1l7.3-7.3" />
    </svg>
  );
}

/** Enviar mensaje. */
export function SendIcon(props: ChatIconProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      {props.title ? <title>{props.title}</title> : null}
      <path d="M4 11.5 20 4l-6.5 16-2.6-6.9L4 11.5z" />
      <path d="m10.9 13.1 4.6-4.6" />
    </svg>
  );
}

/** Bloqueo / solo lectura. */
export function LockIcon(props: ChatIconProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      {props.title ? <title>{props.title}</title> : null}
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </svg>
  );
}
