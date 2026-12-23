# 基连互动 GEO · Netlify 演示站点

## 发布与演示

- 从 Netlify 的项目导入页面选择本仓库和 `main`，保留根目录的 `netlify.toml`。Node 24 执行 `npm run build:netlify`，只发布 `netlify-site`，无需配置业务密钥。
- 也可将 [预构建站点](../delivery/GEO-Netlify.zip) 解压后，将含 `index.html`、`_headers`、`_redirects` 和 `geo-sw.js` 的整个目录上传到 [Netlify Drop](https://app.netlify.com/drop)。使用独立的 HTTPS 域名与根路径。不要把整个仓库或服务器版 `dist` 当作静态站点发布。
- 在新站点打开 `/` 或 `/demo`，首次访问需联网。右上角选择客户查看报告，`/login` 可直接选身份。默认数据为合成样例，禁止输入真实资料。
- 演示时先看已搜到 68 条、四平台均未搜到 62 条、待核实 20 条，再点开一条证据。切换到客户可抽查、反馈和导出，切换到「云溪咨询 · 练习项目」可从 Q011 开始试用。

## 随站交付的运行缓存

`geo-sw.js` 校验并缓存页面、脚本、样式、中文版报告字体、模板、SQLite WebAssembly 和 `demo-cache.bin`。后者由空白内存库运行同一套迁移和演示初始化生成。两项目、两轮、1,200 计划格、1,160 条模拟采样。构建不拷贝本机数据库、密码、会话、附件或付费配置。`runtime-cache.json` 列出各项 SHA-256 摘要。只有完整下载并校验通过后才接管页面。

首次成功打开后可在现代浏览器中断网使用。进度写入该域名的 IndexedDB。新版资源会替换旧版程序缓存，保留同域练习进度。不同浏览器或域名不互通，分享链接只在同一浏览器有效。隐私模式退出、清除网站数据或浏览器回收空间可能移除进度。重要结果请先导出。

本地任务在页面打开时运行，下次访问会补做已到期任务。此站点不提供正式账号、跨设备协作、常驻后台、真实接口或自动发文。需要团队协作时请参阅 [服务端部署](../README.md)。中文 PDF 使用 Noto Sans CJK SC 的常用字子集，少见字可通过浏览器打印或 CSV 查看。

## 复核

```sh
npm ci --no-audit --no-fund
npm run verify:netlify -- delivery/GEO-Netlify.zip
npm run build:netlify
npm run test:netlify
```

`npm run preview:netlify` 可使用本机独立的静态服务检查发布目录。测试使用 Chromium、1440 与 360 像素宽度和全新浏览器上下文。`npm run verify:netlify -- --pack` 会在核验后更新交付 ZIP 及其摘要。重建会生成新的模拟时间线和记录 ID，因此不同构建的摘要可以不同。
