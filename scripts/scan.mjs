import fs from 'node:fs';
import path from 'node:path';

// S9 总验收扫描脚本：
// 1. 界面文字禁词（忽略大小写）
// 2. 全仓库 sk- 开头的长串
// 3. 运行时传入的姓名与论文题目（不得写死在任何文件里）
// 用法：node scripts/scan.mjs [--name 姓名] [--title 论文题目]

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
  'js/pages/ai_panel.js',
  'js/pages/refs.js',
  'js/pages/scales.js',
  'js/pages/pilot.js',
  'js/pages/notes.js',
  'js/pages/settings.js',
  '使用说明.md',
];

const EXCLUDE_DIRS = new Set(['.git', 'node_modules', 'artifacts']);
const TEXT_EXTS = new Set(['.js', '.mjs', '.html', '.css', '.md', '.json', '.webmanifest', '.txt', '.svg']);

function parseArgs(argv) {
  const names = [];
  const titles = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if ((arg === '--name' || arg === '-n') && argv[i + 1]) {
      names.push(argv[i + 1]);
      i += 1;
    } else if ((arg === '--title' || arg === '-t') && argv[i + 1]) {
      titles.push(argv[i + 1]);
      i += 1;
    }
  }
  return { names, titles };
}

function walkRepo(dir, out = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (EXCLUDE_DIRS.has(entry.name)) continue;
    if (entry.name.endsWith('.zip') || entry.name === '资料包.txt') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkRepo(full, out);
    } else if (TEXT_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

const { names, titles } = parseArgs(process.argv.slice(2));
const root = process.cwd();
const allFiles = walkRepo(root);

const counts = {
  forbiddenUiWords: 0,
  skLongStrings: 0,
  names: 0,
  titles: 0,
};

// 1. 界面文字禁词扫描（仅针对面向用户的界面文案文件：index.html、js/strings.js、使用说明.md）
const uiTextFiles = ['index.html', 'js/strings.js', '使用说明.md'];
for (const rel of uiTextFiles) {
  const full = path.resolve(root, rel);
  if (!fs.existsSync(full)) continue;
  const lines = fs.readFileSync(full, 'utf8').split('\n');
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return;
    for (const word of FORBIDDEN_UI_WORDS) {
      if (new RegExp(word, 'i').test(line)) {
        counts.forbiddenUiWords += 1;
        console.error(`[FORBIDDEN] ${rel}:${idx + 1} "${word}": ${trimmed}`);
      }
    }
  });
}

// 2. 全仓库扫描 sk- 开头的长串（sk- 后至少 16 位字母数字/下划线/短横线）与运行时姓名/题目
const skPattern = /\bsk-[A-Za-z0-9_-]{16,}/g;
for (const full of allFiles) {
  const rel = path.relative(root, full);
  const content = fs.readFileSync(full, 'utf8');
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    const skMatches = line.match(skPattern);
    if (skMatches) {
      counts.skLongStrings += skMatches.length;
      console.error(`[SK-SECRET] ${rel}:${idx + 1} matched ${skMatches.length} long sk- string(s)`);
    }
    for (const name of names) {
      if (name && line.includes(name)) {
        counts.names += 1;
        console.error(`[NAME] ${rel}:${idx + 1} matched runtime name parameter`);
      }
    }
    for (const title of titles) {
      if (title && line.includes(title)) {
        counts.titles += 1;
        console.error(`[TITLE] ${rel}:${idx + 1} matched runtime title parameter`);
      }
    }
  });
}

// 3. 顺带检查界面代码无危险网页代码插入
let unsafeDom = 0;
for (const rel of UI_FILES) {
  const full = path.resolve(root, rel);
  if (!fs.existsSync(full)) continue;
  const lines = fs.readFileSync(full, 'utf8').split('\n');
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return;
    if (/innerHTML|outerHTML|document\.write/.test(line)) {
      unsafeDom += 1;
      console.error(`[UNSAFE-DOM] ${rel}:${idx + 1}: ${trimmed}`);
    }
  });
}

console.log('=== 扫描结果 ===');
console.log(`禁词命中数: ${counts.forbiddenUiWords}`);
console.log(`sk- 长串命中数: ${counts.skLongStrings}`);
console.log(`姓名命中数: ${counts.names}${names.length ? '' : '（未传入 --name）'}`);
console.log(`论文题目命中数: ${counts.titles}${titles.length ? '' : '（未传入 --title）'}`);
console.log(`不安全网页插入命中数: ${unsafeDom}`);

const total =
  counts.forbiddenUiWords + counts.skLongStrings + counts.names + counts.titles + unsafeDom;
if (total > 0) {
  console.error(`扫描未通过，共命中 ${total} 处。`);
  process.exit(1);
}
console.log('扫描通过：全部 0 命中。');
