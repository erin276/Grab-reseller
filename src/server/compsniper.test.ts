import { describe, expect, it } from "vitest";
import { isGenericKeyword, tightenQuery } from "../shared/money";
import { itemQuote, pricingBasis } from "../shared/profit";
import { defaultSettings } from "../shared/defaults";
import { compSniperFailure, mapCompSniperActive, mapCompSniperSold, mapPoshmarkListings, poshmarkSize, retryWaitMs } from "./compsniper";

const soldFixture = {
  keyword: "kind of blue davis",
  page: 1,
  totalItems: 30,
  totalResults: 30,
  hasNextPage: false,
  matchQuality: "similar",
  rawMedian: 16,
  rawSampleCount: 30,
  summary: {
    count: 22,
    currency: "USD",
    median: 18.5,
    mean: 19.1,
    min: 8,
    max: 42,
    p25: 14,
    p75: 24,
    avgShipping: 3.25,
  },
  items: [
    {
      itemId: "100000000001",
      url: "https://www.ebay.com/itm/100000000001",
      thumbnailUrl: "https://i.ebayimg.com/a.jpg",
      fullResThumbnailUrl: "https://i.ebayimg.com/a-large.jpg",
      title: "Kind of Blue Miles Davis CD",
      condition: "Pre-Owned",
      soldPrice: "18.50",
      soldCurrency: "USD",
      endedAt: "2026-12-01",
      shippingPrice: "0.00",
      shippingType: "free",
      totalPrice: "18.50",
    },
    {
      itemId: "100000000002",
      url: "https://www.ebay.com/itm/100000000002",
      thumbnailUrl: "https://i.ebayimg.com/b.jpg",
      title: "Miles Davis Kind of Blue",
      soldPrice: "22.00",
      soldCurrency: "USD",
      endedAt: "2026-11-02T15:00:00Z",
      shippingPrice: "4.25",
      shippingType: "paid",
    },
    {
      itemId: "100000000003",
      url: "https://www.ebay.com/itm/100000000003",
      title: "Another copy",
      soldPrice: "15.00",
      soldCurrency: "USD",
      endedAt: "2026-10-03",
      shippingPrice: null,
      shippingType: "unknown",
    },
    {
      itemId: "bad",
      url: "https://www.ebay.com/itm/bad",
      title: "Missing price",
      soldPrice: "nope",
      soldCurrency: "USD",
      endedAt: "2026-10-04",
    },
    {
      itemId: "100000000005",
      url: "https://www.ebay.com/itm/100000000005",
      title: "Fifth sale, past the four cards",
      soldPrice: "19.00",
      soldCurrency: "USD",
      endedAt: "2026-09-05",
      shippingType: "paid",
      shippingPrice: "3.00",
    },
    {
      itemId: "100000000006",
      url: "not-a-url",
      title: "No listing link",
      soldPrice: "11.00",
      soldCurrency: "USD",
      endedAt: "2026-09-06",
    },
  ],
};

describe("mapCompSniperSold", () => {
  it("uses summary.median, the p25-p75 range, and the first four priced listings", () => {
    const bundle = mapCompSniperSold(soldFixture);
    expect(bundle.provider).toBe("compsniper");
    expect(bundle.median).toBe(18.5);
    expect(bundle.p25).toBe(14);
    expect(bundle.p75).toBe(24);
    expect(bundle.count).toBe(22);
    expect(bundle.matchQuality).toBe("similar");
    expect(bundle.comps).toHaveLength(4);
    expect(bundle.comps.map((comp) => comp.title)).toEqual([
      "Kind of Blue Miles Davis CD",
      "Miles Davis Kind of Blue",
      "Another copy",
      "Fifth sale, past the four cards",
    ]);
    expect(bundle.comps[0]).toMatchObject({
      price: 18.5,
      shipping: 0,
      soldAt: "2026-12-01",
      image: "https://i.ebayimg.com/a.jpg",
      url: "https://www.ebay.com/itm/100000000001",
    });
    expect(bundle.comps[1].shipping).toBe(4.25);
    expect(bundle.comps[1].soldAt).toBe("2026-11-02");
    expect(bundle.comps[2].shipping).toBeNull();
  });

  it("accepts summary numbers that arrive as decimal strings", () => {
    const bundle = mapCompSniperSold({
      matchQuality: "exact",
      summary: { count: "6", currency: "USD", median: "12.00", p25: "10.00", p75: "15.50" },
      items: [
        {
          title: "Plain CD",
          soldPrice: "12.00",
          soldCurrency: "USD",
          url: "https://www.ebay.com/itm/9",
          endedAt: "2026-01-02",
          shippingType: "free",
        },
      ],
    });
    expect(bundle.median).toBe(12);
    expect(bundle.p25).toBe(10);
    expect(bundle.p75).toBe(15.5);
    expect(bundle.matchQuality).toBe("exact");
    expect(bundle.count).toBe(6);
  });
});

describe("active listing maps", () => {
  it("parses a comma-formatted totalResults string instead of the page size", () => {
    const snapshot = mapCompSniperActive(
      {
        totalResults: "1,900",
        totalItems: 30,
        items: [{ title: "Levis 506", currentPrice: "40.00", currentCurrency: "USD", url: "https://www.ebay.com/itm/1" }],
      },
      "https://www.ebay.com/sch/i.html?_nkw=levis",
    );
    expect(snapshot.count).toBe(1900);
    expect(snapshot.countLabel).toBe("1,900");
    expect(mapCompSniperActive({ totalResults: "496", totalItems: "30", items: [] }, "https://www.ebay.com/sch").count).toBe(496);
  });

  it("reads eBay asking prices when summary is null", () => {
    const snapshot = mapCompSniperActive(
      {
        matchQuality: "similar",
        summary: null,
        totalResults: 140,
        items: [
          { title: "Patagonia Synchilla M", currentPrice: "45.00", currentCurrency: "USD", url: "https://www.ebay.com/itm/1" },
          { title: "Patagonia Synchilla L", currentPrice: "62.00", currentCurrency: "USD", url: "https://www.ebay.com/itm/2" },
        ],
      },
      "https://www.ebay.com/sch/i.html?_nkw=patagonia",
    );
    expect(snapshot.count).toBe(140);
    expect(snapshot.low).toBe(45);
    expect(snapshot.high).toBe(62);
    expect(snapshot.median).toBe(53.5);
    expect(snapshot.fuzzy).toBe(true);
    expect(snapshot.note).toContain("Close matches");
  });

  it("reads a Poshmark asking-price summary", () => {
    const snapshot = mapPoshmarkListings(
      {
        totalResults: 80,
        summary: { count: 48, median: 40, p25: 25, p75: 55, currency: "USD" },
        items: [{ title: "Patagonia Synchilla", price: 36, brand: "Patagonia", url: "https://poshmark.com/listing/1" }],
      },
      "https://poshmark.com/search?query=patagonia",
    );
    expect(snapshot.count).toBe(80);
    expect(snapshot.median).toBe(40);
    expect(snapshot.low).toBe(25);
    expect(snapshot.high).toBe(55);
    expect(mapPoshmarkListings({ totalResults: "838", items: [] }, "https://poshmark.com/search").count).toBe(838);
  });
});

describe("poshmarkSize", () => {
  it("turns a pants label into the waist number and keeps letter sizes", () => {
    expect(poshmarkSize("W36 L34")).toBe("36");
    expect(poshmarkSize("36x34")).toBe("36");
    expect(poshmarkSize("M")).toBe("M");
    expect(poshmarkSize("Women's Medium")).toBe("M");
    expect(poshmarkSize("XL")).toBe("XL");
    expect(poshmarkSize("not visible")).toBeNull();
    expect(poshmarkSize("")).toBeNull();
  });
});

describe("keyword cleanup", () => {
  it("does not paste a second spelling of the brand", () => {
    expect(tightenQuery("Levis 506 jeans", "Levi's", "")).toBe("Levis 506 jeans");
    expect(tightenQuery("506 jeans", "Levi's", "")).toBe("Levi's 506 jeans");
  });

  it("treats an unbranded toy name as generic and a wide comp set as a low-end grab", () => {
    expect(isGenericKeyword("", "Red Fire Truck Toy")).toBe(true);
    expect(isGenericKeyword("Levi's", "Levis 506 jeans")).toBe(false);
    expect(pricingBasis({ brand: "", query: "Red Fire Truck Toy", p25: 6, p75: 45 })).toBe("low");
    expect(pricingBasis({ brand: "Hot Wheels", query: "Hot Wheels truck", p25: 6, p75: 45 })).toBe("low");
    expect(pricingBasis({ brand: "Levi's", query: "Levis 506 jeans", p25: 40, p75: 55 })).toBe("median");
    const settings = defaultSettings();
    const quote = itemQuote(
      { soldPrice: 25, soldLow: 6, priceBasis: "low", shippingCost: settings.shipping.toy, purchasePrice: 2 },
      settings,
    );
    expect(quote.grab).toBe(false);
    expect(itemQuote({ soldPrice: 25, priceBasis: "median", shippingCost: settings.shipping.toy, purchasePrice: 2 }, settings).grab).toBe(true);
  });
});

describe("compSniperFailure", () => {
  it("retries rate limits and 503 once, and does not retry quota or 400", () => {
    expect(compSniperFailure(429, "rate_limited")).toBe("retry");
    expect(compSniperFailure(503, "server_busy")).toBe("retry");
    expect(compSniperFailure(429, "quota_exceeded")).toBe("quota");
    expect(compSniperFailure(400, "invalid_params")).toBe("stop");
    expect(retryWaitMs("2", undefined, 5000)).toBe(2000);
  });
});
