export type Health = {
  ok: true;
  passwordRequired: boolean;
  vision: {
    configured: boolean;
    provider: "gemini" | "openai" | null;
    model: string | null;
  };
  sold: {
    provider: "compsniper" | "soldcomps" | "page-fallback";
    keyConfigured: boolean;
  };
  ebay: { configured: boolean };
  etsy: { configured: boolean };
  poshmark: { configured: true };
};
