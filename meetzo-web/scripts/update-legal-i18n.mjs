import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const messagesDir = path.resolve(__dirname, "..", "messages");

const files = fs.readdirSync(messagesDir).filter((f) => f.endsWith(".json"));

for (const file of files) {
  const filePath = path.join(messagesDir, file);
  let content = fs.readFileSync(filePath, "utf-8");
  
  // Replace old domain emails with official meetzo.online domain
  content = content.replaceAll("@meetzo.app", "@meetzo.online");
  
  // Replace 2025 with 2026 in legal context
  content = content.replaceAll("2025", "2026");
  
  fs.writeFileSync(filePath, content, "utf-8");
  console.log("Updated", file);
}

console.log("✓ All message files successfully updated to 2026 and @meetzo.online!");
