const fs = require('fs');
const path = require('path');

function walk(dir) {
  let files = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) files = files.concat(walk(full));
    else if (/\.(tsx?|jsx?)$/.test(item.name)) files.push(full);
  }
  return files;
}

const files = walk('meetzo-web/src');

console.log('=== DOUBLE LOCALE / LOCALE IN ROUTER PUSH OR HREF ===');
for (const f of files) {
  const content = fs.readFileSync(f, 'utf8');
  const lines = content.split('\n');
  lines.forEach((l, idx) => {
    if (
      (l.includes('router.push(`/${locale}') ||
       l.includes('router.replace(`/${locale}') ||
       l.includes('router.push("/${locale}') ||
       l.includes('router.replace("/${locale}') ||
       l.includes('href={`/${locale}') ||
       l.includes('href="/${locale}'))
    ) {
      console.log(`${f.replace(/\\/g, '/')}:${idx + 1}: ${l.trim()}`);
    }
  });
}

console.log('\n=== NEXT/NAVIGATION IMPORTS (SHOULD BE @/i18n/navigation) ===');
for (const f of files) {
  const content = fs.readFileSync(f, 'utf8');
  const lines = content.split('\n');
  lines.forEach((l, idx) => {
    if (l.includes("from 'next/navigation'") || l.includes('from "next/navigation"')) {
      if (l.includes('useRouter') || l.includes('Link') || l.includes('redirect')) {
        console.log(`${f.replace(/\\/g, '/')}:${idx + 1}: ${l.trim()}`);
      }
    }
  });
}

console.log('\n=== NEXT/LINK IMPORTS (SHOULD BE @/i18n/navigation) ===');
for (const f of files) {
  const content = fs.readFileSync(f, 'utf8');
  const lines = content.split('\n');
  lines.forEach((l, idx) => {
    if (l.includes("from 'next/link'") || l.includes('from "next/link"')) {
      console.log(`${f.replace(/\\/g, '/')}:${idx + 1}: ${l.trim()}`);
    }
  });
}
