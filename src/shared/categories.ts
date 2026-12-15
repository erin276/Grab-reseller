export const CATEGORY_IDS = [
  "book",
  "cd",
  "dvd",
  "vhs",
  "vinyl",
  "clothing",
  "shoes",
  "decor",
  "toy",
  "electronics",
  "other",
] as const;

export type Category = (typeof CATEGORY_IDS)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  book: "Books",
  cd: "CDs",
  dvd: "DVDs",
  vhs: "VHS",
  vinyl: "Vinyl",
  clothing: "Clothes",
  shoes: "Shoes",
  decor: "Decor",
  toy: "Toys",
  electronics: "Electronics",
  other: "Other",
};

const ALIASES: Record<string, Category> = {
  books: "book",
  paperback: "book",
  hardcover: "book",
  magazine: "book",
  cds: "cd",
  dvds: "dvd",
  bluray: "dvd",
  "blu-ray": "dvd",
  tape: "vhs",
  tapes: "vhs",
  cassette: "cd",
  record: "vinyl",
  lp: "vinyl",
  clothes: "clothing",
  apparel: "clothing",
  shirt: "clothing",
  dress: "clothing",
  jacket: "clothing",
  sweater: "clothing",
  jeans: "clothing",
  coat: "clothing",
  shoe: "shoes",
  sneakers: "shoes",
  boots: "shoes",
  decoration: "decor",
  knickknack: "decor",
  "knick-knack": "decor",
  toys: "toy",
  game: "toy",
  games: "toy",
  electronic: "electronics",
};

export function isCategory(value: string): value is Category {
  return (CATEGORY_IDS as readonly string[]).includes(value);
}

export function normalizeCategory(raw: unknown): Category {
  const text = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (isCategory(text)) return text;
  if (ALIASES[text]) return ALIASES[text];
  if (text.includes("book")) return "book";
  if (text.includes("cloth") || text.includes("apparel") || text.includes("shirt")) return "clothing";
  if (text.includes("shoe") || text.includes("sneaker") || text.includes("boot")) return "shoes";
  if (text.includes("vhs") || text.includes("video tape")) return "vhs";
  if (text.includes("dvd") || text.includes("blu-ray") || text.includes("bluray")) return "dvd";
  if (text.includes("vinyl") || text.includes("record")) return "vinyl";
  if (text.includes("cd")) return "cd";
  if (text.includes("toy") || text.includes("game")) return "toy";
  if (text.includes("decor") || text.includes("vase") || text.includes("ceramic")) return "decor";
  if (text.includes("electronic") || text.includes("camera")) return "electronics";
  return "other";
}

/** Books, CDs, DVDs, VHS, and records qualify for USPS Media Mail. Everything else is Ground Advantage. */
export function shipMethod(category: Category): "Media Mail" | "Ground Advantage" {
  if (category === "book" || category === "cd" || category === "dvd" || category === "vhs" || category === "vinyl") {
    return "Media Mail";
  }
  return "Ground Advantage";
}
