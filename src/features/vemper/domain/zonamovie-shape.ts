/**
 * Normalización LAXA de los cuerpos de ZonaMovie (`docs/proveedores/zonamovie-samples.md`).
 * Puro. La API no publica un JSON-RPC estable: cada campo se toma si está y, si
 * falta o cambia de tipo, queda `null` — nunca se inventa un valor (anti-invención).
 * El POST /lines NO se tolera por schema: su id real se obtiene por reconciliación.
 */

type Rec = Record<string, unknown>;

export function asRecord(value: unknown): Rec | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Rec) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return null;
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

/** Lista de candidatos: la API responde array directo o `{ data | plans | items }`. */
function candidates(body: unknown, keys: readonly string[]): unknown[] {
  if (Array.isArray(body)) return body;
  const record = asRecord(body);
  if (!record) return [];
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

export type NormalizedPlan = {
  externalPriceId: string;
  title: string | null;
  /** Precio del plan en **créditos**. */
  credits: number | null;
  isTrial: boolean;
  maxConnections: number | null;
  /** Slots que la vista pública excluye de un plan de prueba / demo controlada. */
  additionalFields: Rec;
  raw: Rec;
};

export function normalizePlans(body: unknown): NormalizedPlan[] {
  const plans: NormalizedPlan[] = [];
  for (const item of candidates(body, ["data", "plans", "items"])) {
    const record = asRecord(item);
    if (!record) continue;
    const id = record.id;
    if (id === null || id === undefined) continue;
    const planType = str(record.plan_type);
    const additionalFields: Rec = {};
    const pairs: Array<[string, unknown]> = [
      ["is_trial", bool(record.is_trial)],
      ["plan_type", planType],
      ["max_connections", num(record.max_connections)],
      ["duration_days", num(record.duration_days)],
      ["duration_hours", num(record.duration_hours)],
      ["duration_months", num(record.duration_months)],
      ["catchup_days", num(record.catchup_days)],
      ["trial_free", num(record.trial_free)],
      ["bouquets", asArray(record.bouquets)],
    ];
    for (const [key, value] of pairs) if (value !== null) additionalFields[key] = value;

    plans.push({
      externalPriceId: String(id),
      title: str(record.name) ?? str(record.external_name) ?? str(record.title),
      credits: num(record.credit_cost) ?? num(record.cost) ?? num(record.price),
      isTrial: bool(record.is_trial) === true || planType === "trial",
      maxConnections: num(record.max_connections),
      additionalFields,
      raw: record,
    });
  }
  return plans;
}

/** Saldo en créditos (`GET /credits` → `credit_balance`). */
export function normalizeCreditsBalance(body: unknown): number | null {
  const record = asRecord(body);
  if (!record) return null;
  return num(record.credit_balance) ?? num(record.balance) ?? num(record.credits);
}

export type NormalizedLine = {
  id: string;
  notes: string | null;
  username: string | null;
  planId: string | null;
  planName: string | null;
  expiresAt: string | null;
  isActive: boolean | null;
  isBanned: boolean | null;
  isTrial: boolean | null;
  password: string | null;
  host: string | null;
  links: { m3uTs: string | null; m3uHls: string | null; epg: string | null } | null;
  credentialsIncluded: boolean;
};

export function normalizeLine(body: unknown): NormalizedLine | null {
  const record = asRecord(body);
  if (!record) return null;
  const id = record.id;
  if (id === null || id === undefined) return null;

  const linksRecord = asRecord(record.links);
  const links = linksRecord
    ? {
        m3uTs: str(linksRecord.m3u_ts) ?? str(linksRecord.m3u),
        m3uHls: str(linksRecord.m3u_hls) ?? str(linksRecord.hls),
        epg: str(linksRecord.epg) ?? str(linksRecord.xmltv),
      }
    : null;

  return {
    id: String(id),
    notes: str(record.notes),
    username: str(record.username),
    planId: record.plan_id === null || record.plan_id === undefined ? null : String(record.plan_id),
    planName: str(record.plan_name),
    expiresAt: str(record.expires_at),
    isActive: bool(record.is_active),
    isBanned: bool(record.is_banned),
    isTrial: bool(record.is_trial),
    password: str(record.password),
    host: str(record.host),
    links,
    credentialsIncluded: bool(record.credentials_included) === true || str(record.password) !== null,
  };
}

export type NormalizedLinesPage = {
  items: NormalizedLine[];
  total: number | null;
  page: number | null;
  perPage: number | null;
};

export function normalizeLinesPage(body: unknown): NormalizedLinesPage {
  const record = asRecord(body);
  const items = candidates(body, ["items", "data", "lines"])
    .map((item) => normalizeLine(item))
    .filter((line): line is NormalizedLine => line !== null);
  return {
    items,
    total: record ? num(record.total) : null,
    page: record ? num(record.page) : null,
    perPage: record ? num(record.per_page) : null,
  };
}

/** La línea está operativa y tiene credenciales para entregar. */
export function isDeliverable(line: NormalizedLine): boolean {
  return line.isActive === true && line.isBanned !== true && line.password !== null;
}

/**
 * Contenido que consume `completeProviderDelivery`: objeto plano de filas
 * legibles para el cliente. Nunca incluye ids, notas ni datos del proveedor.
 */
export function buildDeliveryContent(line: NormalizedLine): Rec | null {
  if (!isDeliverable(line)) return null;
  const content: Rec = {};
  if (line.username) content.Usuario = line.username;
  if (line.password) content.Contraseña = line.password;
  if (line.host) content.Servidor = line.host;
  if (line.links?.m3uTs) content["Lista M3U (TS)"] = line.links.m3uTs;
  if (line.links?.m3uHls) content["Lista M3U (HLS)"] = line.links.m3uHls;
  if (line.links?.epg) content["Guía EPG"] = line.links.epg;
  if (line.expiresAt) content.Vence = line.expiresAt;
  return Object.keys(content).length > 0 ? content : null;
}

/** `notes` es la clave de correlación: `playnex:<order_item_id>`. */
export function externalRefFor(orderItemId: string): string {
  return `playnex:${orderItemId}`;
}

export function findLineByNotes(lines: NormalizedLine[], externalRef: string): NormalizedLine | null {
  return lines.find((line) => line.notes === externalRef) ?? null;
}
