import { describe, expect, it } from "vitest";
import { isHeic } from "../shared/photos";
import { jpegMagic, parseBox, parseVisionPayload, visionErrorDetail, visionRetryable } from "./vision";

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
  });
});

describe("vision errors", () => {
  it("retries transient statuses once and keeps a bad photo as final", () => {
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

describe("parseBox", () => {
  it("drops a box that is too small to point at", () => {
    expect(parseBox([0, 0, 0, 0])).toBeNull();
  });
});
