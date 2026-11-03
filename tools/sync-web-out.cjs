const fs = require('fs');
const path = require('path');

const src = path.resolve(__dirname, '../meetzo-mobile/out');
const dest = path.resolve(__dirname, '../meetzo-web/out');

if (!fs.existsSync(src)) {
  console.error('Source directory meetzo-mobile/out does not exist');
  process.exit(1);
}

fs.cpSync(src, dest, { recursive: true, force: true });
console.log('Successfully synced static export to meetzo-web/out');
