import sharp from "sharp";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function extractExactMeetzoHeart() {
  const publicDir = path.join(__dirname, '..', 'public');
  const logoPath = path.join(publicDir, 'logo.png');

  const { data, info } = await sharp(logoPath)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;

  const mask = new Uint8Array(w * h);
  const queue = [];

  const seeds = [
    [220, 220], [200, 200], [280, 180], [180, 240], [240, 260], [220, 300]
  ];

  for (const [sx, sy] of seeds) {
    const idx = sy * w + sx;
    if (data[idx * 4 + 3] < 100 && !mask[idx]) {
      mask[idx] = 1;
      queue.push([sx, sy]);
    }
  }

  while (queue.length > 0) {
    const [cx, cy] = queue.pop();
    const neighbors = [
      [cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]
    ];

    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
        const nIdx = ny * w + nx;
        if (!mask[nIdx]) {
          const alpha = data[nIdx * 4 + 3];
          if (alpha < 120) {
            mask[nIdx] = 1;
            queue.push([nx, ny]);
          }
        }
      }
    }
  }

  let minX = w, maxX = 0, minY = h, maxY = 0;
  const heartBuffer = Buffer.alloc(w * h * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mask[idx]) {
        const pIdx = idx * 4;
        const originalAlpha = data[pIdx + 3];
        const heartAlpha = Math.min(255, 255 - originalAlpha);
        heartBuffer[pIdx] = 255;
        heartBuffer[pIdx + 1] = 255;
        heartBuffer[pIdx + 2] = 255;
        heartBuffer[pIdx + 3] = heartAlpha > 50 ? 255 : heartAlpha * 2;

        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const croppedWidth = maxX - minX + 1;
  const croppedHeight = maxY - minY + 1;

  const croppedHeart = await sharp(heartBuffer, {
    raw: { width: w, height: h, channels: 4 }
  })
  .extract({ left: minX, top: minY, width: croppedWidth, height: croppedHeight })
  .png()
  .toBuffer();

  const canvasSize = 512;
  const targetSize = Math.round(canvasSize * 0.76);

  const resizedHeart = await sharp(croppedHeart)
    .resize({
      width: targetSize,
      height: targetSize,
      fit: 'inside'
    })
    .toBuffer();

  await sharp({
    create: {
      width: canvasSize,
      height: canvasSize,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    }
  })
  .composite([{ input: resizedHeart, gravity: 'center' }])
  .png()
  .toFile(path.join(publicDir, 'badge.png'));

  await sharp(path.join(publicDir, 'badge.png')).resize(512, 512).png().toFile(path.join(publicDir, 'badge-512x512.png'));
  await sharp(path.join(publicDir, 'badge.png')).resize(192, 192).png().toFile(path.join(publicDir, 'badge-192x192.png'));
  await sharp(path.join(publicDir, 'badge.png')).resize(96, 96).png().toFile(path.join(publicDir, 'badge-96x96.png'));
  await sharp(path.join(publicDir, 'badge.png')).resize(72, 72).png().toFile(path.join(publicDir, 'badge-72x72.png'));
  await sharp(path.join(publicDir, 'badge.png')).resize(48, 48).png().toFile(path.join(publicDir, 'badge-48x48.png'));

  console.log('Done generating clean signature Meetzo heart badge!');
}

extractExactMeetzoHeart().catch(console.error);
