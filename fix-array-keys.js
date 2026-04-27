const fs = require('fs');

const pageTsxPath = 'meetzo/src/app/page.tsx';
let content = fs.readFileSync(pageTsxPath, 'utf8');

function multiplyArray(arrayName, objectRegex, modifyFieldCallback) {
  const fullArrayRegex = new RegExp(`const ${arrayName} = \\[\n([\\s\\S]*?)\n\\] as const;`);
  const match = content.match(fullArrayRegex);

  if (match) {
    const originalItemsText = match[1];

    let allItemsText = originalItemsText + '\n';

    // Create 2nd copy
    let copy2 = originalItemsText;
    copy2 = modifyFieldCallback(copy2, " 2");
    allItemsText += '\n' + copy2 + '\n';

    // Create 3rd copy
    let copy3 = originalItemsText;
    copy3 = modifyFieldCallback(copy3, " 3");
    allItemsText += '\n' + copy3 + '\n';

    content = content.replace(fullArrayRegex, `const ${arrayName} = [\n${allItemsText}\n] as const;`);
  }
}

// 1. stats
multiplyArray("stats", /\{([^\}]+)\}/g, (text, suffix) => {
  return text.replace(/(label:\s*"[^"]+)(")/g, `$1${suffix}$2`);
});

// 2. features
multiplyArray("features", /\{([^\}]+)\}/g, (text, suffix) => {
  return text.replace(/(title:\s*"[^"]+)(")/g, `$1${suffix}$2`);
});

// 3. detailBlocks
multiplyArray("detailBlocks", /\{([^\}]+)\}/g, (text, suffix) => {
  return text.replace(/(title:\s*"[^"]+)(")/g, `$1${suffix}$2`);
});

// 4. steps
multiplyArray("steps", /\{([^\}]+)\}/g, (text, suffix) => {
  return text.replace(/(number:\s*"[^"]+)(")/g, `$1${suffix}$2`);
});

// 5. faqItems
multiplyArray("faqItems", /\{([^\}]+)\}/g, (text, suffix) => {
  return text.replace(/(question:\s*"[^"]+)(")/g, `$1${suffix}$2`);
});

fs.writeFileSync(pageTsxPath, content);
console.log('Fixed array keys in page.tsx');
