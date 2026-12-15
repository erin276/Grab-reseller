import { describe, expect, it } from "vitest";
import { defaultSettings, sanitizeSettings } from "./defaults";
import { isFuzzyMatch, median } from "./money";
import { assessConfidence, minimumSold, quoteItem } from "./profit";

const settings = defaultSettings();

describe("quoteItem", () => {
  it("subtracts the default eBay fee, shipping, and thrift price", () => {
    const quote = quoteItem(30, 4.39, 2, settings);
    expect(quote.fees).toBe(4.38);
    expect(quote.net).toBe(19.23);
    expect(quote.grab).toBe(true);
  });

  it("leaves an item off the list when net is under $10", () => {
    const quote = quoteItem(15, 4.39, 2, settings);
    expect(quote.fees).toBe(2.39);
    expect(quote.net).toBe(6.22);
    expect(quote.grab).toBe(false);
  });

  it("treats a missing sold price as not a grab", () => {
    expect(quoteItem(null, 4.39, 2, settings)).toEqual({ fees: 0, net: null, grab: false });
  });

  it("flips the decision when the thrift price goes up by a dollar at the boundary", () => {
    const sold = 19.36;
    expect(quoteItem(sold, 4.39, 2, settings).net).toBe(10);
    expect(quoteItem(sold, 4.39, 2, settings).grab).toBe(true);
    expect(quoteItem(sold, 4.39, 3, settings).net).toBe(9);
    expect(quoteItem(sold, 4.39, 3, settings).grab).toBe(false);
  });

  it("uses a custom fee rate and threshold", () => {
    const custom = { ...settings, feeRate: 0.1, perOrderFee: 0, threshold: 5 };
    const quote = quoteItem(20, 4, 2, custom);
    expect(quote.fees).toBe(2);
    expect(quote.net).toBe(12);
    expect(quote.grab).toBe(true);
  });
});

describe("minimumSold", () => {
  it("is the sold price a book must clear at a $2 thrift price", () => {
    const min = minimumSold("book", 2, settings);
    expect(min).toBeCloseTo(16.79 / 0.8675, 5);
    expect(quoteItem(19.36, settings.shipping.book, 2, settings).grab).toBe(true);
    expect(quoteItem(Math.floor(min), settings.shipping.book, 2, settings).grab).toBe(false);
  });
});

describe("assessConfidence", () => {
  it("is high at 20 comps, medium from 5 to 19, and low below 5", () => {
    expect(assessConfidence(20, 20, 17, 23).confidence).toBe("high");
    expect(assessConfidence(19, 20, 17, 23).confidence).toBe("medium");
    expect(assessConfidence(5, 20, 17, 23).confidence).toBe("medium");
    expect(assessConfidence(4, 20, 17, 23).confidence).toBe("low");
    expect(assessConfidence(12, 20, 17, 23).confidenceNote).toContain("$17.00–$23.00");
  });

  it("labels a model-only price as an estimate", () => {
    expect(assessConfidence(0, null, null, null).confidenceNote).toBe("Estimate, no comps");
  });
});

describe("sanitizeSettings", () => {
  it("keeps a partial settings object inside safe bounds", () => {
    const clean = sanitizeSettings({ threshold: 15, feeRate: 9, shipping: { book: 3 } });
    expect(clean.threshold).toBe(15);
    expect(clean.feeRate).toBe(0.4);
    expect(clean.shipping.book).toBe(3);
    expect(clean.shipping.clothing).toBe(settings.shipping.clothing);
  });
});

describe("match helpers", () => {
  it("median averages the two middle prices", () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it("flags a brand that barely appears in the listings", () => {
    expect(isFuzzyMatch(["Nike tee", "Adidas tee", "plain tee", "Champion tee"], "Patagonia", ["fleece"])).toBe(true);
  });
});
