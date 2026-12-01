import type { Metadata, Viewport } from "next";
import { Sora } from "next/font/google";
import { ToastProviderShell } from "@/components/toast-provider-shell";
import "./globals.css";

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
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
    <html lang="es" className={`${sora.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <ToastProviderShell>{children}</ToastProviderShell>
      </body>
    </html>
  );
}
