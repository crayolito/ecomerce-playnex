type WordMarkProps = {
  className?: string;
  /** Tamaño tipográfico del lockup. Default: text-lg. */
  sizeClassName?: string;
};

/**
 * Lockup de marca: "Playnex" (text) + "Store" (action).
 * Un solo componente — no repetir texto suelto en cada superficie.
 */
export function WordMark({
  className = "",
  sizeClassName = "text-lg font-semibold tracking-tight",
}: WordMarkProps) {
  return (
    <span
      className={[sizeClassName, className].filter(Boolean).join(" ")}
      aria-label="PlaynexStore"
    >
      <span className="text-text">Playnex</span>
      <span className="text-action-text">Store</span>
    </span>
  );
}
