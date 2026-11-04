const fs = require("fs");
const path = require("path");

const root = process.cwd();
const projects = ["meetzo-web", "meetzo-mobile", "meetzo-server"];
const NODE_BUILTINS = new Set(["fs", "path", "url", "crypto", "os", "http", "https", "net", "child_process", "util", "stream", "zlib", "buffer", "events", "assert", "tty", "dns", "tls", "querystring", "module", "worker_threads", "readline", "string_decoder"]);
let problems = 0;

for (const proj of projects) {
  const pkgPath = path.join(root, proj, "package.json");
  if (!fs.existsSync(pkgPath)) continue;
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const declared = new Set([...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {}), ...Object.keys(pkg.optionalDependencies || {})]);
  const lock = fs.existsSync(path.join(root, proj, "package-lock.json"))
    ? JSON.parse(fs.readFileSync(path.join(root, proj, "package-lock.json"), "utf8")).packages || {} : {};

  const dirs = [path.join(root, proj, "scripts"), path.join(root, proj, "src")]
    .filter((d) => fs.existsSync(d));

  const found = new Map(); // module -> files
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".next" || e.name === "out" || e.name === "dist") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(mjs|cjs|js|ts|tsx)$/.test(e.name)) continue;
      const src = fs.readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
      for (const m of src.matchAll(/(?:^|[^.\w])import\s+[^'";]*from\s*["']([^"']+)["']/g)) add(m[1], p);
      for (const m of src.matchAll(/(?:await\s+)?import\s*\(\s*["']([^"']+)["']\s*\)/g)) add(m[1], p);
      for (const m of src.matchAll(/require\s*\(\s*["']([^"']+)["']\s*\)/g)) add(m[1], p);
    }
  };
  function add(spec, file) {
    if (!spec || spec.startsWith(".") || spec.startsWith("@/") || spec.startsWith("node:")) return;
    const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
    if (NODE_BUILTINS.has(name)) return;
    if (!found.has(name)) found.set(name, []);
    found.get(name).push(path.relative(root, file));
  }
  for (const d of dirs) walk(d);

  const undeclared = [...found].filter(([name]) => !declared.has(name));
  console.log(`\n### ${proj}: ${found.size} external modules imported`);
  if (!undeclared.length) { console.log("  all imported modules are declared"); continue; }
  for (const [name, files] of undeclared) {
    problems++;
    const inLock = lock[`node_modules/${name}`] ? lock[`node_modules/${name}`].version : null;
    console.log(`  NOT DECLARED: ${name}`);
    console.log(`     imported by: ${[...new Set(files)].slice(0, 4).join(", ")}${files.length > 4 ? ` (+${files.length - 4})` : ""}`);
    console.log(`     in lockfile: ${inLock || "absent"} | installed: ${fs.existsSync(path.join(root, proj, "node_modules", name)) ? "yes (works locally, breaks on a clean CI install)" : "no"}`);
  }
}
console.log(`\n${"=".repeat(64)}\nundeclared imports: ${problems}`);
process.exit(problems ? 1 : 0);
