import { CompSniperQuotaError, fetchCompSniperEbayActive, fetchCompSniperPoshmark } from "./compsniper";
import { MarketNote } from "./errors";
import { ebayActiveUrl, etsyUrl, poshmarkUrl } from "../shared/markets";
import { isFuzzyMatch, priceSpread, shortKeyword, tightenQuery } from "../shared/money";
import type { MarketName, MarketQuery, MarketSnapshot, MarketStatus } from "../shared/types";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function blank(url: string, status: MarketStatus, note: string): MarketSnapshot {
  return {
    status,
    count: null,
    countLabel: "—",
    low: null,
    high: null,
    median: null,
    sampleSize: 0,
    fuzzy: false,
    note,
    url,
  };
}

function fromSample(
  url: string,
  titles: string[],
  prices: number[],
  count: number | null,
  query: MarketQuery,
  extraNote = "",
): MarketSnapshot {
  const spread = priceSpread(prices);
  const fuzzy = isFuzzyMatch(titles, query.brand, query.matchTokens);
  const notes: string[] = [];
  if (extraNote) notes.push(extraNote);
  if (fuzzy) notes.push("Loose matches — titles vary");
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
    low: spread?.low ?? null,
    high: spread?.high ?? null,
    median: spread?.median ?? null,
    sampleSize: prices.length,
    fuzzy,
    note: notes.join(" · "),
    url,
  };
}

let ebayToken: { value: string; exp: number } | null = null;

async function getEbayToken(signal: AbortSignal): Promise<string> {
  if (ebayToken && ebayToken.exp > Date.now() + 15_000) return ebayToken.value;
  const id = process.env.EBAY_CLIENT_ID?.trim() || "";
  const secret = process.env.EBAY_CLIENT_SECRET?.trim() || "";
  const response = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    signal,
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: `grant_type=client_credentials&scope=${encodeURIComponent("https://api.ebay.com/oauth/api_scope")}`,
  });
  if (!response.ok) throw new MarketNote("eBay rejected the API key");
  const json = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new MarketNote("eBay rejected the API key");
  ebayToken = { value: json.access_token, exp: Date.now() + (json.expires_in ?? 7200) * 1000 };
  return json.access_token;
}

async function ebayMarket(queryText: string, query: MarketQuery, url: string): Promise<MarketSnapshot> {
  if (process.env.COMPSNIPER_API_KEY?.trim()) {
    try {
      return await fetchCompSniperEbayActive(queryText, url);
    } catch (error) {
      if (!process.env.EBAY_CLIENT_ID?.trim() || !process.env.EBAY_CLIENT_SECRET?.trim()) {
        throw error instanceof CompSniperQuotaError ? new MarketNote("CompSniper quota used up") : error;
      }
    }
  }
  if (!process.env.EBAY_CLIENT_ID?.trim() || !process.env.EBAY_CLIENT_SECRET?.trim()) {
    return blank(url, "unconfigured", "Add a CompSniper key to see how many are listed");
  }
  const signal = AbortSignal.timeout(4500);
  const token = await getEbayToken(signal);
  const endpoint = new URL("https://api.ebay.com/buy/browse/v1/item_summary/search");
  endpoint.searchParams.set("q", queryText);
  endpoint.searchParams.set("limit", "50");
  const response = await fetch(endpoint, {
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
    },
  });
  if (response.status === 401) {
    ebayToken = null;
    throw new MarketNote("eBay rejected the API key");
  }
  if (!response.ok) throw new MarketNote("Unavailable");
  const json = (await response.json()) as {
    total?: number;
    itemSummaries?: Array<{ title?: string; price?: { value?: string } }>;
  };
  const summaries = json.itemSummaries ?? [];
  const titles = summaries.map((item) => item.title || "").filter(Boolean);
  const prices = summaries
    .map((item) => Number(item.price?.value))
    .filter((price) => Number.isFinite(price) && price > 0);
  const count = typeof json.total === "number" ? json.total : summaries.length;
  return fromSample(url, titles, prices, count, query);
}

async function poshFetch(queryText: string, sort: string | null, signal: AbortSignal): Promise<unknown | null> {
  const payload: Record<string, unknown> = {
    filters: { inventory_status: ["available"] },
    query: queryText,
    experience: "all",
    count: 40,
  };
  if (sort) payload.sort_by = sort;
  const endpoint =
    "https://poshmark.com/vm-rest/posts?request=" + encodeURIComponent(JSON.stringify(payload)) + "&summarize=true";
  const response = await fetch(endpoint, {
    signal,
    headers: { "User-Agent": BROWSER_UA, Accept: "application/json" },
  });
  if (response.status === 400 && sort) return null;
  if (!response.ok) throw new MarketNote("Unavailable");
  return response.json();
}

async function poshMarket(queryText: string, query: MarketQuery, url: string): Promise<MarketSnapshot> {
  if (process.env.COMPSNIPER_API_KEY?.trim()) {
    try {
      const keyword = shortKeyword(tightenQuery(query.query, query.brand, ""));
      return await fetchCompSniperPoshmark(keyword, query.size, url);
    } catch {
      // Public Poshmark search still works when CompSniper is down or out of quota.
    }
  }
  const signal = AbortSignal.timeout(3500);
  let json = await poshFetch(queryText, "best_match", signal);
  if (json == null) json = await poshFetch(queryText, null, signal);
  const body = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  const rows = Array.isArray(body.data) ? (body.data as Array<Record<string, unknown>>) : [];
  const titles: string[] = [];
  const prices: number[] = [];
  for (const row of rows) {
    const inventory = row.inventory && typeof row.inventory === "object" ? (row.inventory as { status?: string }) : {};
    if (inventory.status && inventory.status !== "available") continue;
    const brandObj = row.brand_obj && typeof row.brand_obj === "object" ? (row.brand_obj as { canonical_name?: string }) : {};
    const brand = String(brandObj.canonical_name || row.brand || "");
    titles.push(`${String(row.title || "")} ${brand}`.trim());
    const amount = row.price_amount && typeof row.price_amount === "object" ? (row.price_amount as { val?: string }) : {};
    const price = Number(amount.val);
    if (Number.isFinite(price) && price > 0) prices.push(price);
  }
  const reported = typeof body.total_listing_count === "number" ? body.total_listing_count : rows.length;
  const extra = reported >= 10000 ? "Poshmark caps this count" : "";
  return fromSample(url, titles, prices, reported, query, extra);
}

function etsyAmount(price: unknown): number | null {
  if (typeof price === "number" && Number.isFinite(price)) return price;
  if (!price || typeof price !== "object") return null;
  const amount = (price as { amount?: number; divisor?: number }).amount;
  const divisor = (price as { divisor?: number }).divisor || 100;
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
  return amount / divisor;
}

async function etsyMarket(queryText: string, query: MarketQuery, url: string): Promise<MarketSnapshot> {
  const key = process.env.ETSY_KEYSTRING?.trim() || "";
  const secret = process.env.ETSY_SHARED_SECRET?.trim() || "";
  if (!key || !secret) return blank(url, "unconfigured", "Add an Etsy app key to see how many are listed");
  const endpoint = new URL("https://openapi.etsy.com/v3/application/listings/active");
  endpoint.searchParams.set("keywords", queryText);
  endpoint.searchParams.set("limit", "25");
  endpoint.searchParams.set("sort_on", "score");
  const response = await fetch(endpoint, {
    signal: AbortSignal.timeout(4500),
    headers: { "x-api-key": `${key}:${secret}`, Accept: "application/json" },
  });
  if (response.status === 401 || response.status === 403) throw new MarketNote("Etsy rejected the API key");
  if (!response.ok) throw new MarketNote("Unavailable");
  const json = (await response.json()) as {
    count?: number;
    results?: Array<{ title?: string; price?: unknown }>;
  };
  const results = json.results ?? [];
  const titles = results.map((item) => item.title || "").filter(Boolean);
  const prices = results.map((item) => etsyAmount(item.price)).filter((price): price is number => price != null && price > 0);
  const count = typeof json.count === "number" ? json.count : results.length;
  return fromSample(url, titles, prices, count, query);
}

export async function fetchMarket(source: MarketName, query: MarketQuery): Promise<MarketSnapshot> {
  const queryText = source === "ebay" ? shortKeyword(tightenQuery(query.query, query.brand, "")) : tightenQuery(query.query, query.brand, query.size);
  const url = source === "ebay" ? ebayActiveUrl(queryText) : source === "poshmark" ? poshmarkUrl(queryText) : etsyUrl(queryText);
  if (!queryText) return blank(url, "unavailable", "No search terms");
  try {
    if (source === "ebay") return await ebayMarket(queryText, query, url);
    if (source === "poshmark") return await poshMarket(queryText, query, url);
    return await etsyMarket(queryText, query, url);
  } catch (error) {
    if (error instanceof MarketNote) return blank(url, "unavailable", error.message);
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError" || /timed out/i.test(error.message))) {
      return blank(url, "unavailable", "Timed out");
    }
    if (error instanceof Error && /CompSniper quota used up|CompSniper key was rejected/i.test(error.message)) {
      return blank(url, "unavailable", error.message);
    }
    return blank(url, "unavailable", "Unavailable");
  }
}
