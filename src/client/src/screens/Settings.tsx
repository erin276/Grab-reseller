import { useState } from "react";
import { CATEGORY_IDS, CATEGORY_LABELS, shipMethod } from "../../../shared/categories";
import { defaultSettings, sanitizeSettings, type Settings } from "../../../shared/defaults";
import type { Health } from "../../../shared/health";

function num(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function SettingsScreen({
  settings,
  health,
  onBack,
  onSave,
  onClearHistory,
}: {
  settings: Settings;
  health: Health | null;
  onBack: () => void;
  onSave: (settings: Settings) => void;
  onClearHistory: () => void;
}) {
  const [draft, setDraft] = useState(settings);
  function patch(partial: Partial<Settings>) {
    const next = sanitizeSettings({ ...draft, ...partial });
    setDraft(next);
    onSave(next);
  }
  return (
    <div className="app">
      <header className="top">
        <button className="text-button" type="button" onClick={onBack}>
          Back
        </button>
        <p className="eyebrow">Settings</p>
      </header>
      <h1>The math</h1>
      <p className="help">Net = sold price − fees − shipping − thrift price. Fees are the sold price times the rate, plus the per-order fee.</p>
      <label className="field">
        Grab if net is at least
        <input
          inputMode="decimal"
          value={draft.threshold}
          onChange={(event) => patch({ threshold: num(event.target.value, draft.threshold) })}
        />
      </label>
      <label className="field">
        eBay final value fee (%)
        <input
          inputMode="decimal"
          value={Math.round(draft.feeRate * 10000) / 100}
          onChange={(event) => patch({ feeRate: num(event.target.value, draft.feeRate * 100) / 100 })}
        />
      </label>
      <label className="field">
        Per-order fee ($)
        <input
          inputMode="decimal"
          value={draft.perOrderFee}
          onChange={(event) => patch({ perOrderFee: num(event.target.value, draft.perOrderFee) })}
        />
      </label>
      <label className="field">
        Default thrift price ($)
        <input
          inputMode="decimal"
          value={draft.defaultPurchasePrice}
          onChange={(event) => patch({ defaultPurchasePrice: num(event.target.value, draft.defaultPurchasePrice) })}
        />
      </label>
      <div className="group">
        <h2>Shipping she pays</h2>
        <p className="help">Media Mail for books, CDs, DVDs, VHS, and vinyl. Ground Advantage for everything else. Defaults follow USPS prices from October 4, 2026.</p>
        {CATEGORY_IDS.map((category) => (
          <label className="field" key={category}>
            {CATEGORY_LABELS[category]} · {shipMethod(category)}
            <input
              inputMode="decimal"
              value={draft.shipping[category]}
              onChange={(event) =>
                patch({ shipping: { ...draft.shipping, [category]: num(event.target.value, draft.shipping[category]) } })
              }
            />
          </label>
        ))}
      </div>
      <button
        className="button ghost"
        type="button"
        onClick={() => {
          const fresh = defaultSettings();
          setDraft(fresh);
          onSave(fresh);
        }}
      >
        Restore defaults
      </button>
      <div className="group">
        <h2>Connections</h2>
        <p>Vision: {health?.vision.configured ? `${health.vision.provider} · ${health.vision.model}` : "missing"}</p>
        <p>
          Sold comps:{" "}
          {health?.sold.provider === "compsniper"
            ? "CompSniper key set"
            : health?.sold.provider === "soldcomps"
              ? "SoldComps key set"
              : "page fallback, often blocked on cloud hosts"}
        </p>
        <p>
          eBay active listings:{" "}
          {health?.sold.provider === "compsniper" ? "CompSniper" : health?.ebay.configured ? "Browse API" : "key missing"}
        </p>
        <p>Etsy active listings: {health?.etsy.configured ? "key set" : "key missing"}</p>
        <p>Poshmark: {health?.sold.provider === "compsniper" ? "CompSniper, then public search" : "public search"}</p>
      </div>
      <button className="button secondary" type="button" onClick={onClearHistory}>
        Clear scan history
      </button>
    </div>
  );
}
