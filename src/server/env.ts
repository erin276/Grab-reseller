import type { Health } from "../shared/health";

export type VisionConfig = {
  provider: "gemini" | "openai";
  model: string;
  apiKey: string;
};

export function visionConfig(): VisionConfig | null {
  const prefer = (process.env.VISION_PROVIDER || "").trim().toLowerCase();
  const gemini = process.env.GEMINI_API_KEY?.trim() || "";
  const openai = process.env.OPENAI_API_KEY?.trim() || "";
  if (prefer === "openai" && openai) {
    return { provider: "openai", apiKey: openai, model: process.env.OPENAI_VISION_MODEL?.trim() || "gpt-4.1-mini" };
  }
  if (gemini && prefer !== "openai") {
    return { provider: "gemini", apiKey: gemini, model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite" };
  }
  if (openai) {
    return { provider: "openai", apiKey: openai, model: process.env.OPENAI_VISION_MODEL?.trim() || "gpt-4.1-mini" };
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
