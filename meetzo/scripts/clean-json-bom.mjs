import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const messagesDir = path.resolve(__dirname, "..", "messages");

const files = fs.readdirSync(messagesDir).filter((f) => f.endsWith(".json"));

for (const file of files) {
  const filePath = path.join(messagesDir, file);
  let buffer = fs.readFileSync(filePath);
  
  // Check for UTF-8 BOM (0xEF, 0xBB, 0xBF)
  if (buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) {
    buffer = buffer.subarray(3);
    console.log("Stripped BOM from", file);
  }
  
  let str = buffer.toString("utf-8");
  // Also strip any leading \uFEFF char
  if (str.charCodeAt(0) === 0xFEFF) {
    str = str.slice(1);
    console.log("Stripped leading \\uFEFF from", file);
  }
  
  // Validate JSON
  try {
    JSON.parse(str);
    fs.writeFileSync(filePath, str, "utf-8");
  } catch (err) {
    console.error("JSON parse error in", file, err);
  }
}

console.log("✓ All JSON message files cleaned and validated!");
