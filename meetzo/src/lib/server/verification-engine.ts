import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";

import ffmpegPath from "ffmpeg-static";
import sharp from "sharp";

type VerificationProcessResult = {
  success: boolean;
  message: string;
  bestDistance: number | null;
  avatarDataUrl?: string | null;
};

const maxPhotoBytes = 8 * 1024 * 1024;
const maxVideoBytes = 20 * 1024 * 1024;
const signatureSize = 36;
const similarityThreshold = 0.28;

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

function centerCrop(width: number, height: number) {
  const edge = Math.max(1, Math.min(width, height));

  return {
    left: Math.max(0, Math.floor((width - edge) / 2)),
    top: Math.max(0, Math.floor((height - edge) / 2)),
    width: edge,
    height: edge,
  };
}

async function buildSignature(input: Buffer) {
  const image = sharp(input).rotate();
  const metadata = await image.metadata();
  const width = metadata.width ?? signatureSize;
  const height = metadata.height ?? signatureSize;
  const crop = centerCrop(width, height);
  const raw = await image
    .extract(crop)
    .resize(signatureSize, signatureSize, { fit: "cover" })
    .grayscale()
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

async function extractVideoFrames(videoPath: string, outputDirectory: string) {
  const executablePath = ffmpegPath ?? "";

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
      "fps=1.25,scale=480:360:force_original_aspect_ratio=increase,crop=360:360",
      "-frames:v",
      "4",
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
    };
  }

  if (!photoFile.type.startsWith("image/")) {
    return {
      success: false,
      message: "Use a valid image file for the verification photo.",
      bestDistance: null,
    };
  }

  if (!videoFile.type.startsWith("video/")) {
    return {
      success: false,
      message: "Use a valid recorded video file for verification.",
      bestDistance: null,
    };
  }

  if (photoFile.size > maxPhotoBytes) {
    return {
      success: false,
      message: "Photo file is too large. Keep it under 8 MB.",
      bestDistance: null,
    };
  }

  if (videoFile.size > maxVideoBytes) {
    return {
      success: false,
      message: "Video file is too large. Keep the clip short and under 20 MB.",
      bestDistance: null,
    };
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

    try {
      photoSignature = await buildSignature(photoBuffer);
    } catch {
      return {
        success: false,
        message: "Photo format could not be read. Use a clear JPG, PNG, or WebP image.",
        bestDistance: null,
      };
    }

    const framePaths = await extractVideoFrames(videoPath, frameDirectory);

    let bestDistance = Number.POSITIVE_INFINITY;

    for (const framePath of framePaths) {
      const frameBuffer = await fs.readFile(framePath);
      let frameSignature: Buffer;

      try {
        frameSignature = await buildSignature(frameBuffer);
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
      };
    }

    if (bestDistance > similarityThreshold) {
      return {
        success: false,
        message: "Photo and live clip did not match closely enough. Keep your face centered and try again.",
        bestDistance,
      };
    }

    return {
      success: true,
      message: "Cloud verification matched your photo with the live clip.",
      bestDistance,
      avatarDataUrl: await createAvatarDataUrl(photoBuffer),
    };
  } finally {
    await fs.rm(workingDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}
