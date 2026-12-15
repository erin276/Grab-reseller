import { describe, expect, it } from "vitest";
import { defaultSettings } from "../shared/defaults";
import { isHeic } from "../shared/photos";
import { geminiFallbackModel } from "./env";
import {
  buildPrompt,
  identifyWithRetry,
  jpegMagic,
  parseBox,
  parseVisionPayload,
  visionBackoffMs,
  visionErrorDetail,
  VisionHttpError,
  visionRetryable,
} from "./vision";

describe("parseVisionPayload", () => {
  it("reads a shelf item, including a box on the photo", () => {
    const items = parseVisionPayload(
      `\`\`\`json
{"items":[{"title":"Kind of Blue","searchQuery":"Kind of Blue Miles Davis CD","category":"cd","brand":"","itemType":"CD","size":"","material":"","era":"1959","position":"top shelf, 2nd from left","imageIndex":0,"box":[10,20,8,30],"couldClear":true,"guessSoldPrice":18,"why":"Classic jazz CD","matchTokens":["kind","blue","davis"]}]}
\`\`\``,
      1,
    );
    expect(items).toHaveLength(1);
    expect(items[0].category).toBe("cd");
    expect(items[0].position).toBe("top shelf, 2nd from left");
    expect(items[0].box).toEqual({ x: 0.1, y: 0.2, w: 0.08, h: 0.3 });
    expect(items[0].couldClear).toBe(true);
    expect(items[0].needsCloser).toBe(false);
  });

  it("keeps a named shelf item when couldClear is false, and flags an unreadable spine", () => {
    const items = parseVisionPayload(
      JSON.stringify({
        items: [
          {
            title: "Dune",
            searchQuery: "Dune Frank Herbert",
            category: "book",
            position: "top shelf, 2nd from left",
            couldClear: "false",
            needsCloser: false,
            guessSoldPrice: 14,
          },
          {
            title: "",
            position: "bottom shelf, far right",
            needsCloser: "true",
          },
        ],
      }),
      1,
    );
    expect(items).toHaveLength(2);
    expect(items[0].couldClear).toBe(false);
    expect(items[0].needsCloser).toBe(false);
    expect(items[1].needsCloser).toBe(true);
    expect(items[1].title).toBe("Unreadable item");
    expect(items[1].position).toBe("bottom shelf, far right");
  });
});

describe("shelf prompt", () => {
  it("asks for spines and brands from a distance and does not drop the scan when some are blurry", () => {
    const prompt = buildPrompt("shelf", 2, defaultSettings(), 2);
    expect(prompt).toMatch(/spine/i);
    expect(prompt).toMatch(/needsCloser/);
    expect(prompt).toMatch(/author/i);
    expect(prompt).not.toMatch(/Omit spines/);
  });
});

describe("vision errors", () => {
  it("treats overload statuses as retryable and a bad photo as final", () => {
    expect(visionRetryable(503, "unavailable")).toBe(true);
    expect(visionRetryable(500, "internal")).toBe(true);
    expect(visionRetryable(429, "rate limit")).toBe(true);
    expect(visionRetryable(400, "Request contains an invalid argument")).toBe(false);
    expect(visionRetryable(400, "Resource exhausted, try again")).toBe(true);
  });

  it("logs the Gemini message and redacts a key", () => {
    const detail = visionErrorDetail(
      400,
      JSON.stringify({ error: { message: "invalid image, key=AIzaXXXXXXXXXX in the url" } }),
    );
    expect(detail).toContain("invalid image");
    expect(detail).not.toContain("AIza");
  });

  it("recognizes a JPEG payload and a HEIC file name", () => {
    expect(jpegMagic("/9j/4AAQSkZJRgABAQAAAQABAAD/")).toBe(true);
    expect(jpegMagic("aaaa")).toBe(false);
    expect(isHeic("", "IMG_2043.HEIC")).toBe(true);
    expect(isHeic("image/jpeg", "photo.jpg")).toBe(false);
  });
});

describe("vision backoff", () => {
  it("grows exponentially and adds jitter", () => {
    expect(visionBackoffMs(1, () => 0)).toBe(800);
    expect(visionBackoffMs(2, () => 0)).toBe(1600);
    expect(visionBackoffMs(2, () => 0.5)).toBe(1800);
    expect(visionBackoffMs(2, () => 0.5)).toBeGreaterThan(visionBackoffMs(1, () => 0));
  });

  it("retries a 503 three times, then uses the fallback model", async () => {
    const calls: string[] = [];
    const waits: number[] = [];
    let clock = 0;
    const result = await identifyWithRetry({
      model: "gemini-3.5-flash-lite",
      fallbackModel: "gemini-3.6-flash",
      budgetMs: 60_000,
      attempts: 3,
      now: () => clock,
      random: () => 0,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
      log: () => undefined,
      call: async (model) => {
        calls.push(model);
        if (model === "gemini-3.5-flash-lite") throw new VisionHttpError(503, "high demand", true);
        return "{\"items\":[]}";
      },
    });
    expect(calls).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-3.6-flash",
    ]);
    expect(waits).toEqual([800, 1600]);
    expect(result.model).toBe("gemini-3.6-flash");
  });

  it("does not fall back when the photo itself is rejected", async () => {
    const calls: string[] = [];
    await expect(
      identifyWithRetry({
        model: "gemini-3.5-flash-lite",
        fallbackModel: "gemini-3.6-flash",
        budgetMs: 60_000,
        now: () => 0,
        sleep: async () => undefined,
        log: () => undefined,
        call: async (model) => {
          calls.push(model);
          throw new VisionHttpError(400, "Request contains an invalid argument", false);
        },
      }),
    ).rejects.toBeInstanceOf(VisionHttpError);
    expect(calls).toEqual(["gemini-3.5-flash-lite"]);
  });
});

describe("gemini fallback model", () => {
  it("defaults to a stable vision model other than flash-lite", () => {
    const previous = process.env.GEMINI_FALLBACK_MODEL;
    delete process.env.GEMINI_FALLBACK_MODEL;
    try {
      expect(geminiFallbackModel("gemini-3.5-flash-lite")).toBe("gemini-3.6-flash");
      expect(geminiFallbackModel("gemini-3.6-flash")).toBeNull();
      process.env.GEMINI_FALLBACK_MODEL = "gemini-3.8-flash";
      expect(geminiFallbackModel("gemini-3.5-flash-lite")).toBe("gemini-3.8-flash");
      process.env.GEMINI_FALLBACK_MODEL = "gemini-3.5-flash-lite";
      expect(geminiFallbackModel("gemini-3.5-flash-lite")).toBeNull();
    } finally {
      if (previous == null) delete process.env.GEMINI_FALLBACK_MODEL;
      else process.env.GEMINI_FALLBACK_MODEL = previous;
    }
  });
});

describe("parseBox", () => {
  it("drops a box that is too small to point at", () => {
    expect(parseBox([0, 0, 0, 0])).toBeNull();
  });
});
