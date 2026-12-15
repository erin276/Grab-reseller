import { cleanQuery } from "./money";

export function ebaySoldUrl(query: string): string {
  const q = encodeURIComponent(cleanQuery(query));
  return `https://www.ebay.com/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1&rt=nc&LH_PrefLoc=1`;
}

export function ebayActiveUrl(query: string): string {
  const q = encodeURIComponent(cleanQuery(query));
  return `https://www.ebay.com/sch/i.html?_nkw=${q}&rt=nc&LH_PrefLoc=1`;
}

export function poshmarkUrl(query: string): string {
  const q = encodeURIComponent(cleanQuery(query));
  return `https://poshmark.com/search?query=${q}&type=listings&availability=available`;
}

export function etsyUrl(query: string): string {
  const q = encodeURIComponent(cleanQuery(query));
  return `https://www.etsy.com/search?q=${q}`;
}
