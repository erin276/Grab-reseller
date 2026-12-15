import type { Health } from "../shared/health";

/**
 * Stable Gemini model with image input and text output.
 * Chosen from the Gemini API model docs (December 2026): `gemini-3.6-flash` is a
 * stable generateContent model, separate from `gemini-3.5-flash-lite`.
 * `gemini-2.5-flash` is not used — the API routes that id to flash-lite, so a
 * 503 on the primary model would hit the same overloaded pool.
 * GEMINI_API_KEY was not available here to call models.list; override with
 * GEMINI_FALLBACK_MODEL if the account's model list differs.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.6-flash";

export type VisionConfig = {
  provider: "gemini" | "openai";
  model: string;
  fallbackModel: string | null;
  apiKey: string;
};

export function geminiFallbackModel(primary: string): string | null {
  const configured = process.env.GEMINI_FALLBACK_MODEL?.trim();
  const fallback = configured || DEFAULT_GEMINI_FALLBACK_MODEL;
  if (!fallback || fallback === primary) return null;
  return fallback;
}

export function visionConfig(): VisionConfig | null {
  const prefer = (process.env.VISION_PROVIDER || "").trim().toLowerCase();
  const gemini = process.env.GEMINI_API_KEY?.trim() || "";
  const openai = process.env.OPENAI_API_KEY?.trim() || "";
  if (prefer === "openai" && openai) {
    return {
      provider: "openai",
      apiKey: openai,
      model: process.env.OPENAI_VISION_MODEL?.trim() || "gpt-4.1-mini",
      fallbackModel: null,
    };
  }
  if (gemini && prefer !== "openai") {
    const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
    return { provider: "gemini", apiKey: gemini, model, fallbackModel: geminiFallbackModel(model) };
  }
  if (openai) {
    return {
      provider: "openai",
      apiKey: openai,
      model: process.env.OPENAI_VISION_MODEL?.trim() || "gpt-4.1-mini",
      fallbackModel: null,
    };
  }
  return null;
}

export function getHealth(): Health {
  const vision = visionConfig();
  return {
    ok: true,
    passwordRequired: Boolean(process.env.APP_PASSWORD),
    vision: vision
      ? { configured: true, provider: vision.provider, model: vision.model }
      : { configured: false, provider: null, model: null },
    sold: {
      provider: process.env.COMPSNIPER_API_KEY?.trim()
        ? "compsniper"
        : process.env.SOLDCOMPS_API_KEY?.trim()
          ? "soldcomps"
          : "page-fallback",
      keyConfigured: Boolean(process.env.COMPSNIPER_API_KEY?.trim() || process.env.SOLDCOMPS_API_KEY?.trim()),
    },
    ebay: {
      configured: Boolean(
        process.env.COMPSNIPER_API_KEY?.trim() || (process.env.EBAY_CLIENT_ID?.trim() && process.env.EBAY_CLIENT_SECRET?.trim()),
      ),
    },
    etsy: { configured: Boolean(process.env.ETSY_KEYSTRING?.trim() && process.env.ETSY_SHARED_SECRET?.trim()) },
    poshmark: { configured: true },
  };
}
