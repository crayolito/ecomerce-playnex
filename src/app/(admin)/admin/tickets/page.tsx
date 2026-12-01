import { redirect } from "next/navigation";

/** Alias legacy: el sidebar ahora apunta a /admin/soporte. */
export default function AdminTicketsRedirectPage() {
  redirect("/admin/soporte");
}
