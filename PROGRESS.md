# 进度记录

- **步骤**：S8（接入 DeepSeek）
- **状态**：awaiting_acceptance
- **测试数**：93（`node --test` 通过 93，失败 0）

## 改动文件

- `PROGRESS.md`
- `sw.js`
- `js/strings.js`
- `js/pages/settings.js`
- `js/pages/today.js`
- `js/core/guard.js`
- `js/core/ai_client.js`
- `js/pages/ai_panel.js`
- `tests/s8.test.js`

## 未完成项

- 沙箱无真实 DeepSeek 钥匙，未实测携带真实钥匙请求 `GET /models`、`GET /user/balance`、`POST /chat/completions` 的完整返回（仅已实测三个端点的浏览器跨域 `OPTIONS` 预检均返回 HTTP 200 及允许的跨域头）。
- 沙箱无真实手机浏览器环境，未在真机 Safari、Chrome、微信内置浏览器中实测钥匙显示/隐藏、发送前预览、五栏结果展示、护栏标红与追问记录交互。
