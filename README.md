# 论文助手（静态网站）

面向个人使用的毕业论文辅助小工具：手机打开即用，无需注册，纯静态文件，支持离线打开和添加到主屏幕。

## 给监督者的部署步骤（GitHub Pages）

1. 登录 GitHub，点击右上角 `+` → `New repository` 新建一个 **Public（公开）** 仓库（不要把真实姓名、论文题目、题录清单或钥匙放进仓库）。
2. 进入新建好的仓库，点击 `Add file` → `Upload files`，把本项目的全部文件上传上去（确保 `index.html` 在仓库根目录，并保持 `css/`、`icons/`、`js/` 等文件夹结构不变），然后点击 `Commit changes`。
3. 进入仓库的 `Settings` → 左侧菜单 `Pages`。
4. 在 `Build and deployment` 下，`Source` 选 `Deploy from a branch`，`Branch` 选 `main`（或你的默认分支），文件夹选 `/ (root)`，点击 `Save`。
5. 等待约 1 分钟，刷新 `Pages` 页面即可看到发布的网址（形如 `https://<用户名>.github.io/<仓库名>/`）。本项目全部使用相对路径，直接部署在子目录下也可正常打开。

## 手机首次使用提醒

- **苹果手机（Safari）**：请先用 Safari 打开网址，点分享按钮 → “添加到主屏幕”，再从桌面图标打开后导入资料包。苹果系统上，Safari 浏览器和主屏幕图标打开的数据互相独立，两处数据不通。
- **安卓手机（Chrome）**：用 Chrome 打开网址，点右上角菜单 → “添加到主屏幕”或“安装应用”，再从桌面图标打开使用。

## 本地自检

在项目根目录运行：

```bash
node --test
node scripts/check-forbidden.mjs
```

如需本地起静态服务预览（无第三方依赖）：

```bash
python3 -m http.server 8000
```

然后打开 `http://localhost:8000/`（或放进子目录如 `http://localhost:8000/sub/`）逐页查看。
