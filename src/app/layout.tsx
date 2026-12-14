import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ToastProviderShell } from "@/components/toast-provider-shell";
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
  description: "Ecommerce PlayNexStore — catálogo, carrito y pedidos.",
};

export const viewport: Viewport = {
  themeColor: "#0B0F19",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      className={`${sora.variable} ${inter.variable} ${manrope.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
        <ToastProviderShell>{children}</ToastProviderShell>
      </body>
    </html>
  );
}
