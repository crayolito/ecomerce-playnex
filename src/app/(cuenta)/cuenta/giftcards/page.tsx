import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Contenido digital unificado en `/cuenta/ordenes` (S2 de ajustes-dic20). */
export default function CuentaGiftcardsPage() {
  redirect("/cuenta/ordenes?vista=entregas");
}
