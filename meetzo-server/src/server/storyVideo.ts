import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const filters = { original: "", warm: "eq=saturation=1.2,colorbalance=rs=.07:bs=-.06", mono: "hue=s=0" };
type VideoEdits = { start: number; end: number; muted: boolean; look: keyof typeof filters };
let rendering = false;

export function parseStoryVideoEdits(query: Record<string, string>): VideoEdits | false | null {
  const { start, end, muted, look } = query;
  if ([start, end, muted, look].every((value) => value === undefined)) return null;
  const first = Number(start);
  const last = Number(end);
  if (!start?.trim() || !end?.trim() || !Number.isFinite(first) || !Number.isFinite(last) ||
      first < 0 || last > 60 || last - first < 2.9999 || !Object.hasOwn(filters, look) ||
      (muted !== "true" && muted !== "false")) return false;
  return { start: first, end: last, muted: muted === "true", look: look as keyof typeof filters };
}

export async function renderStoryVideo(bytes: Buffer, edits: VideoEdits): Promise<Buffer> {
  if (rendering) throw new Error("Video renderer is busy");
  rendering = true;
  let work: string | undefined;
  try {
    work = await mkdtemp(join(tmpdir(), "meetzo-story-"));
    const input = join(work, "input.mp4");
    const output = join(work, "story.mp4");
    await writeFile(input, bytes);
    const clipFilter = [filters[edits.look], "scale=w='min(960,iw)':h='min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"].filter(Boolean).join(",");
    await run("ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file",
      "-ss", String(edits.start), "-threads", "2", "-f", "mov", "-i", input,
      "-t", String(edits.end - edits.start), "-map", "0:v:0",
      ...(edits.muted ? ["-an"] : ["-map", "0:a:0?", "-c:a", "aac"]),
      "-filter_threads", "1", "-vf", clipFilter, "-c:v", "libx264", "-threads", "2",
      "-preset", "veryfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-fs", "45000000", output,
    ], { timeout: 85_000, maxBuffer: 256_000, windowsHide: true });
    const size = (await stat(output)).size;
    if (size < 1000 || size >= 45_000_000) throw new Error("Invalid rendered video size");
    const probe = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", output],
      { timeout: 5000, maxBuffer: 8192, windowsHide: true });
    const duration = Number(probe.stdout.trim());
    if (!Number.isFinite(duration) || Math.abs(duration - (edits.end - edits.start)) > 0.6) throw new Error("Invalid rendered video duration");
    return await readFile(output);
  } finally {
    rendering = false;
    if (work) await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}
