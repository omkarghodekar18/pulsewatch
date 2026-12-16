import { describe, expect, it } from "vitest";
import { XausProvider } from "@/server/providers/xaus/xaus.provider";

/**
 * Price freshness validation — the XAUS response parser must reject invalid
 * payloads and surface provider-reported staleness so stale data can never
 * trigger alerts.
 */

const VALID_PAYLOAD = JSON.stringify({
  xau: { price: 3637.91, currency: "USD", unit: "troy_oz" },
  spot_usd_oz: 3637.909912,
  per_gram_usd: 116.9615,
  updated_at: "2026-12-16T14:42:19.775Z",
  data_state: { status: "fresh", as_of: "2026-12-16T14:42:05.000Z", source: "upstream", age_seconds: 15 },
  stale: false,
  price_as_of: "2026-12-16T14:42:05.000Z",
  source: "xaus.com",
});

describe("XausProvider.parseSpotResponse", () => {
  it("extracts the price with full precision (no float round-trip)", () => {
    const parsed = XausProvider.parseSpotResponse(VALID_PAYLOAD);
    expect(parsed).not.toBeNull();
    expect(parsed!.price).toBe("3637.909912");
    expect(parsed!.status).toBe("fresh");
    expect(parsed!.stale).toBe(false);
    expect(parsed!.priceAsOf.toISOString()).toBe("2026-12-16T14:42:05.000Z");
    expect(parsed!.updatedAt.toISOString()).toBe("2026-12-16T14:42:19.775Z");
  });

  it("rejects payloads without a parseable price", () => {
    expect(XausProvider.parseSpotResponse("{}")).toBeNull();
    expect(XausProvider.parseSpotResponse('{"spot_usd_oz":null}')).toBeNull();
    expect(XausProvider.parseSpotResponse('{"spot_usd_oz":"abc"}')).toBeNull();
    expect(XausProvider.parseSpotResponse("")).toBeNull();
    expect(XausProvider.parseSpotResponse("not json at all")).toBeNull();
  });

  it("requires price_as_of and updated_at timestamps", () => {
    expect(
      XausProvider.parseSpotResponse('{"spot_usd_oz":100, "stale": false}'),
    ).toBeNull();
    expect(
      XausProvider.parseSpotResponse(
        '{"spot_usd_oz":100, "price_as_of": "garbage", "updated_at": "2026-01-01T00:00:00Z", "stale": false}',
      ),
    ).toBeNull();
  });

  it("surfaces provider-reported staleness flags", () => {
    const stalePayload = JSON.stringify({
      spot_usd_oz: 3630,
      price_as_of: "2026-12-16T14:00:00.000Z",
      updated_at: "2026-12-16T14:30:00.000Z",
      data_state: { status: "stale", age_seconds: 2500 },
      stale: true,
    });
    const parsed = XausProvider.parseSpotResponse(stalePayload);
    expect(parsed).not.toBeNull();
    expect(parsed!.stale).toBe(true);
    expect(parsed!.status).toBe("stale");
  });

  it("treats missing stale flag as stale (safe default)", () => {
    const payload = JSON.stringify({
      spot_usd_oz: 3630,
      price_as_of: "2026-12-16T14:00:00.000Z",
      updated_at: "2026-12-16T14:30:00.000Z",
    });
    expect(XausProvider.parseSpotResponse(payload)!.stale).toBe(true);
  });
});
