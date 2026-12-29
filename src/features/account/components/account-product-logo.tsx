import Image from "next/image";

type AccountProductLogoProps = {
  src: string;
  alt: string;
  size?: "sm" | "md";
};

/**
 * Logo compacto para listados de cuenta.
 * Misma familia visual que ProductTile del carrito (rounded + ring + elevate),
 * a escala de lista para no romper el ritmo del panel.
 */
export function AccountProductLogo({
  src,
  alt,
  size = "md",
}: AccountProductLogoProps) {
  const px = size === "sm" ? 56 : 72;

  return (
    <div
      data-testid="account-product-logo"
      className="shrink-0 overflow-hidden rounded-xl bg-bg ring-1 ring-surface shadow-elevate-sm"
      style={{ width: px, height: px }}
    >
      <Image
        src={src}
        alt={alt}
        width={px}
        height={px}
        unoptimized
        className="h-full w-full object-contain"
      />
    </div>
  );
}
