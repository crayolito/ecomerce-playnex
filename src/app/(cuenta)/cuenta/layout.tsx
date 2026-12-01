import type { ReactNode } from "react";
import { accountMocks } from "../../../../data/account";
import { AccountLayout } from "@/features/account/components/account-layout";

type CuentaRouteLayoutProps = {
  children: ReactNode;
};

export default function CuentaRouteLayout({ children }: CuentaRouteLayoutProps) {
  const { user } = accountMocks;

  return (
    <div className="flex min-h-full flex-1 flex-col bg-bg text-text">
      <AccountLayout role={user.rol} user={user}>
        {children}
      </AccountLayout>
    </div>
  );
}
