import { accountMocks } from "../../../../../data/account";
import { AccountSupport } from "@/features/account/components/account-support";

export default function CuentaSoporteGarantiasPage() {
  return (
    <AccountSupport
      support={accountMocks.support}
      orders={accountMocks.orders}
      giftcards={accountMocks.giftcards}
    />
  );
}
