/** Longest side after the phone re-encodes a photo. Keeps a shelf shot well under 1MB. */
export const MAX_PHOTO_EDGE = 1600;

/** JPEG quality for that re-encode. A second pass drops this only if the file is still huge. */
export const JPEG_QUALITY = 0.8;

export function isHeic(type: string, name = ""): boolean {
  const mime = type.toLowerCase();
  const file = name.toLowerCase();
  return mime.includes("heic") || mime.includes("heif") || file.endsWith(".heic") || file.endsWith(".heif");
}
