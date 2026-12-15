import { randomUUID } from "node:crypto";
import { normalizeCategory } from "../shared/categories";
import { sanitizeMoney, sanitizeSettings, type Settings } from "../shared/defaults";
import { SHELF_COMP_CAP } from "../shared/limits";
import { ebayActiveUrl, ebaySoldUrl, etsyUrl, poshmarkUrl } from "../shared/markets";
import { shortKeyword, tightenQuery } from "../shared/money";
import { assessConfidence, pricingBasis } from "../shared/profit";
import type { CompsProvider, Mode, QuoteRequest, ResultItem, ScanResponse } from "../shared/types";
import { getSoldComps, type CompsBundle } from "./comps";
import { UserFacingError } from "./errors";
import { identifyItems, type DraftItem, type InImage } from "./vision";

function shell(draft: DraftItem, id: string, purchasePrice: number, settings: Settings): ResultItem {
  const searchQuery = shortKeyword(tightenQuery(draft.searchQuery || draft.title, draft.brand, ""));
  return {
    id,
    title: draft.title,
    searchQuery,
    category: draft.category,
    brand: draft.brand,
    itemType: draft.itemType,
    size: draft.size,
    material: draft.material,
    era: draft.era,
    position: draft.position,
    imageIndex: draft.imageIndex,
    box: draft.box,
    why: draft.why,
    matchTokens: draft.matchTokens.length ? draft.matchTokens : searchQuery.split(" ").filter(Boolean).slice(0, 4),
    purchasePrice,
    guessSoldPrice: draft.guessSoldPrice,
    soldPrice: null,
    priceSource: "estimate",
    compsProvider: "none",
    compsCount: 0,
    comps: [],
    soldLow: null,
    soldHigh: null,
    matchQuality: null,
    priceBasis: "median",
    shippingCost: settings.shipping[draft.category] ?? settings.shipping.other,
    confidence: "low",
    confidenceNote: draft.needsCloser ? "Get closer to read the title or brand" : "Not checked",
    checked: false,
    couldClear: draft.couldClear,
    needsCloser: draft.needsCloser,
    ebaySoldUrl: ebaySoldUrl(searchQuery),
    ebayActiveUrl: ebayActiveUrl(searchQuery),
    poshmarkUrl: poshmarkUrl(searchQuery),
    etsyUrl: etsyUrl(searchQuery),
  };
}

function applyComps(item: ResultItem, bundle: CompsBundle): ResultItem {
  const hasComps = bundle.provider !== "none" && bundle.count > 0 && bundle.median != null && bundle.median > 0;
  const basis = hasComps ? pricingBasis({ brand: item.brand, query: item.searchQuery, p25: bundle.p25, p75: bundle.p75 }) : "median";
  const assessed = hasComps
    ? assessConfidence(bundle.count, bundle.median, bundle.p25, bundle.p75)
    : { confidence: "low" as const, confidenceNote: "Estimate, no comps" };
  const close = bundle.matchQuality === "similar" ? " · close matches" : "";
  const cautious = basis === "low" ? " · grab uses the low end" : "";
  return {
    ...item,
    checked: true,
    soldPrice: hasComps ? bundle.median : item.guessSoldPrice,
    priceSource: hasComps ? "comps" : "estimate",
    compsProvider: hasComps ? bundle.provider : "none",
    compsCount: hasComps ? bundle.count : 0,
    comps: hasComps ? bundle.comps : [],
    soldLow: hasComps ? bundle.p25 : null,
    soldHigh: hasComps ? bundle.p75 : null,
    matchQuality: hasComps ? bundle.matchQuality : null,
    priceBasis: basis,
    confidence: basis === "low" ? "low" : assessed.confidence,
    confidenceNote: hasComps ? `${assessed.confidenceNote}${close}${cautious}` : assessed.confidenceNote,
  };
}

type Rankable = { searchQuery: string; guessSoldPrice: number | null; needsCloser?: boolean };

/**
 * Shelf comps are not gated on the model's couldClear flag. In the store that
 * flag stayed false for every spine, so a scan could name 8–10 items and check
 * none of them. Rank by the model's sold-price guess and look up the top few.
 */
export function selectForComps<T extends Rankable>(mode: Mode, items: T[], cap = SHELF_COMP_CAP): T[] {
  if (mode === "item") return items.slice(0, 1);
  return items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !item.needsCloser && item.searchQuery.trim().length >= 2 && !/^unreadable\b/i.test(item.searchQuery))
    .sort((a, b) => (b.item.guessSoldPrice ?? 0) - (a.item.guessSoldPrice ?? 0) || a.index - b.index)
    .slice(0, cap)
    .map(({ item }) => item);
}

function soldProviderOf(items: ResultItem[]): CompsProvider | "mixed" {
  const providers = new Set(items.filter((item) => item.checked).map((item) => item.compsProvider).filter((provider) => provider !== "none"));
  if (providers.size > 1) return "mixed";
  return [...providers][0] ?? "none";
}

export async function runScan(input: {
  mode: Mode;
  images: InImage[];
  purchasePrice: number;
  settings: Settings;
  signal?: AbortSignal;
  onProgress?: (phase: "reading" | "comps") => void | Promise<void>;
}): Promise<ScanResponse> {
  const started = Date.now();
  const settings = sanitizeSettings(input.settings);
  const purchasePrice = sanitizeMoney(input.purchasePrice, settings.defaultPurchasePrice);
  const compCap = input.mode === "shelf" ? SHELF_COMP_CAP : 1;
  await input.onProgress?.("reading");
  const visionStarted = Date.now();
  const drafts = await identifyItems(input.mode, input.images, settings, purchasePrice, input.signal);
  const visionMs = Date.now() - visionStarted;
  const base = drafts.map((draft, index) => shell(draft, `i${index + 1}`, purchasePrice, settings));
  const toCheck = selectForComps(input.mode, base, compCap);
  const checkIds = new Set(toCheck.map((item) => item.id));
  const compsStarted = Date.now();
  const bundles = new Map<string, CompsBundle>();
  if (toCheck.length) await input.onProgress?.("comps");
  await Promise.all(
    toCheck.map(async (item) => {
      if (input.signal?.aborted) return;
      bundles.set(item.id, await getSoldComps(item.searchQuery));
    }),
  );
  const compsMs = Date.now() - compsStarted;
  const items = base.map((item) => {
    const bundle = bundles.get(item.id);
    return checkIds.has(item.id) && bundle ? applyComps(item, bundle) : item;
  });
  const checked = items.filter((item) => item.checked);
  let warning: string | null = null;
  if (!items.length) {
    warning =
      input.mode === "shelf"
        ? "No titles or brands came through. Try these photos again, or shoot one section of the shelf."
        : "Couldn't pick out the item. Get the label in the frame and try again.";
  } else if (checked.length > 0 && checked.every((item) => item.priceSource === "estimate")) {
    const noted = [...bundles.values()].find((bundle) => bundle.warning)?.warning;
    const answered = [...bundles.values()].some((bundle) => bundle.provider !== "none");
    warning = noted || (answered ? null : "Sold comps didn't come back. Prices marked estimate are the model's guess, not eBay sales.");
  }
  const elapsedMs = Date.now() - started;
  console.log(
    JSON.stringify({
      event: "scan",
      mode: input.mode,
      images: input.images.length,
      items: items.length,
      checked: checked.length,
      compCap,
      closer: items.filter((item) => item.needsCloser).length,
      visionMs,
      compsMs,
      elapsedMs,
    }),
  );
  return {
    id: randomUUID(),
    mode: input.mode,
    createdAt: new Date().toISOString(),
    elapsedMs,
    visionMs,
    compsMs,
    settings,
    purchasePrice,
    items,
    warning,
    soldProvider: soldProviderOf(items),
    compCap,
  };
}

export async function runQuote(body: QuoteRequest): Promise<ResultItem> {
  const settings = sanitizeSettings(body.settings);
  const purchasePrice = sanitizeMoney(body.purchasePrice, settings.defaultPurchasePrice);
  const source = body.item;
  const draft: DraftItem = {
    title: String(source?.title || "").trim(),
    searchQuery: String(source?.searchQuery || source?.title || "").trim(),
    category: normalizeCategory(source?.category),
    brand: String(source?.brand || ""),
    itemType: String(source?.itemType || ""),
    size: String(source?.size || ""),
    material: String(source?.material || ""),
    era: String(source?.era || ""),
    position: String(source?.position || "Position not clear"),
    imageIndex: Number(source?.imageIndex) || 0,
    box: source?.box ?? null,
    couldClear: true,
    needsCloser: false,
    guessSoldPrice: typeof source?.guessSoldPrice === "number" ? source.guessSoldPrice : null,
    why: String(source?.why || ""),
    matchTokens: Array.isArray(source?.matchTokens) ? source.matchTokens.map((token) => String(token)).slice(0, 6) : [],
  };
  if (draft.title.length < 2 || draft.searchQuery.length < 2) {
    throw new UserFacingError("That item doesn't have a search.", 400);
  }
  const item = shell(draft, String(source?.id || "i1"), purchasePrice, settings);
  return applyComps(item, await getSoldComps(item.searchQuery));
}
