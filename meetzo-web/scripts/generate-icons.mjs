import sharp from "sharp";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const srcIcon = path.join(root, "icon.png");

if (!fs.existsSync(srcIcon)) {
  console.error("Source icon not found at", srcIcon);
  process.exit(1);
}

const pub = path.join(root, "public");
const app = path.join(root, "src", "app");

async function generate() {
  console.log("Generating brand icons from:", srcIcon);
  
  // 512x512
  await sharp(srcIcon).resize(512, 512).png().toFile(path.join(pub, "logo.png"));
  await sharp(srcIcon).resize(512, 512).png().toFile(path.join(pub, "icon.png"));
  await sharp(srcIcon).resize(512, 512).png().toFile(path.join(pub, "icon-512.png"));
  await sharp(srcIcon).resize(512, 512).png().toFile(path.join(app, "icon.png"));
  
  // 192x192
  await sharp(srcIcon).resize(192, 192).png().toFile(path.join(pub, "icon-192.png"));
  
  // 180x180 (apple touch)
  await sharp(srcIcon).resize(180, 180).png().toFile(path.join(pub, "apple-icon.png"));
  await sharp(srcIcon).resize(180, 180).png().toFile(path.join(pub, "apple-touch-icon.png"));
  await sharp(srcIcon).resize(180, 180).png().toFile(path.join(pub, "apple-touch-icon-precomposed.png"));
  await sharp(srcIcon).resize(180, 180).png().toFile(path.join(app, "apple-icon.png"));
  
  // 96x96, 48x48, 32x32, 16x16
  await sharp(srcIcon).resize(96, 96).png().toFile(path.join(pub, "favicon-96x96.png"));
  await sharp(srcIcon).resize(48, 48).png().toFile(path.join(pub, "favicon-48x48.png"));
  await sharp(srcIcon).resize(32, 32).png().toFile(path.join(pub, "favicon-32x32.png"));
  await sharp(srcIcon).resize(16, 16).png().toFile(path.join(pub, "favicon-16x16.png"));

  console.log("✓ All icons generated successfully!");
}

generate().catch(console.error);
