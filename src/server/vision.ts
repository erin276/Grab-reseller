import { normalizeCategory, type Category } from "../shared/categories";
import type { Settings } from "../shared/defaults";
import { VISION_ATTEMPT_TIMEOUT_MS, VISION_ATTEMPTS, VISION_BUDGET_MS } from "../shared/limits";
import { cleanQuery, shortKeyword } from "../shared/money";
import { minimumSold } from "../shared/profit";
import type { Box, Mode } from "../shared/types";
import { UserFacingError } from "./errors";
import { visionConfig, type VisionConfig } from "./env";

export type DraftItem = {
  title: string;
  searchQuery: string;
  category: Category;
  brand: string;
  itemType: string;
  size: string;
  material: string;
  era: string;
  position: string;
  imageIndex: number;
  box: Box | null;
  couldClear: boolean;
  needsCloser: boolean;
  guessSoldPrice: number | null;
  why: string;
  matchTokens: string[];
};

export type InImage = { mime: string; base64: string };

const DATA_URL = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([a-z0-9+/=\r\n]+)$/i;

export function parseDataUrl(value: string): InImage | null {
  const match = value.match(DATA_URL);
  if (!match) return null;
  const base64 = match[2].replace(/\s/g, "");
  if (base64.length < 100 || base64.length > 6_000_000) return null;
  const mime = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  return { mime, base64 };
}

export function parseBox(raw: unknown): Box | null {
  let x: number;
  let y: number;
  let w: number;
  let h: number;
  if (Array.isArray(raw) && raw.length >= 4) {
    [x, y, w, h] = raw.slice(0, 4).map((value) => Number(value));
  } else if (raw && typeof raw === "object") {
    const box = raw as Record<string, unknown>;
    x = Number(box.x);
    y = Number(box.y);
    w = Number(box.w ?? box.width);
    h = Number(box.h ?? box.height);
  } else {
    return null;
  }
  if (![x, y, w, h].every((value) => Number.isFinite(value))) return null;
  if (Math.max(x, y, w, h) > 1) {
    x /= 100;
    y /= 100;
    w /= 100;
    h /= 100;
  }
  x = Math.min(1, Math.max(0, x));
  y = Math.min(1, Math.max(0, y));
  w = Math.min(Math.max(0, w), 1 - x);
  h = Math.min(Math.max(0, h), 1 - y);
  if (w < 0.01 || h < 0.01) return null;
  return { x, y, w, h };
}

function text(value: unknown, max = 160): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function tokensOf(value: unknown): string[] {
  const source = Array.isArray(value) ? value.map((token) => text(token, 40)) : text(value, 120).split(/[,/]/);
  return source.map((token) => token.trim()).filter((token) => token.length >= 2).slice(0, 6);
}

function flag(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

export function parseVisionPayload(raw: string, imageCount: number): DraftItem[] {
  const trimmed = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) throw new UserFacingError("Couldn't read the photo. Try again.");
    parsed = JSON.parse(trimmed.slice(start, end + 1));
  }
  const rows = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : [];
  const items: DraftItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const needsCloser = flag(item.needsCloser ?? item.needs_closer);
    let title = text(item.title, 140);
    let searchQuery = shortKeyword(cleanQuery(text(item.searchQuery || item.search_query || title, 140)));
    if (needsCloser) {
      if (title.length < 2) title = "Unreadable item";
      if (searchQuery.length < 2) searchQuery = "unreadable";
    }
    if (title.length < 2 || searchQuery.length < 2) continue;
    const position = text(item.position, 120) || "Position not clear";
    const key = needsCloser ? `closer:${position.toLowerCase()}:${title.toLowerCase()}` : searchQuery.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const guess = Number(item.guessSoldPrice ?? item.guess_sold_price);
    const imageIndex = Number(item.imageIndex ?? item.image_index ?? 0);
    items.push({
      title,
      searchQuery,
      category: normalizeCategory(item.category),
      brand: text(item.brand, 80),
      itemType: text(item.itemType || item.item_type, 80),
      size: text(item.size, 40),
      material: text(item.material, 80),
      era: text(item.era, 40),
      position,
      imageIndex: Number.isFinite(imageIndex) ? Math.min(Math.max(imageCount - 1, 0), Math.max(0, Math.round(imageIndex))) : 0,
      box: parseBox(item.box),
      couldClear: !needsCloser && flag(item.couldClear ?? item.could_clear),
      needsCloser,
      guessSoldPrice: Number.isFinite(guess) && guess > 0 && guess < 5000 ? guess : null,
      why: text(item.why, 180),
      matchTokens: tokensOf(item.matchTokens || item.match_tokens),
    });
    if (items.length >= 16) break;
  }
  return items;
}

export function buildPrompt(mode: Mode, imageCount: number, settings: Settings, purchasePrice: number): string {
  const minimums = (Object.keys(settings.shipping) as Array<keyof Settings["shipping"]>)
    .map((category) => `${category} $${Math.ceil(minimumSold(category, purchasePrice, settings))}`)
    .join(", ");
  const shared = `You are scouting a thrift store for eBay resale. Reply with JSON only, no markdown, in this shape:
{"items":[{"title":"Dune","searchQuery":"Dune Frank Herbert","category":"book","brand":"","itemType":"paperback","size":"","material":"","era":"","position":"top shelf, 2nd from left","imageIndex":0,"box":[0.1,0.2,0.08,0.35],"couldClear":true,"needsCloser":false,"guessSoldPrice":18,"why":"Title and author are readable on the spine","matchTokens":["dune","herbert"]}]}

Categories: book, cd, dvd, vhs, vinyl, clothing, shoes, decor, toy, electronics, other.
There are ${imageCount} image(s), indexed from 0 in the order they are attached. imageIndex is the photo that shows the item.
She would pay about $${purchasePrice.toFixed(2)} each.
A grab must net at least $${settings.threshold} after eBay fees of ${(settings.feeRate * 100).toFixed(2)}% plus $${settings.perOrderFee.toFixed(2)}, and after shipping.
Minimum realistic SOLD price (what buyers paid, not asking price or retail) to clear that bar: ${minimums}.

Rules:
- Name what you can actually read. A partial spine title is worth returning. Do not invent a title, author, or brand you cannot see.
- searchQuery is a SHORT comps keyword, 2 to 6 words: brand plus model, or title plus author or artist. Leave out size, color, condition, and words like lot or vintage unless that word is the name. Extra words hide real sales.
- When a maker mark is visible, put it in brand and at the start of searchQuery. Toys especially: Hot Wheels, Matchbox, Buddy L, Tonka, Fisher-Price, Lego. A plain "red fire truck" with no maker is not a search.
- Books: "Title Author". Put hardcover or paperback in itemType, not in searchQuery.
- Clothing: searchQuery is brand plus the garment or style name, spelled once (Levis 506 jeans, not Levi's Levis). Put size, department, and material in their own fields.
- Era: read it from the label, tab, patch, and logo, not only from a printed year. A Levi's red tab, big E, union label, or care-label style is enough to say 1970s, 1980s, 1990s, or Y2K. Use "not visible" only when none of those cues are in the photo.
- box is [x, y, width, height] as fractions of that image from the top left. Use null if you cannot place it.
- position is required, in plain words, like "top shelf, 3rd from left" or "middle of the rack, red tag".
- guessSoldPrice is a typical recent eBay sold price in USD, not a hopeful high and not a retail price. Fill it in for every item you can name.
- couldClear is a hint, not a decision to hide the item. True when the guess meets the minimum, or when a named book, movie, game, or branded piece might be worth a real sold lookup. False only for obvious junk.
- needsCloser is true only when you can see an item but cannot read a title, author, or brand. Title it "Unreadable book spine" or "Unreadable brand" and still give a position. Do not invent a name. needsCloser is false when you can name the item.
- matchTokens are 2 to 5 distinctive words that should appear on a real matching listing.`;
  if (mode === "item") {
    return `${shared}
- This is ONE item. Return exactly one object. Read brand, item type, size, material, and era from the garment and the label. A Levi's red tab, big E, silver tab, or care-label patch is a visible era cue even when no year is printed, so do not answer era "not visible" if that patch is in the frame. Use "not visible" only for a field with no cue at all. Set couldClear true and needsCloser false.`;
  }
  return `${shared}
- This is a shelf, rack, or mixed display, photographed from a few feet away. Spines, cases, and logos will be small. Read them anyway.
- List every item you can tell apart, up to 16. Books by spine title and author. DVDs and games by title and format or platform. Clothing and shoes by the brand on the label or logo plus the garment. Toys by the maker mark.
- Put the items most likely to be worth money first, but do not drop a readable item just because you are unsure it clears the profit bar.
- A blurry spine is one needsCloser row, not a reason to return an empty list. Return the names you can read, and mark only the unreadable pieces needsCloser.`;
}

/** JPEG files start with FF D8 FF. Catches a canvas export that is not actually a JPEG. */
export function jpegMagic(base64: string): boolean {
  try {
    const bytes = Buffer.from(base64.slice(0, 24).replace(/\s/g, ""), "base64");
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  } catch {
    return false;
  }
}

export function visionRetryable(status: number, message: string): boolean {
  if (status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) return true;
  return status === 400 && /resource exhausted|unavailable|try again|overloaded|deadline|internal/i.test(message);
}

/**
 * Wait before another try. failedAttempt 1 is the first retry.
 * Exponential base plus up to 400ms of jitter.
 */
export function visionBackoffMs(failedAttempt: number, random: () => number = Math.random): number {
  const exponent = Math.max(0, failedAttempt - 1);
  const base = 800 * 2 ** exponent;
  const jitter = Math.floor(Math.max(0, Math.min(0.999, random())) * 400);
  return base + jitter;
}

/** Pull the provider message and strip anything that could be a key. */
export function visionErrorDetail(status: number, body: string): string {
  let message = body;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string }; message?: string };
    message = parsed.error?.message || parsed.message || body;
  } catch {
    message = body;
  }
  return message
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, "[redacted]")
    .replace(/sk-[A-Za-z0-9]{10,}/g, "[redacted]")
    .replace(/key=[^&\s"]+/gi, "key=[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300) || `HTTP ${status}`;
}

export class VisionHttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
    readonly retryable: boolean,
  ) {
    super(detail);
    this.name = "VisionHttpError";
  }
}

function logVision(provider: string, status: number, message: string, model?: string) {
  console.error(JSON.stringify({ event: "vision_error", provider, model, status, message }));
}

function throwVision(provider: string, status: number, body: string, model?: string): never {
  const message = visionErrorDetail(status, body);
  logVision(provider, status, message, model);
  throw new VisionHttpError(status, message, visionRetryable(status, message));
}

function combineSignals(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(Math.max(1, timeoutMs));
  return signal ? AbortSignal.any([timeout, signal]) : timeout;
}

async function gemini(
  apiKey: string,
  model: string,
  prompt: string,
  images: InImage[],
  timeoutMs: number,
  signal: AbortSignal | undefined,
  limitThinking: boolean,
): Promise<string> {
  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    maxOutputTokens: 8192,
  };
  if (limitThinking) generationConfig.thinkingConfig = { thinkingBudget: 0 };
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      signal: combineSignals(timeoutMs, signal),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              ...images.map((image) => ({ inline_data: { mime_type: image.mime, data: image.base64 } })),
            ],
          },
        ],
        generationConfig,
      }),
    },
  );
  if (!response.ok) {
    const body = await response.text();
    if (limitThinking && response.status === 400 && /thinking/i.test(body)) {
      return gemini(apiKey, model, prompt, images, timeoutMs, signal, false);
    }
    throwVision("gemini", response.status, body, model);
  }
  const json = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  };
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const textOut = parts
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n")
    .trim();
  if (!textOut) throw new VisionHttpError(502, "empty response", true);
  return textOut;
}

async function openai(
  config: VisionConfig,
  prompt: string,
  images: InImage[],
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: combineSignals(timeoutMs, signal),
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      max_tokens: 8192,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: "You identify thrift-store items for eBay resale and reply with JSON only.",
        },
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            ...images.map((image) => ({
              type: "image_url",
              image_url: { url: `data:${image.mime};base64,${image.base64}`, detail: "auto" },
            })),
          ],
        },
      ],
    }),
  });
  if (!response.ok) throwVision("openai", response.status, await response.text(), config.model);
  const json = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const textOut = json.choices?.[0]?.message?.content?.trim() || "";
  if (!textOut) throw new VisionHttpError(502, "empty response", true);
  return textOut;
}

function userFacingVision(error: VisionHttpError, mode: Mode): UserFacingError {
  if (error.detail === "aborted") return new UserFacingError("The scan was cancelled.");
  if (error.status === 401 || error.status === 403) {
    return new UserFacingError("The vision API key was rejected. Check it in the server environment.", 502);
  }
  if (error.status === 429) {
    return new UserFacingError("The vision service is busy. Wait a few seconds and try again.", 429);
  }
  if (error.status === 400 && /model/i.test(error.detail)) {
    return new UserFacingError("That vision model isn't on this key. Set GEMINI_MODEL or GEMINI_FALLBACK_MODEL.", 502);
  }
  if (error.status === 0 && error.detail === "timeout") {
    return new UserFacingError(
      mode === "shelf"
        ? "Reading the shelf took too long. Try again with these photos."
        : "Reading the photo took too long. Try one closer photo.",
    );
  }
  if (error.retryable) {
    return new UserFacingError(
      mode === "shelf"
        ? "The vision service is busy. Try again — these photos are still here."
        : "The vision service hiccuped. Try that photo again.",
      502,
    );
  }
  return new UserFacingError("The vision service rejected the photo. Try a JPEG from the camera.", 502);
}

export type VisionAttempt = {
  model: string;
  fallbackModel: string | null;
  budgetMs?: number;
  attempts?: number;
  signal?: AbortSignal;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  log?: (event: string, detail: Record<string, unknown>) => void;
  call: (model: string, timeoutMs: number) => Promise<string>;
};

function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("The operation was aborted", "AbortError"));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Try the primary model `attempts` times with exponential backoff and jitter.
 * If it is still overloaded, call the fallback model while the budget remains.
 */
export async function identifyWithRetry(input: VisionAttempt): Promise<{ text: string; model: string }> {
  const budgetMs = input.budgetMs ?? VISION_BUDGET_MS;
  const attempts = input.attempts ?? VISION_ATTEMPTS;
  const now = input.now ?? Date.now;
  const sleep = input.sleep ?? sleepMs;
  const random = input.random ?? Math.random;
  const log =
    input.log ??
    ((event: string, detail: Record<string, unknown>) => {
      console.error(JSON.stringify({ event, ...detail }));
    });
  const deadline = now() + budgetMs;

  const runModel = async (
    model: string,
    tries: number,
  ): Promise<{ text: string; error?: undefined } | { text?: undefined; error: VisionHttpError }> => {
    let failure = new VisionHttpError(0, "timeout", true);
    for (let index = 0; index < tries; index += 1) {
      if (input.signal?.aborted) throw new VisionHttpError(0, "aborted", false);
      const remaining = deadline - now();
      if (remaining < 2_500) return { error: failure };
      const timeoutMs = Math.min(VISION_ATTEMPT_TIMEOUT_MS, remaining);
      try {
        return { text: await input.call(model, timeoutMs) };
      } catch (error) {
        if (input.signal?.aborted) throw new VisionHttpError(0, "aborted", false);
        if (!(error instanceof VisionHttpError)) throw error;
        failure = error;
        if (!error.retryable) throw error;
        const retry = index < tries - 1;
        if (!retry) break;
        const wait = Math.min(visionBackoffMs(index + 1, random), Math.max(0, deadline - now() - 2_500));
        log("vision_retry", { model, status: error.status, attempt: index + 1, waitMs: wait });
        if (wait > 0) await sleep(wait, input.signal);
      }
    }
    return { error: failure };
  };

  const primary = await runModel(input.model, attempts);
  if (primary.text != null) return { text: primary.text, model: input.model };
  if (input.fallbackModel && input.fallbackModel !== input.model && deadline - now() >= 2_500) {
    log("vision_fallback", { from: input.model, to: input.fallbackModel, status: primary.error.status });
    const fallback = await runModel(input.fallbackModel, 2);
    if (fallback.text != null) return { text: fallback.text, model: input.fallbackModel };
    throw fallback.error;
  }
  throw primary.error;
}

export async function identifyItems(
  mode: Mode,
  images: InImage[],
  settings: Settings,
  purchasePrice: number,
  signal?: AbortSignal,
): Promise<DraftItem[]> {
  const config = visionConfig();
  if (!config) {
    throw new UserFacingError("Add a Gemini or OpenAI key on the server before scanning.", 503);
  }
  for (const image of images) {
    if (image.mime === "image/jpeg" && !jpegMagic(image.base64)) {
      logVision(config.provider, 400, `jpeg magic mismatch, base64 length ${image.base64.length}`, config.model);
      throw new UserFacingError("This photo didn't come through as a JPEG. Take it again.");
    }
  }
  console.log(
    JSON.stringify({
      event: "vision",
      provider: config.provider,
      model: config.model,
      fallbackModel: config.fallbackModel,
      images: images.map((image) => ({ mime: image.mime, bytes: Math.round((image.base64.length * 3) / 4) })),
    }),
  );
  const prompt = buildPrompt(mode, images.length, settings, purchasePrice);
  let outcome: { text: string; model: string };
  try {
    outcome = await identifyWithRetry({
      model: config.model,
      fallbackModel: config.provider === "gemini" ? config.fallbackModel : null,
      signal,
      call: async (model, timeoutMs) => {
        try {
          if (config.provider === "gemini") {
            return await gemini(config.apiKey, model, prompt, images, timeoutMs, signal, model !== config.model);
          }
          return await openai({ ...config, model }, prompt, images, timeoutMs, signal);
        } catch (error) {
          if (error instanceof VisionHttpError) throw error;
          throw asTransportError(config.provider, error, signal, model);
        }
      },
    });
  } catch (error) {
    const http = error instanceof VisionHttpError ? error : asTransportError(config.provider, error, signal, config.model);
    throw userFacingVision(http, mode);
  }
  console.log(JSON.stringify({ event: "vision_done", provider: config.provider, model: outcome.model }));
  const items = parseVisionPayload(outcome.text, images.length);
  if (mode === "item") {
    if (!items.length) {
      throw new UserFacingError("Couldn't pick out the item. Get the label in the frame and try again.");
    }
    return [{ ...items[0], couldClear: true, needsCloser: false }];
  }
  return items;
}

function asTransportError(provider: string, error: unknown, signal?: AbortSignal, model?: string): VisionHttpError {
  if (error instanceof VisionHttpError) return error;
  if (signal?.aborted) return new VisionHttpError(0, "aborted", false);
  const name = error instanceof Error ? error.name : "Error";
  const retryable = name === "TimeoutError" || name === "AbortError" || name === "TypeError";
  logVision(provider, 0, name, model);
  return new VisionHttpError(0, name === "TimeoutError" || name === "AbortError" ? "timeout" : name, retryable);
}
