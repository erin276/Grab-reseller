import { itemQuote } from "../../../shared/profit";
import { money } from "../../../shared/money";
import type { Settings } from "../../../shared/defaults";
import type { Mode } from "../../../shared/types";
import type { ScanRecord } from "../storage";

function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function blurb(record: ScanRecord): string {
  if (record.mode === "item") {
    const item = record.items[0];
    if (!item) return "No read";
    const quote = itemQuote(item, record.settings);
    return quote.grab && quote.net != null ? `Yes · ${money(quote.net)} net` : "No";
  }
  const count = record.items.filter((item) => itemQuote(item, record.settings).grab).length;
  return count === 1 ? "1 to grab" : `${count} to grab`;
}

export function Home({
  settings,
  history,
  soldReady,
  waking,
  offline,
  onRetry,
  onScan,
  onSettings,
  onOpen,
}: {
  settings: Settings;
  history: ScanRecord[];
  soldReady: boolean | null;
  waking: boolean;
  offline: string;
  onRetry: () => void;
  onScan: (mode: Mode) => void;
  onSettings: () => void;
  onOpen: (record: ScanRecord) => void;
}) {
  const bar = Number.isInteger(settings.threshold) ? `$${settings.threshold}` : money(settings.threshold);
  return (
    <div className="app">
      <header className="top">
        <h1 className="brand">Grab</h1>
        <button className="text-button" type="button" onClick={onSettings}>
          Settings
        </button>
      </header>
      <p className="tagline">Net {bar} or leave it.</p>
      {waking ? <p className="banner">Waking up server…</p> : null}
      {offline ? (
        <>
          <p className="banner bad">{offline}</p>
          <button className="button ghost" type="button" onClick={onRetry}>
            Try the server again
          </button>
        </>
      ) : null}
      {soldReady === false ? (
        <p className="warn">No sold-comps key yet. Prices that aren't from eBay sales will say estimate, no comps.</p>
      ) : null}
      <div className="stack">
        <button className="button choice" type="button" onClick={() => onScan("shelf")}>
          Scan a shelf
          <small>Books, CDs, clothes. Top 5 sold lookups.</small>
        </button>
        <button className="button secondary choice" type="button" onClick={() => onScan("item")}>
          Check one item
          <small>Add a close-up of the brand label</small>
        </button>
      </div>
      <h2 className="section-label">Recent</h2>
      {history.length === 0 ? <p className="help">Scans stay on this phone.</p> : null}
      <ul className="history">
        {history.map((record) => (
          <li key={record.id}>
            <button type="button" onClick={() => onOpen(record)}>
              <span>
                <strong>{record.mode === "shelf" ? "Shelf" : record.items[0]?.title || "One item"}</strong>
                <span className="when">{when(record.createdAt)}</span>
              </span>
              <strong>{blurb(record)}</strong>
            </button>
          </li>
        ))}
      </ul>
      <p className="help">On iPhone, share this page and tap Add to Home Screen. The camera works once the site is on HTTPS.</p>
    </div>
  );
}
