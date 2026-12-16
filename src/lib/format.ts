import { formatDistanceToNowStrict, format } from "date-fns";
import { PROVIDER_LABELS } from "@/shared/constants";

/**
 * Display formatting helpers (client). Prices arrive as exact decimal
 * strings from the API and are formatted for display only — no float math
 * is ever used for decisions.
 */

export function formatPrice(value: string | null | undefined, maxFraction = 4): string {
  if (!value) return "—";
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return value;
  const [, intPart, fracRaw = ""] = match;
  let frac = fracRaw.replace(/0+$/, "");
  if (frac.length > maxFraction) frac = frac.slice(0, maxFraction);
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${grouped}.${frac}` : grouped;
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return `${formatDistanceToNowStrict(new Date(iso))} ago`;
  } catch {
    return "—";
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return format(new Date(iso), "MMM d, HH:mm") + " UTC";
  } catch {
    return "—";
  }
}

export function providerLabel(provider: string, sourceLabel?: string): string {
  if (sourceLabel === "SIMULATED") return "Simulated (dev)";
  return PROVIDER_LABELS[provider] ?? provider;
}

export function conditionLabel(condition: "ABOVE" | "BELOW"): string {
  return condition === "ABOVE" ? "rises above" : "falls below";
}

export function shortId(id: string): string {
  return `#${id.slice(-4).toUpperCase()}`;
}
