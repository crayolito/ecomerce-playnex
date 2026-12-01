import { accountMocks } from "../../../../../data/account";
import { AccountGiftcards } from "@/features/account/components/account-giftcards";

export default function CuentaGiftcardsPage() {
  return <AccountGiftcards giftcards={accountMocks.giftcards} />;
}
