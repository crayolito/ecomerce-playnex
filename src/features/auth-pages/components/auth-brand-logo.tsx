import Image from "next/image";

type AuthBrandLogoProps = {
  className?: string;
  priority?: boolean;
};

/** Logo PlaynexStore — mismo asset que StoreHeader (`/brand/logo.jpeg`). */
export function AuthBrandLogo({
  className = "h-12 w-12 object-contain",
  priority = true,
}: AuthBrandLogoProps) {
  return (
    <Image
      src="/brand/logo.jpeg"
      alt="PlaynexStore"
      width={48}
      height={48}
      priority={priority}
      className={className}
    />
  );
}
