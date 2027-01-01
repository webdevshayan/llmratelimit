import { z } from "zod";

/**
 * Zod schemas shared by API routes and tests. The public /api/limits response
 * contract lives here so tests validate against the exact same shape.
 */

export const LimitsEntrySchema = z.object({
  provider: z.string(),
  label: z.string().nullable(),
  rpm: z.number().int().nullable(),
  tpm: z.number().int().nullable(),
  daily_cap: z.number().int().nullable(),
  reset_window: z.string().nullable(),
  notes: z.string().nullable(),
  source_url: z.string().nullable(),
  verified_at: z.string().nullable(),
  fetched_from_db: z.literal(true),
});
export type LimitsEntry = z.infer<typeof LimitsEntrySchema>;

export const LimitsListSchema = z.object({
  count: z.number().int().nonnegative(),
  providers: z.array(LimitsEntrySchema),
});

export const SignupSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(8).max(200),
});

export const LoginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(200),
});

export const AddKeySchema = z.object({
  provider: z.string().min(1).max(64),
  key: z.string().min(1).max(4096),
});

export function jsonError(status: number, error: string, message: string, extra?: Record<string, unknown>): Response {
  return Response.json({ error, message, ...extra }, { status });
}
