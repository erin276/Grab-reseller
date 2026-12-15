import { useEffect, useRef, useState } from "react";
import { sanitizeSettings, type Settings } from "../../shared/defaults";
import type { Health } from "../../shared/health";
import type { Mode } from "../../shared/types";
import { ApiError, fetchHealth, getPassword, postScan, setPassword } from "./api";
import { shrinkDataUrl } from "./images";
import { Capture, Scanning, type Photo } from "./screens/Capture";
import { Home } from "./screens/Home";
import { Results } from "./screens/Results";
import { SettingsScreen } from "./screens/Settings";
import { PasswordGate, Setup } from "./screens/Setup";
import { loadHistory, loadSettings, saveHistory, saveSettings, type ScanRecord } from "./storage";

type View = "home" | "capture" | "scanning" | "results" | "settings";

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [offline, setOffline] = useState("");
  const [booting, setBooting] = useState(true);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [history, setHistory] = useState<ScanRecord[]>(() => loadHistory());
  const [view, setView] = useState<View>("home");
  const [mode, setMode] = useState<Mode>("shelf");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [price, setPrice] = useState(settings.defaultPurchasePrice);
  const [captureError, setCaptureError] = useState("");
  const [record, setRecord] = useState<ScanRecord | null>(null);
  const [seconds, setSeconds] = useState(0);
  const started = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const manualCancel = useRef(false);

  async function refresh() {
    try {
      const next = await fetchHealth();
      setHealth(next);
      setOffline("");
      setNeedsPassword(next.passwordRequired && !getPassword());
    } catch (error) {
      setOffline(error instanceof Error ? error.message : "Can't reach the Grab server.");
    } finally {
      setBooting(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (view !== "scanning") return;
    const timer = window.setInterval(() => setSeconds(Math.max(0, Math.round((Date.now() - started.current) / 1000))), 250);
    return () => window.clearInterval(timer);
  }, [view]);

  function updateSettings(next: Settings) {
    const clean = sanitizeSettings(next);
    setSettings(clean);
    saveSettings(clean);
  }

  function remember(next: ScanRecord) {
    setRecord(next);
    setHistory((current) => {
      const records = [next, ...current.filter((item) => item.id !== next.id)].slice(0, 12);
      saveHistory(records);
      return records;
    });
    setView("results");
  }

  function openCapture(nextMode: Mode) {
    setMode(nextMode);
    setPhotos([]);
    setPrice(settings.defaultPurchasePrice);
    setCaptureError("");
    setView("capture");
  }

  async function submit() {
    setCaptureError("");
    manualCancel.current = false;
    const controller = new AbortController();
    abort.current = controller;
    const kill = window.setTimeout(() => controller.abort(), 40_000);
    started.current = Date.now();
    setSeconds(0);
    setView("scanning");
    try {
      const result = await postScan(
        { mode, images: photos.map((photo) => photo.dataUrl), purchasePrice: price, settings },
        controller.signal,
      );
      const images = await Promise.all(photos.map((photo) => shrinkDataUrl(photo.dataUrl).catch(() => photo.dataUrl)));
      remember({ ...result, images });
    } catch (error) {
      if (manualCancel.current) {
        setView("capture");
        return;
      }
      if (error instanceof ApiError && error.code === "password") {
        setPassword("");
        setNeedsPassword(true);
        setView("home");
        return;
      }
      const aborted = error instanceof Error && error.name === "AbortError";
      setCaptureError(aborted ? "That took too long. Try one closer photo." : error instanceof Error ? error.message : "The scan didn't finish.");
      setView("capture");
    } finally {
      window.clearTimeout(kill);
      abort.current = null;
    }
  }

  if (booting) {
    return (
      <div className="app">
        <p className="status">Opening Grab…</p>
      </div>
    );
  }
  if (offline && !health) {
    return (
      <div className="app">
        <h1 className="brand">Grab</h1>
        <p className="banner bad">{offline}</p>
        <button className="button" type="button" onClick={() => { setBooting(true); void refresh(); }}>
          Try again
        </button>
      </div>
    );
  }
  if (needsPassword) {
    return (
      <PasswordGate
        onSubmit={(password) => {
          setPassword(password);
          setNeedsPassword(false);
        }}
      />
    );
  }
  if (health && !health.vision.configured) return <Setup health={health} onRetry={() => { setBooting(true); void refresh(); }} />;

  if (view === "settings") {
    return (
      <SettingsScreen
        settings={settings}
        health={health}
        onBack={() => setView("home")}
        onSave={updateSettings}
        onClearHistory={() => {
          setHistory([]);
          saveHistory([]);
        }}
      />
    );
  }
  if (view === "scanning") {
    return (
      <Scanning
        mode={mode}
        seconds={seconds}
        onCancel={() => {
          manualCancel.current = true;
          abort.current?.abort();
          setView("capture");
        }}
      />
    );
  }
  if (view === "capture") {
    return (
      <Capture
        mode={mode}
        photos={photos}
        price={price}
        error={captureError}
        busy={false}
        threshold={settings.threshold}
        onBack={() => setView("home")}
        onPhotos={setPhotos}
        onPrice={setPrice}
        onSubmit={() => void submit()}
      />
    );
  }
  if (view === "results" && record) {
    return (
      <Results
        record={record}
        onBack={() => setView("home")}
        onChange={(next) => {
          setRecord(next);
          setHistory((current) => {
            const records = current.map((item) => (item.id === next.id ? next : item));
            saveHistory(records);
            return records;
          });
        }}
      />
    );
  }
  return (
    <Home
      settings={settings}
      history={history}
      soldReady={Boolean(health?.sold.keyConfigured)}
      onScan={openCapture}
      onSettings={() => setView("settings")}
      onOpen={(next) => {
        setRecord(next);
        setView("results");
      }}
    />
  );
}
