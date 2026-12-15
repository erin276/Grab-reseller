import { describe, expect, it } from "vitest";
import { parseEbaySoldHtml } from "./ebayHtml";

const html = `
<html><body><ul>
<li class="s-item"><a class="s-item__link" href="https://www.ebay.com/itm/999">x</a>
  <div class="s-item__title"><span>Shop on eBay</span></div>
  <span class="s-item__price">$1.00</span></li>
<li class="s-item s-item__pl-on-bottom">
  <a class="s-item__link" href="https://www.ebay.com/itm/123456789012?hash=itemabc&amp;_skw=blue">link</a>
  <img class="s-item__image-img" src="https://i.ebayimg.com/images/g/abc/s-l225.jpg" alt="" />
  <div class="s-item__title"><span role="heading">Kind of Blue Miles Davis CD</span></div>
  <span class="s-item__price">$12.50</span>
  <span class="s-item__shipping">+$3.25 shipping</span>
  <span class="POSITIVE">Sold  Dec 1, 2026</span>
</li>
<li class="s-card">
  <a class="s-card__link" href="https://www.ebay.com/itm/456789012345?hash=itemdef">x</a>
  <img class="s-card__image" src="https://i.ebayimg.com/images/g/def/s-l225.jpg" />
  <div class="s-card__title"><span>Another Copy</span></div>
  <span class="s-card__price">US $9.00</span>
  <span class="s-card__shipping">Free shipping</span>
  <span class="POSITIVE">Sold Nov 2, 2026</span>
</li>
</ul>${"<!--".padEnd(2800, " ")}--></body></html>`;

describe("parseEbaySoldHtml", () => {
  it("reads sold price, shipping, date, photo, and listing link", () => {
    const comps = parseEbaySoldHtml(html);
    expect(comps).toHaveLength(2);
    expect(comps[0]).toMatchObject({
      title: "Kind of Blue Miles Davis CD",
      price: 12.5,
      shipping: 3.25,
      soldAt: "2026-12-01",
      url: "https://www.ebay.com/itm/123456789012",
      image: "https://i.ebayimg.com/images/g/abc/s-l225.jpg",
    });
    expect(comps[1]).toMatchObject({
      title: "Another Copy",
      price: 9,
      shipping: 0,
      soldAt: "2026-11-02",
      url: "https://www.ebay.com/itm/456789012345",
    });
  });

  it("ignores a short block page", () => {
    expect(parseEbaySoldHtml("<html>Pardon Our Interruption</html>")).toEqual([]);
  });
});
