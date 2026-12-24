# 进度记录

- **步骤**：S1（地基）
- **状态**：awaiting_acceptance
- **测试数**：10（`node --test` 通过 10，失败 0）

## 改动文件

- `RULES.md`
- `PROGRESS.md`
- `README.md`
- `package.json`
- `index.html`
- `manifest.webmanifest`
- `sw.js`
- `tests.html`
- `css/style.css`
- `icons/icon-192.png`
- `icons/icon-512.png`
- `icons/icon.svg`
- `js/app.js`
- `js/store.js`
- `js/strings.js`
- `js/core/schema.js`
- `js/core/backup.js`
- `js/core/merge.js`
- `js/core/env.js`
- `js/pages/today.js`
- `js/pages/refs.js`
- `js/pages/scales.js`
- `js/pages/pilot.js`
- `js/pages/notes.js`
- `js/pages/settings.js`
- `js/data/.gitkeep`
- `tests/core.test.js`
- `scripts/check-forbidden.mjs`
- `示例资料包-测试用.txt`

## 未完成项

- 沙箱无真实手机浏览器环境，未能实机点击逐页截图核验（仅完成子目录静态服务 200 检查及 `node --test` 核心纯函数测试）。
- 未在真机苹果 Safari（从主屏幕图标打开）、安卓 Chrome、微信内置浏览器中实测加到主屏幕、系统分享导出和断网打开。
- 沙箱内未对外部域名 `api.crossref.org`、`api.openalex.org`、`api.deepseek.com` 做真机浏览器跨域实测，需部署到 GitHub Pages 后点“网络自检”确认。
- 文献、量表、试做、记录四个业务页面按 S1 范围暂为“还在建设中”占位页。
