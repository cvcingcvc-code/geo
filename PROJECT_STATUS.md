# 基连互动 GEO · 交接与恢复

**2026-12-23 · Phase 0 至 8**　已在本地实现中文工作台、服务端、独立任务进程、七次迁移、隔离演示及交付工具。最新一轮 42 项单元与集成测试、14 项桌面和手机流程全部通过。已核对两个终端的 Q011 交付包与整套模拟月报。正式库无初始用户、项目、样本、费用或发布记录。正式业务从空白建档开始。

## 从这里继续

1. 阅读 [任务表](TASKS.md)、[使用与启动](README.md) 和 [测试报告](TEST_REPORT.md)，执行 `git status --short --branch`。初始版本已推送到 GitHub 仓库 `cvcingcvc-code/geo` 的 `main`，当前本地分支为 `work`。Netlify 构建入口和安全运行缓存见[交付说明](docs/NETLIFY.md)。保留现有修改、未跟踪文件、`.env` 与 `.data`。
2. 当前云机器工作目录是 `/workspace/geo`。先执行 `node scripts/check-node.mjs`，确认有兼容的 Node 24 和中文字体。若 3000 端口已有服务，先用 `PORT=3000 npm run smoke` 核对。启动配置和本机文件可以保留，进程在新环境需要重新启动。
3. 在新的空目录恢复源码后，可从解压得到的 `geo` 目录执行 `sh start.sh`。已有安装在锁文件变化时用 `npm ci --no-audit --no-fund --cache /tmp/geo-npm` 安装，再执行 `npm run db:migrate`、`npm run build`、`npm start`。使用原数据目录，勿同时运行两套日常工作进程。没有明确授权，保留关闭外发和付费的设置。
4. 回归命令为 `npm run verify`。需要 Chromium，浏览器测试在本机 39791 端口使用临时库。`npm run demo:export` 生成独立示例，`npm run delivery:check -- /path/report.zip` 校验文件和逐题判定。ISO 日期、UTF-8 字节长度、采样证明和多表记录对应关系均有检查。
5. 下一步按实际收到的外部条件推进。取得原件时先只读比对 [模板](public/GEO_template.csv)、[统计测试](tests/coverage.test.ts) 和 [原表预检](scripts/check-csv.ts)。取得明确授权、条款和限额后，再按[接口配置](docs/API_CONFIGURATION.md)逐平台核对单题协议。用户已授权 GitHub 推送与 Netlify 演示部署。未获许可前不要调用真实接口、外传企业资料、代发文章或启用付费服务。

## 本次交付范围

- **运行与数据**　TypeScript、React、Vite、Fastify 与 Node SQLite，采用原生事务和追加迁移。理由与 PostgreSQL 演进见[架构](ARCHITECTURE.md)。现场演示走 `/demo`，正式登录走 `/login`。演示角色可切换，正式账号需分别授权。两套数据库文件独立。
- **客户视角**　青岚数字科技的 S001 至 S150 仅作合成验收。共 600 格、580 次有效、独立搜到 68、未搜到 62、待核实 20，可比 130、净增 8。云溪咨询练习项目从 Q011 待验证开始。流程和核对方法见[中文手册](docs/USER_GUIDE.md)。
- **云环境**　已保存并回读安装与启动草稿，脚本在当前机器测试。已追加 Netlify 所需域名和个人凭据配置项，未写入秘密值。环境草稿的应用与快照发布由环境所有者完成。
- **外部条件**　缺 `GEO_150.csv` 和原版 `coverage.test.ts`。网络代理对 18 个资料网址中的 15 个返回 403，核查范围见[调研记录](COMPETITOR_RESEARCH.md)。四个平台只有请求构造和离线解析验证，真实响应和费用待联调。没有 Windows 实机验证、生产流量、上线或独立生产审计。

## 本轮排查与日志

长期记录在 [TEST_REPORT.md](TEST_REPORT.md)、[docs/SECURITY.md](docs/SECURITY.md) 和 [docs/verification.txt](docs/verification.txt)。`/tmp` 的明细只在当前机器临时保留。

- 最早的证据撤权残留和解析链告警见安全复核、`/tmp/geo-audit.json` 与 `/tmp/geo-final-audit.json`。初次移动端同出口限流、时间精度与复测引用问题见下方里程碑。
- 09:51 至 09:56 UTC　配置草稿保存，清洁安装与 39 项单元和集成、14 项浏览器流程通过。第一次解压启动时过早执行检查，初始库尚未准备好。就绪后通过，现已支持等待端口监听。
- 09:57 至 10:01 UTC　发现人工说明“检索失败”可能被误判、CSV 字符数与字节数差异、无效合同日期，以及交换采样编号后文件间无法识别错配。补齐服务端和 CLI 检查。失败证据见 `/tmp/geo-refine-before.log`、`/tmp/geo-contract-before.log`、`/tmp/geo-cross-link-before.log`，对应复测见 `/tmp/geo-refine-after.log`、`/tmp/geo-refine-date.log`、`/tmp/geo-cross-link-after.log`。
- 10:02 UTC 起　重新构建、重启和回归。完整验证见 `/tmp/geo-accepted.log`，镜像见 `/tmp/geo-accepted-docker-*.log`，恢复演练见 `/tmp/geo-accepted-start.log`，3000 端口验证见 `/tmp/geo-accepted-smoke.log`。

- 10:08 UTC　本地验收完成。原包、Q011 双端下载包及内部文字和编号复核通过。两次空目录恢复，最新包启动时提前运行健康检查也能成功。两种断网只读容器模式均通过。临时端口已释放，3000 端口运行新版服务与任务进程。后续等待原件或明确的平台授权。

## 历史里程碑

以下均为当时的阶段记录，时间为 UTC。各步骤的最终状态以上方交接和任务表为准。


08:13 · Phase 0 统计真值表和固定样例通过，迁移重复执行完整。Phase 1 账户、档案、权限单测通过。npm run build 通过。初次桌面与手机测试发现可选空网址触发 URL 解析异常，已添加格式保护，正在回归。原件缺失，tests/coverage.test.ts 为任务书迁移版。继续做 Q011 录入、签认、冻结。
08:14 · Phase 1 空 URL 修复后，Playwright 桌面、360px 建档与登录切换 2/2 通过。
08:25 · Phase 2/3 · Q011 导入到签认桌面/360px 2/2 通过，冻结、留存、首次有效锁定及到期单测 3/3 通过。npm run demo 可重复执行，固定样例来自 1200 个计划格。两个独立 SQLite 库。正在做矩阵与导出。
08:35 · Phase 3/4 · 样本、证据、题单、抽查与报告已接入。Playwright 两端完整走到 4 次未提及、审核封存和矩阵结论，2/2 通过。生成中文 PDF 和 ZIP 测试通过。下一步从基线走到诊断和发布复测，继续补充界面与安全测试。
08:37 · 客户端完整矩阵抽查、异议、筛选导出在桌面和 360px 各通过 1 个测试。tests/content.test.ts 已定义内容决策到复测预期。
08:44 · 首轮完整交付测试中，桌面选择器误中生成前的资料弹窗，改为等待“文稿详情”。手机 PDF 文本显示 4/4、1 条新增，但反查 0 条。定位前端默认采样时间截断秒数导致同分钟复测早于发布，保留默认原始时间，重跑双端。
08:46 · Phase 5–6 已完成本地闭环。修复时间精度后 tests/workflow.spec.ts 完整桌面、360px 2/2 通过（34.7s / 34.1s），反查 1 格与 1 条，PDF 已生成。Phase 7 四适配器请求构造及合成解析测试 2/2。核查 SDK dashscope 2.1.7、volcengine-ark-runtime 5.0.64。直连文档仍被 403 限制，绝无付费实调。下一步任务调度和安全检查。
08:53 · Phase 7–8 · 运行 npm run build、19/19 本地测试通过。首轮只读核查在未提交 work 工作区。SEC-01 阻塞，内存库撤销 retain 后可见原件 0、存留原件 1。SEC-02 网页解析依赖链 npm audit 8 high 1 moderate。不可发布，下一步修复并回归。全文见交付安全记录。

09:08 · 修复 SEC-01（撤销时清除证据和图片，到期删除说明）、SEC-02（替换解析链，npm audit 首次复查为 0）。sharp 校验实际解码，覆盖附件令牌和撤权，时间窗口、误匹配、留存与重审 8/8。真实子进程停止再拉起后会话和队列保持，任务各执行一次。Docker 代理证书报错后用 BuildKit 临时挂载 CA 重试成功，scripts/check-container.sh 正式与隔离演示两种断网只读容器通过，包括中文 PDF。tests/privacy.spec.ts 桌面/360px 密码登录及浏览器标记检查 2/2。127/150 缺口、首轮基线需明示、题库新旧版及跨三轮不择优、筛选和导出 3/3。继续在 web/pages/Overview.tsx、tests/operations.spec.ts 检查新界面和本地调度，随后完善合同变更、核账及文档，末轮全量回归。恢复用 npm run build、npm test、npm run test:e2e。临时日志 /tmp/geo-*.log，系统重启后可能不保留。

09:26 · 7 本地实现完成，8 进行中。合同换题双人签认、密码变更、分享撤销、预算补记与暂停、联网证据校验已实现，新增迁移 006、007。桌面与 360px 浏览器上一轮 10/10，追加与调整用例 4/4（/tmp/geo-e2e-all1.log、/tmp/geo-more-e2e.log），采样、权限、任务回归 13/13（/tmp/geo-proof3.log）。10 种宽度页面检查及 API 配置说明已完成。合成 CSV 校验与 npm run demo:export 已通过。接下来核对 PDF、发布反查定位、补操作文档，重装后全量回归，更新云配置草稿。原始 CSV、测试脚本与四平台授权仍缺，不推送、不上线。

09:38 · Phase 8 回归。修复跨轮次反查平台定位，复测日期、原问及配置一致性校验，报告筛选与合同缺口独立。发现两台浏览器共用 IP 触发 429（/tmp/geo-rate-mobile-before.log），改为认证账号隔离后双端 2/2（/tmp/geo-rate-after2.log）。固定响应限定内存测试库，不参与真实联调状态判定。八种正文与逐节事实校验、有效缺口建议、A 至 H 调度及模型采纳等 9/9（/tmp/geo-transport-after.log）。新建 npm run smoke 校验正式入口与演示客户。锁文件重装、两库迁移 001–007 和构建完成（/tmp/geo-clean-build.log）。重复演示初始化结果一致。正执行全量单测、桌面/手机、镜像和归档自检，随后完成操作、安全、架构和测试文档。

10:34 UTC · 用户追加授权 GitHub 推送、Netlify 演示及运行缓存交付。已验证本地静态构建、断网导出、浏览器隔离和两种宽度 12 项流程，缓存包位于 delivery/GEO-Netlify.zip。当前云环境访问 api.netlify.com 在 CONNECT 阶段返回 403，官方 CLI 连接失败，等待应用已保存的域名设置。

10:50 UTC · 按用户要求改为免登录的公开在线首页和预览页，直接提供 150 条模拟结果。用户确认 Netlify 站点 amazing-fox-a03706 关联本仓库。增加 preview、demo、login 三个独立目录入口，保留原浏览器练习数据。已完成本机构建、类型校验及两种宽度的首屏与筛选检查。云环境对 Netlify 连接仍返回 403，线上状态须核对生产部署。

10:59 UTC · 移除工作台等待页，首屏直接渲染公开样本，模拟编辑引擎在后台加载。已在本机用 1440px 和 360px 的全新浏览器上下文阻塞后台脚本，验证从首页进入、搜索 S001 和查看豆包回答。构建及归档已校验。云环境未放行 Netlify 域名，线上发布状态待核实。

11:06 UTC · 进一步复现旧页面脚本未返回时刷新，新页面可能合并同址请求而继续等待。已按每次启动分别请求，页面内的备用加载也使用不同地址。旧版创建练习项目后切换到新版，即使首次请求被阻塞也能看 S001 证据。刷新后确认原项目仍在，检测中心可进入。

14:08 UTC · 原站公开首页增加平台对比、变化筛选和逐题证据。访客可直接复制本题链接或下载完整中文 PDF。禁用 JavaScript 时工作台保留静态摘要和导航。发布包仅包含两轮合成样本，首页交互不依赖数据库或工作线程。已在本地核查 320 到 1440 像素布局、S060 千问的分享链接、S131 元宝待核实状态和完整 150 题报告。Netlify 站点请求仍在云环境连接阶段被拒，生产状态待核实。
