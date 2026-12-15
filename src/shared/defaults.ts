import { CATEGORY_IDS, type Category } from "./categories";

export type Settings = {
  /** Net profit that puts an item on the grab list. */
  threshold: number;
  /** eBay final value fee as a fraction of the sold price. Default 13.25%. */
  feeRate: number;
  /** Flat per-order fee in dollars. */
  perOrderFee: number;
  /** Thrift price used when a scan starts, before per-item edits. */
  defaultPurchasePrice: number;
  /** What she pays to ship one item, by category. */
  shipping: Record<Category, number>;
};

/**
 * Shipping defaults use USPS prices effective October 4, 2026.
 * Media (books, CDs, DVDs, VHS, vinyl): Media Mail, 1 lb, $4.39. Vinyl is often a bit heavier.
 * Clothes: Ground Advantage commercial, 1 lb, zone 4, $8.55.
 * Shoes, decor, and electronics are heavier Ground Advantage estimates she can edit.
 */
export function defaultShipping(): Record<Category, number> {
  return {
    book: 4.39,
    cd: 4.39,
    dvd: 4.39,
    vhs: 4.39,
    vinyl: 5.13,
    clothing: 8.55,
    shoes: 12,
    decor: 12,
    toy: 8.55,
    electronics: 10.05,
    other: 8.55,
  };
}

export function defaultSettings(): Settings {
  return {
    threshold: 10,
    feeRate: 0.1325,
    perOrderFee: 0.4,
    defaultPurchasePrice: 2,
    shipping: defaultShipping(),
  };
}

function clamp(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function sanitizeSettings(input: unknown): Settings {
  const defaults = defaultSettings();
  const source = input && typeof input === "object" ? (input as Partial<Settings>) : {};
  const shippingIn =
    source.shipping && typeof source.shipping === "object" ? (source.shipping as Partial<Record<Category, number>>) : {};
  const shipping = defaultShipping();
  for (const category of CATEGORY_IDS) {
    shipping[category] = clamp(shippingIn[category], defaults.shipping[category], 0, 80);
  }
  return {
    threshold: clamp(source.threshold, defaults.threshold, 0, 500),
    feeRate: clamp(source.feeRate, defaults.feeRate, 0, 0.4),
    perOrderFee: clamp(source.perOrderFee, defaults.perOrderFee, 0, 10),
    defaultPurchasePrice: clamp(source.defaultPurchasePrice, defaults.defaultPurchasePrice, 0, 500),
    shipping,
  };
}

export function sanitizeMoney(value: unknown, fallback = 0): number {
  return clamp(value, fallback, 0, 2000);
}
