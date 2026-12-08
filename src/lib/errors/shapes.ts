import { z } from "zod";

export const ProblemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string(),
  instance: z.string().optional(),
  code: z.string().min(1),
  correlationId: z.string().min(1),
  errors: z.array(z.object({ field: z.string(), code: z.string(), message: z.string().optional() })).optional(),
});

export const ActionErrorSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.string().min(1),
    correlationId: z.string().min(1),
    fields: z.record(z.string(), z.array(z.string())).optional(),
  }),
});
