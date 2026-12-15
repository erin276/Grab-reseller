import { defaultSettings, sanitizeSettings, type Settings } from "../../shared/defaults";
import type { ResultItem, ScanResponse } from "../../shared/types";

const SETTINGS_KEY = "grab.settings.v1";
const HISTORY_KEY = "grab.history.v1";

export type ScanRecord = ScanResponse & { images: string[] };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaultSettings();
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(settings: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(sanitizeSettings(settings)));
}

export function loadHistory(): ScanRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ScanRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHistory(records: ScanRecord[]) {
  const trimmed = records.slice(0, 12);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    const lighter = trimmed.map((record, index) => (index === 0 ? record : { ...record, images: [] as string[] }));
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(lighter.slice(0, 8)));
    } catch {
      /* History is best-effort on a full phone. The scan on screen is unaffected. */
    }
  }
}

export function replaceHistoryItem(records: ScanRecord[], id: string, items: ResultItem[]): ScanRecord[] {
  return records.map((record) => (record.id === id ? { ...record, items } : record));
}
