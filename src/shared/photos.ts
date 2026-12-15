/** Longest side after the phone re-encodes a photo. Keeps Gemini requests small and fast. */
export const MAX_PHOTO_EDGE = 1920;

export function isHeic(type: string, name = ""): boolean {
  const mime = type.toLowerCase();
  const file = name.toLowerCase();
  return mime.includes("heic") || mime.includes("heif") || file.endsWith(".heic") || file.endsWith(".heif");
}
