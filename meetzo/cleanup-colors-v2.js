/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

const FILE_PATHS = [
  path.join(__dirname, 'src', 'components', 'verification-runner.tsx'),
  path.join(__dirname, 'src', 'components', 'verification-journey.tsx'),
  path.join(__dirname, 'src', 'components', 'identity-verification-studio.tsx'),
  path.join(__dirname, 'src', 'app', 'account', 'layout.tsx'),
  path.join(__dirname, 'src', 'app', 'chat', 'layout.tsx')
];

const REPLACEMENTS = [
  // Zoom 0.75 global scaling down to Dashboard/Chat Wrapper
  { regex: /<div className="(.*)bg-background(.*)"/g, replacement: '<div className="$1bg-background$2" style={{ zoom: 0.75 }}' },
  { regex: /className="flex h-screen flex-col"/g, replacement: 'className="flex h-screen flex-col" style={{ zoom: 0.75 }}' },
  { regex: /className="flex h-full flex-col"/g, replacement: 'className="flex h-full flex-col" style={{ zoom: 0.75 }}' },

  // Reverting broken pink video containers or inputs in verification-runner
  { regex: /bg-brand-pink hover:bg-brand-pink\/80/g, replacement: 'bg-glass border-glass-border' },
  { regex: /bg-brand-pink\/10 shadow-\[0_0_15px_rgba\(233,69,96,0.2\)\]/g, replacement: 'bg-glass border-glass-border' },

  // Fixing black borders and transparent text
  { regex: /border-black\/15/g, replacement: 'border-glass-border' },
  { regex: /bg-white\/80/g, replacement: 'bg-white/10 text-white' },

  // Buttons shouldn't all lose `.bg-brand-pink` if they are actual submit buttons
  // But wait, my script `bg-glass border-glass-border` will replace ALL `bg-brand-pink hover...` 
  // Let's refine for the video div:
];

function processPath(fullPath) {
  if (!fs.existsSync(fullPath)) return;
  
  let content = fs.readFileSync(fullPath, 'utf8');
  let originalContent = content;

  // Let's manually replace the video container in verification-runner
  if (fullPath.includes('verification-runner')) {
    content = content.replace(/border-glass-border bg-brand-pink hover:bg-brand-pink\/80/g, 'border-glass-border bg-slate-950');
    // For Identity studio
    content = content.replace(/bg-brand-pink hover:bg-brand-pink\/80/g, 'bg-slate-900 border-glass-border');
    content = content.replace(/bg-slate-900 border-glass-border px-5 py-3 text-sm font-semibold text-white/g, 'bg-brand-pink hover:bg-brand-pink/80 px-5 py-3 text-sm font-semibold text-white'); // Revert actual buttons
  }

  // Inject zoom: 0.75 in layout.tsx globally
  if (fullPath.includes('layout.tsx')) {
    // If it's chat/layout.tsx or account/layout.tsx
    if (!content.includes('zoom: 0.78') && !content.includes('zoom: 0.75')) {
       content = content.replace(/className="((?:flex|mx-auto).*?)"/g, 'className="$1" style={{ zoom: 0.78 }}');
    }
  }
  
  for (const rule of REPLACEMENTS) {
    if (fullPath.includes('layout.tsx')) continue; // Skip layout regex since we injected zoom above
    content = content.replace(rule.regex, rule.replacement);
  }

  if (content !== originalContent) {
    fs.writeFileSync(fullPath, content, 'utf8');
    console.log(`Updated: ${fullPath.replace(__dirname, '')}`);
  }
}

FILE_PATHS.forEach(processPath);
console.log('Verification colors and Layout zoom applied successfully.');
