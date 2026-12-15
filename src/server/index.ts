import "dotenv/config";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { stream } from "hono/streaming";
import { sanitizeMoney, sanitizeSettings } from "../shared/defaults";
import type { MarketName, Mode, QuoteRequest } from "../shared/types";
import { fetchMarket } from "./competition";
import { getHealth } from "./env";
import { UserFacingError } from "./errors";
import { passwordOk } from "./password";
import { runQuote, runScan } from "./scan";
import { parseDataUrl, type InImage } from "./vision";

const app = new Hono();
const hits = new Map<string, number[]>();

function clientIp(forwarded: string | undefined): string {
  return (forwarded || "").split(",")[0]?.trim().slice(0, 80) || "local";
}

function limited(ip: string, kind: string, max: number): boolean {
  const key = `${kind}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((stamp) => now - stamp < 60_000);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

app.use("/api/*", async (c, next) => {
  const length = Number(c.req.header("content-length") || 0);
  if (length > 12_000_000) {
    return c.json(
      { error: "too_large", message: "Those photos are too big. Retake them so the phone can shrink them." },
      413,
    );
  }
  if (c.req.path === "/api/health") return next();
  if (!passwordOk(c.req.header("x-grab-password"))) {
    return c.json({ error: "password", message: "This Grab server needs its password." }, 401);
  }
  return next();
});

app.get("/api/health", (c) => c.json(getHealth()));

function imagesFrom(input: unknown): InImage[] {
  if (!Array.isArray(input) || input.length === 0) throw new UserFacingError("Add at least one photo.", 400);
  if (input.length > 4) throw new UserFacingError("Use up to 4 photos so the scan stays fast.", 400);
  return input.map((entry) => {
    const image = parseDataUrl(String(entry));
    if (!image) throw new UserFacingError("One of the photos wasn't a JPEG, PNG, or WebP.", 400);
    return image;
  });
}

app.post("/api/scan", async (c) => {
  if (limited(clientIp(c.req.header("x-forwarded-for")), "scan", 20)) {
    return c.json({ error: "rate", message: "Slow down a second and try that scan again." }, 429);
  }
  const body = (await c.req.json()) as { mode?: Mode; images?: unknown; purchasePrice?: unknown; settings?: unknown };
  const mode = body.mode === "item" ? "item" : body.mode === "shelf" ? "shelf" : null;
  if (!mode) throw new UserFacingError("Choose a shelf scan or a single item.", 400);
  const images = imagesFrom(body.images);
  const purchasePrice = sanitizeMoney(body.purchasePrice, 0);
  const settings = sanitizeSettings(body.settings);
  c.header("Content-Type", "application/x-ndjson; charset=utf-8");
  c.header("Cache-Control", "no-cache, no-transform");
  c.header("X-Accel-Buffering", "no");
  return stream(c, async (output) => {
    const write = async (value: unknown) => {
      await output.write(`${JSON.stringify(value)}\n`);
    };
    try {
      const result = await runScan({
        mode,
        images,
        purchasePrice,
        settings,
        signal: c.req.raw.signal,
        onProgress: (phase) => write({ phase }),
      });
      await write({ phase: "done", result });
    } catch (error) {
      if (error instanceof UserFacingError) {
        await write({ error: "scan", message: error.message });
        return;
      }
      console.error(error);
      await write({ error: "scan", message: "Something went wrong. Try the photo again." });
    }
  });
});

app.post("/api/quote", async (c) => {
  if (limited(clientIp(c.req.header("x-forwarded-for")), "scan", 20)) {
    return c.json({ error: "rate", message: "Slow down a second and try that item again." }, 429);
  }
  const body = (await c.req.json()) as QuoteRequest;
  return c.json({ item: await runQuote(body) });
});

app.post("/api/competition", async (c) => {
  if (limited(clientIp(c.req.header("x-forwarded-for")), "competition", 180)) {
    return c.json({ error: "rate", message: "Listing counts are paused for a minute." }, 429);
  }
  const body = (await c.req.json()) as {
    source?: MarketName;
    query?: string;
    brand?: string;
    size?: string;
    matchTokens?: unknown;
  };
  const source = body.source;
  if (source !== "ebay" && source !== "poshmark" && source !== "etsy") {
    throw new UserFacingError("Unknown marketplace.", 400);
  }
  const snapshot = await fetchMarket(source, {
    query: String(body.query || ""),
    brand: String(body.brand || ""),
    size: String(body.size || ""),
    matchTokens: Array.isArray(body.matchTokens) ? body.matchTokens.map((token) => String(token)).slice(0, 6) : [],
  });
  return c.json(snapshot);
});

app.all("/api/*", (c) => c.json({ error: "not_found", message: "Unknown API route." }, 404));

app.onError((error, c) => {
  if (error instanceof UserFacingError) return c.json({ error: "scan", message: error.message }, error.status);
  if (error instanceof SyntaxError) return c.json({ error: "bad_json", message: "The scan request was incomplete." }, 400);
  console.error(error);
  return c.json({ error: "server", message: "Something went wrong. Try the photo again." }, 500);
});

if (process.env.NODE_ENV === "production") {
  const clientDir = join(process.cwd(), "dist/client");
  app.use("/*", serveStatic({ root: clientDir }));
  app.get("*", (c) => {
    const htmlPath = join(clientDir, "index.html");
    if (!existsSync(htmlPath)) return c.text("The app hasn't been built yet. Run npm run build.", 500);
    return c.html(readFileSync(htmlPath, "utf8"));
  });
}

const port = Number(process.env.PORT || 8787);
const health = getHealth();
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
  console.log(`Grab listening on http://localhost:${info.port}`);
  console.log(
    `Vision: ${health.vision.configured ? `${health.vision.provider} (${health.vision.model})` : "NOT CONFIGURED"}`,
  );
  console.log(`Sold comps: ${health.sold.provider}`);
  console.log(
    `Active listings: eBay ${health.ebay.configured ? "on" : "off"}, Etsy ${health.etsy.configured ? "on" : "off"}, Poshmark on`,
  );
});
