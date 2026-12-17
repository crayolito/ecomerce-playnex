/** Índice público de admin: solo UI compartida (client-safe).
 *  Las primitivas de mutación/lectura (server) viven en `admin/data/index.ts`. */
export { DataTable } from "./components/data-table";
export { AdminDrawer } from "./components/admin-drawer";
export {
  ADMIN_CTA_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_PAGE_CLASS,
} from "./lib/admin-ui";
