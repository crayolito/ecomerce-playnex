import { z } from "zod";
import { maskEmail } from "../../../lib/pii/mask-email";
import {
  AdminValidationError,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  countCustomers,
  readCustomers,
  type CustomerCursor,
  type CustomerListFilters,
} from "../data/customers";

/** `users.role` / `users.status` (CHECK del schema). El enum vive acá y en la UI, no en el SQL. */
export const CUSTOMER_ROLES = ["customer", "reseller", "admin"] as const;
export const CUSTOMER_STATUSES = ["active", "suspended"] as const;

export type CustomerRole = (typeof CUSTOMER_ROLES)[number];
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

/** Allowlist design §8 / AC-CLI-7: sin email crudo de anonimizados, sin teléfono ni hashes. */
export type CustomerRowDTO = {
  id: string;
  name: string | null;
  email: string;
  anonymized: boolean;
  role: CustomerRole;
  status: CustomerStatus;
  createdAt: string;
  lastLoginAt: string | null;
  spentBob: string;
  spentUsd: string;
  walletBalanceBob: string;
};

export type CustomerListDTO = {
  items: CustomerRowDTO[];
  nextCursor: string | null;
  total: number;
};

const inputSchema = z.strictObject({
  q: z.string().trim().min(1).max(120).optional(),
  role: z.enum(CUSTOMER_ROLES).optional(),
  status: z.enum(CUSTOMER_STATUSES).optional(),
  cursor: z.string().max(120).optional(),
  limit: z.number().int().min(1).max(50).default(25),
});

export type CustomerListInput = z.input<typeof inputSchema>;

/** `connection()` saca la lectura del prerender (= `no-store`); inyectable para `node:test`. */
async function defaultEnterRequestScope(): Promise<void> {
  const { connection } = await import("next/server");
  await connection();
}

function encodeCursor(cursor: CustomerCursor): string {
  return `${cursor.createdAt}|${cursor.id}`;
}

function decodeCursor(raw: string): CustomerCursor {
  const [createdAt, id] = raw.split("|");
  if (!createdAt || !id || Number.isNaN(Date.parse(createdAt)) || !z.uuid().safeParse(id).success) {
    throw new AdminValidationError({ cursor: ["invalid"] });
  }
  return { createdAt, id };
}

function toFilters(input: z.output<typeof inputSchema>): CustomerListFilters {
  return {
    q: input.q ?? null,
    role: input.role ?? null,
    status: input.status ?? null,
  };
}

export async function listCustomers(
  deps: AdminDeps & { enterRequestScope?: () => Promise<void> },
  input: unknown = {},
): Promise<ActionResult<CustomerListDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "customers.list", async (db) => {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_";
        (fields[key] ??= []).push(issue.code);
      }
      throw new AdminValidationError(fields);
    }
    const filters = toFilters(parsed.data);
    const cursor = parsed.data.cursor ? decodeCursor(parsed.data.cursor) : undefined;
    const page = await readCustomers(db, { filters, cursor, limit: parsed.data.limit });
    const items: CustomerRowDTO[] = page.items.map((row) => ({
      id: row.id,
      name: row.name,
      // Anonimizado (AC-CLI-2): el panel no repite un dato que el usuario pidió borrar.
      email: row.anonymized ? maskEmail(row.email) : row.email,
      anonymized: row.anonymized,
      role: row.role as CustomerRole,
      status: row.status as CustomerStatus,
      createdAt: row.createdAt,
      lastLoginAt: row.lastLoginAt,
      spentBob: row.spentBob,
      spentUsd: row.spentUsd,
      walletBalanceBob: row.walletBalanceBob,
    }));
    return {
      items,
      nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
      total: await countCustomers(db, filters),
    };
  });
}
