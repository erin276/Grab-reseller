import type { CompsBundle } from "./comps";
import type { MarketSnapshot, MatchQuality } from "../shared/types";
import { median, priceSpread } from "../shared/money";

const BASE = "https://api.compsniper.com";
export const COMPSNIPER_BUDGET_MS = 12_000;
const SOLD_COUNT = "30";

export class CompSniperQuotaError extends Error {
  constructor() {
    super("CompSniper quota used up");
  }
}

/** 429 quota and 400 are final. Other 429s and 503 may be retried once. */
export function compSniperFailure(status: number, code: string | undefined): "quota" | "retry" | "stop" {
  if (status === 429 && code === "quota_exceeded") return "quota";
  if (status === 400) return "stop";
  if (status === 429 || status === 503) return "retry";
  return "stop";
}

export function retryWaitMs(header: string | null, bodyRetry: unknown, remainingMs: number): number {
  const fromHeader = header == null ? Number.NaN : Number(header);
  const fromBody = Number(bodyRetry);
  const seconds = Number.isFinite(fromHeader) && fromHeader >= 0 ? fromHeader : Number.isFinite(fromBody) && fromBody >= 0 ? fromBody : 1;
  return Math.min(seconds * 1000, Math.max(0, remainingMs - 800));
}

function decimal(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.replace(/,/g, "").trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Counts arrive as numbers or strings such as "1,900". */
function countValue(value: unknown): number | null {
  const parsed = decimal(value);
  if (parsed == null || parsed < 0) return null;
  return Math.round(parsed);
}

function soldDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function httpsUrl(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("https://") ? value : null;
}

function matchQualityOf(value: unknown): MatchQuality {
  if (value === "exact" || value === "similar") return value;
  return null;
}

function summaryOf(body: Record<string, unknown>): Record<string, unknown> | null {
  return body.summary && typeof body.summary === "object" ? (body.summary as Record<string, unknown>) : null;
}

export function mapCompSniperSold(data: unknown): CompsBundle {
  const body = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const summary = summaryOf(body);
  const currency = typeof summary?.currency === "string" ? summary.currency : "USD";
  const usable = currency === "USD";
  const rows = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
  const comps = [];
  for (const row of rows) {
    if (!usable && row.soldCurrency && row.soldCurrency !== "USD") continue;
    const price = decimal(row.soldPrice);
    const url = httpsUrl(row.url);
    if (price == null || price <= 0 || !url) continue;
    const shippingType = typeof row.shippingType === "string" ? row.shippingType : "";
    const shipping = shippingType === "free" ? 0 : decimal(row.shippingPrice);
    const image = httpsUrl(row.thumbnailUrl) || httpsUrl(row.fullResThumbnailUrl);
    comps.push({
      title: String(row.title || "Sold listing").replace(/\s+/g, " ").trim().slice(0, 180) || "Sold listing",
      price,
      currency: "USD",
      shipping,
      soldAt: soldDate(row.endedAt),
      url,
      image,
    });
    if (comps.length >= 4) break;
  }
  const summaryCount = countValue(summary?.count);
  const count = usable && summaryCount != null ? summaryCount : comps.length;
  const summaryMedian = usable ? decimal(summary?.median) : null;
  return {
    provider: "compsniper",
    comps,
    count,
    median: summaryMedian ?? (usable ? median(comps.map((comp) => comp.price)) : null),
    p25: usable ? decimal(summary?.p25) : null,
    p75: usable ? decimal(summary?.p75) : null,
    matchQuality: matchQualityOf(body.matchQuality),
    warning: null,
  };
}

function activeSnapshot(
  url: string,
  prices: number[],
  count: number | null,
  similar: boolean,
  summary: Record<string, unknown> | null,
): MarketSnapshot {
  const spread = priceSpread(prices);
  const low = decimal(summary?.p25) ?? spread?.low ?? null;
  const high = decimal(summary?.p75) ?? spread?.high ?? null;
  const mid = decimal(summary?.median) ?? spread?.median ?? null;
  const notes: string[] = [];
  if (similar) notes.push("Close matches, not exact");
  if (count != null && prices.length > 0 && count > prices.length) {
    notes.push(`Range from ${prices.length} of ${count.toLocaleString("en-US")}`);
  }
  let countLabel = "0";
  if (count == null) countLabel = prices.length ? String(prices.length) : "0";
  else if (count >= 10000) countLabel = "10,000+";
  else countLabel = count.toLocaleString("en-US");
  return {
    status: "ok",
    count,
    countLabel,
    low,
    high,
    median: mid,
    sampleSize: prices.length,
    fuzzy: similar,
    note: notes.join(" · "),
    url,
  };
}

export function mapCompSniperActive(data: unknown, pageUrl: string): MarketSnapshot {
  const body = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const rows = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
  const prices: number[] = [];
  for (const row of rows) {
    if (row.currentCurrency && row.currentCurrency !== "USD") continue;
    const price = decimal(row.currentPrice);
    if (price != null && price > 0) prices.push(price);
  }
  const count = countValue(body.totalResults) ?? countValue(body.totalItems) ?? prices.length;
  return activeSnapshot(pageUrl, prices, count, body.matchQuality === "similar", null);
}

export function mapPoshmarkListings(data: unknown, pageUrl: string): MarketSnapshot {
  const body = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const summary = summaryOf(body);
  const rows = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
  const prices: number[] = [];
  for (const row of rows) {
    const price = decimal(row.price);
    if (price != null && price > 0) prices.push(price);
  }
  const count = countValue(body.totalResults) ?? countValue(summary?.count) ?? prices.length;
  return activeSnapshot(pageUrl, prices, count, false, summary);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readError(response: Response): Promise<{ code?: string; retry_after?: unknown }> {
  try {
    return (await response.json()) as { code?: string; retry_after?: unknown };
  } catch {
    return {};
  }
}

export async function compSniperJson(path: string, params: Record<string, string>, budgetMs = COMPSNIPER_BUDGET_MS): Promise<unknown> {
  const key = process.env.COMPSNIPER_API_KEY?.trim();
  if (!key) throw new Error("CompSniper key is missing");
  const url = new URL(path, BASE);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  const started = Date.now();
  let attempt = 0;
  while (true) {
    const remaining = budgetMs - (Date.now() - started);
    if (remaining < 400) throw new Error("CompSniper timed out");
    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(remaining),
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        throw new Error("CompSniper timed out");
      }
      throw error;
    }
    if (response.ok) return response.json();
    const body = await readError(response);
    const failure = compSniperFailure(response.status, body.code);
    if (failure === "quota") throw new CompSniperQuotaError();
    if (failure === "retry" && attempt < 1) {
      const wait = retryWaitMs(response.headers.get("Retry-After"), body.retry_after, budgetMs - (Date.now() - started));
      if (wait > 0) await sleep(wait);
      attempt += 1;
      continue;
    }
    if (response.status === 401) throw new Error("The CompSniper key was rejected.");
    throw new Error("CompSniper didn't answer.");
  }
}

export function fetchCompSniperSold(keyword: string): Promise<CompsBundle> {
  return compSniperJson("/v1/scrape", {
    keyword,
    ebaySite: "ebay.com",
    sold: "true",
    count: SOLD_COUNT,
    relevance: "true",
  }).then(mapCompSniperSold);
}

export function fetchCompSniperEbayActive(keyword: string, pageUrl: string): Promise<MarketSnapshot> {
  return compSniperJson("/v1/scrape", {
    keyword,
    ebaySite: "ebay.com",
    sold: "false",
    count: SOLD_COUNT,
    relevance: "true",
  }).then((data) => mapCompSniperActive(data, pageUrl));
}

const LETTER_SIZES: Record<string, string> = {
  xxs: "XXS",
  xs: "XS",
  small: "S",
  s: "S",
  medium: "M",
  med: "M",
  m: "M",
  large: "L",
  l: "L",
  xl: "XL",
  "x-large": "XL",
  xlarge: "XL",
  xxl: "XXL",
  "xx-large": "XXL",
  "2xl": "XXL",
  xxxl: "XXXL",
  "3xl": "XXXL",
};

/** Poshmark sizes are a waist number or S/M/L/XL, not a raw label like "W36 L34". */
export function poshmarkSize(raw: string): string | null {
  const text = raw.trim().replace(/['’]/g, "");
  if (!text || /not visible|unknown|n\/a|none|one size/i.test(text)) return null;
  const waist = text.match(/\bW\s*(\d{2})\b/i) || text.match(/\b(\d{2})\s*[x/]\s*\d{2}\b/i);
  if (waist) return waist[1];
  const letter = text.toLowerCase().match(/\b(xxs|xs|small|medium|med|large|x-large|xlarge|xx-large|xxxl|2xl|3xl|[sml]|xl|xxl)\b/);
  if (letter && LETTER_SIZES[letter[1]]) return LETTER_SIZES[letter[1]];
  if (/^\d{1,2}$/.test(text)) return text;
  return null;
}

export function fetchCompSniperPoshmark(keyword: string, size: string, pageUrl: string): Promise<MarketSnapshot> {
  const normalized = poshmarkSize(size);
  const base: Record<string, string> = { keyword, count: "48", sortBy: "relevance" };
  const sized = normalized ? { ...base, size: normalized } : base;
  return compSniperJson("/v1/poshmark/listings", sized).then(async (data) => {
    const snapshot = mapPoshmarkListings(data, pageUrl);
    if (!normalized || snapshot.count !== 0) return snapshot;
    const broad = mapPoshmarkListings(await compSniperJson("/v1/poshmark/listings", base), pageUrl);
    broad.note = [broad.note, `No listings in size ${normalized} · showing all sizes`].filter(Boolean).join(" · ");
    return broad;
  });
}
