import type { Settings } from "../../shared/defaults";
import type { Health } from "../../shared/health";
import type { MarketName, MarketQuery, MarketSnapshot, Mode, QuoteRequest, ResultItem, ScanResponse } from "../../shared/types";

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

export function postScan(
  input: { mode: Mode; images: string[]; purchasePrice: number; settings: Settings },
  signal?: AbortSignal,
): Promise<ScanResponse> {
  return request("/api/scan", input, signal);
}

export function postQuote(input: QuoteRequest): Promise<{ item: ResultItem }> {
  return request("/api/quote", input);
}

export function postCompetition(source: MarketName, query: MarketQuery): Promise<MarketSnapshot> {
  return request("/api/competition", { source, ...query });
}
