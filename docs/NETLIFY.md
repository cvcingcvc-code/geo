# 基连互动 GEO · Netlify 在线演示

## 访客访问

- 进入「品牌诊断 → 首月试点计划」，点击「查看首月经营复盘」。在「账号与角色」切换为客户可以填写模拟汇总数并下载复盘表。演示资料只保存在当前浏览器。可按[客户指南](CLIENT_GUIDE.md)核对每项指标。
- 首页 `/` 与 `/preview/` 直接返回包含 150 条合成问答结果的 HTML。访客无需登录、安装程序或初始化离线缓存。点击「新增」「丢失」核对变化，点平台名称只看该平台搜到的问题。各平台计数可能重叠，计算独立问题覆盖时统一去重。
- 点击问题打开证据，可切换四个平台、逐题前后翻看，并复制定位到问题和平台的链接。例如 [S060 的千问回答](https://amazing-fox-a03706.netlify.app/preview/?q=S060&p=qwen)。链接只包含模拟问题编号与平台标识。
- [完整 PDF](https://amazing-fox-a03706.netlify.app/GEO-report.pdf)使用同一轮模拟数据和打包的中文字体生成，始终包含 150 个问题。在电脑上用「打印」可以保存当前筛选结果。即使 JavaScript 未执行，也能阅读完整列表、下载 PDF，从工作台跳转到预览页。
- 可直接分享[工作台入口](https://amazing-fox-a03706.netlify.app/demo/)，也可点击首页「进入工作台」。无需登录。点击圆环筛选 68 条结果，搜索 S001 后点「豆包」下的「搜到」可查看回答证据。手机上先展开该问题。`/login/` 可选择演示身份。
- 工作台首屏使用构建时生成的两轮合成样本。编辑引擎加载期间即可切换页面、筛选和查看证据。浏览器限制 Worker 时会尝试在页面内运行，禁用本地存储时会提示修改仅本次有效。PDF 组件与中文字体在导出时加载。角色、练习进度只保存在当前浏览器，无法跨设备同步。首页始终展示固定模拟样本，访客无法修改公共数据。
- 首次访问旧版曾使用的设备时，`geo-sw.js` 只会注销旧版离线服务并清理对应程序缓存，保留 IndexedDB 中的练习记录。新版不注册 Service Worker。公开演示请勿录入真实资料。

## 发布与核验

仓库内的手动上传包已更新至 `a004f6e6cdf2decac041`。仅包含合成资料。构建会重新生成模拟日期和标识，线上版本与手动上传包可能不同，线上结果以实际发布和访问核验为准。

Netlify 项目应关联 `cvcingcvc-code/geo` 的 `main`，根目录保留 `netlify.toml`。Node 24 执行 `npm run build:netlify`，发布 `netlify-site`。在 Netlify 项目的 Deploys 中核实生产部署的仓库、提交和 Published 状态。首页、预览页和工作台各自有 index.html 文件。使用独立 HTTPS 域名的根路径。

```sh
npm ci --no-audit --no-fund
npm run build:netlify
npm run test:netlify
npm run verify:netlify -- delivery/GEO-Netlify.zip
```

`npm run preview:netlify` 在本机提供独立静态测试服务。`npm run verify:netlify -- --pack` 生成已校验的[站点归档](../delivery/GEO-Netlify.zip)。构建从内存库生成合成样本并检查账号、附件、会话、费用和数据完整性。运行资源清单 `runtime-cache.json` 用于构建校验。不同构建时间和模拟记录 ID 会影响摘要。

## 新版入口与验收

原站应用本次发布后，应能从首页进入 [品牌诊断中心](https://amazing-fox-a03706.netlify.app/demo/#page=diagnosis)、[客户驾驶舱](https://amazing-fox-a03706.netlify.app/demo/#page=cockpit)、[博百家职场](https://amazing-fox-a03706.netlify.app/demo/#page=wordbank&focus=career) 和 [批量生产](https://amazing-fox-a03706.netlify.app/demo/#page=production)。专项入口会在当前浏览器的管理员演示空间按需建立独立项目。默认两轮合成样例保持不变。网页响应应包括 /GEO-report.xlsx 和 /GEO-delivery.zip 两个下载路径，均使用同一合成样本生成。旧浏览器内的演示库按迁移文件校验后原地升级，升级前不会清空练习数据。

静态站只在页面打开时处理受限的演示操作，不会向外部模型发请求。持续执行的任务、跨设备客户权限、账单核对和自动归档请部署 [服务端版本](DEPLOYMENT.md)。公开首页和演示库不是同步系统。若已修改练习数据，请在对应工作台内重新导出。

## 核对原站版本和下载内容

首页「运营演练」会进入[独立项目入口](https://amazing-fox-a03706.netlify.app/demo/#page=showcase)。点击「进入运营演练」后出现澄禾工坊、4 条问题、两篇模拟文稿。切换回青岚即可查看 150 题固定样例。不同访客的练习状态相互独立。

用 `npm run site:check` 匿名读取原站。构建机提供 Netlify 的 COMMIT_REF 时，运行 `npm run site:check -- --commit=提交短号` 可核对版本前缀。脚本读取部署清单，比较首页、登录、预览、工作台和下载文件与实际资源的 SHA-256。手工打包未携带提交号时只校验资源。代理拒绝连接、读取失败、旧版本、内容不一致都不能证明目标版本可用。

本机先启动 `npm run preview:netlify`，另开终端执行 `npm run site:check -- --local`。本机测试只验证目录内的产物，不证明原站发布成功。
