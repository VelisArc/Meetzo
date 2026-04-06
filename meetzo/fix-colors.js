/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

const DIRECTORIES_TO_SCAN = [
  path.join(__dirname, 'src', 'components'),
  path.join(__dirname, 'src', 'app', 'account'),
  path.join(__dirname, 'src', 'app', 'chat'),
  path.join(__dirname, 'src', 'app', 'verify')
];

// Explicitly exclude files that were already redesigned in step 1
const EXCLUDED_FILES = [
  'site-header.tsx',
  'site-footer.tsx',
  'brand-logo.tsx',
  'account-dashboard.tsx' // Already deleted
];

const REPLACEMENTS = [
  // Padding & Layout Compressions for Dashboard
  { regex: /\bp-8\b/g, replacement: 'p-5' },
  { regex: /\bp-6\b/g, replacement: 'p-4' },
  { regex: /\bpx-6 py-6\b/g, replacement: 'px-4 py-4' },
  { regex: /\bpx-8 py-8\b/g, replacement: 'px-5 py-5' },
  { regex: /\btext-4xl\b/g, replacement: 'text-2xl' },
  { regex: /\btext-3xl\b/g, replacement: 'text-xl' },
  { regex: /\btext-2xl\b/g, replacement: 'text-lg' },
  { regex: /\bhl-12\b/g, replacement: 'h-10' }, // Any rogue heights

  // Light Backgrounds to Dark/Glass variants
  { regex: /bg-\[#faf8f4\]/g, replacement: 'bg-glass backdrop-blur-md' },
  { regex: /bg-\[#fcfaf7\]/g, replacement: 'bg-glass backdrop-blur-md' },
  { regex: /bg-\[#f5f5f2\]/g, replacement: 'bg-glass backdrop-blur-md' },
  { regex: /bg-\[#f7f1eb\]/g, replacement: 'bg-background' },
  { regex: /bg-\[#fffaf6\]/g, replacement: 'bg-background' },
  { regex: /bg-\[#fff6f0\]/g, replacement: 'bg-background' },
  { regex: /bg-\[#fff6f1\]/g, replacement: 'bg-background' },
  { regex: /bg-\[#fff8f4\]/g, replacement: 'bg-glass/80' },
  { regex: /\bbg-white\b/g, replacement: 'bg-glass backdrop-blur-xl' },
  
  // Borders
  { regex: /border-black\/10/g, replacement: 'border-glass-border' },
  { regex: /border-\[#efd7cb\]/g, replacement: 'border-brand-pink/20' },
  { regex: /border-\[#dfb4a1\]/g, replacement: 'border-brand-pink/40' },
  { regex: /border-\[#ecdbd1\]/g, replacement: 'border-brand-pink/30' },
  { regex: /border-\[#ecd4ca\]/g, replacement: 'border-brand-pink/30' },
  { regex: /border-slate-950/g, replacement: 'border-brand-pink' },

  // Text Colors
  { regex: /\btext-slate-900\b/g, replacement: 'text-white' },
  { regex: /\btext-slate-950\b/g, replacement: 'text-white font-medium' },
  { regex: /\btext-slate-800\b/g, replacement: 'text-white/90' },
  { regex: /\btext-slate-700\b/g, replacement: 'text-white/80' },
  { regex: /\btext-slate-600\b/g, replacement: 'text-muted' },
  { regex: /\btext-slate-500\b/g, replacement: 'text-muted' },
  { regex: /\btext-slate-400\b/g, replacement: 'text-muted/70' },
  { regex: /text-\[#ab5a3c\]/g, replacement: 'text-brand-cyan' },
  { regex: /text-\[#b46344\]/g, replacement: 'text-brand-cyan' },
  { regex: /text-\[#d06242\]/g, replacement: 'text-brand-pink' },

  // Buttons & Interactions
  { regex: /\bbg-slate-950\b/g, replacement: 'bg-brand-pink hover:bg-brand-pink/80' },
  { regex: /\bbg-slate-800\b/g, replacement: 'bg-brand-pink/80' },
  { regex: /\bbg-slate-100\b/g, replacement: 'bg-white/10' },
  { regex: /\bhover:bg-slate-50\b/g, replacement: 'hover:bg-white/5' },
  { regex: /\bhover:bg-white\b/g, replacement: 'hover:bg-white/10' },

  // Status Colors (Emerald, Amber, Red mappings for dark mode)
  { regex: /\border-emerald-200\b/g, replacement: 'border-emerald-500/30' },
  { regex: /\bbg-emerald-50\/70\b/g, replacement: 'bg-emerald-500/10' },
  { regex: /\bbg-emerald-50\b/g, replacement: 'bg-emerald-500/10' },
  { regex: /\bbg-emerald-100\b/g, replacement: 'bg-emerald-500/20' },
  { regex: /\btext-emerald-700\b/g, replacement: 'text-emerald-400' },
  
  { regex: /\border-amber-200\b/g, replacement: 'border-amber-500/30' },
  { regex: /\bbg-amber-50\b/g, replacement: 'bg-amber-500/10' },
  { regex: /\bbg-amber-100\b/g, replacement: 'bg-amber-500/20' },
  { regex: /\btext-amber-700\b/g, replacement: 'text-amber-400' },
  
  { regex: /\border-red-200\b/g, replacement: 'border-red-500/30' },
  { regex: /\bbg-red-50\b/g, replacement: 'bg-red-500/10' },
  { regex: /\bbg-red-100\b/g, replacement: 'bg-red-500/20' },
  { regex: /\btext-red-700\b/g, replacement: 'text-red-400' }
];

function processDirectory(dir) {
  if (!fs.existsSync(dir)) return;
  
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    if (fs.statSync(fullPath).isDirectory()) {
      processDirectory(fullPath);
    } else if (fullPath.endsWith('.tsx') || fullPath.endsWith('.ts')) {
      if (EXCLUDED_FILES.includes(file)) continue;
      
      let content = fs.readFileSync(fullPath, 'utf8');
      let originalContent = content;
      
      for (const rule of REPLACEMENTS) {
        content = content.replace(rule.regex, rule.replacement);
      }
      
      if (content !== originalContent) {
        fs.writeFileSync(fullPath, content, 'utf8');
        console.log(`Updated: ${fullPath.replace(__dirname, '')}`);
      }
    }
  }
}

DIRECTORIES_TO_SCAN.forEach(processDirectory);
console.log('Color fixes applied successfully.');
