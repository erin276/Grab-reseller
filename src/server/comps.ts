import { CompSniperQuotaError, fetchCompSniperSold } from "./compsniper";
import { parseEbaySoldHtml } from "./ebayHtml";
import { ebaySoldUrl } from "../shared/markets";
import { cleanQuery, median, priceSpread } from "../shared/money";
import type { CompsProvider, SoldComp } from "../shared/types";

const SKIP_FLAGS = new Set(["lot", "for_parts", "replica", "box_only", "accessory"]);

export type CompsBundle = {
  provider: CompsProvider;
  comps: SoldComp[];
  count: number;
  median: number | null;
  p25: number | null;
  p75: number | null;
  matchQuality: "exact" | "similar" | null;
  warning: string | null;
};

class CompsError extends Error {
  constructor(message: string) {
    super(message);
  }
}

type RawSale = {
  title?: string;
  sold_price?: { value?: number; currency?: string };
  shipping?: { value?: number | null } | null;
  sold_at?: string;
  url?: string;
  image?: string | null;
  flags?: string[];
  best_offer_price_known?: boolean;
};

export function mapSoldCompsResponse(data: unknown): CompsBundle {
  const body = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const stats = body.stats && typeof body.stats === "object" ? (body.stats as Record<string, unknown>) : {};
  const rawItems = Array.isArray(body.items) ? (body.items as RawSale[]) : [];
  const clean: SoldComp[] = [];
  for (const item of rawItems) {
    const price = item?.sold_price?.value;
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) continue;
    if ((item.sold_price?.currency || "USD") !== "USD") continue;
    if (typeof item.url !== "string" || !item.url.startsWith("https://")) continue;
    const flags = Array.isArray(item.flags) ? item.flags : [];
    if (item.best_offer_price_known === false) continue;
    if (flags.some((flag) => SKIP_FLAGS.has(flag))) continue;
    const shippingValue = item.shipping && typeof item.shipping === "object" ? item.shipping.value : null;
    clean.push({
      title: String(item.title || "Sold listing").replace(/\s+/g, " ").trim().slice(0, 180) || "Sold listing",
      price,
      currency: "USD",
      shipping: typeof shippingValue === "number" && Number.isFinite(shippingValue) ? shippingValue : null,
      soldAt: typeof item.sold_at === "string" ? item.sold_at.slice(0, 10) : null,
      url: item.url,
      image: typeof item.image === "string" && item.image.startsWith("https://") ? item.image : null,
    });
  }
  const display = clean.slice(0, 4);
  const count = typeof body.count === "number" ? body.count : clean.length;
  const statsMedian = typeof stats.median === "number" ? stats.median : null;
  return {
    provider: "soldcomps",
    comps: display,
    count,
    median: statsMedian ?? median(clean.map((item) => item.price)),
    p25: typeof stats.p25 === "number" ? stats.p25 : null,
    p75: typeof stats.p75 === "number" ? stats.p75 : null,
    matchQuality: null,
    warning: null,
  };
}

function emptyBundle(warning: string | null): CompsBundle {
  return { provider: "none", comps: [], count: 0, median: null, p25: null, p75: null, matchQuality: null, warning };
}

const cache = new Map<string, { bundle: CompsBundle; exp: number }>();
const inflight = new Map<string, Promise<CompsBundle>>();

function remember(key: string, bundle: CompsBundle) {
  const ttl = bundle.provider === "none" ? 60_000 : 10 * 60_000;
  cache.set(key, { bundle, exp: Date.now() + ttl });
  if (cache.size > 300) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

async function fromSoldComps(query: string): Promise<CompsBundle> {
  const url = new URL("https://www.soldcomps.io/v1/sold");
  url.searchParams.set("q", query);
  url.searchParams.set("site", "EBAY_US");
  url.searchParams.set("limit", "8");
  url.searchParams.set("days", "90");
  const response = await fetch(url, {
    signal: AbortSignal.timeout(6000),
    headers: {
      Authorization: `Bearer ${process.env.SOLDCOMPS_API_KEY}`,
      Accept: "application/json",
    },
  });
  if (response.status === 401) throw new CompsError("The SoldComps key was rejected.");
  if (response.status === 402 || response.status === 503) {
    throw new CompsError("Sold comps credits are used up, so these prices are estimates.");
  }
  if (response.status === 429) throw new CompsError("Sold comps is rate limiting. Wait a minute and try the item again.");
  if (!response.ok) throw new CompsError("Sold comps didn't answer.");
  return mapSoldCompsResponse(await response.json());
}

async function fromEbayPage(query: string): Promise<CompsBundle> {
  const response = await fetch(`${ebaySoldUrl(query)}&_ipg=25`, {
    signal: AbortSignal.timeout(4000),
    redirect: "follow",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });
  if (!response.ok) return emptyBundle(null);
  const comps = parseEbaySoldHtml(await response.text());
  const spread = priceSpread(comps.map((comp) => comp.price));
  if (!spread) return emptyBundle(null);
  return {
    provider: "ebay-page",
    comps: comps.slice(0, 4),
    count: comps.length,
    median: spread.median,
    p25: spread.p25,
    p75: spread.p75,
    matchQuality: null,
    warning: null,
  };
}

async function loadComps(query: string, cacheKey: string): Promise<CompsBundle> {
  let failure: string | null = null;
  if (process.env.COMPSNIPER_API_KEY?.trim()) {
    try {
      const bundle = await fetchCompSniperSold(query);
      remember(cacheKey, bundle);
      return bundle;
    } catch (error) {
      failure = error instanceof CompSniperQuotaError ? error.message : error instanceof Error ? error.message : "CompSniper didn't answer.";
    }
  }
  if (process.env.SOLDCOMPS_API_KEY?.trim()) {
    try {
      const bundle = await fromSoldComps(query);
      remember(cacheKey, bundle);
      return bundle;
    } catch (error) {
      failure = error instanceof CompsError ? error.message : "Sold comps didn't answer.";
    }
  }
  try {
    const page = await fromEbayPage(query);
    if (page.comps.length) {
      remember(cacheKey, page);
      return page;
    }
  } catch {
    // A blocked or timed-out sold page falls through to the model's estimate.
  }
  const empty = emptyBundle(failure);
  remember(cacheKey, empty);
  return empty;
}

export function getSoldComps(query: string): Promise<CompsBundle> {
  const cleaned = cleanQuery(query);
  const cacheKey = cleaned.toLowerCase();
  if (!cacheKey) return Promise.resolve(emptyBundle(null));
  const hit = cache.get(cacheKey);
  if (hit && hit.exp > Date.now()) {
    console.log(JSON.stringify({ event: "comps_cache", query: cacheKey }));
    return Promise.resolve(hit.bundle);
  }
  const pending = inflight.get(cacheKey);
  if (pending) return pending;
  const promise = loadComps(cleaned, cacheKey).finally(() => inflight.delete(cacheKey));
  inflight.set(cacheKey, promise);
  return promise;
}
