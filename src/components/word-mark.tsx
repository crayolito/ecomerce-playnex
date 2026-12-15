type WordMarkProps = {
  className?: string;
  /** Tamaño tipográfico del lockup. Default: text-lg. */
  sizeClassName?: string;
};

/**
 * Lockup de marca: "PlayNex" (text) + "Store" (action).
 * Un solo componente — no repetir texto suelto en cada superficie.
 */
export function WordMark({
  className = "",
  sizeClassName = "text-lg font-semibold tracking-tight",
}: WordMarkProps) {
  return (
    <span
      className={[sizeClassName, className].filter(Boolean).join(" ")}
      aria-label="PlayNexStore"
    >
      <span className="text-text">PlayNex</span>
      <span className="text-action-text">Store</span>
    </span>
  );
}
