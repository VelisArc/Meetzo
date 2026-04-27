const fs = require('fs');
let text = fs.readFileSync('meetzo/src/app/page.tsx', 'utf8');

// Fix the animations by removing them temporarily
text = text.replace(/initial=\{\{.*?\}\}/g, '');
text = text.replace(/whileInView=\{\{.*?\}\}/g, '');
text = text.replace(/animate=\{\{.*?\}\}/g, '');

fs.writeFileSync('meetzo/src/app/page.tsx', text);

let css = fs.readFileSync('meetzo/src/app/globals.css', 'utf8');
css = css.replace(/@theme inline \{/g, '@theme {');
fs.writeFileSync('meetzo/src/app/globals.css', css);
