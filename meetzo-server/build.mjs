import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectDir = path.dirname(fileURLToPath(import.meta.url));

const external = [
  "better-sqlite3",
  "firebase-admin",
  "firebase-admin/app",
  "firebase-admin/auth",
  "firebase-admin/messaging",
  "razorpay",
  "web-push",
  "ws",
  "dotenv",
];

const common = {
  absWorkingDir: projectDir,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  tsconfig: path.join(projectDir, "tsconfig.json"),
  external,
  logLevel: "info",
  banner: {
    js: "import { createRequire as __meetzoCreateRequire } from 'node:module'; const require = __meetzoCreateRequire(import.meta.url);",
  },
};

await build({
  ...common,
  entryPoints: [path.join(projectDir, "src", "index.ts")],
  outfile: path.join(projectDir, "dist", "index.mjs"),
});
await build({
  ...common,
  entryPoints: [path.join(projectDir, "scripts", "migrate.ts")],
  outfile: path.join(projectDir, "dist", "migrate.mjs"),
});
