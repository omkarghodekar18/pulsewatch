import { z } from "zod";
import {
  ALERT_CONDITIONS,
  ALERT_STATUSES,
  MAX_REPEAT_INTERVAL_SECONDS,
  MIN_REPEAT_INTERVAL_SECONDS,
} from "@/shared/constants";
import { canonicalPrice } from "@/server/lib/decimal";

/**
 * Custom zod schema for exact decimal prices: validates via the decimal
 * parser and canonicalizes ("3200.00" → "3200").
 */
const priceSchema = z
  .string()
  .trim()
  .min(1, "Target price is required")
  .transform((v) => canonicalPrice(v))
  .refine((v): v is string => v !== null, "Enter a valid positive price")
  .refine((v) => v !== "0", "Price must be greater than 0");

export const createAlertSchema = z.object({
  assetSymbol: z.string().trim().min(1, "Select an asset"),
  condition: z.enum(ALERT_CONDITIONS),
  targetPrice: priceSchema,
  expiryAt: z.coerce.date().refine((d) => !Number.isNaN(d.getTime()), "Invalid expiry date"),
  repeatIntervalSeconds: z
    .number()
    .int()
    .min(MIN_REPEAT_INTERVAL_SECONDS)
    .max(MAX_REPEAT_INTERVAL_SECONDS)
    .optional(),
});

export type CreateAlertInput = z.infer<typeof createAlertSchema>;

export const listAlertsQuerySchema = z.object({
  status: z.enum(ALERT_STATUSES).optional(),
  asset: z.string().trim().optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export type ListAlertsQuery = z.infer<typeof listAlertsQuerySchema>;
