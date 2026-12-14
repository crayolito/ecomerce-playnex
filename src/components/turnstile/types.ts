export type TurnstileWidgetStatus =
  | "idle"
  | "loading"
  | "ready"
  | "success"
  | "expired"
  | "error"
  | "unavailable"
  | "dev-input";

export type TurnstileWidgetProps = {
  siteKey: string | null;
  onToken: (token: string) => void;
  resetKey?: number;
  devInputId?: string;
  describedBy?: string;
  invalid?: boolean;
};

export type TurnstileRenderOptions = {
  sitekey: string;
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
  "timeout-callback": () => void;
  theme: "dark";
  size: "flexible";
};

export type TurnstileApi = {
  render(container: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId?: string): void;
  remove(widgetId?: string): void;
};
