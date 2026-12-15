import type { Category } from "./categories";
import type { Settings } from "./defaults";

export type Box = { x: number; y: number; w: number; h: number };
export type Mode = "shelf" | "item";
export type Confidence = "high" | "medium" | "low";
export type PriceSource = "comps" | "estimate";
export type CompsProvider = "compsniper" | "soldcomps" | "ebay-page" | "none";
export type MatchQuality = "exact" | "similar" | null;
export type PriceBasis = "median" | "low";

export type SoldComp = {
  title: string;
  price: number;
  currency: string;
  shipping: number | null;
  soldAt: string | null;
  url: string;
  image: string | null;
};

export type ResultItem = {
  id: string;
  title: string;
  searchQuery: string;
  category: Category;
  brand: string;
  itemType: string;
  size: string;
  material: string;
  era: string;
  position: string;
  imageIndex: number;
  box: Box | null;
  why: string;
  matchTokens: string[];
  purchasePrice: number;
  guessSoldPrice: number | null;
  soldPrice: number | null;
  priceSource: PriceSource;
  compsProvider: CompsProvider;
  compsCount: number;
  comps: SoldComp[];
  soldLow: number | null;
  soldHigh: number | null;
  matchQuality: MatchQuality;
  /** Median is always soldPrice. "low" means the grab check uses soldLow. */
  priceBasis: PriceBasis;
  shippingCost: number;
  confidence: Confidence;
  confidenceNote: string;
  checked: boolean;
  couldClear: boolean;
  /** The shelf photo shows this piece, but the title or brand could not be read. */
  needsCloser?: boolean;
  ebaySoldUrl: string;
  ebayActiveUrl: string;
  poshmarkUrl: string;
  etsyUrl: string;
};

export type ScanResponse = {
  id: string;
  mode: Mode;
  createdAt: string;
  elapsedMs: number;
  visionMs: number;
  compsMs: number;
  settings: Settings;
  purchasePrice: number;
  items: ResultItem[];
  warning: string | null;
  soldProvider: CompsProvider | "mixed";
  /** Sold lookups this scan was allowed to start. Shelf scans use the shared cap. */
  compCap?: number;
};

export type MarketStatus = "ok" | "unavailable" | "unconfigured";

export type MarketSnapshot = {
  status: MarketStatus;
  count: number | null;
  countLabel: string;
  low: number | null;
  high: number | null;
  median: number | null;
  sampleSize: number;
  fuzzy: boolean;
  note: string;
  url: string;
};

export type MarketName = "ebay" | "poshmark" | "etsy";

export type MarketQuery = {
  query: string;
  brand: string;
  matchTokens: string[];
  size: string;
};

export type QuoteRequest = {
  item: Pick<
    ResultItem,
    | "id"
    | "title"
    | "searchQuery"
    | "category"
    | "brand"
    | "itemType"
    | "size"
    | "material"
    | "era"
    | "position"
    | "imageIndex"
    | "box"
    | "why"
    | "matchTokens"
    | "guessSoldPrice"
  >;
  purchasePrice: number;
  settings: Settings;
};
