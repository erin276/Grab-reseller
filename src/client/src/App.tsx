import { useEffect, useRef, useState } from "react";
import { sanitizeSettings, type Settings } from "../../shared/defaults";
import type { Health } from "../../shared/health";
import { SCAN_TIMEOUT_MS } from "../../shared/limits";
import type { Mode } from "../../shared/types";
import { ApiError, fetchHealth, getPassword, postScan, setPassword, type ScanPhase } from "./api";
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
  const [waking, setWaking] = useState(false);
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
  const [phase, setPhase] = useState<"waking" | ScanPhase>("reading");
  const started = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const manualCancel = useRef(false);
  const healthFlight = useRef(false);

  async function refresh() {
    if (healthFlight.current) return;
    healthFlight.current = true;
    const slow = window.setTimeout(() => setWaking(true), 1200);
    try {
      const next = await fetchHealth();
      setHealth(next);
      setOffline("");
      setNeedsPassword(next.passwordRequired && !getPassword());
    } catch (error) {
      setOffline(error instanceof Error ? error.message : "Can't reach the Grab server.");
    } finally {
      healthFlight.current = false;
      window.clearTimeout(slow);
      setWaking(false);
    }
  }

  useEffect(() => {
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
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
    const kill = window.setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS);
    started.current = Date.now();
    setSeconds(0);
    setPhase(waking ? "waking" : "reading");
    setView("scanning");
    try {
      const result = await postScan(
        { mode, images: photos.map((photo) => photo.dataUrl), purchasePrice: price, settings },
        controller.signal,
        (next) => setPhase(next),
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
      setCaptureError(
        aborted
          ? mode === "shelf"
            ? "That took too long. Try again — these photos are still here."
            : "That took too long. Try again, or use one closer photo."
          : error instanceof Error
            ? error.message
            : "The scan didn't finish.",
      );
      setView("capture");
    } finally {
      window.clearTimeout(kill);
      abort.current = null;
    }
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
  if (health && !health.vision.configured) return <Setup health={health} onRetry={() => void refresh()} />;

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
        phase={phase}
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
        waking={waking}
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
      soldReady={health ? Boolean(health.sold.keyConfigured) : null}
      waking={waking}
      offline={offline}
      onRetry={() => void refresh()}
      onScan={openCapture}
      onSettings={() => setView("settings")}
      onOpen={(next) => {
        setRecord(next);
        setView("results");
      }}
    />
  );
}
