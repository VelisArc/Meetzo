export type StoryPhotoFilter = "original" | "warm" | "vivid" | "cool" | "mono" | "fade";

export type StoryFrame = {
  top: number;
  right: number;
  bottom: number;
  left: number;
  rotation: number;
  size: number;
  filter?: StoryPhotoFilter;
};

export const defaultStoryFrame: StoryFrame = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  rotation: 0,
  size: 0,
  filter: "original",
};

export const STORY_FILTER_CSS: Record<StoryPhotoFilter, string> = {
  original: "none",
  warm: "sepia(0.32) saturate(1.25) brightness(1.03)",
  vivid: "saturate(1.42) contrast(1.08)",
  cool: "hue-rotate(-14deg) saturate(1.1) brightness(1.02)",
  mono: "grayscale(1) contrast(1.08)",
  fade: "contrast(0.86) brightness(1.06) saturate(0.8)",
};

export function hasStoryFrameEdits(frame: StoryFrame): boolean {
  return Boolean(
    frame.top ||
      frame.right ||
      frame.bottom ||
      frame.left ||
      frame.rotation ||
      frame.size ||
      (frame.filter && frame.filter !== "original")
  );
}

const MAX_EXPORT_DIMENSION = 1920;

export async function cropStoryPhoto(file: File, frame: StoryFrame): Promise<File> {
  const normalizedType = file.type.toLowerCase().split(";")[0];
  const needsWebSafeReencode = !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(normalizedType);
  const edited = hasStoryFrameEdits(frame);
  if (!edited && !needsWebSafeReencode && file.size <= 4 * 1024 * 1024) {
    return file;
  }

  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const left = Math.floor((width * frame.left) / 100);
    const top = Math.floor((height * frame.top) / 100);
    const cropWidth = Math.max(1, width - left - Math.floor((width * frame.right) / 100));
    const cropHeight = Math.max(1, height - top - Math.floor((height * frame.bottom) / 100));
    const requestedLimit = frame.size > 0 ? frame.size : MAX_EXPORT_DIMENSION;
    const limit = Math.min(MAX_EXPORT_DIMENSION, Math.max(cropWidth, cropHeight) < requestedLimit ? Math.max(cropWidth, cropHeight) : requestedLimit);
    const scale = Math.min(1, limit / Math.max(cropWidth, cropHeight));
    const drawWidth = Math.max(1, Math.round(cropWidth * scale));
    const drawHeight = Math.max(1, Math.round(cropHeight * scale));
    const sideways = frame.rotation % 180 !== 0;
    const canvas = document.createElement("canvas");
    canvas.width = sideways ? drawHeight : drawWidth;
    canvas.height = sideways ? drawWidth : drawHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image rendering unavailable");
    const cssFilter = STORY_FILTER_CSS[frame.filter || "original"];
    if ("filter" in context && cssFilter !== "none") {
      context.filter = cssFilter;
    }
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((frame.rotation * Math.PI) / 180);
    context.drawImage(image, left, top, cropWidth, cropHeight, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);

    const exportBlob = (mime: string, quality: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob((result) => resolve(result), mime, quality));

    const blob = (await exportBlob("image/webp", 0.9)) || (await exportBlob("image/jpeg", 0.92));
    if (!blob) throw new Error("Could not export the photo");
    const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
    return new File([blob], `story.${ext}`, { type: blob.type || "image/jpeg" });
  } finally {
    URL.revokeObjectURL(source);
  }
}
