import { isHeic, JPEG_QUALITY, MAX_PHOTO_EDGE } from "../../shared/photos";

export { JPEG_QUALITY, MAX_PHOTO_EDGE };

export async function compressImage(file: File, maxEdge = MAX_PHOTO_EDGE): Promise<string> {
  const bitmap = await loadBitmap(file);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("This phone couldn't prepare the photo.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await canvasToJpeg(canvas);
    if (blob.size < 1000 && Math.max(bitmap.width, bitmap.height) > 400) {
      throw new Error("This phone couldn't prepare the photo. Try the camera button again.");
    }
    const dataUrl = await blobToDataUrl(blob);
    if (!dataUrl.startsWith("data:image/jpeg;base64,")) {
      throw new Error("This phone couldn't prepare the photo. Try the camera button again.");
    }
    return dataUrl;
  } finally {
    bitmap.close();
  }
}

export async function shrinkDataUrl(dataUrl: string, maxEdge = 720): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob();
  return compressImage(new File([blob], "scan.jpg", { type: blob.type || "image/jpeg" }), maxEdge);
}

async function loadBitmap(file: File): Promise<ImageBitmap> {
  const source = isHeic(file.type, file.name) ? await heicToJpeg(file) : file;
  try {
    return await createImageBitmap(source, { imageOrientation: "from-image" });
  } catch {
    if (source !== file) {
      throw new Error("This HEIC photo didn't convert. Use the camera button so the phone saves a JPEG.");
    }
    return decodeWithImageElement(file);
  }
}

async function heicToJpeg(file: File): Promise<Blob> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" }).then((bitmap) => {
      bitmap.close();
      return file;
    });
  } catch {
    try {
      const heic2any = (await import("heic2any")).default;
      const converted = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
      const blob = Array.isArray(converted) ? converted[0] : converted;
      if (!(blob instanceof Blob)) throw new Error("empty");
      return blob;
    } catch {
      throw new Error("This HEIC photo didn't convert. Use the camera button so the phone saves a JPEG.");
    }
  }
}

async function decodeWithImageElement(file: File): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    return await createImageBitmap(image, { imageOrientation: "from-image" });
  } catch {
    throw new Error("This photo format didn't load. Use the camera button so the phone saves a JPEG.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  const attempt = (quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality));
  const usable = (blob: Blob | null): blob is Blob => Boolean(blob && blob.size > 0 && (!blob.type || blob.type === "image/jpeg"));
  return (async () => {
    const first = await attempt(JPEG_QUALITY);
    if (!usable(first)) {
      const second = await attempt(0.72);
      if (usable(second)) return second;
      throw new Error("This phone couldn't prepare the photo. Try the camera button again.");
    }
    if (first.size > 900_000) {
      const smaller = await attempt(0.72);
      if (usable(smaller) && smaller.size < first.size) return smaller;
    }
    return first;
  })();
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("This phone couldn't prepare the photo."));
    reader.readAsDataURL(blob);
  });
}
