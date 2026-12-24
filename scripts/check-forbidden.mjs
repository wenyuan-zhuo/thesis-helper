import fs from 'node:fs';
import path from 'node:path';

// 扫描界面文件是否包含禁用词、sk- 或 innerHTML
const FORBIDDEN_UI_WORDS = [
  'API',
  'JSON',
  '接口',
  '本地存储',
  '缓存',
  'token',
  'IndexedDB',
  'localStorage',
];

const UI_FILES = [
  'index.html',
  'js/strings.js',
  'js/app.js',
  'js/pages/today.js',
  'js/pages/refs.js',
  'js/pages/scales.js',
  'js/pages/pilot.js',
  'js/pages/notes.js',
  'js/pages/settings.js',
];

let issues = 0;

for (const rel of UI_FILES) {
  const full = path.resolve(rel);
  const content = fs.readFileSync(full, 'utf8');

  // 仅检查字符串字面量/HTML文本中的禁用词，避免误伤注释
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return;
    if (rel === 'js/strings.js' || rel === 'index.html') {
      for (const word of FORBIDDEN_UI_WORDS) {
        if (new RegExp(word, 'i').test(line)) {
          console.error(`[FORBIDDEN WORD] ${rel}:${idx + 1} contains "${word}": ${trimmed}`);
          issues += 1;
        }
      }
    }
    if (/sk-[A-Za-z0-9]/.test(line)) {
      console.error(`[SECRET PATTERN] ${rel}:${idx + 1} contains sk-: ${trimmed}`);
      issues += 1;
    }
    if (/innerHTML|outerHTML|document\.write/.test(line)) {
      console.error(`[UNSAFE DOM] ${rel}:${idx + 1} contains unsafe DOM API: ${trimmed}`);
      issues += 1;
    }
  });
}

if (issues > 0) {
  console.error(`Check failed with ${issues} issue(s).`);
  process.exit(1);
}
console.log('Forbidden word / sk- / unsafe DOM scan passed: 0 issues.');
