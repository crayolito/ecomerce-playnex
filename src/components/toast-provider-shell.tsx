"use client";

import type { ReactNode } from "react";
import { ToastProvider, ToastViewport } from "./toast";

/** Shell client del toast para montar desde RootLayout (server). */
export function ToastProviderShell({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      {children}
      <ToastViewport />
    </ToastProvider>
  );
}
