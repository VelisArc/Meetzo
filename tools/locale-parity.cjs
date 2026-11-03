// Compare message-bundle key sets against English for every locale.
const fs = require("fs");
const path = require("path");

function flatten(obj, prefix = "", out = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out.add(key);
  }
  return out;
}

for (const base of ["meetzo-web/messages", "meetzo-mobile/messages"]) {
  if (!fs.existsSync(base)) {
    console.log(`missing dir: ${base}`);
    continue;
  }
  const files = fs.readdirSync(base).filter((f) => f.endsWith(".json"));
  const en = flatten(JSON.parse(fs.readFileSync(path.join(base, "en.json"), "utf8")));
  let issues = 0;
  for (const f of files) {
    if (f === "en.json") continue;
    const keys = flatten(JSON.parse(fs.readFileSync(path.join(base, f), "utf8")));
    const missing = [...en].filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !en.has(k));
    if (missing.length || extra.length) {
      issues += 1;
      console.log(`${base}/${f}: missing ${missing.length}, extra ${extra.length}`);
      if (missing.length) console.log(`  missing: ${missing.slice(0, 12).join(", ")}${missing.length > 12 ? " …" : ""}`);
      if (extra.length) console.log(`  extra:   ${extra.slice(0, 8).join(", ")}${extra.length > 8 ? " …" : ""}`);
    }
  }
  console.log(`${base}: ${files.length} locales, ${issues} with diffs`);
}
