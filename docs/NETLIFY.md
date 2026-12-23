# 基连互动 GEO · Netlify 在线演示

## 访客访问

- 首页 `/` 与 `/preview/` 直接返回包含 150 条合成问答结果的 HTML。访客无需登录、安装程序或初始化离线缓存。页面可搜索、筛选、打印。即使浏览器关闭 JavaScript 也能阅读完整列表。
- 网站右上角「进入工作台」打开 `/demo`。`/login` 可选择演示身份。工作台才会加载计算程序和模拟数据库，首次导出 PDF 时加载中文字体。角色、练习进度只保存在当前浏览器，无法跨设备同步。首页始终展示固定模拟样本，访客无法修改公共数据。
- 首次访问旧版曾使用的设备时，`geo-sw.js` 只会注销旧版离线服务并清理对应程序缓存，保留 IndexedDB 中的练习记录。新版不注册 Service Worker。公开演示请勿录入真实资料。

## 发布与核验

Netlify 项目应关联 `cvcingcvc-code/geo` 的 `main`，根目录保留 `netlify.toml`。Node 24 执行 `npm run build:netlify`，发布 `netlify-site`。在 Netlify 项目的 Deploys 中核实生产部署的仓库、提交和 Published 状态。首页、预览页和工作台各自有 index.html 文件。使用独立 HTTPS 域名的根路径。

```sh
npm ci --no-audit --no-fund
npm run build:netlify
npm run test:netlify
npm run verify:netlify -- delivery/GEO-Netlify.zip
```

`npm run preview:netlify` 在本机提供独立静态测试服务。`npm run verify:netlify -- --pack` 生成已校验的[站点归档](../delivery/GEO-Netlify.zip)。构建从内存库生成合成样本并检查账号、附件、会话、费用和数据完整性。运行资源清单 `runtime-cache.json` 用于构建校验。不同构建时间和模拟记录 ID 会影响摘要。
