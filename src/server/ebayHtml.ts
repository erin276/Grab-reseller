import type { SoldComp } from "../shared/types";

const MONTHS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

export function decodeHtml(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

function parseMoney(value: string): number | null {
  const match = value.replace(/,/g, "").match(/(\d+(?:\.\d{1,2})?)/);
  if (!match) return null;
  const price = Number(match[1]);
  return Number.isFinite(price) ? price : null;
}

export function parseSoldDate(value: string): string | null {
  const match = value.match(/([A-Za-z]{3,9})\s+(\d{1,2}),\s*(\d{4})/);
  if (!match) return null;
  const month = MONTHS[match[1].slice(0, 3).toLowerCase()];
  if (!month) return null;
  return `${match[3]}-${month}-${match[2].padStart(2, "0")}`;
}

function cleanEbayItemUrl(href: string): string {
  const decoded = href.replace(/&amp;/g, "&");
  const id = decoded.match(/\/itm\/(?:[^/?#]+\/)?(\d{9,})/);
  if (id) return `https://www.ebay.com/itm/${id[1]}`;
  return decoded.split("?")[0];
}

/** Pull sold rows out of an eBay sold-search HTML page. Returns [] when the page is a block or a challenge. */
export function parseEbaySoldHtml(html: string): SoldComp[] {
  if (!html || html.length < 3000) return [];
  if (/pardon our interruption|please verify yourself/i.test(html) && !/s-(?:item|card)__price/i.test(html)) {
    return [];
  }
  const comps: SoldComp[] = [];
  for (const part of html.split(/<li\b/i).slice(1)) {
    const chunk = part.slice(0, 12000);
    if (!/s-(?:item|card)__/.test(chunk)) continue;
    const href = chunk.match(/href="(https:\/\/www\.ebay\.com\/itm\/[^"]+)"/i)?.[1];
    if (!href) continue;
    const titleRaw =
      chunk.match(/s-(?:item|card)__title[\s\S]{0,400}?<span[^>]*>([\s\S]*?)<\/span>/i)?.[1] ||
      chunk.match(/\balt="([^"]+)"/i)?.[1] ||
      "";
    const title = decodeHtml(titleRaw);
    if (title.length < 2 || /shop on ebay/i.test(title)) continue;
    const price = parseMoney(decodeHtml(chunk.match(/s-(?:item|card)__price[^>]*>([\s\S]*?)<\//i)?.[1] || ""));
    if (price == null || price <= 0 || price > 20000) continue;
    const shipText = decodeHtml(chunk.match(/s-(?:item|card)__shipping[^>]*>([\s\S]*?)<\//i)?.[1] || "");
    let shipping: number | null = null;
    if (/free/i.test(shipText)) shipping = 0;
    else if (shipText) shipping = parseMoney(shipText);
    const positive = chunk.match(/POSITIVE[^>]*>([\s\S]*?)<\//i)?.[1];
    const imageRaw = chunk.match(/https:\/\/i\.ebayimg\.com\/[^"'\s]+/i)?.[0];
    comps.push({
      title: title.slice(0, 180),
      price,
      currency: "USD",
      shipping,
      soldAt: positive ? parseSoldDate(decodeHtml(positive)) : null,
      url: cleanEbayItemUrl(href),
      image: imageRaw ? imageRaw.replace(/&amp;/g, "&") : null,
    });
    if (comps.length >= 12) break;
  }
  return comps;
}
