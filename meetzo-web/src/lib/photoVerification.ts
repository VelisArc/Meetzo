export type PhotoRejectReason =
  | "invalid_file"
  | "low_resolution"
  | "no_face"
  | "multiple_faces"
  | "face_too_small"
  | "blurry"
  | "too_dark"
  | "too_bright"
  | "verification_unavailable";

export interface PhotoVerificationResult {
  ok: boolean;
  reason?: PhotoRejectReason;
  metrics?: {
    faceCount: number;
    faceRatio: number;
    sharpness: number;
    brightness: number;
  };
}

let detectorPromise: Promise<{
  detect: (input: HTMLCanvasElement) => {
    detections: Array<{
      categories?: Array<{ score?: number }>;
      boundingBox?: { originX: number; originY: number; width: number; height: number };
      keypoints?: Array<{ x: number; y: number }>;
    }>;
  };
}> | null = null;

async function getFaceDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const visionPkg = await import("@mediapipe/tasks-vision");
      const filesetResolver = await visionPkg.FilesetResolver.forVisionTasks("/mediapipe/wasm");
      return visionPkg.FaceDetector.createFromOptions(filesetResolver, {
        baseOptions: {
          modelAssetPath: "/mediapipe/blaze_face_short_range.tflite",
        },
        runningMode: "IMAGE",
        minDetectionConfidence: 0.62,
        minSuppressionThreshold: 0.3,
      });
    })().catch((err) => {
      detectorPromise = null;
      throw err;
    });
  }
  return detectorPromise;
}

function loadCanvasFromFile(file: File): Promise<{
  canvas: HTMLCanvasElement;
  origWidth: number;
  origHeight: number;
}> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new Error("Browser environment required"));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      try {
        const origWidth = img.naturalWidth || img.width;
        const origHeight = img.naturalHeight || img.height;
        const maxSide = 640;
        const scale = Math.min(1, maxSide / Math.max(origWidth, origHeight, 1));
        const width = Math.max(1, Math.round(origWidth * scale));
        const height = Math.max(1, Math.round(origHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Canvas unavailable");
        ctx.drawImage(img, 0, 0, width, height);
        resolve({ canvas, origWidth, origHeight });
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Unable to decode image"));
    };
    img.src = url;
  });
}

function computeRegionQuality(
  canvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): { sharpness: number; brightness: number } {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { sharpness: 0, brightness: 0 };

  const x0 = Math.max(0, Math.floor(rx));
  const y0 = Math.max(0, Math.floor(ry));
  const x1 = Math.min(canvas.width, Math.ceil(rx + rw));
  const y1 = Math.min(canvas.height, Math.ceil(ry + rh));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 8 || h < 8) return { sharpness: 0, brightness: 0 };

  const { data } = ctx.getImageData(x0, y0, w, h);
  const gray = new Float32Array(w * h);
  let sumLuma = 0;

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const y = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    gray[i] = y;
    sumLuma += y;
  }

  const brightness = sumLuma / (w * h);

  // Laplacian variance measures high-frequency edge sharpness inside the region.
  let lapSum = 0;
  let lapSqSum = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      lapSum += lap;
      lapSqSum += lap * lap;
      count++;
    }
  }

  if (count === 0) return { sharpness: 0, brightness };
  const meanLap = lapSum / count;
  const variance = Math.max(0, lapSqSum / count - meanLap * meanLap);
  return { sharpness: variance, brightness };
}

/**
 * Verifies a newly selected profile photo on the client BEFORE uploading:
 * 1) minimum resolution
 * 2) exactly 1 clear human face (MediaPipe BlazeFace)
 * 3) face not too small / distant / clipped
 * 4) face not too dark or blown out (Luma Y)
 * 5) face sharp enough / not blurry (Laplacian variance)
 */
export async function verifyProfilePhoto(file: File): Promise<PhotoVerificationResult> {
  if (!file || !file.type.startsWith("image/")) {
    return { ok: false, reason: "invalid_file" };
  }

  let canvas: HTMLCanvasElement;
  let origWidth: number;
  let origHeight: number;
  try {
    const loaded = await loadCanvasFromFile(file);
    canvas = loaded.canvas;
    origWidth = loaded.origWidth;
    origHeight = loaded.origHeight;
  } catch {
    return { ok: false, reason: "invalid_file" };
  }

  if (origWidth < 200 || origHeight < 200) {
    return { ok: false, reason: "low_resolution" };
  }

  // Global brightness check first before face inference
  const whole = computeRegionQuality(canvas, 0, 0, canvas.width, canvas.height);
  if (whole.brightness < 28) {
    return { ok: false, reason: "too_dark", metrics: { faceCount: 0, faceRatio: 0, sharpness: whole.sharpness, brightness: whole.brightness } };
  }
  if (whole.brightness > 242) {
    return { ok: false, reason: "too_bright", metrics: { faceCount: 0, faceRatio: 0, sharpness: whole.sharpness, brightness: whole.brightness } };
  }

  let detections: ReturnType<Awaited<ReturnType<typeof getFaceDetector>>["detect"]>["detections"];
  try {
    const detector = await getFaceDetector();
    detections = detector.detect(canvas).detections || [];
  } catch (err) {
    console.error("MediaPipe FaceDetector initialization/inference error:", err);
    return { ok: false, reason: "verification_unavailable" };
  }

  const confidentFaces = detections.filter((d) => (d.categories?.[0]?.score ?? 0) >= 0.62 && d.boundingBox);

  if (confidentFaces.length === 0) {
    return { ok: false, reason: "no_face", metrics: { faceCount: 0, faceRatio: 0, sharpness: whole.sharpness, brightness: whole.brightness } };
  }

  if (confidentFaces.length > 1) {
    return { ok: false, reason: "multiple_faces", metrics: { faceCount: confidentFaces.length, faceRatio: 0, sharpness: whole.sharpness, brightness: whole.brightness } };
  }

  const face = confidentFaces[0]!;
  const box = face.boundingBox!;
  const widthRatio = box.width / Math.max(1, canvas.width);
  const heightRatio = box.height / Math.max(1, canvas.height);
  const faceRatio = Math.min(widthRatio, heightRatio);

  if (widthRatio < 0.12 || heightRatio < 0.12) {
    return { ok: false, reason: "face_too_small", metrics: { faceCount: 1, faceRatio, sharpness: whole.sharpness, brightness: whole.brightness } };
  }

  // Ensure eyes/nose landmarks stay inside visible frame (not cut off / masked half-face)
  const corePoints = (face.keypoints || []).slice(0, 4);
  if (corePoints.length >= 3) {
    const allVisible = corePoints.every((pt) => pt.x >= 0.01 && pt.x <= 0.99 && pt.y >= 0.01 && pt.y <= 0.99);
    if (!allVisible) {
      return { ok: false, reason: "no_face", metrics: { faceCount: 1, faceRatio, sharpness: whole.sharpness, brightness: whole.brightness } };
    }
  }

  const faceQuality = computeRegionQuality(canvas, box.originX, box.originY, box.width, box.height);
  if (faceQuality.brightness < 34) {
    return { ok: false, reason: "too_dark", metrics: { faceCount: 1, faceRatio, sharpness: faceQuality.sharpness, brightness: faceQuality.brightness } };
  }
  if (faceQuality.brightness > 238) {
    return { ok: false, reason: "too_bright", metrics: { faceCount: 1, faceRatio, sharpness: faceQuality.sharpness, brightness: faceQuality.brightness } };
  }
  if (faceQuality.sharpness < 45) {
    return { ok: false, reason: "blurry", metrics: { faceCount: 1, faceRatio, sharpness: faceQuality.sharpness, brightness: faceQuality.brightness } };
  }

  return {
    ok: true,
    metrics: {
      faceCount: 1,
      faceRatio,
      sharpness: faceQuality.sharpness,
      brightness: faceQuality.brightness,
    },
  };
}
