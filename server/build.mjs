import { build } from "esbuild";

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
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  tsconfig: "tsconfig.json",
  external,
  logLevel: "info",
  banner: {
    js: "import { createRequire as __meetzoCreateRequire } from 'node:module'; const require = __meetzoCreateRequire(import.meta.url);",
  },
};

await build({ ...common, entryPoints: ["src/index.ts"], outfile: "dist/index.mjs" });
await build({ ...common, entryPoints: ["scripts/migrate.ts"], outfile: "dist/migrate.mjs" });
