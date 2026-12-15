import type { Settings } from "../../shared/defaults";
import type { Health } from "../../shared/health";
import type { MarketName, MarketQuery, MarketSnapshot, Mode, QuoteRequest, ResultItem, ScanResponse } from "../../shared/types";

export type ScanPhase = "reading" | "comps";

const PASSWORD_KEY = "grab.password";

export function getPassword(): string {
  return localStorage.getItem(PASSWORD_KEY) || "";
}

export function setPassword(value: string) {
  if (value) localStorage.setItem(PASSWORD_KEY, value);
  else localStorage.removeItem(PASSWORD_KEY);
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = {};
  const password = getPassword();
  if (password) headers["x-grab-password"] = password;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    cache: body === undefined ? "no-store" : "default",
  });
  const json = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!response.ok) {
    throw new ApiError(json.message || "The scan didn't finish. Try the photo again.", json.error || "scan");
  }
  return json as T;
}

export function fetchHealth(): Promise<Health> {
  return request("/api/health");
}

export async function postScan(
  input: { mode: Mode; images: string[]; purchasePrice: number; settings: Settings },
  signal?: AbortSignal,
  onProgress?: (phase: ScanPhase) => void,
): Promise<ScanResponse> {
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/x-ndjson" };
  const password = getPassword();
  if (password) headers["x-grab-password"] = password;
  const response = await fetch("/api/scan", {
    method: "POST",
    headers,
    body: JSON.stringify(input),
    signal,
    cache: "no-store",
  });
  const type = response.headers.get("content-type") || "";
  if (!type.includes("ndjson")) {
    const json = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
    if (!response.ok) throw new ApiError(json.message || "The scan didn't finish. Try the photo again.", json.error || "scan");
    return json as ScanResponse;
  }
  if (!response.body) throw new ApiError("The scan didn't finish. Try the photo again.", "scan");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: ScanResponse | null = null;
  let failure: ApiError | null = null;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const message = JSON.parse(trimmed) as {
        phase?: ScanPhase | "done";
        result?: ScanResponse;
        error?: string;
        message?: string;
      };
      if (message.phase === "reading" || message.phase === "comps") onProgress?.(message.phase);
      if (message.result) result = message.result;
      if (message.error && message.message && !message.result) failure = new ApiError(message.message, message.error);
    }
  }
  if (failure && !result) throw failure;
  if (!result) throw new ApiError("The scan didn't finish. Try the photo again.", "scan");
  return result;
}

export function postQuote(input: QuoteRequest): Promise<{ item: ResultItem }> {
  return request("/api/quote", input);
}

export function postCompetition(source: MarketName, query: MarketQuery): Promise<MarketSnapshot> {
  return request("/api/competition", { source, ...query });
}
