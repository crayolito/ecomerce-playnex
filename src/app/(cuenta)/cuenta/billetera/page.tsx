import { accountMocks } from "../../../../../data/account";
import { AccountWallet } from "@/features/account/components/account-wallet";

export default function CuentaBilleteraPage() {
  return (
    <AccountWallet user={accountMocks.user} wallet={accountMocks.wallet} />
  );
}
