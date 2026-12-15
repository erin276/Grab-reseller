import { useEffect, useMemo, useRef, useState } from "react";
import { SHELF_COMP_CAP } from "../../../shared/limits";
import { knownText, money } from "../../../shared/money";
import { itemQuote } from "../../../shared/profit";
import type { MarketName, MarketSnapshot, ResultItem } from "../../../shared/types";
import { postCompetition, postQuote } from "../api";
import type { ScanRecord } from "../storage";

const SOURCES: MarketName[] = ["ebay", "poshmark", "etsy"];
const NAMES: Record<MarketName, string> = { ebay: "eBay", poshmark: "Poshmark", etsy: "Etsy" };

function soldDate(iso: string | null): string {
  if (!iso) return "Date n/a";
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function shipBit(shipping: number | null): string {
  if (shipping == null) return "ship n/a";
  if (shipping === 0) return "free ship";
  return `+ ${money(shipping)} ship`;
}

function grabsOf(record: ScanRecord): ResultItem[] {
  const grabs = record.items.filter((item) => itemQuote(item, record.settings).grab);
  const byNet = (a: ResultItem, b: ResultItem) => (itemQuote(b, record.settings).net ?? 0) - (itemQuote(a, record.settings).net ?? 0);
  return [...grabs.filter((item) => item.priceSource === "comps").sort(byNet), ...grabs.filter((item) => item.priceSource !== "comps").sort(byNet)];
}

function unavailable(item: ResultItem, source: MarketName): MarketSnapshot {
  return {
    status: "unavailable",
    count: null,
    countLabel: "—",
    low: null,
    high: null,
    median: null,
    sampleSize: 0,
    fuzzy: false,
    note: "Unavailable",
    url: source === "ebay" ? item.ebayActiveUrl : source === "poshmark" ? item.poshmarkUrl : item.etsyUrl,
  };
}

export function Results({ record, onBack, onChange }: { record: ScanRecord; onBack: () => void; onChange: (record: ScanRecord) => void }) {
  const grabs = useMemo(() => grabsOf(record), [record]);
  const grabIds = new Set(grabs.map((item) => item.id));
  const compCap = record.compCap ?? SHELF_COMP_CAP;
  const shelf = record.mode === "shelf";
  const closer = shelf ? record.items.filter((item) => item.needsCloser && !grabIds.has(item.id)) : [];
  const maybe = shelf ? record.items.filter((item) => !grabIds.has(item.id) && !item.checked && !item.needsCloser) : [];
  const skipped = shelf ? record.items.filter((item) => !grabIds.has(item.id) && item.checked && !item.needsCloser) : [];
  const checkedAny = record.items.some((item) => item.checked);
  const ranks = new Map(grabs.map((item, index) => [item.id, index + 1]));
  const [activeId, setActiveId] = useState(grabs[0]?.id || record.items[0]?.id || "");
  const [imageIndex, setImageIndex] = useState(record.items.find((item) => item.id === activeId)?.imageIndex || 0);
  const [showPhoto, setShowPhoto] = useState(record.images.length > 0);
  const [checking, setChecking] = useState<string | null>(null);
  const [checkError, setCheckError] = useState("");
  const [markets, setMarkets] = useState<Record<string, Partial<Record<MarketName, MarketSnapshot>>>>({});
  const done = useRef(new Set<string>());
  const generation = useRef(0);
  const seenScan = useRef(record.id);
  const cardRefs = useRef(new Map<string, HTMLElement>());

  const watchIds =
    record.mode === "item" ? record.items.map((item) => item.id).join(",") : grabs.map((item) => item.id).join(",");

  useEffect(() => {
    if (seenScan.current !== record.id) {
      seenScan.current = record.id;
      generation.current += 1;
      done.current = new Set();
      setMarkets({});
    }
    const gen = generation.current;
    const targets = record.mode === "item" ? record.items : grabs;
    const jobs = targets.flatMap((item) => SOURCES.map((source) => ({ item, source })));
    let cursor = 0;
    const workers = Array.from({ length: 4 }, async () => {
      while (cursor < jobs.length) {
        if (generation.current !== gen) return;
        const job = jobs[cursor++];
        if (!job) return;
        const key = `${record.id}:${job.item.id}:${job.source}`;
        if (done.current.has(key)) continue;
        done.current.add(key);
        try {
          const snapshot = await postCompetition(job.source, {
            query: job.item.searchQuery,
            brand: job.item.brand,
            size: job.item.size,
            matchTokens: job.item.matchTokens,
          });
          if (generation.current !== gen) return;
          setMarkets((current) => ({ ...current, [job.item.id]: { ...current[job.item.id], [job.source]: snapshot } }));
        } catch {
          if (generation.current !== gen) return;
          setMarkets((current) => ({
            ...current,
            [job.item.id]: { ...current[job.item.id], [job.source]: unavailable(job.item, job.source) },
          }));
        }
      }
    });
    void Promise.all(workers);
  }, [record.id, record.mode, watchIds, grabs, record.items]);

  function focusItem(id: string) {
    setActiveId(id);
    const item = record.items.find((candidate) => candidate.id === id);
    if (item) setImageIndex(item.imageIndex);
    cardRefs.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function setPrice(id: string, purchasePrice: number) {
    onChange({
      ...record,
      items: record.items.map((item) => (item.id === id ? { ...item, purchasePrice } : item)),
    });
  }

  async function check(item: ResultItem) {
    setChecking(item.id);
    setCheckError("");
    try {
      const { item: priced } = await postQuote({ item, purchasePrice: item.purchasePrice, settings: record.settings });
      onChange({
        ...record,
        items: record.items.map((current) =>
          current.id === item.id ? { ...priced, id: item.id, box: item.box, position: item.position, imageIndex: item.imageIndex } : current,
        ),
      });
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : "Couldn't check that one.");
    } finally {
      setChecking(null);
    }
  }

  const subject = record.mode === "item" ? record.items[0] : null;
  const subjectQuote = subject ? itemQuote(subject, record.settings) : null;
  const photo = record.images[imageIndex];
  const marked = grabs.filter((item) => item.imageIndex === imageIndex && item.box);

  return (
    <div className="app">
      <header className="top">
        <button className="text-button" type="button" onClick={onBack}>
          Back
        </button>
        <p className="eyebrow">{(record.elapsedMs / 1000).toFixed(0)}s</p>
      </header>
      {record.warning ? <p className="warn">{record.warning}</p> : null}
      {subject && subjectQuote ? (
        <section className={subjectQuote.grab ? "verdict yes" : "verdict no"}>
          <strong>{subjectQuote.grab ? "YES" : "NO"}</strong>
          <p>
            {subjectQuote.grab
              ? `You can net ${money(subjectQuote.net ?? 0)}.`
              : `Skip — under ${money(record.settings.threshold)} net.`}
          </p>
          <dl className="identity">
            <div>
              <dt>Brand</dt>
              <dd>{subject.brand || "not visible"}</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{subject.itemType || "not visible"}</dd>
            </div>
            <div>
              <dt>Size</dt>
              <dd>{subject.size || "not visible"}</dd>
            </div>
            <div>
              <dt>Material</dt>
              <dd>{subject.material || "not visible"}</dd>
            </div>
            <div>
              <dt>Era</dt>
              <dd>{subject.era || "not visible"}</dd>
            </div>
          </dl>
        </section>
      ) : (
        <h1>
          {grabs.length
            ? "Grab these"
            : checkedAny
              ? `Nothing clears ${money(record.settings.threshold)} net`
              : "Here's what was on the shelf"}
        </h1>
      )}
      {photo && showPhoto ? (
        <div className="stage">
          <div className="frame">
            <img className="shot" src={photo} alt="The photo you scanned" />
            <svg className="overlay" viewBox="0 0 100 100" preserveAspectRatio="none">
              {marked.map((item) => (
                <rect
                  key={item.id}
                  className={item.id === activeId ? "box on" : "box"}
                  x={(item.box?.x || 0) * 100}
                  y={(item.box?.y || 0) * 100}
                  width={(item.box?.w || 0) * 100}
                  height={(item.box?.h || 0) * 100}
                />
              ))}
            </svg>
            {marked.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.id === activeId ? "pin on" : "pin"}
                style={{ left: `${((item.box?.x || 0) + (item.box?.w || 0) / 2) * 100}%`, top: `${(item.box?.y || 0) * 100}%` }}
                onClick={() => focusItem(item.id)}
              >
                {ranks.get(item.id)}
              </button>
            ))}
          </div>
          {record.images.length > 1 ? (
            <div className="film">
              {record.images.map((src, index) => (
                <button key={src.slice(0, 32) + index} type="button" className={index === imageIndex ? "on" : ""} onClick={() => setImageIndex(index)}>
                  <img src={src} alt={`Photo ${index + 1}`} />
                </button>
              ))}
            </div>
          ) : null}
          <button className="text-button plain" type="button" onClick={() => setShowPhoto(false)}>
            Hide photo
          </button>
        </div>
      ) : record.images.length ? (
        <button className="button ghost" type="button" onClick={() => setShowPhoto(true)}>
          Show photo
        </button>
      ) : (
        <p className="help">This saved scan doesn't have its photo anymore. Positions are still written on each item.</p>
      )}
      {record.mode === "shelf" ? (
        <p className="help">Sold lookups are capped at {compCap} per scan. A repeat uses a saved price.</p>
      ) : null}
      {checkError ? <p className="banner bad">{checkError}</p> : null}
      <div className="stack">
        {grabs.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            rank={ranks.get(item.id) || 0}
            settings={record.settings}
            active={item.id === activeId}
            markets={markets[item.id]}
            showMarkets={record.mode === "item" || true}
            onFocus={() => focusItem(item.id)}
            onPrice={(price) => setPrice(item.id, price)}
            setRef={(node) => {
              if (node) cardRefs.current.set(item.id, node);
            }}
          />
        ))}
      </div>
      {record.mode === "item" && subject && !subjectQuote?.grab ? (
        <ItemCard
          item={subject}
          rank={0}
          settings={record.settings}
          active
          markets={markets[subject.id]}
          showMarkets
          onFocus={() => focusItem(subject.id)}
          onPrice={(price) => setPrice(subject.id, price)}
          setRef={() => undefined}
        />
      ) : null}
      {closer.length ? (
        <details className="skipped" open={grabs.length === 0}>
          <summary>Get closer ({closer.length})</summary>
          <p className="help">These are on the shelf, but the title or brand isn't readable. The rest of the scan still stands.</p>
          {closer.map((item) => (
            <div className="skip-row" key={item.id}>
              <strong>{item.title}</strong>
              <p>{item.position}</p>
              <p>Get closer to read the title or brand.</p>
            </div>
          ))}
        </details>
      ) : null}
      {maybe.length ? (
        <details className="skipped" open>
          <summary>Not checked ({maybe.length})</summary>
          <p className="help">Automatic sold lookups stop at {compCap}. Tap one to check it.</p>
          {maybe.map((item) => (
            <div className="skip-row" key={item.id}>
              <div className="row-actions">
                <strong>{item.title}</strong>
                <button className="text-button" type="button" disabled={checking === item.id} onClick={() => void check(item)}>
                  {checking === item.id ? "Checking…" : "Check sold price"}
                </button>
              </div>
              <p>
                {item.position}
                {item.guessSoldPrice != null ? ` · model guess ${money(item.guessSoldPrice)}` : ""}
              </p>
            </div>
          ))}
        </details>
      ) : null}
      {skipped.length ? (
        <details className="skipped" open={grabs.length === 0}>
          <summary>
            Skipped ({skipped.length})
          </summary>
          {skipped.map((item) => {
            const quote = itemQuote(item, record.settings);
            return (
              <div className="skip-row" key={item.id}>
                <strong>{item.title}</strong>
                <p>{item.position}</p>
                <p>
                  {quote.net != null
                    ? `Net ${money(quote.net)} · ${item.priceSource === "estimate" ? "estimate, no comps" : `${item.compsCount} comps`}`
                    : "Checked, no price"}
                </p>
              </div>
            );
          })}
        </details>
      ) : null}
    </div>
  );
}

function ItemCard({
  item,
  rank,
  settings,
  active,
  markets,
  showMarkets,
  onFocus,
  onPrice,
  setRef,
}: {
  item: ResultItem;
  rank: number;
  settings: ScanRecord["settings"];
  active: boolean;
  markets: Partial<Record<MarketName, MarketSnapshot>> | undefined;
  showMarkets: boolean;
  onFocus: () => void;
  onPrice: (price: number) => void;
  setRef: (node: HTMLElement | null) => void;
}) {
  const quote = itemQuote(item, settings);
  const [draft, setDraft] = useState(item.purchasePrice.toFixed(2));
  const bits = [item.brand, item.itemType, item.size, item.material].filter(knownText);
  return (
    <article className={item.priceSource === "estimate" ? "card grab-card estimate" : "card grab-card"} ref={setRef} style={active ? { outline: "3px solid #f5c518" } : undefined}>
      <button className="card-hit" type="button" onClick={onFocus}>
        {rank > 0 ? <span className="rank">{rank}</span> : <span />}
        <span>
          <h2>{item.title}</h2>
          <p className="pos">{item.position}</p>
          {bits.length ? <p className="why">{bits.join(" · ")}</p> : null}
          {item.why ? <p className="why">{item.why}</p> : null}
          <p className="net">{quote.net != null ? `Net ${money(quote.net)}` : "No price"}</p>
          {item.soldPrice != null ? (
            <p className="math">
              {item.priceBasis === "low" && item.soldLow != null
                ? `Median ${money(item.soldPrice)} · low end ${money(item.soldLow)} − fees ${money(quote.fees)} − ship ${money(item.shippingCost)} − cost ${money(item.purchasePrice)}`
                : `${item.priceSource === "estimate" ? "Est. " : ""}${money(item.soldPrice)} sold − fees ${money(quote.fees)} − ship ${money(item.shippingCost)} − cost ${money(item.purchasePrice)}`}
            </p>
          ) : null}
          <span className="pills">
            <span className={`pill ${item.confidence}`}>{item.confidence} · {item.confidenceNote}</span>
            {item.priceSource === "estimate" ? <span className="pill estimate">Estimate, no comps</span> : null}
            {item.matchQuality === "similar" ? <span className="pill medium">Close matches</span> : null}
          </span>
        </span>
      </button>
      <label className="cost">
        Thrift price
        <input
          inputMode="decimal"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            const next = Number(draft);
            if (!Number.isFinite(next) || next < 0) {
              setDraft(item.purchasePrice.toFixed(2));
              return;
            }
            onPrice(next);
          }}
        />
      </label>
      {item.comps.length ? (
        <div className="comps">
          <div className="comps-row">
            {item.comps.map((comp) => (
              <a className="comp" key={comp.url} href={comp.url} target="_blank" rel="noreferrer">
                {comp.image ? <img src={comp.image} alt="" referrerPolicy="no-referrer" /> : <span className="ph" />}
                <span className="t">{comp.title}</span>
                <strong>
                  {money(comp.price)} {shipBit(comp.shipping)}
                </strong>
                <em>{soldDate(comp.soldAt)}</em>
              </a>
            ))}
          </div>
          {item.matchQuality === "similar" ? <p className="only">Close matches — same kind of item, not the exact one.</p> : null}
          {item.compsCount < 4 ? <p className="only">Only {item.compsCount} sold comp{item.compsCount === 1 ? "" : "s"} found.</p> : null}
          {item.compsProvider === "compsniper" ? (
            <a className="source" href="https://compsniper.com" target="_blank" rel="noreferrer">
              Sold data by CompSniper
            </a>
          ) : null}
          {item.compsProvider === "soldcomps" ? (
            <a className="source" href="https://www.soldcomps.io" target="_blank" rel="noreferrer">
              Sold data by SoldComps.io
            </a>
          ) : null}
        </div>
      ) : (
        <p className="only">Estimate, no comps.</p>
      )}
      <a className="verify" href={item.ebaySoldUrl} target="_blank" rel="noreferrer">
        Verify on eBay sold listings
      </a>
      {showMarkets ? (
        <div className="markets">
          {SOURCES.map((source) => (
            <MarketLine key={source} name={NAMES[source]} data={markets?.[source]} fallback={unavailable(item, source).url} />
          ))}
        </div>
      ) : null}
    </article>
  );
}

function MarketLine({ name, data, fallback }: { name: string; data: MarketSnapshot | undefined; fallback: string }) {
  if (!data) {
    return (
      <a className="market" href={fallback} target="_blank" rel="noreferrer">
        <span className="market-name">{name}</span>
        <span className="bar" />
      </a>
    );
  }
  const range = data.low != null && data.high != null ? `${money(data.low)}–${money(data.high)}` : "";
  const mid = data.median != null ? `med ${money(data.median)}` : "";
  const detail =
    data.status === "ok" ? [data.countLabel, range, mid].filter(Boolean).join(" · ") : data.note || "Unavailable";
  return (
    <a className="market" href={data.url || fallback} target="_blank" rel="noreferrer">
      <span className="market-name">{name}</span>
      <span className="market-detail">{detail}</span>
      {data.status === "ok" && data.note ? <span className="market-note">{data.note}</span> : null}
    </a>
  );
}
