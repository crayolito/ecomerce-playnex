import { accountMocks } from "../../../../data/account";
import { AccountSummary } from "@/features/account/components/account-summary";

export default function CuentaResumenPage() {
  const { user, summary } = accountMocks;

  return (
    <AccountSummary user={user} role={user.rol} summary={summary} />
  );
}
