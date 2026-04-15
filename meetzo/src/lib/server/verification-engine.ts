import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";

type VerificationProcessResult = {
  success: boolean;
  message: string;
  bestDistance: number | null;
  avatarDataUrl?: string | null;
  verificationMethod: string;
};

const maxPhotoBytes = 8 * 1024 * 1024;
const maxVideoBytes = 20 * 1024 * 1024;
const signatureSize = 36;
const similarityThreshold = 0.28;
const externalVerificationTimeoutMs = 45_000;

async function bufferFromFile(file: File) {
  return Buffer.from(await file.arrayBuffer());
}

async function createWorkingDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), "meetzo-verify-"));
}

function getVideoFileExtension(file: File) {
  const fileName = file.name.toLowerCase();

  if (fileName.endsWith(".mp4")) {
    return "mp4";
  }

  if (fileName.endsWith(".mov")) {
    return "mov";
  }

  if (fileName.endsWith(".ogv") || fileName.endsWith(".ogg")) {
    return "ogv";
  }

  if (file.type.includes("mp4")) {
    return "mp4";
  }

  if (file.type.includes("quicktime")) {
    return "mov";
  }

  if (file.type.includes("ogg")) {
    return "ogv";
  }

  return "webm";
}

function createVerificationMethodLabel(fallback: string) {
  return process.env.FACE_VERIFICATION_PROVIDER?.trim() || fallback;
}

async function loadSharp() {
  const sharpModule = await import("sharp");
  return sharpModule.default;
}

async function loadFfmpegPath() {
  const ffmpegModule = await import("ffmpeg-static");
  return ffmpegModule.default ?? "";
}

async function normalizeStillImageBuffer(input: Buffer) {
  const sharp = await loadSharp();

  return sharp(input, { animated: true, failOn: "none" })
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize(1600, 1600, {
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}

async function buildSignature(input: Buffer) {
  const sharp = await loadSharp();
  const raw = await sharp(input)
    .resize(signatureSize, signatureSize, {
      fit: "cover",
      position: "attention",
    })
    .grayscale()
    .normalise()
    .raw()
    .toBuffer();

  return raw;
}

function calculateDistance(a: Buffer, b: Buffer) {
  if (a.length !== b.length || a.length === 0) {
    return 1;
  }

  let sum = 0;

  for (let index = 0; index < a.length; index += 1) {
    const delta = Math.abs(a[index] - b[index]) / 255;
    sum += delta * delta;
  }

  return Math.sqrt(sum / a.length);
}

async function createAvatarDataUrl(photoBuffer: Buffer) {
  const sharp = await loadSharp();
  const avatarBuffer = await sharp(photoBuffer)
    .rotate()
    .resize(520, 520, {
      fit: "cover",
      position: "attention",
    })
    .jpeg({ quality: 76, mozjpeg: true })
    .toBuffer();

  return `data:image/jpeg;base64,${avatarBuffer.toString("base64")}`;
}

async function verifyWithConfiguredProvider(photoFile: File, videoFile: File): Promise<VerificationProcessResult | null> {
  const endpoint = process.env.FACE_VERIFICATION_ENDPOINT?.trim();

  if (!endpoint) {
    return null;
  }

  const formData = new FormData();
  formData.set("photo", photoFile);
  formData.set("video", videoFile);

  const headers = new Headers();
  const apiKey = process.env.FACE_VERIFICATION_API_KEY?.trim();

  if (apiKey) {
    headers.set("x-api-key", apiKey);
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), externalVerificationTimeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: formData,
      signal: controller.signal,
      cache: "no-store",
    });

    const data = (await response.json().catch(() => null)) as
      | {
          success?: boolean;
          message?: string;
          avatarDataUrl?: string | null;
          bestDistance?: number | null;
          confidence?: number | null;
          verificationMethod?: string;
        }
      | null;

    if (!response.ok || typeof data?.success !== "boolean") {
      throw new Error(data?.message || "The face verification service returned an invalid response.");
    }

    const bestDistance = Number.isFinite(Number(data.bestDistance ?? data.confidence))
      ? Number(data.bestDistance ?? data.confidence)
      : null;

    return {
      success: data.success,
      message: data.message || (data.success ? "Cloud verification completed." : "Cloud verification did not pass."),
      bestDistance,
      avatarDataUrl: typeof data.avatarDataUrl === "string" ? data.avatarDataUrl : null,
      verificationMethod:
        typeof data.verificationMethod === "string" && data.verificationMethod.trim()
          ? data.verificationMethod
          : createVerificationMethodLabel("external_face_verification"),
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("The face verification service took too long to respond. Please try again.");
    }

    throw new Error(error instanceof Error ? error.message : "The face verification service is unavailable.");
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function extractVideoFrames(videoPath: string, outputDirectory: string) {
  const executablePath = await loadFfmpegPath();

  if (!executablePath) {
    throw new Error("FFmpeg binary is unavailable on this server.");
  }

  await new Promise<void>((resolve, reject) => {
    const child = spawn(executablePath, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      videoPath,
      "-vf",
      "fps=1.4,scale=560:560:force_original_aspect_ratio=increase,crop=480:480",
      "-frames:v",
      "5",
      path.join(outputDirectory, "frame-%02d.jpg"),
    ]);

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error("Unable to read the recorded video. Please record a fresh clip."));
    });
  });

  const entries = await fs.readdir(outputDirectory);
  const framePaths = entries
    .filter((entry) => entry.startsWith("frame-"))
    .map((entry) => path.join(outputDirectory, entry))
    .sort();

  if (framePaths.length === 0) {
    throw new Error("No usable video frames were found. Please record a clearer clip.");
  }

  return framePaths;
}

export async function verifyIdentityFiles(photoFile: File, videoFile: File): Promise<VerificationProcessResult> {
  if (photoFile.size === 0 || videoFile.size === 0) {
    return {
      success: false,
      message: "Photo and video files are required.",
      bestDistance: null,
      verificationMethod: createVerificationMethodLabel("local_media_similarity"),
    };
  }

  if (!photoFile.type.startsWith("image/")) {
    return {
      success: false,
      message: "Use a valid image file for the verification photo.",
      bestDistance: null,
      verificationMethod: createVerificationMethodLabel("local_media_similarity"),
    };
  }

  if (!videoFile.type.startsWith("video/")) {
    return {
      success: false,
      message: "Use a valid recorded video file for verification.",
      bestDistance: null,
      verificationMethod: createVerificationMethodLabel("local_media_similarity"),
    };
  }

  if (photoFile.size > maxPhotoBytes) {
    return {
      success: false,
      message: "Photo file is too large. Keep it under 8 MB.",
      bestDistance: null,
      verificationMethod: createVerificationMethodLabel("local_media_similarity"),
    };
  }

  if (videoFile.size > maxVideoBytes) {
    return {
      success: false,
      message: "Video file is too large. Keep the clip short and under 20 MB.",
      bestDistance: null,
      verificationMethod: createVerificationMethodLabel("local_media_similarity"),
    };
  }

  const providerResult = await verifyWithConfiguredProvider(photoFile, videoFile);

  if (providerResult) {
    return providerResult;
  }

  const workingDirectory = await createWorkingDirectory();
  const photoPath = path.join(workingDirectory, "photo");
  const videoPath = path.join(workingDirectory, `video.${getVideoFileExtension(videoFile)}`);
  const frameDirectory = path.join(workingDirectory, "frames");

  try {
    await fs.mkdir(frameDirectory, { recursive: true });

    const photoBuffer = await bufferFromFile(photoFile);
    const videoBuffer = await bufferFromFile(videoFile);

    await fs.writeFile(photoPath, photoBuffer);
    await fs.writeFile(videoPath, videoBuffer);

    let photoSignature: Buffer;
    let normalizedPhotoBuffer: Buffer;

    try {
      normalizedPhotoBuffer = await normalizeStillImageBuffer(photoBuffer);
      photoSignature = await buildSignature(normalizedPhotoBuffer);
    } catch {
      return {
        success: false,
        message: "Photo could not be prepared for verification. Use a clear JPG, PNG, WebP, or a standard phone photo and try again.",
        bestDistance: null,
        verificationMethod: createVerificationMethodLabel("local_media_similarity"),
      };
    }

    const framePaths = await extractVideoFrames(videoPath, frameDirectory);

    let bestDistance = Number.POSITIVE_INFINITY;

    for (const framePath of framePaths) {
      const frameBuffer = await fs.readFile(framePath);
      let frameSignature: Buffer;

      try {
        frameSignature = await buildSignature(await normalizeStillImageBuffer(frameBuffer));
      } catch {
        continue;
      }

      bestDistance = Math.min(bestDistance, calculateDistance(photoSignature, frameSignature));

      if (bestDistance <= similarityThreshold * 0.72) {
        break;
      }
    }

    if (!Number.isFinite(bestDistance)) {
      return {
        success: false,
        message: "Verification comparison could not be completed. Please try again.",
        bestDistance: null,
        verificationMethod: createVerificationMethodLabel("local_media_similarity"),
      };
    }

    if (bestDistance > similarityThreshold) {
      return {
        success: false,
        message: "Photo and live clip did not match closely enough. Keep your face centered and try again.",
        bestDistance,
        verificationMethod: createVerificationMethodLabel("local_media_similarity"),
      };
    }

    return {
      success: true,
      message: "Cloud verification matched your photo with the live clip.",
      bestDistance,
      avatarDataUrl: await createAvatarDataUrl(normalizedPhotoBuffer),
      verificationMethod: createVerificationMethodLabel("local_media_similarity"),
    };
  } finally {
    await fs.rm(workingDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}
