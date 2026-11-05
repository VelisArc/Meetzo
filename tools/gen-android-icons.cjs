// Regenerates every Android launcher asset, and the Play listing icon, from the
// current brand mark in meetzo-mobile/public/icon.png.
//
// The template icons were the original Capacitor artwork scaled by hand, so the
// app kept showing a mark that no longer matches the product. Adaptive icons are
// emitted at their real densities (108dp base) instead of the template's flat
// 192px, and the legacy square/round icons get an opaque white field because
// pre-API-26 launchers do not mask or fill.
const path = require("node:path");
const fs = require("node:fs");
const sharp = require(path.join(__dirname, "..", "meetzo-web", "node_modules", "sharp"));

const SRC = path.join(__dirname, "..", "meetzo-mobile", "public", "icon.png");
const RES = path.join(__dirname, "..", "meetzo-mobile", "android", "app", "src", "main", "res");
const STORE = path.join(__dirname, "..", "meetzo-mobile", "store");

// ldpi is in the template but has no adaptive-icon counterpart on modern
// devices; it still ships, so it is generated rather than left stale.
const LEGACY = { ldpi: 36, mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const ADAPTIVE = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

async function markOn(size, fraction, background) {
  const canvas = sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: background ?? { r: 255, g: 255, b: 255, alpha: 0 },
    },
  });
  const inner = Math.round((size * fraction) / 2) * 2;
  const mark = await sharp(SRC).resize(inner, inner, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
  return canvas.composite([{ input: mark, gravity: sharp.gravity.center }]).png().toBuffer();
}

async function roundMask(size, fraction) {
  const inner = Math.round((size * fraction) / 2) * 2;
  const disc = await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/></svg>`), type: "svg" }])
    .png()
    .toBuffer();
  const mark = await sharp(SRC).resize(inner, inner, { fit: "contain" }).png().toBuffer();
  return sharp(disc).composite([{ input: mark, gravity: sharp.gravity.center }]).png().toBuffer();
}

(async () => {
  for (const [dpi, size] of Object.entries(LEGACY)) {
    const dir = path.join(RES, `mipmap-${dpi}`);
    if (!fs.existsSync(dir)) continue;
    await sharp(await markOn(size, 0.78, WHITE)).toFile(path.join(dir, "ic_launcher.png"));
    await sharp(await roundMask(size, 0.72)).toFile(path.join(dir, "ic_launcher_round.png"));
  }

  for (const [dpi, size] of Object.entries(ADAPTIVE)) {
    const dir = path.join(RES, `mipmap-${dpi}`);
    if (!fs.existsSync(dir)) continue;
    // The layer XML already insets 16.7%, so the mark fills the canvas and the
    // launcher's own mask defines the final safe zone.
    await sharp(await markOn(size, 0.92)).toFile(path.join(dir, "ic_launcher_foreground.png"));
    await sharp(await markOn(size, 1, WHITE)).toFile(path.join(dir, "ic_launcher_background.png"));
  }

  fs.mkdirSync(STORE, { recursive: true });
  await sharp(await markOn(512, 0.78, WHITE)).toFile(path.join(STORE, "play-icon-512.png"));

  for (const f of [
    "mipmap-xxxhdpi/ic_launcher.png",
    "mipmap-xxxhdpi/ic_launcher_foreground.png",
    "mipmap-mdpi/ic_launcher.png",
    "store/play-icon-512.png",
  ]) {
    const p = f.startsWith("store/") ? path.join(STORE, path.basename(f)) : path.join(RES, f);
    const m = await sharp(p).metadata();
    console.log(`${f.padEnd(42)} ${m.width}x${m.height} ${(fs.statSync(p).size / 1024).toFixed(1)} KB`);
  }
})().catch((e) => {
  console.error("FAILED", e.message);
  process.exit(1);
});
