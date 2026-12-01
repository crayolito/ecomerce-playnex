import { accountMocks } from "../../../../../data/account";
import { AccountOrders } from "@/features/account/components/account-orders";

export default function CuentaOrdenesPage() {
  return <AccountOrders orders={accountMocks.orders} />;
}
