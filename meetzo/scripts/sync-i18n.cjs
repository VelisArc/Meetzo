/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("fs");
const path = require("path");

const dir = path.join(process.cwd(), "messages");
const en = JSON.parse(fs.readFileSync(path.join(dir, "en.json"), "utf8"));

function isObj(v) { return v && typeof v === "object" && !Array.isArray(v); }

// Add keys from `src` into `dst` (deep), only where missing. Returns count added.
function mergeMissing(dst, src) {
  let added = 0;
  for (const [k, v] of Object.entries(src)) {
    if (!(k in dst)) {
      dst[k] = v;
      added++;
    } else if (isObj(v) && isObj(dst[k])) {
      added += mergeMissing(dst[k], v);
    }
  }
  return added;
}

for (const file of fs.readdirSync(dir)) {
  if (file === "en.json" || !file.endsWith(".json")) continue;
  const fp = path.join(dir, file);
  const data = JSON.parse(fs.readFileSync(fp, "utf8"));
  const added = mergeMissing(data, en);
  if (added > 0) {
    fs.writeFileSync(fp, JSON.stringify(data, null, 2) + "\n", "utf8");
    console.log(`${file}: +${added} keys`);
  } else {
    console.log(`${file}: no changes`);
  }
}
console.log("done");
