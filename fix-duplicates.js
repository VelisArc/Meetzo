const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'meetzo/src/app/page.tsx');
let content = fs.readFileSync(filePath, 'utf8');

function removeDuplicates(arrayName) {
  // We'll search for the array definition and slice it to keep only the original items
  // Since we see patterns like `{ value: "...", label: "... 2" }` we can just filter out
  // objects that end with " 2" or " 3" in their relevant fields.
  // Alternatively, we can use regex to replace the array content.
  // It's safer to use regex to find the array, parse it loosely, or just do string replacements.
}

// Let's use a simple approach: find the "as const;" blocks and remove any object block that contains " 2\"" or " 3\"" or " 2" in a title/label/number

// For stats
content = content.replace(/,\s*\{\s*value:[^}]+label:\s*"[^"]+ [23]"\s*\}/g, '');
// But it might be on newlines, so we use a better regex
content = content.replace(/\s*\{\s*value:[^}]+label:\s*"[^"]+ [23]"\s*\},?/g, '');

// For features
content = content.replace(/\s*\{\s*title:\s*"[^"]+ [23]"[\s\S]*?\},?/g, '');

// For detailBlocks
content = content.replace(/\s*\{\s*title:\s*"[^"]+ [23]"[\s\S]*?\},?/g, '');

// For steps
content = content.replace(/\s*\{\s*number:\s*"[^"]+ [23]"[\s\S]*?\},?/g, '');

// For faqItems
content = content.replace(/\s*\{\s*question:\s*"[^"]+ [23]"[\s\S]*?\},?/g, '');

fs.writeFileSync(filePath, content);
console.log('Duplicates removed.');
