export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function money(value: number): string {
  return roundCents(value).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export function median(values: number[]): number | null {
  const sorted = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function quantile(values: number[], q: number): number | null {
  const sorted = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1] ?? sorted[base];
  return sorted[base] + rest * (next - sorted[base]);
}

export type PriceSpread = { low: number; high: number; median: number; p25: number; p75: number };

export function priceSpread(values: number[]): PriceSpread | null {
  const prices = values.filter((n) => Number.isFinite(n) && n > 0);
  const mid = median(prices);
  const p25 = quantile(prices, 0.25);
  const p75 = quantile(prices, 0.75);
  if (mid == null || p25 == null || p75 == null) return null;
  return {
    low: Math.min(...prices),
    high: Math.max(...prices),
    median: roundCents(mid),
    p25: roundCents(p25),
    p75: roundCents(p75),
  };
}

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "size",
  "mens",
  "men",
  "womens",
  "women",
  "ladies",
  "used",
  "vintage",
  "new",
  "lot",
  "set",
  "ebay",
]);

export function isFuzzyMatch(titles: string[], brand: string, tokens: string[]): boolean {
  if (!titles.length) return false;
  const brandText = brand.trim().toLowerCase();
  const brandUseful = brandText.length > 1 && !["not visible", "unknown", "n/a", "none", "unbranded"].includes(brandText);
  if (brandUseful) {
    const hits = titles.filter((title) => title.toLowerCase().includes(brandText)).length;
    if (hits / titles.length < 0.4) return true;
  }
  const useful = tokens
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length >= 3 && !STOP.has(token));
  if (!useful.length) return false;
  const need = Math.min(2, useful.length);
  const hits = titles.filter((title) => {
    const text = title.toLowerCase();
    return useful.filter((token) => text.includes(token)).length >= need;
  }).length;
  return hits / titles.length < 0.35;
}

export function cleanQuery(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 140);
}

/** CompSniper matches every word, so sold searches stay to brand + model or title + author. */
export function shortKeyword(value: string): string {
  return cleanQuery(value).split(" ").filter(Boolean).slice(0, 6).join(" ").slice(0, 80);
}

export function knownText(value: string): boolean {
  const text = value.trim().toLowerCase();
  return text.length > 0 && !["not visible", "unknown", "n/a", "none", "unbranded"].includes(text);
}

function brandKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function sameBrand(a: string, b: string): boolean {
  const left = brandKey(a);
  const right = brandKey(b);
  if (!left || !right) return false;
  return left === right || left + "s" === right || right + "s" === left;
}

/** Add brand and size when the vision query left them out, without stuffing placeholders or a second spelling of the brand. */
export function tightenQuery(query: string, brand: string, size: string): string {
  let next = cleanQuery(query);
  if (knownText(brand) && !next.split(" ").some((word) => sameBrand(word, brand))) {
    next = cleanQuery(`${brand} ${next}`);
  }
  if (knownText(size) && size.trim().length <= 16 && !next.toLowerCase().includes(size.trim().toLowerCase())) {
    next = cleanQuery(`${next} ${size}`);
  }
  return next;
}

const GENERIC_WORDS = new Set([
  "a", "an", "the", "of", "and", "with", "for", "in", "on",
  "red", "blue", "green", "yellow", "black", "white", "pink", "purple", "orange", "brown", "gray", "grey", "gold", "silver",
  "toy", "toys", "truck", "car", "doll", "figure", "game", "ball", "fire",
  "shirt", "tee", "tshirt", "jeans", "pants", "dress", "jacket", "coat", "sweater", "blouse", "skirt", "shorts", "top", "hoodie",
  "book", "books", "cd", "cds", "dvd", "dvds", "vhs", "tape", "record", "vinyl",
  "vintage", "old", "used", "little", "small", "big", "mini", "large",
  "ceramic", "glass", "wood", "metal", "plastic", "mug", "vase", "plate", "bowl", "lamp", "clock",
]);

/** A keyword with no brand and no model, such as "Red Fire Truck Toy". */
export function isGenericKeyword(brand: string, query: string): boolean {
  if (knownText(brand)) return false;
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.some((token) => /\d/.test(token))) return false;
  const specific = tokens.filter((token) => token.length > 2 && !GENERIC_WORDS.has(token));
  return specific.length === 0;
}
