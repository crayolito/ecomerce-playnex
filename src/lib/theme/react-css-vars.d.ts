import "react";

/**
 * Escape hatch documentado por `@types/react`: permite pasar el mapa de
 * variables `--*` del tema directo al prop `style` sin casts ni `any`.
 */
declare module "react" {
  interface CSSProperties {
    [key: `--${string}`]: string | number | undefined;
  }
}
