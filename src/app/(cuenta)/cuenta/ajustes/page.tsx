import { accountMocks } from "../../../../../data/account";
import { AccountSettings } from "@/features/account/components/account-settings";

export default function CuentaAjustesPage() {
  return (
    <AccountSettings
      user={accountMocks.user}
      settings={accountMocks.settings}
    />
  );
}
