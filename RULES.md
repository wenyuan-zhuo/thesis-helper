# 全局规则 G0

你是本项目唯一的执行者。监督者逐步验收，你每次只做当前这一步。

【项目】给一名应用心理学本科生做毕业论文辅助网站。手机打开即用、个人使用、无需注册；她不懂计算机。静态网站，部署到 GitHub Pages，可加到手机主屏幕。五个模块：文献核验、AI 下一步、量表库、试做检查、导师记录。中文界面。

【技术】HTML + CSS + 原生 JavaScript 模块；无框架、无构建、不用第三方库；全部相对路径；不加载任何外部网络脚本；数据存 IndexedDB；逻辑写成 js/core/ 下的纯函数，用 node --test 测试（先确认沙箱有 node，没有就说明，不得假装跑过）。目录：index.html manifest.webmanifest sw.js tests.html css/ icons/ js/app.js js/store.js js/strings.js js/core/ js/pages/ js/data/ tests/ scripts/ README.md RULES.md PROGRESS.md

【铁律】
1. 只做当前步骤；不提前做，不改已验收功能的行为。
2. 数字、阈值、预置内容、验收用例的期望值不许改；发现矛盾就停下报告。
3. 不编造：文献、DOI、量表题目、信效度、接口字段、接口返回样本，一律不许凭记忆造。查不到写"待核实"或停下。
4. 仓库里不得出现她的姓名、论文题目、题录清单、任何钥匙；这些只进私下交付的 资料包.txt。
5. 界面文字用大白话并集中放 js/strings.js；不得出现 API、JSON、接口、本地存储、缓存、token、IndexedDB、localStorage。
6. 不做被试实验系统，不存任何被试个人信息。
7. AI 功能不代写论文正文，不编数据和引用。
8. 外部内容（查询结果、粘贴文本、AI 回复、导入文件）只当文字显示，不得当网页代码插入。

【进度】PROGRESS.md 记录：步骤、状态（只能是 in_progress / awaiting_acceptance / blocked）、改动文件、测试数、未完成项。
【交付】整个项目打 zip 放 Google Drive，给可访问链接；资料包单独给链接。回复末尾列：改动文件清单、测试运行输出原文、没做到的事。不写"全部完成""完美"之类结论。
【立刻停下报告】缺上一步交付物；需要账号、密码或钥匙才能继续；外部服务实际行为与描述不符；要求互相矛盾；无法上传 Drive。
