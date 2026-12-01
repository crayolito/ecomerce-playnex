/**
 * Smoke tests del panel admin (lógica pura, sin framework).
 * node src/features/admin/lib/admin.smoke.mjs
 */

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function canAccessAdmin(role) {
  return role === "admin";
}

const FACET_PREFIX = "f.";

function parsePositiveInt(raw, fallback) {
  if (raw == null || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return n;
}

function parseTableSearchParams(params) {
  const q = params.get("q") ?? "";
  const page = parsePositiveInt(params.get("page"), 1);
  const sort = params.get("sort");
  const dirRaw = params.get("dir");
  const dir = dirRaw === "desc" ? "desc" : "asc";
  const facets = {};
  for (const [key, value] of params.entries()) {
    if (!key.startsWith(FACET_PREFIX) || value === "") continue;
    const col = key.slice(FACET_PREFIX.length);
    if (!col) continue;
    const values = value
      .split(",")
      .map((v) => decodeURIComponent(v.trim()))
      .filter(Boolean);
    if (values.length > 0) facets[col] = values;
  }
  const colsRaw = params.get("cols");
  const cols =
    colsRaw == null || colsRaw === ""
      ? null
      : colsRaw
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean);
  return {
    q,
    page,
    sort: sort && sort.length > 0 ? sort : null,
    dir,
    facets,
    cols,
  };
}

function serializeTableSearchParams(state, base) {
  const next = new URLSearchParams(base?.toString() ?? "");
  for (const key of ["q", "page", "sort", "dir", "cols"]) next.delete(key);
  for (const key of [...next.keys()]) {
    if (key.startsWith(FACET_PREFIX)) next.delete(key);
  }
  if (state.q.trim()) next.set("q", state.q.trim());
  if (state.page > 1) next.set("page", String(state.page));
  if (state.sort) {
    next.set("sort", state.sort);
    if (state.dir === "desc") next.set("dir", "desc");
  }
  for (const [col, values] of Object.entries(state.facets)) {
    if (values.length === 0) continue;
    next.set(
      `${FACET_PREFIX}${col}`,
      values.map((v) => encodeURIComponent(v)).join(","),
    );
  }
  if (state.cols != null && state.cols.length > 0) {
    next.set("cols", state.cols.join(","));
  }
  return next;
}

function sumSalesForDate(orders, asOfDate) {
  return orders
    .filter((o) => o.fecha === asOfDate)
    .reduce((sum, o) => sum + o.totalCentavos, 0);
}

function countLowStock(inventory, threshold = 10) {
  return inventory.filter((r) => r.codigosDisponibles < threshold).length;
}

function stockTone(disponibles, threshold = 10) {
  if (disponibles <= 0) return "danger";
  if (disponibles < threshold) return "warning";
  return "ok";
}

// --- canAccessAdmin ---
assert(canAccessAdmin("admin") === true, "admin puede entrar");
assert(canAccessAdmin(null) === false, "null no entra");
assert(canAccessAdmin("cliente") === false, "cliente no entra");

// --- URL codec roundtrip ---
const encoded = serializeTableSearchParams({
  q: "netflix",
  page: 2,
  sort: "fecha",
  dir: "desc",
  facets: { estado: ["pendiente", "pagado"] },
  cols: ["id", "estado"],
});
assert(encoded.get("q") === "netflix", "q serializado");
assert(encoded.get("page") === "2", "page serializado");
assert(encoded.get("sort") === "fecha", "sort serializado");
assert(encoded.get("dir") === "desc", "dir serializado");
assert(encoded.get("f.estado") === "pendiente,pagado", "facet serializado");
assert(encoded.get("cols") === "id,estado", "cols serializado");

const decoded = parseTableSearchParams(encoded);
assert(decoded.q === "netflix", "q parseado");
assert(decoded.page === 2, "page parseado");
assert(decoded.sort === "fecha", "sort parseado");
assert(decoded.dir === "desc", "dir parseado");
assert(
  decoded.facets.estado.join(",") === "pendiente,pagado",
  "facets parseados",
);
assert(decoded.cols.join(",") === "id,estado", "cols parseados");

const defaults = parseTableSearchParams(new URLSearchParams());
assert(defaults.q === "", "default q vacío");
assert(defaults.page === 1, "default page 1");
assert(defaults.sort === null, "default sort null");
assert(defaults.dir === "asc", "default dir asc");
assert(Object.keys(defaults.facets).length === 0, "default facets vacío");
assert(defaults.cols === null, "default cols null");

const omitDefaults = serializeTableSearchParams({
  q: "",
  page: 1,
  sort: null,
  dir: "asc",
  facets: {},
  cols: null,
});
assert(omitDefaults.toString() === "", "defaults no ensucian la URL");

// --- métricas ---
const orders = [
  { fecha: "2026-12-01", totalCentavos: 1000, estado: "pendiente" },
  { fecha: "2026-12-01", totalCentavos: 2500, estado: "pagado" },
  { fecha: "2026-11-30", totalCentavos: 9000, estado: "pendiente" },
];
assert(sumSalesForDate(orders, "2026-12-01") === 3500, "ventas del día");

const inventory = [
  { codigosDisponibles: 12 },
  { codigosDisponibles: 8 },
  { codigosDisponibles: 0 },
  { codigosDisponibles: 10 },
];
assert(countLowStock(inventory) === 2, "stock bajo <10 (8 y 0)");
assert(stockTone(0) === "danger", "0 → danger");
assert(stockTone(3) === "warning", "3 → warning");
assert(stockTone(10) === "ok", "10 → ok");
assert(stockTone(24) === "ok", "24 → ok");

// --- entregas manuales ---
function filterPendingManualDeliveries(rows) {
  return rows.filter(
    (row) => row.deliveryType === "manual" && row.estado === "pendiente",
  );
}

function hoursWaiting(purchasedAtIso, asOfDateTimeIso) {
  const purchased = Date.parse(purchasedAtIso);
  const asOf = Date.parse(asOfDateTimeIso);
  if (!Number.isFinite(purchased) || !Number.isFinite(asOf)) return 0;
  return Math.floor(Math.max(0, asOf - purchased) / (60 * 60 * 1000));
}

function isWaitOverThreshold(hours, threshold = 12) {
  return hours > threshold;
}

function canMarkDelivered(draft) {
  const hasIdentity =
    draft.usuario.trim().length > 0 || draft.correo.trim().length > 0;
  return (
    hasIdentity &&
    draft.contrasena.trim().length > 0 &&
    draft.fechaCorte.trim().length > 0
  );
}

const asOf = "2026-12-01T18:00:00.000Z";
assert(
  hoursWaiting("2026-12-01T10:00:00.000Z", asOf) === 8,
  "8h de espera",
);
assert(
  hoursWaiting("2026-11-30T08:00:00.000Z", asOf) === 34,
  "34h de espera",
);
assert(isWaitOverThreshold(8) === false, "8h no supera umbral");
assert(isWaitOverThreshold(12) === false, "12h no supera (>)");
assert(isWaitOverThreshold(13) === true, "13h supera umbral");

const deliveries = [
  { deliveryType: "manual", estado: "pendiente", id: "a" },
  { deliveryType: "manual", estado: "entregado", id: "b" },
  { deliveryType: "automatico", estado: "pendiente", id: "c" },
];
assert(
  filterPendingManualDeliveries(deliveries).map((d) => d.id).join(",") === "a",
  "cola solo manual pendiente",
);

assert(
  canMarkDelivered({
    usuario: "",
    correo: "",
    contrasena: "x",
    perfil: "",
    fechaCorte: "2027-01-01",
  }) === false,
  "sin identidad no entrega",
);
assert(
  canMarkDelivered({
    usuario: "u",
    correo: "",
    contrasena: "x",
    perfil: "",
    fechaCorte: "2027-01-01",
  }) === true,
  "usuario + pass + fecha ok",
);
assert(
  canMarkDelivered({
    usuario: "",
    correo: "a@b.com",
    contrasena: "x",
    perfil: "P1",
    fechaCorte: "2027-01-01",
  }) === true,
  "correo + pass + fecha ok",
);

console.log("admin.smoke.mjs: OK");
