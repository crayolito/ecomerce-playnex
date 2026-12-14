import { redirect } from "next/navigation";

/** Alias legacy: la bandeja real de soporte vive en /admin/conversaciones. */
export default function AdminSoporteRedirectPage() {
  redirect("/admin/conversaciones");
}
