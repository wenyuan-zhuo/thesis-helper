# 进度记录

- **步骤**：S4（批量、对账、导出、24 篇入库）
- **状态**：awaiting_acceptance
- **测试数**：56（`node --test` 通过 56，失败 0）

## 改动文件

- `PROGRESS.md`
- `sw.js`
- `css/style.css`
- `js/strings.js`
- `js/pages/refs.js`
- `js/core/batch_parse.js`
- `js/core/reconcile.js`
- `js/core/export_refs.js`
- `js/core/ref_filter.js`
- `tests/s4.test.js`

## 未完成项

- 沙箱无真实手机浏览器环境，未在真机苹果 Safari、安卓 Chrome、微信内置浏览器中实测批量核验暂停/继续、对账与导出交互。
- GB/T 7714—2025 细则中预印本等新类型标识与 `[EB/OL]` 的对应关系，以及无卷期/文章号（如 `e2422633122`、`1831770`）、会议录 `//[C]` 细节，需对照正式标准原文及导师/学院要求最终确认。
- 量表、试做、记录三个页签按当前步骤范围仍为“还在建设中”占位页。
