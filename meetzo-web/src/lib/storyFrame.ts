export type StoryFrame = {
  top: number; right: number; bottom: number; left: number;
  rotation: number;
  size: number;
};

export const defaultStoryFrame: StoryFrame = { top: 0, right: 0, bottom: 0, left: 0, rotation: 0, size: 0 };

export function hasStoryFrameEdits(frame: StoryFrame): boolean {
  return Object.values(frame).some(Boolean);
}

export async function cropStoryPhoto(file: File, frame: StoryFrame): Promise<File> {
  if (!hasStoryFrameEdits(frame)) return file;
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const left = Math.floor(width * frame.left / 100);
    const top = Math.floor(height * frame.top / 100);
    const cropWidth = Math.max(1, width - left - Math.floor(width * frame.right / 100));
    const cropHeight = Math.max(1, height - top - Math.floor(height * frame.bottom / 100));
    const limit = frame.size || Math.max(cropWidth, cropHeight);
    const scale = Math.min(1, limit / Math.max(cropWidth, cropHeight));
    const drawWidth = Math.max(1, Math.round(cropWidth * scale));
    const drawHeight = Math.max(1, Math.round(cropHeight * scale));
    const sideways = frame.rotation % 180 !== 0;
    const canvas = document.createElement("canvas");
    canvas.width = sideways ? drawHeight : drawWidth;
    canvas.height = sideways ? drawWidth : drawHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image rendering unavailable");
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(frame.rotation * Math.PI / 180);
    context.drawImage(image, left, top, cropWidth, cropHeight, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not export the photo")), "image/webp", 0.9);
    });
    return new File([blob], "story." + (blob.type === "image/webp" ? "webp" : "png"), { type: blob.type });
  } finally {
    URL.revokeObjectURL(source);
  }
}
