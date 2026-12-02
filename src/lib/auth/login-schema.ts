import "server-only";
import { z } from "zod";

export const LoginBodySchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(256),
});

export type LoginBody = z.infer<typeof LoginBodySchema>;

export function parseLoginBody(input: unknown):
  | { ok: true; data: LoginBody }
  | { ok: false; fields: Record<string, string[]> } {
  const parsed = LoginBodySchema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const fields: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0]?.toString() || "_";
    if (!fields[key]) fields[key] = [];
    fields[key].push(issue.code);
  }
  return { ok: false, fields };
}
