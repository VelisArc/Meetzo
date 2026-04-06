/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

function processDirectory(dir) {
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    if (fs.statSync(fullPath).isDirectory()) {
      processDirectory(fullPath);
    } else if (fullPath.endsWith('.tsx') || fullPath.endsWith('.ts')) {
      let content = fs.readFileSync(fullPath, 'utf8');
      
      const original = content;
      content = content.replace(/ style={{ zoom: 0\.(75|78|8) }}/g, '');
      
      if (content !== original) {
        fs.writeFileSync(fullPath, content);
        console.log('Cleaned: ' + fullPath.replace(__dirname, ''));
      }
    }
  }
}

processDirectory(path.join(__dirname, 'src'));
