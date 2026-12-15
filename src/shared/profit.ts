import type { Category } from "./categories";
import type { Settings } from "./defaults";
import { isGenericKeyword, money, roundCents } from "./money";
import type { Confidence, ResultItem } from "./types";

export type Quote = { fees: number; net: number | null; grab: boolean };

/**
 * net = sold price − (sold price × fee rate + per-order fee) − shipping − purchase price.
 * Fees are on the item price only. Shipping is what she pays the carrier.
 */
export function quoteItem(
  soldPrice: number | null,
  shippingCost: number,
  purchasePrice: number,
  settings: Pick<Settings, "feeRate" | "perOrderFee" | "threshold">,
): Quote {
  if (soldPrice == null || !Number.isFinite(soldPrice) || soldPrice <= 0) {
    return { fees: 0, net: null, grab: false };
  }
  const fees = roundCents(soldPrice * settings.feeRate + settings.perOrderFee);
  const net = roundCents(soldPrice - fees - shippingCost - purchasePrice);
  return { fees, net, grab: net >= settings.threshold };
}

export function minimumSold(category: Category, purchasePrice: number, settings: Settings): number {
  const shipping = settings.shipping[category] ?? settings.shipping.other;
  const need = settings.threshold + settings.perOrderFee + shipping + purchasePrice;
  const keep = 1 - settings.feeRate;
  return keep > 0 ? need / keep : Number.POSITIVE_INFINITY;
}

export function assessConfidence(
  count: number,
  medianPrice: number | null,
  p25: number | null,
  p75: number | null,
): { confidence: Confidence; confidenceNote: string } {
  if (count <= 0 || medianPrice == null) {
    return { confidence: "low", confidenceNote: "Estimate, no comps" };
  }
  const range = p25 != null && p75 != null ? ` · ${money(p25)}–${money(p75)}` : "";
  if (count >= 20) return { confidence: "high", confidenceNote: `${count} comps${range}` };
  if (count >= 5) return { confidence: "medium", confidenceNote: `${count} comps${range}` };
  return {
    confidence: "low",
    confidenceNote: `${count === 1 ? "Only 1 comp" : `Only ${count} comps`}${range}`,
  };
}

export function spreadIsWide(p25: number | null, p75: number | null): boolean {
  return p25 != null && p75 != null && p25 > 0 && p75 / p25 > 2.5;
}

/** Wide comps or a generic keyword should be judged on the low end, not the median. */
export function pricingBasis(input: {
  brand: string;
  query: string;
  p25: number | null;
  p75: number | null;
}): "median" | "low" {
  const conservative = spreadIsWide(input.p25, input.p75) || isGenericKeyword(input.brand, input.query);
  if (conservative && input.p25 != null && input.p25 > 0) return "low";
  return "median";
}

export function itemQuote(
  item: Pick<ResultItem, "soldPrice" | "shippingCost" | "purchasePrice"> & {
    soldLow?: number | null;
    priceBasis?: "median" | "low";
  },
  settings: Settings,
): Quote {
  const price = item.priceBasis === "low" && item.soldLow != null && item.soldLow > 0 ? item.soldLow : item.soldPrice;
  return quoteItem(price, item.shippingCost, item.purchasePrice, settings);
}
