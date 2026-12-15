/** CompSniper sold lookups a shelf scan may start. Item mode checks the one item. */
export const SHELF_COMP_CAP = 5;

/**
 * How long the phone waits for a scan. The server finishes vision and comps
 * inside this, so a timeout shows the server's message instead of aborting first.
 * Render's proxy allows about 100 seconds.
 */
export const SCAN_TIMEOUT_MS = 90_000;

/** Primary-model retries, backoff, and the fallback model share this budget. */
export const VISION_BUDGET_MS = 64_000;

/** Overload retries on the primary model before the fallback model is used. */
export const VISION_ATTEMPTS = 3;

/** One Gemini call. A multi-photo shelf can be slow without being a 503. Later attempts shrink to whatever the budget has left. */
export const VISION_ATTEMPT_TIMEOUT_MS = 28_000;
