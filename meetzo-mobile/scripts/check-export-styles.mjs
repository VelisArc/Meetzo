import { readdirSync, readFileSync } from "node:fs";

const exportPath = new URL("../out/_next/static/css/", import.meta.url);
const css = readdirSync(exportPath)
  .filter((file) => file.endsWith(".css"))
  .map((file) => readFileSync(new URL(file, exportPath), "utf8"))
  .join("\n");

const required = [
  ["Couple Space card background", /\.meetzo-couple-hero\s*\{[^}]*background[^}]*linear-gradient/],
  ["selected Couple Space tab color", /\.meetzo-couple-tab\[aria-pressed=(?:"true"|true)\]\s*\{[^}]*background/],
  ["Story dialog stacking order", /\.meetzo-story-dialog\s*\{[^}]*z-index:\s*195/],
  ["Story picker button hit area", /\.meetzo-story-pick\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/],
];

for (const [label, pattern] of required) {
  if (!pattern.test(css)) throw new Error("Android static export is missing " + label);
}
console.log("Android export contains Couple Space contrast and Story picker styles.");
