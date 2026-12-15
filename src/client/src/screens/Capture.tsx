import { useRef, useState } from "react";
import { money } from "../../../shared/money";
import type { Mode } from "../../../shared/types";
import { compressImage, MAX_PHOTO_EDGE } from "../images";

export type Photo = { id: string; dataUrl: string };

const CHIPS = [1, 2, 3, 4, 5];

export function Capture({
  mode,
  photos,
  price,
  error,
  busy,
  threshold,
  onBack,
  onPhotos,
  onPrice,
  onSubmit,
}: {
  mode: Mode;
  photos: Photo[];
  price: number;
  error: string;
  busy: boolean;
  threshold: number;
  onBack: () => void;
  onPhotos: (photos: Photo[]) => void;
  onPrice: (price: number) => void;
  onSubmit: () => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [custom, setCustom] = useState(!CHIPS.includes(price));
  const [adding, setAdding] = useState(false);
  const [localError, setLocalError] = useState("");
  const bar = Number.isInteger(threshold) ? `$${threshold}` : money(threshold);

  async function add(list: FileList | null) {
    if (!list?.length) return;
    setLocalError("");
    setAdding(true);
    const room = 4 - photos.length;
    const files = [...list].slice(0, room);
    const next = [...photos];
    for (const file of files) {
      try {
        const dataUrl = await compressImage(file, MAX_PHOTO_EDGE);
        next.push({ id: crypto.randomUUID(), dataUrl });
      } catch (caught) {
        setLocalError(caught instanceof Error ? caught.message : "That photo didn't load.");
      }
    }
    onPhotos(next.slice(0, 4));
    setAdding(false);
  }

  return (
    <div className="app">
      <header className="top">
        <button className="text-button" type="button" onClick={onBack}>
          Back
        </button>
        <p className="eyebrow">{mode === "shelf" ? "Shelf" : "One item"}</p>
      </header>
      <h1>{mode === "shelf" ? "What's on the shelf?" : "One item"}</h1>
      <p className="help">
        {mode === "shelf"
          ? "One wide photo is enough. Add another if the rack is long. Up to 4."
          : "Photograph the whole item, then the brand, size, and material label."}
      </p>
      {error || localError ? <p className="banner bad">{error || localError}</p> : null}
      <div className="stack">
        <button className="button" type="button" onClick={() => camera.current?.click()} disabled={photos.length >= 4 || adding}>
          {photos.length ? "Take another photo" : "Take photo"}
        </button>
        <button className="button ghost" type="button" onClick={() => library.current?.click()} disabled={photos.length >= 4 || adding}>
          Add from photos
        </button>
      </div>
      <input
        ref={camera}
        hidden
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(event) => {
          void add(event.target.files);
          event.target.value = "";
        }}
      />
      <input
        ref={library}
        hidden
        type="file"
        accept="image/*"
        multiple
        onChange={(event) => {
          void add(event.target.files);
          event.target.value = "";
        }}
      />
      {photos.length ? (
        <div className="thumbs" style={{ marginTop: 12 }}>
          {photos.map((photo) => (
            <div className="thumb" key={photo.id}>
              <img src={photo.dataUrl} alt="" />
              <button type="button" aria-label="Remove photo" onClick={() => onPhotos(photos.filter((item) => item.id !== photo.id))}>
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <h2 className="section-label">{mode === "shelf" ? "Thrift price for each item" : "What will you pay?"}</h2>
      <div className="chips">
        {CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            className={chip === price && !custom ? "chip on" : "chip"}
            onClick={() => {
              setCustom(false);
              onPrice(chip);
            }}
          >
            ${chip}
          </button>
        ))}
        <button type="button" className={custom ? "chip on" : "chip"} onClick={() => setCustom(true)}>
          Other
        </button>
      </div>
      {custom ? (
        <label className="field">
          Price
          <input
            inputMode="decimal"
            defaultValue={price.toFixed(2)}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next) && next >= 0) onPrice(next);
            }}
          />
        </label>
      ) : null}
      <p className="help">You can change one item's price after the results come back.</p>
      <button className="button" type="button" disabled={!photos.length || busy || adding} onClick={onSubmit} style={{ marginTop: 8 }}>
        {busy || adding ? "Working…" : mode === "shelf" ? "See what to grab" : `Can I net ${bar}+?`}
      </button>
    </div>
  );
}

export function Scanning({
  mode,
  seconds,
  onCancel,
}: {
  mode: Mode;
  seconds: number;
  onCancel: () => void;
}) {
  return (
    <div className="app center-copy">
      <p className="eyebrow">{mode === "shelf" ? "Shelf scan" : "One item"}</p>
      <h1>{seconds < 6 ? "Reading the photo" : "Checking sold prices"}</h1>
      <p className="seconds">{seconds}s</p>
      <p>{seconds >= 12 ? "Still working. A crowded shelf takes a little longer." : "Sold prices start as soon as the items are named."}</p>
      <button className="button ghost" type="button" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
