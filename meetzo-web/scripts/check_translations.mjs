import fs from 'fs';
import path from 'path';

const en = JSON.parse(fs.readFileSync('messages/en.json', 'utf8'));

function getAllFiles(dir, exts = ['.ts', '.tsx']) {
  let res = [];
  const list = fs.readdirSync(dir);
  for (const item of list) {
    const p = path.join(dir, item);
    const stat = fs.statSync(p);
    if (stat.isDirectory()) {
      if (item !== 'node_modules' && item !== '.next') {
        res = res.concat(getAllFiles(p, exts));
      }
    } else if (exts.includes(path.extname(p))) {
      res.push(p);
    }
  }
  return res;
}

const files = getAllFiles('src');
let missingCount = 0;
const missingKeys = new Set();

for (const file of files) {
  const content = fs.readFileSync(file, 'utf8');
  // Match const t = useTranslations(...)
  const useTMatches = [...content.matchAll(/const\s+([a-zA-Z0-9_]+)\s*=\s*useTranslations\(\s*(?:['"]([^'"]+)['"])?\s*\)/g)];
  
  for (const m of useTMatches) {
    const fnName = m[1];
    const ns = m[2] || '';
    
    // Scan line by line for fnName("key") or fnName('key')
    const lines = content.split('\n');
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      const pattern = new RegExp(fnName + '\\(\\s*["\']([^"\'`$]+)["\']', 'g');
      let match;
      while ((match = pattern.exec(line)) !== null) {
        const key = match[1];
        if (key.includes('${')) continue;
        const fullKey = ns ? `${ns}.${key}` : key;
        const parts = fullKey.split('.');
        let cur = en;
        let ok = true;
        for (const p of parts) {
          if (cur && typeof cur === 'object' && p in cur) {
            cur = cur[p];
          } else {
            ok = false;
            break;
          }
        }
        if (!ok) {
          console.log(`MISSING: "${fullKey}" in ${path.relative(process.cwd(), file)}:L${lineIdx + 1}`);
          missingKeys.add(fullKey);
          missingCount++;
        }
      }
    }
  }
}

console.log(`Total missing translation lookups: ${missingCount}`);
console.log('Unique missing keys:', Array.from(missingKeys));
