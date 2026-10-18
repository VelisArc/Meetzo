import fs from 'fs';
import path from 'path';

// Fix Next.js static export dynamic route payload names for Android Capacitor AssetManager
const outDir = path.join(process.cwd(), 'out');

function processDir(dir) {
  if (!fs.existsSync(dir)) return;
  const items = fs.readdirSync(dir);
  
  // Look for `__next.$d$locale.txt` in the current directory
  const basePayload = items.find(item => item === '__next.$d$locale.txt');
  
  if (basePayload) {
    const payloadPath = path.join(dir, basePayload);
    // Which segment are we in? (e.g., out/en/premium -> premium)
    const segment = path.basename(dir);
    let targetFileName = `__next.$d$locale.__PAGE__.txt`;
    
    // If not in root /en/ (meaning we are in a subfolder like /en/premium)
    if (segment !== 'en' && segment !== 'hi' && segment !== 'es' && segment !== 'ar' && segment !== 'zh' && segment !== 'ur' && segment !== 'pt' && segment !== 'ru') {
       targetFileName = `__next.$d$locale.${segment}.__PAGE__.txt`;
    } else {
       // For root pages (/en, /hi), Next.js router looks for /en.txt directly at the root
       fs.copyFileSync(payloadPath, path.join(dir, `../${segment}.txt`));
       console.log(`[Fix] Copied ${basePayload} -> ../${segment}.txt (Root payload)`);
    }
    
    const targetPath = path.join(dir, targetFileName);
    
    // Copy the file so that Capacitor AssetManager can find it when requested by client router
    fs.copyFileSync(payloadPath, targetPath);
    console.log(`[Fix] Copied ${basePayload} -> ${targetFileName}`);
  }

  for (const item of items) {
    const itemPath = path.join(dir, item);
    if (fs.statSync(itemPath).isDirectory()) {
      processDir(itemPath);
    }
  }
}

console.log('Fixing Next.js static export payloads for Capacitor...');
processDir(outDir);

const enIndexHtml = path.join(outDir, 'en', 'index.html');
const rootIndexHtml = path.join(outDir, 'index.html');

// Ensure out/index.html is synced with out/en/index.html so Capacitor's WebViewLocalServer
// serves the complete application bundle with all Next.js chunks, fonts, and styles.
// This is also what serves the bare `/` route now that app/page.tsx is not exported.
if (!fs.existsSync(enIndexHtml)) {
  console.error('[Fix] ERROR: out/en/index.html was not found — did `next build` complete?');
  process.exitCode = 1;
} else {
  fs.copyFileSync(enIndexHtml, rootIndexHtml);
  console.log('[Fix] Synced out/en/index.html -> out/index.html for complete Capacitor startup');
}

console.log('Done fixing payloads.');
