import type { Feature } from "./shop-home.types";

/** Íconos del set SVG de canales de soporte (stroke único). */
export type SupportChannelIconId = "whatsapp" | "mail";

type SupportChannelBase = {
  id: string;
  icon: SupportChannelIconId;
  tag: string;
  title: string;
  description: string;
  buttonLabel: string;
};

export type SupportChannel = SupportChannelBase & {
  variant: "external-link";
  href: string;
};

export type SupportPageCopy = {
  eyebrow: string;
  /** Palabra del h1 que se pinta con el color de acento. */
  titleAccentWord: string;
  titleBefore: string;
  titleAfter: string;
  subtitle: string;
  trustTitle: string;
  trustSubtitle: string;
};

export type SupportMocks = {
  copy: SupportPageCopy;
  trustFeatures: Feature[];
};
