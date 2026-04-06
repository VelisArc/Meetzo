/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

const FILE_PATHS = [
  path.join(__dirname, 'src', 'components', 'account-workspace.tsx'),
  path.join(__dirname, 'src', 'app', 'chat', 'text', 'page.tsx'),
  path.join(__dirname, 'src', 'app', 'chat', 'video', 'page.tsx'),
  path.join(__dirname, 'src', 'app', 'verify', '[sessionId]', 'photo', 'page.tsx'),
  path.join(__dirname, 'src', 'app', 'verify', '[sessionId]', 'clip', 'page.tsx'),
  path.join(__dirname, 'src', 'app', 'verify', '[sessionId]', 'result', 'page.tsx')
];

const REPLACEMENTS = [
  // 1. Zoom 0.75 global addition for these specific dashboard layouts:
  // For chat/text, chat/video container:
  { regex: /<div className="flex (h-dvh|h-screen) flex-col bg-\[#[a-f0-9]+\]([^"]*)"/g, replacement: '<div className="flex $1 flex-col bg-background $2" style={{ zoom: 0.75 }}' },
  // For account-workspace container:
  { regex: /<div className="mx-auto flex (min-h-\[calc\(100dvh-3\.75rem\)\]) max-w-6xl flex-col/g, replacement: '<div style={{ zoom: 0.8 }} className="mx-auto flex $1 max-w-6xl flex-col' },
  // For verify pages container:
  { regex: /<div className="flex (min-h-dvh|min-h-screen) flex-col bg-\[#[a-f0-9]+\]/g, replacement: '<div style={{ zoom: 0.75 }} className="flex $1 flex-col bg-background' },

  // 2. Chat Hex Wipeouts (f6f4ef, faf8f3, fff4ed, edd7cb, e0b19f, f7efe8)
  { regex: /bg-\[#faf8f3\]/g, replacement: 'bg-background' },
  { regex: /bg-\[#f6f4ef\]/g, replacement: 'bg-glass backdrop-blur-md' },
  { regex: /bg-\[#fff4ed\]/g, replacement: 'bg-glass' },
  { regex: /bg-\[#f7efe8\]/g, replacement: 'bg-glass' },
  { regex: /border-\[#edd7cb\]/g, replacement: 'border-brand-pink/20' },
  { regex: /ring-\[#e0b19f\]/g, replacement: 'ring-brand-pink/50' },

  // 3. Giant Pink layout rectifiers (in account-workspace for "verificationMode" selection)
  // Converting the mode switcher (which was incorrectly converted to bg-brand-pink)
  { regex: /border-brand-pink bg-brand-pink hover:bg-brand-pink\/80 text-white/g, replacement: 'border-brand-pink border-2 bg-brand-pink/10 shadow-[0_0_15px_rgba(233,69,96,0.2)] text-brand-pink' },

  // 4. Select Option native Background Fix (so options don't blend invisibly)
  { regex: /<select([^>]*)bg-glass([^>]*)>/g, replacement: '<select$1bg-slate-900 shadow-xl border-glass-border$2>' },
  { regex: /<option value="/g, replacement: '<option className="bg-slate-900 text-white" value="' },
];

function processPath(fullPath) {
  if (!fs.existsSync(fullPath)) return;
  
  let content = fs.readFileSync(fullPath, 'utf8');
  let originalContent = content;
  
  for (const rule of REPLACEMENTS) {
    content = content.replace(rule.regex, rule.replacement);
  }

  // Generic full-file sweep for lingering light hexes that might be missed
  content = content.replace(/bg-\[#f[a-z0-9]{5}\]/g, 'bg-background');
  content = content.replace(/bg-white/g, 'bg-glass');
  
  if (content !== originalContent) {
    fs.writeFileSync(fullPath, content, 'utf8');
    console.log(`Updated: ${fullPath.replace(__dirname, '')}`);
  }
}

FILE_PATHS.forEach(processPath);
console.log('Cleanup and scaling applied successfully.');
