import { promises as fs } from "fs";
import os from "os";
import path from "path";

const draftRootDirectory = path.join(os.tmpdir(), "meetzo-verification-drafts");

type DraftKind = "photo" | "video";

function sanitizeSessionId(sessionId: string) {
  return sessionId.replace(/[^a-zA-Z0-9_-]/g, "");
}

function mimeTypeFromExtension(extension: string) {
  switch (extension.toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".mp4":
      return "video/mp4";
    case ".mov":
      return "video/quicktime";
    case ".ogv":
    case ".ogg":
      return "video/ogg";
    default:
      return "video/webm";
  }
}

function getDraftDirectory(sessionId: string) {
  return path.join(draftRootDirectory, sanitizeSessionId(sessionId));
}

async function ensureDraftDirectory(sessionId: string) {
  const directory = getDraftDirectory(sessionId);
  await fs.mkdir(directory, { recursive: true });
  return directory;
}

async function findDraftPath(sessionId: string, kind: DraftKind) {
  const directory = getDraftDirectory(sessionId);

  try {
    const entries = await fs.readdir(directory);
    const entry = entries.find((value) => value.startsWith(`${kind}.`));
    return entry ? path.join(directory, entry) : null;
  } catch {
    return null;
  }
}

export async function getVerificationDraftStatus(sessionId: string) {
  const [photoPath, videoPath] = await Promise.all([findDraftPath(sessionId, "photo"), findDraftPath(sessionId, "video")]);

  return {
    photoReady: Boolean(photoPath),
    videoReady: Boolean(videoPath),
  };
}

export async function saveVerificationDraftFile(sessionId: string, kind: DraftKind, file: File) {
  const directory = await ensureDraftDirectory(sessionId);
  const existingPath = await findDraftPath(sessionId, kind);

  if (existingPath) {
    await fs.rm(existingPath, { force: true }).catch(() => undefined);
  }

  const sourceExtension = path.extname(file.name || "");
  const extension =
    sourceExtension ||
    (kind === "photo"
      ? ".jpg"
      : file.type.includes("mp4")
        ? ".mp4"
        : file.type.includes("quicktime")
          ? ".mov"
          : ".webm");
  const nextPath = path.join(directory, `${kind}${extension}`);
  const buffer = Buffer.from(await file.arrayBuffer());

  await fs.writeFile(nextPath, buffer);

  return {
    path: nextPath,
    ...await getVerificationDraftStatus(sessionId),
  };
}

export async function loadVerificationDraftFiles(sessionId: string) {
  const photoPath = await findDraftPath(sessionId, "photo");
  const videoPath = await findDraftPath(sessionId, "video");

  if (!photoPath || !videoPath) {
    return null;
  }

  const [photoBuffer, videoBuffer] = await Promise.all([fs.readFile(photoPath), fs.readFile(videoPath)]);
  const photoExtension = path.extname(photoPath);
  const videoExtension = path.extname(videoPath);

  return {
    photo: new File([photoBuffer], `photo${photoExtension}`, { type: mimeTypeFromExtension(photoExtension) }),
    video: new File([videoBuffer], `video${videoExtension}`, { type: mimeTypeFromExtension(videoExtension) }),
  };
}

export async function clearVerificationDraftSession(sessionId: string) {
  const directory = getDraftDirectory(sessionId);
  await fs.rm(directory, { recursive: true, force: true }).catch(() => undefined);
}
