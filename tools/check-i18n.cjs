const fs = require("fs");
const path = require("path");

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

for (const dir of process.argv.slice(2)) {
  const base = path.join(dir, "en.json");
  if (!fs.existsSync(base)) continue;
  const en = flatten(JSON.parse(fs.readFileSync(base, "utf8")));
  console.log(`\n=== ${dir} (${Object.keys(en).length} en keys) ===`);
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    if (file === "en.json") continue;
    const data = flatten(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")));
    const missing = Object.keys(en).filter((k) => !(k in data));
    const extra = Object.keys(data).filter((k) => !(k in en));
    if (missing.length || extra.length) {
      console.log(`${file}: missing=${missing.length} extra=${extra.length}`);
      if (missing.length) console.log("  missing:", missing.slice(0, 40).join(", "));
      if (extra.length) console.log("  extra:", extra.slice(0, 40).join(", "));
    }
  }
}
