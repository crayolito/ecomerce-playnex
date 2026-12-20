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
  title: string;
  subtitle: string;
};

export type SupportMocks = {
  copy: SupportPageCopy;
};
