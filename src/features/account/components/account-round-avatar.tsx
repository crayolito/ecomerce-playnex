import Image from "next/image";

type AccountRoundAvatarProps = {
  src: string;
  alt: string;
  size?: "xs" | "sm" | "md" | "lg";
  selected?: boolean;
  className?: string;
};

const SIZE_PX = {
  xs: 32,
  sm: 48,
  md: 64,
  lg: 80,
} as const;

/**
 * Avatar siempre circular. La foto no se estira ni se recorta: object-contain
 * la encaja completa dentro del círculo manteniendo proporción.
 */
export function AccountRoundAvatar({
  src,
  alt,
  size = "md",
  selected = false,
  className = "",
}: AccountRoundAvatarProps) {
  const px = SIZE_PX[size];

  return (
    <span
      className={[
        "relative inline-flex shrink-0 overflow-hidden rounded-full bg-bg ring-1 ring-surface",
        selected ? "ring-2 ring-action ring-offset-2 ring-offset-surface" : "",
        className,
      ].join(" ")}
      style={{ width: px, height: px }}
      data-testid="account-round-avatar"
    >
      <Image
        src={src}
        alt={alt}
        width={px}
        height={px}
        unoptimized
        className="h-full w-full object-contain object-center"
      />
    </span>
  );
}
