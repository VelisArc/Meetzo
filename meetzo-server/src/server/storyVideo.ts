import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const filters = { original: "", warm: "eq=saturation=1.2,colorbalance=rs=.07:bs=-.06", mono: "hue=s=0" };
type Frame = { top: number; right: number; bottom: number; left: number; rotation: number; size: number };
type VideoEdits = { start: number; end: number; muted: boolean; look: keyof typeof filters; frame?: Frame };

function parseFrame(raw: string): Frame | null {
  if (raw.length > 400) return null;
  try {
    const frame = JSON.parse(raw) as Frame;
    if (!frame || ![frame.top, frame.right, frame.bottom, frame.left].every((value) => Number.isInteger(value) && value >= 0 && value <= 80) ||
        frame.left + frame.right > 90 || frame.top + frame.bottom > 90 ||
        ![0, 90, 180, 270].includes(frame.rotation) || ![0, 480, 720, 960].includes(frame.size)) return null;
    return frame;
  } catch {
    return null;
  }
}
let activeRenders = 0;
const MAX_CONCURRENT_RENDERS = 2;
const MAX_QUEUED_RENDERS = 6;
const renderWaiters: Array<() => void> = [];
export class StoryRendererBusy extends Error {}

async function acquireRenderSlot(): Promise<void> {
  if (activeRenders < MAX_CONCURRENT_RENDERS) {
    activeRenders++;
    return;
  }
  if (renderWaiters.length >= MAX_QUEUED_RENDERS) {
    throw new StoryRendererBusy("Video renderer is busy");
  }
  await new Promise<void>((resolve) => {
    renderWaiters.push(() => {
      activeRenders++;
      resolve();
    });
  });
}

function releaseRenderSlot(): void {
  activeRenders = Math.max(0, activeRenders - 1);
  const next = renderWaiters.shift();
  if (next) next();
}

export function parseStoryVideoEdits(query: Record<string, string>): VideoEdits | false | null {
  const { start, end, muted, look, crop } = query;
  if ([start, end, muted, look, crop].every((value) => value === undefined)) return null;
  const first = Number(start);
  const last = Number(end);
  if (!start?.trim() || !end?.trim() || !Number.isFinite(first) || !Number.isFinite(last) ||
      first < 0 || last - first > 62 || last - first < 1.5 || !Object.hasOwn(filters, look) ||
      (muted !== "true" && muted !== "false")) return false;
  const frame = crop === undefined ? undefined : parseFrame(crop);
  if (frame === null) return false;
  return { start: first, end: last, muted: muted === "true", look: look as keyof typeof filters, frame };
}

export async function renderStoryVideo(bytes: Buffer, edits: VideoEdits): Promise<{ video: Buffer; poster: Buffer | null }> {
  await acquireRenderSlot();
  let work: string | undefined;
  try {
    work = await mkdtemp(join(tmpdir(), "meetzo-story-"));
    const input = join(work, "input.media");
    const output = join(work, "story.mp4");
    await writeFile(input, bytes);
    const frame = edits.frame;
    const clipFilters: string[] = [];
    if (frame && (frame.top || frame.right || frame.bottom || frame.left)) {
      clipFilters.push("crop=w='max(2,trunc(iw*" + (1 - (frame.left + frame.right) / 100) + "/2)*2)':h='max(2,trunc(ih*" +
        (1 - (frame.top + frame.bottom) / 100) + "/2)*2)':x=iw*" + frame.left / 100 + ":y=ih*" + frame.top / 100);
    }
    if (frame?.rotation === 90) clipFilters.push("transpose=clock");
    if (frame?.rotation === 180) clipFilters.push("hflip", "vflip");
    if (frame?.rotation === 270) clipFilters.push("transpose=cclock");
    if (filters[edits.look]) clipFilters.push(filters[edits.look]);
    const sizeLimit = frame?.size || 960;
    clipFilters.push("scale=w='min(" + sizeLimit + ",iw)':h='min(" + sizeLimit + ",ih)':force_original_aspect_ratio=decrease:force_divisible_by=2", "setsar=1");
    const clipFilter = clipFilters.join(",");
    await run("ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file",
      "-ss", String(edits.start), "-threads", "2", "-i", input,
      "-t", String(Math.max(1.5, edits.end - edits.start)), "-map", "0:v:0",
      ...(edits.muted ? ["-an"] : ["-map", "0:a:0?", "-af", "aresample=async=1:first_pts=0", "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2"]),
      "-filter_threads", "1", "-vf", clipFilter, "-c:v", "libx264", "-threads", "2",
      "-profile:v", "main", "-level", "4.0", "-preset", "veryfast",
      "-crf", "26", "-maxrate", "2500k", "-bufsize", "5000k",
      "-r", "30", "-g", "60", "-keyint_min", "30", "-sc_threshold", "0",
      "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-fs", "45000000", output,
    ], { timeout: 85_000, maxBuffer: 256_000, windowsHide: true });
    const size = (await stat(output)).size;
    if (size < 1000 || size >= 45_000_000) throw new Error("Invalid rendered video size");
    const probe = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", output],
      { timeout: 5000, maxBuffer: 8192, windowsHide: true });
    const duration = Number(probe.stdout.trim());
    if (!Number.isFinite(duration) || duration < 1.0 || duration > 62) throw new Error("Invalid rendered video duration");
    const posterPath = join(work, "poster.jpg");
    const poster = await run("ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file",
      "-threads", "1", "-i", output, "-frames:v", "1", "-filter_threads", "1",
      "-vf", "scale=w='min(480,iw)':h=-2", "-q:v", "4", posterPath,
    ], { timeout: 7000, maxBuffer: 32_000, windowsHide: true })
      .then(() => readFile(posterPath)).catch(() => null);
    return { video: await readFile(output), poster };
  } finally {
    releaseRenderSlot();
    if (work) await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}
