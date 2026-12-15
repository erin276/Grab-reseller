import { randomUUID } from "node:crypto";
import { normalizeCategory } from "../shared/categories";
import { sanitizeMoney, sanitizeSettings, type Settings } from "../shared/defaults";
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
    confidenceNote: "Not checked",
    checked: false,
    couldClear: draft.couldClear,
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
}): Promise<ScanResponse> {
  const started = Date.now();
  const settings = sanitizeSettings(input.settings);
  const purchasePrice = sanitizeMoney(input.purchasePrice, settings.defaultPurchasePrice);
  const visionStarted = Date.now();
  const drafts = await identifyItems(input.mode, input.images, settings, purchasePrice);
  const visionMs = Date.now() - visionStarted;
  const base = drafts.map((draft, index) => shell(draft, `i${index + 1}`, purchasePrice, settings));
  const toCheck =
    input.mode === "item"
      ? base.slice(0, 1)
      : base
          .filter((item) => item.couldClear)
          .sort((a, b) => (b.guessSoldPrice ?? 0) - (a.guessSoldPrice ?? 0))
          .slice(0, 8);
  const checkIds = new Set(toCheck.map((item) => item.id));
  const compsStarted = Date.now();
  const bundles = new Map<string, CompsBundle>();
  await Promise.all(
    toCheck.map(async (item) => {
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
        ? "Couldn't read individual items. Move closer so titles or labels fill the frame."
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
