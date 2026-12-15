import { afterEach, describe, expect, it, vi } from "vitest";
import { getSoldComps, mapSoldCompsResponse } from "./comps";

describe("mapSoldCompsResponse", () => {
  it("uses the median of clean sales and keeps four listing cards at most", () => {
    const bundle = mapSoldCompsResponse({
      count: 10,
      stats: { median: 20, p25: 15, p75: 24, currency: "USD" },
      items: [
        {
          title: "Kind of Blue CD",
          sold_price: { value: 22, currency: "USD" },
          shipping: { value: 0 },
          sold_at: "2026-12-01",
          url: "https://www.ebay.com/itm/1",
          image: "https://i.ebayimg.com/a.jpg",
          flags: [],
          best_offer_price_known: true,
        },
        {
          title: "Lot of jazz CDs",
          sold_price: { value: 5, currency: "USD" },
          shipping: { value: 4 },
          sold_at: "2026-11-01",
          url: "https://www.ebay.com/itm/2",
          image: null,
          flags: ["lot"],
          best_offer_price_known: true,
        },
        {
          title: "Miles Davis Kind of Blue",
          sold_price: { value: 18, currency: "USD" },
          shipping: { value: null },
          sold_at: "2026-10-02",
          url: "https://www.ebay.com/itm/3",
          image: null,
          flags: [],
          best_offer_price_known: true,
        },
      ],
    });
    expect(bundle.provider).toBe("soldcomps");
    expect(bundle.median).toBe(20);
    expect(bundle.count).toBe(10);
    expect(bundle.comps.map((comp) => comp.title)).toEqual(["Kind of Blue CD", "Miles Davis Kind of Blue"]);
    expect(bundle.comps[0].shipping).toBe(0);
    expect(bundle.comps[1].shipping).toBeNull();
  });
});

describe("getSoldComps cache", () => {
  const previousKey = process.env.COMPSNIPER_API_KEY;

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousKey == null) delete process.env.COMPSNIPER_API_KEY;
    else process.env.COMPSNIPER_API_KEY = previousKey;
  });

  it("does not spend another CompSniper request for the same keyword", async () => {
    process.env.COMPSNIPER_API_KEY = "cs_test";
    const fetchMock = vi.fn(async () =>
      Response.json({
        summary: { count: 8, median: 20, p25: 14, p75: 26, currency: "USD" },
        matchQuality: "exact",
        items: [
          {
            title: "Dune Frank Herbert paperback",
            soldPrice: 20,
            url: "https://www.ebay.com/itm/4242",
            shippingType: "free",
            endedAt: "2026-10-01",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const first = await getSoldComps("cache probe dune herbert");
    const second = await getSoldComps("Cache Probe Dune Herbert");
    expect(first.provider).toBe("compsniper");
    expect(first.median).toBe(20);
    expect(second.median).toBe(20);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
