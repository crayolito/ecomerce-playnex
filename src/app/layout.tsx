import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ToastProviderShell } from "@/components/toast-provider-shell";
import { buildThemeStyle } from "@/lib/theme/emission";
import { getActiveThemeSafe } from "@/lib/theme/read";
import { THEME_DEFAULTS } from "@/lib/theme/tokens";
import "./globals.css";

const sora = localFont({
  variable: "--font-sora",
  src: "./fonts/sora-latin.woff2",
  weight: "400 700",
  style: "normal",
  display: "swap",
  preload: true,
});

const inter = localFont({
  variable: "--font-inter",
  src: "./fonts/inter-latin.woff2",
  weight: "400 700",
  style: "normal",
  display: "swap",
  preload: false,
});

const manrope = localFont({
  variable: "--font-manrope",
  src: "./fonts/manrope-latin.woff2",
  weight: "400 700",
  style: "normal",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "PlayNexStore",
  description: "Gift cards y recargas para juegos en Bolivia, pago por QR y Binance Pay.",
};

export async function generateViewport(): Promise<Viewport> {
  const snapshot = await getActiveThemeSafe();
  return {
    themeColor: snapshot?.theme.colors.bg ?? THEME_DEFAULTS.colors.bg,
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const snapshot = await getActiveThemeSafe();

  return (
    <html
      lang="es"
      className={`${sora.variable} ${inter.variable} ${manrope.variable} h-full antialiased`}
      style={buildThemeStyle(snapshot)}
    >
      <body className="min-h-full flex flex-col font-sans">
        <ToastProviderShell>{children}</ToastProviderShell>
      </body>
    </html>
  );
}
