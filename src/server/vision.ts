import { normalizeCategory, type Category } from "../shared/categories";
import type { Settings } from "../shared/defaults";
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

export function parseVisionPayload(raw: string, imageCount: number): DraftItem[] {
  const trimmed = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) throw new UserFacingError("Couldn't read the photo. Try again, closer and brighter.");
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
    const title = text(item.title, 140);
    const searchQuery = shortKeyword(cleanQuery(text(item.searchQuery || item.search_query || title, 140)));
    if (title.length < 2 || searchQuery.length < 2) continue;
    const key = searchQuery.toLowerCase();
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
      position: text(item.position, 120) || "Position not clear",
      imageIndex: Number.isFinite(imageIndex) ? Math.min(imageCount - 1, Math.max(0, Math.round(imageIndex))) : 0,
      box: parseBox(item.box),
      couldClear: item.couldClear === true || item.could_clear === true,
      guessSoldPrice: Number.isFinite(guess) && guess > 0 && guess < 5000 ? guess : null,
      why: text(item.why, 180),
      matchTokens: tokensOf(item.matchTokens || item.match_tokens),
    });
    if (items.length >= 16) break;
  }
  return items;
}

function buildPrompt(mode: Mode, imageCount: number, settings: Settings, purchasePrice: number): string {
  const minimums = (Object.keys(settings.shipping) as Array<keyof Settings["shipping"]>)
    .map((category) => `${category} $${Math.ceil(minimumSold(category, purchasePrice, settings))}`)
    .join(", ");
  return `You are scouting a thrift store for eBay resale. Reply with JSON only, no markdown, in this shape:
{"items":[{"title":"","searchQuery":"","category":"book","brand":"","itemType":"","size":"","material":"","era":"","position":"","imageIndex":0,"box":[0.1,0.2,0.15,0.4],"couldClear":false,"guessSoldPrice":12,"why":"","matchTokens":["word"]}]}

Categories: book, cd, dvd, vhs, vinyl, clothing, shoes, decor, toy, electronics, other.
There are ${imageCount} image(s), indexed from 0 in the order they are attached.
She would pay about $${purchasePrice.toFixed(2)} each.
A grab must net at least $${settings.threshold} after eBay fees of ${(settings.feeRate * 100).toFixed(2)}% plus $${settings.perOrderFee.toFixed(2)}, and after shipping.
Minimum realistic SOLD price (what buyers paid, not asking price or retail) to clear that bar: ${minimums}.

Rules:
- Name only items you can actually see. Do not invent a title from a blurry spine.
- searchQuery is a SHORT comps keyword, 2 to 6 words: brand plus model, or title plus author or artist. Leave out size, color, condition, and words like lot or vintage unless that word is the name. Extra words hide real sales.
- When a maker mark is visible, put it in brand and at the start of searchQuery. Toys especially: Hot Wheels, Matchbox, Buddy L, Tonka, Fisher-Price, Lego. A plain "red fire truck" with no maker is not a search.
- Books: "Title Author". Put hardcover or paperback in itemType, not in searchQuery.
- Clothing: searchQuery is brand plus the garment or style name, spelled once (Levis 506 jeans, not Levi's Levis). Put size, department, and material in their own fields.
- Era: read it from the label, tab, patch, and logo, not only from a printed year. A Levi's red tab, big E, union label, or care-label style is enough to say 1970s, 1980s, 1990s, or Y2K. Use "not visible" only when none of those cues are in the photo.
- box is [x, y, width, height] as fractions of that image from the top left. Use null if you cannot place it.
- position is required, in plain words, like "top shelf, 3rd from left" or "middle of the rack, red tag".
- guessSoldPrice is a typical recent eBay sold price in USD, not a hopeful high and not a retail price.
- couldClear is true only when that typical sold price meets the minimum for the category. Mass-market paperbacks, common movies, plain tees, damaged goods, and unbranded generic toys or decor are false unless something visible makes them clearly valuable (sterling, a named artist, a first edition, a known maker).
- matchTokens are 2 to 5 distinctive words that should appear on a real matching listing.
- ${
    mode === "item"
      ? 'This is ONE item. Return exactly one object. Read brand, item type, size, material, and era from the garment and the label. A Levi\'s red tab, big E, silver tab, or care-label patch is a visible era cue even when no year is printed, so do not answer era "not visible" if that patch is in the frame. Use "not visible" only for a field with no cue at all. Set couldClear true.'
      : "This is a shelf, rack, or mixed display. Return up to 16 distinct items you can tell apart. Include likely grabs and also items you can name that should be skipped. Omit spines you cannot read."
  }`;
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

class VisionHttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
    readonly retryable: boolean,
  ) {
    super(detail);
  }
}

function logVision(provider: string, status: number, message: string) {
  console.error(JSON.stringify({ event: "vision_error", provider, status, message }));
}

function throwVision(provider: string, status: number, body: string): never {
  const message = visionErrorDetail(status, body);
  logVision(provider, status, message);
  throw new VisionHttpError(status, message, visionRetryable(status, message));
}

async function gemini(config: VisionConfig, prompt: string, images: InImage[]): Promise<string> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`,
    {
      method: "POST",
      signal: AbortSignal.timeout(14_000),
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
        generationConfig: { responseMimeType: "application/json", maxOutputTokens: 6000 },
      }),
    },
  );
  if (!response.ok) throwVision("gemini", response.status, await response.text());
  const json = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  };
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const textOut = parts
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n")
    .trim();
  if (!textOut) throw new UserFacingError("Couldn't read the photo. Try again, closer and brighter.");
  return textOut;
}

async function openai(config: VisionConfig, prompt: string, images: InImage[]): Promise<string> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(14_000),
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      max_tokens: 6000,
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
  if (!response.ok) throwVision("openai", response.status, await response.text());
  const json = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const textOut = json.choices?.[0]?.message?.content?.trim() || "";
  if (!textOut) throw new UserFacingError("Couldn't read the photo. Try again, closer and brighter.");
  return textOut;
}

function userFacingVision(error: VisionHttpError): UserFacingError {
  if (error.status === 401 || error.status === 403) {
    return new UserFacingError("The vision API key was rejected. Check it in the server environment.", 502);
  }
  if (error.status === 429) {
    return new UserFacingError("The vision service is busy. Wait a few seconds and try again.", 429);
  }
  if (error.status === 400 && /model/i.test(error.detail)) {
    return new UserFacingError("That vision model isn't on this key. Set GEMINI_MODEL or OPENAI_VISION_MODEL.", 502);
  }
  if (error.status === 0 && error.detail === "timeout") {
    return new UserFacingError("Reading the photo took too long. Try one closer photo.");
  }
  if (error.retryable) {
    return new UserFacingError("The vision service hiccuped. Try that photo again.", 502);
  }
  return new UserFacingError("The vision service rejected the photo. Try a JPEG from the camera.", 502);
}

export async function identifyItems(
  mode: Mode,
  images: InImage[],
  settings: Settings,
  purchasePrice: number,
): Promise<DraftItem[]> {
  const config = visionConfig();
  if (!config) {
    throw new UserFacingError("Add a Gemini or OpenAI key on the server before scanning.", 503);
  }
  for (const image of images) {
    if (image.mime === "image/jpeg" && !jpegMagic(image.base64)) {
      logVision(config.provider, 400, `jpeg magic mismatch, base64 length ${image.base64.length}`);
      throw new UserFacingError("This photo didn't come through as a JPEG. Take it again.");
    }
  }
  console.log(
    JSON.stringify({
      event: "vision",
      provider: config.provider,
      images: images.map((image) => ({ mime: image.mime, bytes: Math.round((image.base64.length * 3) / 4) })),
    }),
  );
  const prompt = buildPrompt(mode, images.length, settings, purchasePrice);
  const call = () => (config.provider === "gemini" ? gemini(config, prompt, images) : openai(config, prompt, images));
  let raw: string | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      raw = await call();
      break;
    } catch (error) {
      const http = error instanceof VisionHttpError ? error : asTransportError(config.provider, error);
      if (http.retryable && attempt === 0) {
        console.error(JSON.stringify({ event: "vision_retry", provider: config.provider, status: http.status }));
        continue;
      }
      throw userFacingVision(http);
    }
  }
  if (!raw) throw new UserFacingError("Couldn't read the photo. Try again, closer and brighter.");
  const items = parseVisionPayload(raw, images.length);
  if (mode === "item") {
    if (!items.length) {
      throw new UserFacingError("Couldn't pick out the item. Get the label in the frame and try again.");
    }
    return [{ ...items[0], couldClear: true }];
  }
  return items;
}

function asTransportError(provider: string, error: unknown): VisionHttpError {
  if (error instanceof VisionHttpError) return error;
  const name = error instanceof Error ? error.name : "Error";
  const retryable = name === "TimeoutError" || name === "AbortError" || name === "TypeError";
  logVision(provider, 0, name);
  return new VisionHttpError(0, name === "TimeoutError" || name === "AbortError" ? "timeout" : name, retryable);
}
