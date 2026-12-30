# 基连互动 GEO · 交接与恢复

## 2026-12-30 · 主线统一交接

[当前版本与检查结果](docs/MAIN_RELEASE.md)对应 [bfceecf9e76787e1b93c4f151e5aaadc77a4bf67](https://github.com/cvcingcvc-code/geo/commit/bfceecf9e76787e1b93c4f151e5aaadc77a4bf67)。从 `main` 获取[版本清单](docs/DEPLOY_COMMIT)，按清单固定代码。新管理员空库可见 15 项企业菜单和 4 个服务入口。预发布按提交号、镜像 ID 和 HTTPS 内容逐层查验。仅限合成演练，尚未在公司实例切换。以下内容记录历史版本。

## 2026-12-30 · 独立受限预发布复核

[本次报告](docs/RELEASE_CROSSCHECK_20261230.md)与[41 项台账](docs/RC41_RECHECK.md)取代下方历史放行结论。以 `feat/geo-release-qa` 的 44e8cdf 和 3e6a4ab 为核对起点，在 `fix/geo-crosscheck-20261230` 产生候选 [467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd](https://github.com/cvcingcvc-code/geo/commit/467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd)。原分支未变。修复咨询撤回顺序、强制暂停解除保护、按平台未提及及失败统计、初查文案、回执刷新和依赖告警。重新运行独立构建、全量回归、QA01、交付峰值、重启、双企业隔离、HTTPS 和断网恢复。

允许内部合成演示与封闭演练。临时 Linux 作业结束后环境已释放，未发布镜像。没有真实联调、实体手机验收、公司主机验收、公开服务或生产切换。公司团队使用[预发布操作手册](docs/STAGING_DEPLOYMENT.md)，只按已批准的完整代码 SHA 重建。

## 2026-12-29 · 独立商业化分支

从 `63c9bd9` 开始，在 `feat/geo-commercial-pilot` 追加访客诊断、销售、模型授权、合同权益、按平台分析、内容签认、成本和运维能力。原有迁移、正式四平台和演示包保留。云端 CI 采用合成数据。审查范围、提交、实测结果与未验证项分别见[审查台账](docs/PROJECT_AUDIT.md)、[交接报告](docs/FINAL_DELIVERY_REPORT.md)和[验收清单](docs/BUSINESS_ACCEPTANCE.md)。

尚未合并主线、执行生产部署、进行真实模型联调或替公司批准对外运营。下一步由公司先进行受控预发布验收。后文保留历史进展。

## 2026-12-27 · 主线合并与首月试点

`main` 从 `232bd1e` 快进到 `feat/brand-diagnosis-entry` 的 `f3dee89`，完整保留 22 个提交。新增开发提交 `62fa9b1`。以下 12 月 25 日及更早记录仅反映当时的分支状态。

- **首月经营复盘**位于客户驾驶舱。新增迁移 `016_customer_outcomes.sql`，旧库启动时追加。客户可逐期确认数字、留痕更正及单独下载复盘 CSV。保留未核实状态，满两个完整 30 天才计算差额。参考[客户指南](docs/CLIENT_GUIDE.md)和[一页验收单](docs/PILOT_REVIEW.pdf)。
- **诊断与复测**分列较服务前和较上轮变化，探索轮不进入正式趋势。跨日复现要求基线未搜到、连续两轮搜到、同条件且四平台记录完整，按实际采样日核对。官网引用率使用当轮冻结的官网和当前仍获授权的可分析副本。官网自检按当前档案域名筛选，离线检查不能证明网站在线。
- **交互与演示**修复查看历史轮次误跳到最新、初始化失败卡屏和角色切换后旧权限残留。静态引擎启动时限 60 秒，临时只读资源下载最多重试一次，完整性校验与写入不重放。手动上传包 `a004f6e6cdf2decac041` 已更新，详见[发布说明](docs/NETLIFY.md)。
- **市场证据**见[同类产品和公开使用反馈](COMPETITOR_RESEARCH.md)。首页用试点步骤替代缺少原报告的行业数字，公开文章仅用于选题核实。模拟试点、离线响应和匿名讨论都不能证明付费客户的经营收益。
- **验证边界**见[验收记录](TEST_REPORT.md)。没有使用真实客户资料、调用付费平台、发文、推送或手动上线。正式服务仍需受控部署、获授权的试点和平台联调。

## 2026-12-25 17:53 北京时间 · 分支封存与下次新窗口续接清单（`feat/brand-diagnosis-entry` 分支）

当前开发与交付成果已全部安全提交并推送至 `feat/brand-diagnosis-entry`（**未合并 `main`**，`main` 保持在 `232bd1e`），PR #1 线上预览地址：`https://deploy-preview-1--amazing-fox-a03706.netlify.app/demo/#page=diagnosis`。

- **已完成并验证的交付基线**：
  - 品牌诊断入口、macOS 纯白毛玻璃 UI、4 行业真实案例外链、6 大国内扩展 AI 生态、7 项官网 GEO 自检、事实驱动 3 渠道实证稿包与 5 维防广告词质检、5 步实战闭环体检看板、多轮归因时间轴、飞书汇总报告推送链路（默认关）、会员与对公核销、多公司隔离流水线、右上角角色下拉菜单左对齐与切换提示。
  - 落地手册全套入库：`docs/LAUNCH_PLAYBOOK.md`、`docs/RISK_AND_CONTINGENCY_PLAYBOOK.md` 与 8 页 A4 印刷级中文 PDF `docs/基连互动GEO_落地部署与实战运营手册.pdf`。
  - 全量验证基线：`npm run format:check`、`npm run build`（0 告警）、**154 / 154 单测**、**40 / 40 桌面与 360px 端到端测试**、`npm run build:netlify`（50 项资源与 6 张新表零残留巡检）全绿。
- **已定位的线上待优化点（供新窗口直接接手）**：
  - 用户在国内直连 Netlify 静态预览时，浏览器下载 2.2 MB WASM 演示引擎（`runtime-geo.js` 1.2 MB + `engine.wasm` 673 KB + `demo-cache.bin` 331 KB）容易触发 `web/portable-start.ts` 的 18s / 12s 超时，导致提示「演示交互引擎连接失败」而暂时无法切换角色；且用户本机 Windows 尚未安装 Node 24 / Git，倾向于**零本地安装的云端部署路线**。
- **下次新窗口建议优先动作（二选一或并行）**：
  1. **抗弱网优化 Netlify 静态预览**：将 `web/portable-start.ts` 下载超时放宽至 60s 并增加自动重试，同时补充静态只读视角切换兜底（严守 `AGENTS.md` 权限边界，不泄露未授权数据）。
  2. **零本地安装云端真后端一键部署**：复用根目录 `Dockerfile`（内置 Node 24 + `fonts-noto-cjk`，端口 `3000`，演示模式配 `ENABLE_DEMO=true`），补齐 Sealos / Zeabur / `render.yaml` 一键部署蓝图，或在用户连接云平台授权后直接部署上线公开 HTTPS 网址。
  3. **待用户明确授权后推进**：真实飞书群 Webhook 实发联调、四平台官方 API 逐项联调、微信/支付宝商户号接入，以及确认合入 `main`。

## 2026-12-25 14:05 北京时间 · 事实驱动 3 渠道实证稿包、防广告词 GEO 质检与 5 步实战闭环体检（`feat/brand-diagnosis-entry` 分支）

在 `feat/brand-diagnosis-entry` 分支（仍**未合并 `main`**，`main` 保持在 `232bd1e`）补齐面向真实客户落地的最后一公里业务闭环：

- **事实驱动官网 FAQ/Schema + 3 渠道实证稿包**（`shared/geo-remediation.ts`、`web/pages/DiagnosisIteration.tsx`）：自动提取当前企业品牌知识库中「已审核 · 可公开」的真实事实，带 `[事实编号]` 锚定进官网 FAQ、`FAQPage` JSON-LD 以及 **微信公众号（元宝）/ 知乎问答（千问/DeepSeek）/ 今日头条（豆包/百度）** 三套可直接发稿的实证模板；无已审事实时诚实提示先补事实，绝不杜撰。
- **发文前 GEO 质检与违禁广告词拦截**（`scoreDraftGeoQuality`）：按 5 项实证指标实时打分（首段 160 字品牌强绑定、TL;DR 结论前置、量化/已审证据、零夸大违禁广告词、官网母本锚定），自动拦截「全网第一 / 100%保证」等降权违规表述。
- **5 步实战闭环体检看板**（`evaluateBusinessLoopHealth`、`web/pages/Diagnosis.tsx`、`web/pages/DiagnosisTrace.tsx`、`web/pages/DiagnosisIteration.tsx`）：实时扫描当前企业 5 个关键执行环节（基线封存 → 权威事实库 → 官网 7 项自检 → 分平台发布核验 → 14/30 天同入口可比复测），高亮当前首要卡点并提供一键直达按钮；同时明确声明完成整改动作不直接增加覆盖，最终以复测独立问题命中为准。
- **落地部署、风险防控与实战运营手册归档（双 Markdown + 8 页 A4 印刷级 PDF）**（`docs/LAUNCH_PLAYBOOK.md`、`docs/RISK_AND_CONTINGENCY_PLAYBOOK.md`、`docs/基连互动GEO_落地部署与实战运营手册.pdf`、`README.md`）：完整沉淀三套部署命令、6 家服务商服务端 `.env` 密钥清单、三端 8 项体验走查清单、文案分工 SOP、2026 竞品优势对比、30 天冷启动路线、6 大棘手问题第一方案、4 条 Plan B 退路、地推心态 4 心法，以及**五大类 12 项全周期核心风险登记表（R-01 至 R-12，覆盖技术/API、合规/秘密/隔离、商业/价格、交付波动与市场演示）与日/周/月风控自查节奏**（逐页视觉核验零截断，不含任何真实秘密值）。
- **演示角色切换交互与下拉菜单体验修复**（`web/main.tsx`、`web/style.css`、`tests/diagnosis.spec.ts`）：修复 `.dropdown button svg:last-child` 把未选中项图标与「新建企业」强行推至右侧并染蓝的错位 Bug，改用显式 `.check` 类名、提高毛玻璃浮层不透明度并补齐分隔线；修复初始自动登录覆盖手动切换的竞态，增加切换中 loading 防连点、失败自动重连、保留 `/demo/` 规范路径、诚实提示演示引擎加载进度及切换成功角色权限 Toast 提示。
- **本地全量验证结果**：`npm run format:check`、`npm run build`（0 告警）、**154 / 154 项**单元与集成测试、**40 / 40 项**桌面与 360px 移动端 Playwright 端到端测试（新增菜单左对齐与四角色连续切换用例）、`npm run build:netlify`（50 项资源零残留巡检）全部通过。

## 2026-12-25 13:13 北京时间 · 国内扩展 AI 矩阵、防“抄内容不提品牌”质检、分平台发稿清单与 30 天冷启动试点（`feat/brand-diagnosis-entry` 分支）

在 `feat/brand-diagnosis-entry` 分支（仍**未合并 `main`**，`main` 保持在 `232bd1e`）围绕真实业务转化闭环完成以下升级：

- **国内主流 AI 扩展观测生态**（`shared/diagnosis.ts`、`web/pages/Diagnosis.tsx`、`web/pages/diagnosis.css`）：保持 `shared/coverage.ts` 核心四平台（豆包/千问/元宝/DeepSeek）冻结验收口径不变，新增 **Kimi、文心一言 / 百度 AI、智谱清言、夸克 AI 搜索、秘塔 AI 搜索、纳米 AI 搜索** 6 大扩展预留生态卡片与各自信源偏好指引（明确不混入四平台验收分母）。
- **防「AI 抄内容不提品牌」实体绑定质检**（`shared/sampling-assist.ts`、`web/pages/DiagnosisOpsTools.tsx`）：官网 GEO 离线自检由 6 项升级至 **7 项**，新增首段前 160 字品牌全称强绑定与可引用量化数据检测。
- **分平台发稿清单 + TL;DR 整改模板 + 30 天冷启动验证路线**（`shared/geo-remediation.ts`、`web/pages/DiagnosisTrace.tsx`、`web/pages/DiagnosisIteration.tsx`）：整改包结合本轮实测高频引用域名输出四平台差异化渠道发稿建议，FAQ/Schema 模板升级为「TL;DR 结论前置 + 品牌实体强绑定」，并将「15–20 题 × 30 天低门槛冷启动试点路线」写入整改包与 A4 老板诊断简报 PDF。
- **本地全量验证结果**：`npm run format:check`、`npm run build`（0 告警）、**153 / 153 项**单元与集成测试、**38 / 38 项**桌面与 360px 移动端 Playwright 端到端测试、`npm run build:netlify`（版本 `99c98e5778daa187f8b8`，50 项资源零残留巡检）全部通过。

## 2026-12-25 10:31 北京时间 · 飞书汇总报告推送链路打通与 PR 预览底部灰条清理（`feat/brand-diagnosis-entry` 分支）

在 `feat/brand-diagnosis-entry` 分支（仍**未合并 `main`**，`main` 保持在 `232bd1e`）完成飞书运营汇总报告链路与预览体验修复：

- **飞书汇总报告全链路打通**（`shared/feishu-report.ts`、`server/services/feishu.ts`、`server/daily.ts`、`server/app.ts`、`netlify-demo/runtime.ts`、`web/pages/Portfolio.tsx`、`web/pages/portfolio.css`、`.env.example`、`tests/feishu.test.ts`）：
  - 仅允许官方飞书/Lark HTTPS 机器人端点（`open.feishu.cn` / `open.larksuite.com` 的 `/open-apis/bot/v2/hook/...`），拒绝内网/HTTP/任意域名（零 SSRF）；支持官方 Webhook v2 `HMAC-SHA256` 签名校验。
  - 默认关闭外发（`ALLOW_FEISHU_NOTIFY=false`），凭据仅配置在受控服务端 `.env` 且不进入前端或日志；正式库每日北京时间 07:35 汇总完成后幂等自动推送 1 次，演示环境严格禁止外发真实群。
  - 在「多客户运营总览」新增「飞书汇总报告」弹窗，支持 Markdown 正文与飞书 v2 交互卡片 JSON 预览、一键复制以及正式库受控一键推送。
- **PR 预览站底部 Netlify 灰条彻底清理**（`web/main.tsx`、`netlify-demo/overview.js`、`netlify-demo/overview.css`）：在公开首页与工作台增加 `MutationObserver` 自动清理被 CSP 拦截的 Netlify PR 预览外部 Drawer 节点（兼容 Shadow DOM）。
- **本地全量验证结果**：`npm run format:check`、`npm run build`（0 告警）、**152 / 152 项**单元与集成测试（新增 5 项飞书安全/签名/幂等推送单测）、**38 / 38 项**桌面与 360px 移动端 Playwright 端到端测试、`npm run build:netlify`（版本 `9edb126f1abeb03cf42a`，50 项资源零残留巡检）全部通过。
- **未验证边界**：真实飞书群机器人实发需在受控正式服务端填入真实 `FEISHU_WEBHOOK_URL` 并显式开启 `ALLOW_FEISHU_NOTIFY=true` 后联调；四平台官方 API 与微信/支付宝商户号仍待授权联调，`main` 保持未合并。

## 2026-12-24 21:42 北京时间 · 首屏主包瘦身、零告警构建与「整改动作 → 复测归因时间轴」（`feat/brand-diagnosis-entry` 分支）

在 `feat/brand-diagnosis-entry` 分支（仍**未合并 `main`**，`main` 保持在 `232bd1e`）完成两项工程与产品闭环迭代：

- **首屏性能与构建零告警**（`web/main.tsx`、`shared/wordbank-files.ts`、`web/pages/Production.tsx`、`scripts/check-netlify.mjs`）：将 `Reports`、`Monitor`、`Permissions`、`Showcase` 改为 `deferred()` 按需懒加载，并统一 `fflate` 静态导入消除 Vite `[INEFFECTIVE_DYNAMIC_IMPORT]` 告警；生产主包由 `462.81 kB` 降至 **`427.63 kB`**（`-7.6%`），Netlify 主包由 `499.35 kB` 降至 **`447.94 kB`**（`-10.3%`）。
- **「整改动作 → 复测归因时间轴」**（`server/services/diagnosis-hub.ts`、`web/pages/DiagnosisIteration.tsx`、`web/pages/diagnosis.css`、`tests/diagnosis.test.ts`）：在多轮「数据与迭代」看板新增 `actionTimeline`，严格按当前企业（`ctx.pid`）时序串联官网 GEO 可读性自检、人工发布登记与同入口复测轮次变化，并显式标注「多因素可能同时变化，不直接认定单一动作必然带来增长」的审计边界。
- **本地全量验证结果**：`npm run format:check`、`npm run build`（0 告警）、**147 / 147 项**单元与集成测试、**38 / 38 项**桌面与 360px 移动端 Playwright 端到端测试、`npm run build:netlify`（版本 `7370bf98cd1a54fe5da8`，50 项资源与 6 张新表零残留巡检）全部通过。

## 2026-12-24 21:18 北京时间 · 迎检收尾全量复验、文档口径对齐与 CI 零告警升级（`feat/brand-diagnosis-entry` 分支）

在 `feat/brand-diagnosis-entry` 分支（仍**未合并 `main`**，`main` 保持在 `232bd1e`）完成迎检前最终收尾与全量复验：

- **CI 零告警与文档入口对齐**：`.github/workflows/ci.yml` 升级至 `actions/checkout@v7` 与 `actions/setup-node@v7`（消除 Node 20 弃用告警）；`docs/NETLIFY.md` 补充品牌诊断中心入口；`DELIVERY_REPORT.md`、`TEST_REPORT.md`、`NEXT_STEPS.md` 顶部统一回填迎检完结版实测数据与边界说明。
- **本地全量验证结果（Node `v24.24.0`）**：`npm audit` 0 漏洞；`npm run format:check`、`npm run build`（主包 `462.81 kB`）通过；**147 / 147 项**单元与集成测试通过；**38 / 38 项**桌面与 360px 移动端 Playwright 端到端测试通过；`npm run build:netlify`（版本 `e92ab960a248f090c777`，42 项资源与 6 张新表零残留巡检）通过；`demo:export` + `delivery:check`、`demo:showcase` 及 3000 端口隔离库 `smoke` 冒烟全部通过，无残留后台进程。
- **未验证边界**：四平台官方 API 仍为 `待联调`（0 付费调用），微信/支付宝商户号尚未接入，生产域名部署与是否合入 `main` 待最终拍板。

## 2026-12-24 20:45 北京时间 · 真实多行业案例、安全加固、多公司流水线、数据迭代、macOS UI 与 CI（`feat/brand-diagnosis-entry` 分支，PR #1 预览）

在 `feat/brand-diagnosis-entry` 分支（仍**未合并 `main`**，`main` 保持在 `232bd1e`）完成以下增量能力与验证：

- **4 行业真实公开案例上线**（`shared/real-cases.ts`、`scripts/public-report.ts`、`web/pages/DiagnosisLandingExtras.tsx`）：覆盖教育托管（上海长宁区托管班 + 官方备案但未上榜的上海长宁泰尼汉托育有限公司改造拆解）、家装设计、口腔种植牙、B2B 财税代账，均附真实可点击原文链接，实时展示在公开首页与品牌诊断页。
- **安全与合规加固**（`shared/sampling-assist.ts`、`server/services/diagnosis-hub.ts`、`server/services/membership.ts`、`scripts/check-netlify.mjs`、`docs/SECURITY.md`）：`npm audit` 0 漏洞；拦截密钥/Token/私钥文本进入草稿、线索、官网自检与订单备注；`demo` 空间禁止录入 11 位真实手机号；官网自检拒绝本机/内网 URL；Netlify 纯净包巡检扩展覆盖 6 张新表。
- **多公司自动化流水线验证**（`tests/multi-company-pipeline.test.ts`）：模拟 3 家不同行业企业（教育托管、口腔医疗、工业制造）并发开户、42 次跨公司 IDOR 探测全 404 拦截、并发队列排空、会员对公核销、单公司撤权零串联及 SQLite 磁盘库重启恢复。
- **多轮「数据与迭代」闭环 + 整改包 + 老板简报**（`diagnosisIterations`、`web/pages/DiagnosisIteration.tsx`、`shared/geo-remediation.ts`、`web/pages/Diagnosis.tsx`）：复用 `shared/coverage.ts` 计算同入口可比趋势、P0 掉出预警与 P1 持续缺口；支持一键生成官网整改 FAQ + `FAQPage` JSON-LD Schema 模板包，以及可打印 A4 PDF 的老板诊断简报。
- **全站 macOS 纯白毛玻璃 UI 统一**（`public/logo.svg`、`web/style.css`、`web/pages/diagnosis.css`、`web/pages/cockpit.css`、`web/pages/overview.css`、`web/pages/wordbank.css`）：统一全站导航栏、毛玻璃侧栏/顶栏、苹果系统蓝主题、弹簧缓动与触感反馈，并隐藏 Netlify PR 预览底部被 CSP 拦截的灰条。
- **GitHub Actions CI 门禁**（`.github/workflows/ci.yml`）：自动安装 `fonts-noto-cjk` 并执行格式检查、构建、全量单测与 Netlify 纯净包验证。
- **本地验证结果**：格式检查、TypeScript + Vite 构建、**147 / 147 单元与集成测试**（含多公司流水线与安全/迭代/整改包用例）、Netlify 42 项资源核验、Playwright 桌面 + 360px 移动端回归全部通过。
- **未验证边界**：四平台官方 API 仍为 `待联调`（0 付费调用），微信/支付宝商户号尚未接入，生产域名/局域网正式部署与 `main` 合并待确认。

## 2026-12-24 16:38 北京时间 · 会员权益、对公支付核销与 Bug 修复（`feat/brand-diagnosis-entry` 分支，PR #1 预览）

在 `feat/brand-diagnosis-entry` 分支（不合并 `main`）追加会员与本地支付核销能力，并修复 3 处交互 Bug：

- **会员与对公支付核销**（迁移 `015_membership_orders.sql`、`shared/membership.ts`、`server/services/membership.ts`）：支持试用版 / 标准版 / 旗舰版配额看板（实时对照已用独立题数与竞品数）、1/3/12/24 月周期创建本地对公合同订单、运营凭合同号/流水号核销开通与同档位续期顺延、取消/退款作废自动暂停会员；微信支付与支付宝如实标注「待接入商户号」并拦截未授权扣款。
- **已修复 3 处 Bug**：1）`DiagnosisTiers.tsx` 切换企业时默认企业名未同步；2）`DiagnosisOpsTools.tsx` 切换企业时默认题号与官网 URL 未同步；3）`web/main.tsx` 演示身份登录切换时丢弃 `location.hash` 导致 `#page=diagnosis` 深链失效。
- **本地验证结果**：完整 `npm run verify` 与 `npm run build:netlify` 全绿——**141 / 141 单元、集成与跨重启持久化测试**、**38 / 38 桌面与 360px 端到端测试**、Netlify 42 项资源核验通过。
- **未验证边界**：微信支付/支付宝商户号尚未接入，四平台官方 API 仍为 `待联调`，`main` 分支保持未合并。

## 2026-12-24 16:18 北京时间 · 核心交付提效与数据持久化（`feat/brand-diagnosis-entry` 本地分支）

在 `feat/brand-diagnosis-entry` 分支（基于已推送 `main` @ `232bd1e`，本次提交暂留本地未合并/未推送）新增 4 项核心能力与 SQLite 持久化（迁移 `014_core_persistence.sql`）：

- **人工采样半自动解析器 + 草稿持久化**：`shared/sampling-assist.ts` 拆解引用链接、清洗正文识别品牌/竞品/官网引用与风险词（绝不从 URL 或来源栏推断品牌），按 `(pid, qid, platform)` 持久化到 `sampling_drafts`，刷新与重启不丢失。
- **竞品深度对比与品牌口碑倾向**：`competitorBenchmarks` 在正式授权与冻结规则交集下，横向对比我方与竞品的推荐顺位（首推/推荐）、确定性口碑倾向（正向/中立/风险）与高频被引用域名（仅内部复核角色可见）。
- **客户官网 GEO 可读性与结构化离线自检**：6 项离线规则检查（登录墙阻断、正文厚度、品牌与域名一致、结构化清单/FAQ、交付边界、可核验证据），零未授权抓站，历次结果持久化至 `website_audits`。
- **咨询线索跟进流转持久化**：为 `consultation_leads` 追加 `status / follow_note / updated`，支持运营按「待联系 → 已沟通 → 试点中 → 已签约 / 暂缓归档」持久化跟进。
- **本地验证结果**：完整 `npm run verify`（Node 24.24.0）与 `npm run build:netlify` 全绿——**140 / 140 单元与集成测试**（含跨 SQLite 关闭重启持久化、备份恢复与浏览器原地升级）、**38 / 38 桌面与 360px 端到端测试**、Netlify 42 项资源核验通过；主包 462.78 kB。
- **未验证 / 外部依赖**：四平台官方 API 仍为 `待联调`，正式云服务器生产部署与真实客户试点待执行。

## 2026-12-24 15:35 北京时间 · 品牌诊断入口与万小智优点吸收（`feat/brand-diagnosis-entry` 本地分支）

在 `feat/brand-diagnosis-entry` 本地分支（基于 `main` @ `006dad1`，尚未合并、尚未推送）完成 P1–P4 全部实现与本地全量验收：

- **P1 落地页升级**：四步闭环主线导航（看清现状 → 规划选题 → 创作内容 → 分发登记与复测，无数据时显示“待核”）、交互式静态演示 Tab（合成数据，标明静态示例）、带出处的行业趋势卡（统一标注“第三方公开数据，未经本公司核实”），保留口径实验室、防作弊体检器与一页纸执行单。
- **P2 诊断深度**：逐题溯源视图（四平台三态、授权可读回答摘录、引用来源、同题竞品）、未被提及/待核定位、独立指标「官网引用率」（复用 `shared/coverage.ts`，按独立问题计 1 题，空格归待核不计入分母）与监测频率计划配置（仅存计划，不触发付费调用）。
- **P3 选题与知识库打通**：未提及/待核题可一键写入词库候选（仍需人工确认签认）、品牌知识库视图（汇总调研中心事实与授权状态）、高引用公开参考链接（仅列链接与题号，不全文复制）。
- **P4 服务规格与线索**：标准版 / 旗舰版规格对比（价格一律“待定”，入口如实写 4 个主流入口均待联调）、本地咨询线索登记（新增迁移 `013_diagnosis_hub.sql`，仅存本地库且仅运营可见，不外发）。
- **本地验证结果**：`Diagnosis` 已改为懒加载，主包降至 461.95 kB（0 告警）。完整 `npm run verify`（Node 24.24.0）全部通过：格式、类型、构建、**138 / 138 单元与集成测试**、**38 / 38 桌面与 360px 浏览器端到端测试**；新增模块行覆盖 **97.88%**（`diagnosis-hub.ts` 100%、`industry-stats.ts` 100%、`diagnosis.ts` 96.42%）。
- **未验证 / 真实联调边界**：四平台（豆包/千问/元宝/DeepSeek）仍为 `待联调`，未调用付费接口、未上传真实资料、未自动发文、未合并 `main` 或推送远端。

## 2026-12-24 01:20 北京时间 · 第一阶段补充验收

现有系统基于 06c8d5c 继续开发。保留 [e2f4068](https://github.com/cvcingcvc-code/geo/commit/e2f4068) 的第一阶段快照，追加多企业集中交付、分批汇总、恢复和失效文件处理。正式系统、Netlify 合成演示和客户文件分别交付。原站地址未变，公网是否发布成功尚待核对。当前适用于演示、内部验收与受控试点。

- 已复核企业全流程、基线对比、审核和发布记录、复测、驾驶舱、职场专项、客户报告、费用、历史补交与多客户跟进。
- 单独安装源码，129 项单元和集成测试、36 项真实 HTTP 双屏浏览器测试通过。沿用已通过 52 项浏览器测试的同一公开演示包，重新检查了归档及各入口。双进程重启、容器隔离、20 张视图、5 份报告和 55 张表的验收均有记录。
- 61 家合成企业，每家 150 题、四平台 600 格。同日应交 244 包，生成与内部校验实耗 419.52 秒，全部读回。按模拟日历在北京时间 07:39:04.931 就绪，距 08:00 约 20.9 分钟。这是隔离库的合成压力演练。
- 所有用例使用隔离库，四平台结果、发布链接和时间推进为模拟。未在原业务库执行迁移，未发真实文章、外发报告或付费调用。
- 详见 [17 项交付清单](DELIVERY_REPORT.md)、[验收报告](TEST_REPORT.md)、[外部条件](BLOCKERS.md) 和 [下一步](NEXT_STEPS.md)。快照内 RELEASE.txt 记录完整提交与本机站点版本。

## 2026-12-24 00:27 北京时间 · 历史进度

- GitHub 生产分支已回读 b25c100。原站公网访问未验证。发布目录本机读回、30 项服务端浏览器测试和进程重启通过。静态站双屏复测进行中。
- 继续核对历史补报、权限变化、按时点认定的链接、跨批相似问题、职场日清单和多企业导出。本轮仅使用隔离测试库。日历验证采用模拟时钟。
- 手册、样本、验收边界与外部依赖见 [交付记录](DELIVERY_REPORT.md)。

## 2026-12-24 00:18 北京时间 · 上一阶段

- 本轮基于 06c8d5c，保留原有代码、品牌和历史迁移，仅追加 008 至 012。已分批推送 89e464c、78c0f93 与 61dff58。代码、公开演示、交付报告和操作说明见 [阶段清单](DELIVERY_REPORT.md)。
- 站点原址保持不变。公开演示对外只提供合成样本，访客可以直接阅读 HTML 概览，交互记录保存在各自浏览器。云环境无法访问原站，需另行确认线上版本。
- 正式服务适合受控试运行，具备账号隔离、持久化、服务端任务、费用与权限复核、人工证据导入、复测、周期交付和备份恢复。真实平台、客户授权与实际服务器仍待配置，未进行付费调用。
- 17 项清单均有状态。第一份打包快照已生成。最新一轮重点为分行业拓词、成本明细和发布效果逐条核验。完整回归以 [测试报告](TEST_REPORT.md) 当前记录为准。

## 基线归档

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

## 2026-12-23 23:27 北京时间 · 商业交付阶段启动

起点 06c8d5c，本机 3000 端口健康、无会话登录检查和固定演示均通过。原站与业务库保留，先验收条件见 NEXT_STEPS.md。新增依赖仅用于 Excel 导入导出，npm audit 初查为 0。联网限制见 BLOCKERS.md。

## 2026-12-23 23:49 北京时间 · 首批集成

基于原有 7 次迁移增加 4 次。完成词库与职场样本、客户驾驶舱、调度进度、人工证据导入、批量生产、发布复测、定时交付、备份恢复和跨设备鉴权。首轮桌面与 360px 浏览器检查 10 项通过。新归档可在无图形界面的环境复算。本地双进程与演示构建通过专项验收，完整回归进行中。没有触碰正式客户库、发布文章或执行付费 API。

## 2026-12-23 23:57 北京时间

首批 89e464c 已推送并核对 origin/main。第二批演练、组合客户管理、词库和交付调度在隔离环境完成分项测试。继续核验整站与交付证据。
