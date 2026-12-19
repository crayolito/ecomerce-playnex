import Link from "next/link";
import { ADMIN_LINK_CLASS } from "../lib/admin-ui";

/**
 * Tabla de propiedad de ajustes (AC-CFG-1/2). Solo lectura: ninguna pantalla
 * duplica el editor de otra; los enlaces van a rutas admin que ya existen.
 */
const OWNERSHIP: ReadonlyArray<{ setting: string; owner: string; href: string }> = [
  { setting: "Umbral de stock bajo y contacto de soporte", owner: "Esta pantalla", href: "/admin/configuracion" },
  { setting: "Reglas y umbrales antifraude (fraud_settings)", owner: "Lógica: Antifraude · Editor: este bloque", href: "/admin/configuracion" },
  { setting: "Redondeo de precio, descuento de reseller y margen mínimo", owner: "Catálogo y precios (0003)", href: "/admin/productos" },
  { setting: "Alerta de entrega manual y TTL de reserva", owner: "Entrega / Checkout", href: "/admin/pedidos?delivery=manual_pending" },
  { setting: "Saldo del proveedor", owner: "Pagos", href: "/admin/pedidos" },
  { setting: "Solicitudes de reembolso (decisión)", owner: "Pedidos · Reembolsos", href: "/admin/pedidos/reembolsos" },
  { setting: "Umbral de bajo stock por variante", owner: "Catálogo", href: "/admin/productos" },
];

export function AdminConfigOwnership() {
  return (
    <section aria-labelledby="cfg-ownership-title" className="space-y-3">
      <div className="space-y-1">
        <h2 id="cfg-ownership-title" className="text-lg font-semibold tracking-tight text-text">Dónde se edita cada ajuste</h2>
        <p className="text-sm leading-relaxed text-muted">Cada ajuste tiene una sola pantalla dueña.</p>
      </div>
      <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
        <table className="w-full min-w-[28rem] border-collapse text-left text-sm">
          <thead className="border-b border-surface bg-bg/40">
            <tr>
              <th scope="col" className="px-3 py-3 text-xs font-medium uppercase tracking-wide text-muted">Ajuste</th>
              <th scope="col" className="px-3 py-3 text-xs font-medium uppercase tracking-wide text-muted">Pantalla dueña</th>
            </tr>
          </thead>
          <tbody>
            {OWNERSHIP.map((row) => (
              <tr key={row.setting} className="border-b border-surface/80 last:border-0">
                <td className="px-3 py-3 align-middle text-text">{row.setting}</td>
                <td className="px-3 py-3 align-middle"><Link href={row.href} className={ADMIN_LINK_CLASS}>{row.owner}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
