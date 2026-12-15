import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../shared/defaults";
import { itemQuote } from "../shared/profit";

vi.mock("./vision", async () => {
  const actual = await vi.importActual<typeof import("./vision")>("./vision");
  return { ...actual, identifyItems: vi.fn() };
});

vi.mock("./comps", () => ({
  getSoldComps: vi.fn(),
}));

import { getSoldComps, type CompsBundle } from "./comps";
import { runScan, selectForComps } from "./scan";
import { identifyItems, type DraftItem } from "./vision";

const identify = vi.mocked(identifyItems);
const comps = vi.mocked(getSoldComps);

function draft(partial: Partial<DraftItem> & Pick<DraftItem, "title" | "searchQuery">): DraftItem {
  return {
    category: "book",
    brand: "",
    itemType: "paperback",
    size: "",
    material: "",
    era: "",
    position: partial.position || "top shelf",
    imageIndex: 0,
    box: { x: 0.1, y: 0.2, w: 0.08, h: 0.3 },
    couldClear: false,
    needsCloser: false,
    guessSoldPrice: null,
    why: "Readable on the spine",
    matchTokens: [],
    ...partial,
  };
}

function priced(query: string): CompsBundle {
  return {
    provider: "compsniper",
    comps: [0, 1, 2, 3].map((index) => ({
      title: `${query} ${index + 1}`,
      price: 30,
      currency: "USD",
      shipping: 0,
      soldAt: "2026-11-01",
      url: `https://www.ebay.com/itm/${index + 1}`,
      image: null,
    })),
    count: 12,
    median: 30,
    p25: 24,
    p75: 36,
    matchQuality: "exact",
    warning: null,
  };
}

describe("shelf comp selection", () => {
  it("ranks by likely sold price and ignores couldClear", () => {
    const items = [
      draft({ title: "Twilight", searchQuery: "Twilight Stephenie Meyer", guessSoldPrice: 6, couldClear: false }),
      draft({ title: "Dune", searchQuery: "Dune Frank Herbert", guessSoldPrice: 22, couldClear: false }),
      draft({ title: "Blur", searchQuery: "unreadable", guessSoldPrice: 80, needsCloser: true, position: "bottom shelf" }),
      draft({ title: "The Office", searchQuery: "The Office DVD", guessSoldPrice: 18, couldClear: true, category: "dvd" }),
    ];
    const chosen = selectForComps("shelf", items, 2);
    expect(chosen.map((item) => item.title)).toEqual(["Dune", "The Office"]);
  });
});

describe("shelf scan with mocked vision", () => {
  beforeEach(() => {
    identify.mockReset();
    comps.mockReset();
    comps.mockImplementation(async (query: string) => priced(query));
  });

  it("checks the top 5 named items even when the model marked every couldClear false", async () => {
    const named = [
      draft({ title: "Dune", searchQuery: "Dune Frank Herbert", guessSoldPrice: 40, position: "top shelf, 1st from left" }),
      draft({ title: "The Office", searchQuery: "The Office DVD", guessSoldPrice: 28, position: "top shelf, 2nd from left", category: "dvd" }),
      draft({ title: "Mario Kart", searchQuery: "Mario Kart GameCube", guessSoldPrice: 24, position: "middle shelf, 1st from left", category: "electronics" }),
      draft({ title: "Levis 501", searchQuery: "Levis 501 jeans", guessSoldPrice: 20, position: "rack, left side", category: "clothing", brand: "Levis" }),
      draft({ title: "Carhartt jacket", searchQuery: "Carhartt jacket", guessSoldPrice: 16, position: "rack, right side", category: "clothing", brand: "Carhartt" }),
      draft({ title: "Twilight", searchQuery: "Twilight Stephenie Meyer", guessSoldPrice: 8, position: "bottom shelf, 1st from left" }),
      draft({ title: "Plain tee", searchQuery: "plain tee", guessSoldPrice: 4, position: "bottom shelf, 2nd from left", category: "clothing" }),
      draft({
        title: "Unreadable book spine",
        searchQuery: "unreadable",
        guessSoldPrice: 90,
        needsCloser: true,
        position: "bottom shelf, far right",
      }),
    ];
    identify.mockResolvedValue(named);
    const phases: string[] = [];
    const result = await runScan({
      mode: "shelf",
      images: [{ mime: "image/jpeg", base64: "abc" }],
      purchasePrice: 2,
      settings: defaultSettings(),
      onProgress: (phase) => {
        phases.push(phase);
      },
    });

    expect(phases).toEqual(["reading", "comps"]);
    expect(comps).toHaveBeenCalledTimes(5);
    expect(comps.mock.calls.map((call) => call[0]).sort()).toEqual(
      ["Carhartt jacket", "Dune Frank Herbert", "Levis 501 jeans", "Mario Kart GameCube", "The Office DVD"].sort(),
    );
    const checked = result.items.filter((item) => item.checked);
    expect(checked).toHaveLength(5);
    expect(checked.every((item) => item.priceSource === "comps" && item.comps.length === 4)).toBe(true);
    expect(checked.every((item) => itemQuote(item, result.settings).grab)).toBe(true);
    expect(result.items.find((item) => item.title === "Twilight")?.checked).toBe(false);
    expect(result.items.find((item) => item.title === "Plain tee")?.checked).toBe(false);
    const closer = result.items.find((item) => item.needsCloser);
    expect(closer?.checked).toBe(false);
    expect(closer?.confidenceNote).toMatch(/Get closer/);
    expect(closer?.position).toBe("bottom shelf, far right");
    expect(result.warning).toBeNull();
    expect(result.compCap).toBe(5);
    expect(result.items).toHaveLength(8);
  });
});
