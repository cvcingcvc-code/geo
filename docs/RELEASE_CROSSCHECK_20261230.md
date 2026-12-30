# 基连互动 GEO 系统 · 受限预发布部署验收报告

> **版本提示**　[主线交接与现行限制](MAIN_RELEASE.md)已更新。下文中的旧分支、提交和镜像仅用于追溯。

2026 年 12 月 30 日（北京时间）　｜　[代码快照](https://github.com/cvcingcvc-code/geo/tree/467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd) · [41 项复核表](RC41_RECHECK.md) · [本次全量回归](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126) · [公司操作手册](STAGING_DEPLOYMENT.md)

**结论为允许内部合成演示，暂不接入真实客户和付费能力。** 在 GitHub 托管的全新 Linux 执行器完成受限部署、回环 HTTPS 和销毁前复核。本轮未创建公司常驻实例、对外网址或可拉取的已发布镜像。本报告不代替公司的上线审批。

| 场景 | 放行结论 | 依据与尚缺条件 |
|---|---|---|
| 内部演示 | **通过，限合成数据** | [独立演示包](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895729)双视口通过。正式模式空库不展示演示企业，未开通模型时只预览问题。不向客户展示为实测结果。 |
| 内部运营 | **未通过正式运营，允许封闭演练** | [双企业权限和销售流程](https://github.com/cvcingcvc-code/geo/actions/runs/52674033113/job/163011895204)与[临时容器](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895782)通过。公司主机、账号责任人、代理来源、监控、隐私受理渠道与异地恢复未签收。 |
| 授权客户试点 | **未通过** | [客户报告结构](https://github.com/cvcingcvc-code/geo/actions/runs/52674098262/job/163012114189)可复核。没有客户授权、供应商用途许可、真实一题与费用对账、真机及目标环境验收。 |
| 免费公开诊断 | **未通过** | [初查与刷新](https://github.com/cvcingcvc-code/geo/actions/runs/52674091717/job/163012091711)只验证问题预览。缺公网准入与限流实测、获客用途许可、客户告知、三题受控试验和成本签批。 |
| 正式商业收费 | **未通过** | [线索转单和核销](https://github.com/cvcingcvc-code/geo/actions/runs/52674033113/job/163011895204)使用合成凭证。没有真实付费授权、合同和财务对账、试点交付、生产容灾和回退签收。 |

## 1　来源和构建边界

| 用途 | 分支与完整提交 |
|---|---|
| 原始代码，独立重建和重测 | `feat/geo-release-qa` · [44e8cdf83f2567b0e944d08783e9cd67e850572d](https://github.com/cvcingcvc-code/geo/commit/44e8cdf83f2567b0e944d08783e9cd67e850572d) |
| 指定交接资料 | 同分支 · [3e6a4abb5ab5a6490f258ef0ca0452771bc7c6d3](https://github.com/cvcingcvc-code/geo/commit/3e6a4abb5ab5a6490f258ef0ca0452771bc7c6d3) |
| 新修复候选，实际预发布取此代码 | `fix/geo-crosscheck-20261230` · [467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd](https://github.com/cvcingcvc-code/geo/commit/467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd) |

先读取指定交接快照中的最终报告、Bug 台账、修复日志、已知问题、回归、业务、安全、部署清单、预发布、生产、API、指标、费用、备份恢复共 14 份文档。[原版到交接版的比较](https://github.com/cvcingcvc-code/geo/compare/44e8cdf83f2567b0e944d08783e9cd67e850572d...3e6a4abb5ab5a6490f258ef0ca0452771bc7c6d3)仅一个后续提交，新增 BUG_FIX_LOG、BUG_REPORT、DEPLOYMENT_CHECKLIST、FINAL_RELEASE_REPORT、KNOWN_ISSUES、REGRESSION_TEST_REPORT、SECURITY_REVIEW，修改 BUSINESS_ACCEPTANCE，均位于 docs，合计 8 份 Markdown。没有应用、迁移、工作流或构建配置变化。

[交接版到新代码的差异](https://github.com/cvcingcvc-code/geo/compare/3e6a4abb5ab5a6490f258ef0ca0452771bc7c6d3...467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd)共 4 个提交，涉及 19 份文件，包含新增测试、最小实现修复、依赖锁文件和隔离验收工作流。修复后全量重跑。报告所在的后续文档提交不作构建依据。未合并、改动 main 或更新原候选分支。辅助 QA 分支只用于编排，验收以日志中检出的应用 SHA 为准。

## 2　构建及镜像身份

| 用途与日志 | 本机镜像标签 | 本机镜像 ID |
|---|---|---|
| [原版复建](https://github.com/cvcingcvc-code/geo/actions/runs/52671034249/job/163002139793) | `jilian-geo:candidate-44e8cdf83f2567b0e944d08783e9cd67e850572d-20261230T032724Z` | `sha256:905264c4bef7a1e81ea39b89541f8e0449ad4c128b243a42840a599cd8d9c6a4` |
| [修复候选，Ubuntu 26.04](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895782) | `jilian-geo:candidate-467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd-20261230T034938Z` | `sha256:f759336c5e12cb87f6fbf8cc141be791b26bb12fb736ef0fe1c237164b90ee1c` |
| [同一修复候选，Ubuntu 24.04 + Compose v2](https://github.com/cvcingcvc-code/geo/actions/runs/52674098262/job/163012114551) | `jilian-geo:candidate-467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd-20261230T035013Z` | `sha256:ed65993e5163b1a9326e51f672ff9c76e69b11be2d5ce0e69c4d45f9d53688cb` |

原始版与最终版分别单分支克隆至新的 `geo-rc`，核对祖先关系、分离检出、HEAD、空的 `git status --porcelain` 和无工作区 .env。构建和测试在不同执行器。使用 `bash deploy/upgrade.sh <完整代码SHA>` 从提交归档构建并核对镜像 revision。候选临时别名 `jilian-geo:pilot` 对应本机已核 ID。没有推送镜像或导出含数据的制品。不同构建的时间戳、证明信息与基础镜像均可能影响 ID。公司重建时以新制品的实际 ID 和仓库摘要建立追溯关系，不能引用临时镜像 ID 作为新制品的凭证。

[端到端 HTTPS 浏览器复验](https://github.com/cvcingcvc-code/geo/actions/runs/52674288669/job/163012726435)另用 Ubuntu 24.04.5 和 Compose 2.38.2，从同一候选提交独立重建。标签为 `jilian-geo:candidate-467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd-20261230T035130Z`，本机 ID 为 `sha256:3ec9844540f3fde477daf164e05f1fa9b6f44e2d27a8c4164d5cda544eb2c6a1`。

## 3　环境、配置和运行状态

- 主验收机为 GitHub 托管 Ubuntu 26.04.1 LTS x86_64，Node.js 24.24.0、Git 2.56.1、Bash 5.3.9、Python 3.14.4、Docker Engine 29.4.2、Buildx 0.39.1、Compose 5.1.3，初始根盘可用约 86 GiB。BuildKit 解析的 Node 基础镜像为 `node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202`。另用 Ubuntu 24.04.5、Node.js 24.22.3、Docker Engine 28.0.4、Buildx 0.39.1、Ubuntu 软件源的 Compose 2.40.3 重新构建，并通过同一组配置校验、HTTPS、重建、留资、断网备份恢复和撤回检查。
- 使用 `compose.production.yaml`、`compose.staging.yaml`、`/etc/geo/staging.env`、`/etc/geo/staging.image.yaml`。目录 0700，配置 0600。项目 `geo-staging` 只使用独立空卷 `geo-staging_stage-db`，容器内 /data。一个应用实例带 HTTP 与 Worker，未横向复制应用，未使用开发 compose.yaml 或生产数据卷。
- [门禁脚本](../deploy/check-release.sh)校验合成配置、镜像和运行中挂载。服务端口为 127.0.0.1:3031 到容器 3000。Nginx 用临时自签证书与测试域名，客户端指定本次信任证书，经回环 10443 验证 HTTPS。管理路径只为回环演练调整。首次创建合成管理员，核对安全 Cookie、无演示企业、健康及就绪、Worker、磁盘、三题无回答、服务重建和原会话复读。
- 首启没有模型 Key 或咨询凭据，随后仅为留资测试生成独立 `GEO_LEAD_KEY`，重建并复验。备份使用另一种独立凭据。以下为实际生效的开关，部分由 Compose 固定或提供保守默认值。模拟响应仅注入独立测试进程。

```dotenv
ENABLE_DEMO=false
SECURE_COOKIE=true
GEO_REQUIRE_ENTITLEMENTS=true
PAUSE_PAID=true
ALLOW_DETECTION=false
ALLOW_QUICK_DETECTION=false
ALLOW_GENERATION=false
ALLOW_RESEARCH=false
DOUBAO_ENABLED=false
DOUBAO_TERMS_CONFIRMED=false
QWEN_ENABLED=false
YUANBAO_ENABLED=false
DEEPSEEK_ENABLED=false
ALLOW_FEISHU_NOTIFY=false
```

未向模型、飞书、真实客户或支付系统发送数据。GitHub、依赖源和容器镜像源仅用于代码、构建和测试。任务结束时临时服务和卷已清理。公司网络、真实 DNS、TLS 证书链、自动续期、VPN 和来源 IP 转发均不在本机验证范围。

## 4　新发现和复现路径

| 编号 | 级别 | 复现与原因 | 处置 |
|---|---|---|---|
| X01 | P1 隐私 | 初查后同意咨询，直接请求删除初查。原版界面告知先撤回，服务端仍返回 200。24 小时的任务被删除，默认 90 天的有效咨询失去原页撤回入口。[失败记录](https://github.com/cvcingcvc-code/geo/actions/runs/52671303010/job/163003019618)中预期 409 实得 200。 | 已修 |
| X02 | P1 费用防护 | 已有后台暂停时再强制服务端暂停，原版仍允许清掉后台暂停位。强制设置解除后存在提前恢复的风险。没有观察到真实扣费。 | 已修 |
| X03 | P2 统计可核对性 | 单选平台时，界面与补充表无法直接区分有效未提及数和有明确失败凭据的数量，用户易把所有待核项当作未提及或请求失败。 | 已修 |
| X04 | P2 访客文案 | 无 Key 时入口仍写“免费检测”，实际只生成待复核问题。证据编号和到期后的撤回途径不够直观。 | 已修 |
| X05 | P2 控制台 | 查回执后刷新核账状态，原查询结果仍留在界面，容易误判为刚更新的状态。 | 已修 |
| X06 | 中危依赖告警 | 安装锁定依赖时出现 1 条告警，排除开发依赖后仍存在。[npm 记录](https://github.com/cvcingcvc-code/geo/actions/runs/52673967430/job/163011676997)指向 [minimatch 公告](https://github.com/advisories/GHSA-p9q2-3w37-w9wr)。未观察到实际受影响事件。 | 已修 |

## 5　修复和回归依据

- [先增加复现用例](https://github.com/cvcingcvc-code/geo/commit/3c49765f6511d477ad6e26fc3441eb51eed54192)，[修复实现](https://github.com/cvcingcvc-code/geo/commit/718cb4c6714e5211411312957c4bd632c926b9b1)，在 [1b8547c](https://github.com/cvcingcvc-code/geo/commit/1b8547c61a3042431ac1861b3e36555b20915d25) 完成格式与部署演练。中间提交的[专项检查](https://github.com/cvcingcvc-code/geo/actions/runs/52671814882)有 4 份文件格式失败，未用该次结果作交付依据。
- [初查删除](../server/quick.ts)在同一写事务内验证任务、访客和仍有效的咨询。未撤回时返回 409，撤回后可删，既有费用记录独立保留。[访客页面](../web/Quick.tsx)明确三题预览、证据核对编号与到期后的隐私受理方式。
- [费用保护](../server/spending.ts)和[控制台](../web/Control.tsx)共同限制解除暂停。服务端强停或存储保护期间按钮禁用，直接请求仍被 409 拒绝。后台暂停已设置时，强制条件解除后仍需独立确认。刷新核账状态会清除旧回执。
- [统计实现](../server/services/platform-metrics.ts)和[统计面板](../web/components/PlatformMetrics.tsx)同步新增有效未提及、明确请求失败，补充表同口径。未改正式四平台判定和计费规则。新文案对应的按钮定位同步更新，原有业务断言保留。[最终专项](https://github.com/cvcingcvc-code/geo/actions/runs/52674033113/job/163011895204)通过 21 个服务端及 6 个浏览器用例。
- [最终代码](https://github.com/cvcingcvc-code/geo/commit/467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd)仅在上一个修复版基础上更新锁文件，minimatch 11.0.22 → 11.0.31，@isaacs/nonrecursive-glob-match 1.1.10 → 1.1.14。未调整直接依赖范围或强制升级。[完整依赖与仅运行时依赖的审计](https://github.com/cvcingcvc-code/geo/actions/runs/52674098262/job/163012114189)均返回 0 条已知告警。该结果仅代表查询时 npm 可见的已知公告，不能证明不存在其他风险。

## 6　剩余风险

| 级别 | 状态及处置 |
|---|---|
| P0 停止条件 | 本轮在合成测试覆盖范围内未观察到串户、越权取得受保护资料、未授权外发或扣费。任一实证出现，立即关闭入口、暂停付费与写入、保全脱敏证据并停止相应放行。 |
| P1 放行阻塞 | 公司私有主机与可信代理、权限责任制、隐私权利受理和备份后撤回同步、异地恢复与回退未验证。商用和数据授权、真实账单与模型可用性仍缺证。 |
| P1 容量与运营 | SQLite 保持单实例。短时样本无法证明生产容量、长时稳定性或断电恢复。公网限流、外部来源与磁盘耗尽处置仍需目标环境演练。 |
| P2 QA01 | [41 项复核台账](RC41_RECHECK.md)中原 40 项在覆盖范围内通过。两次历史超时缺失精确等待栈。本轮未复现，继续观察。 |
| P2 设备与易用性 | 未取得实体手机、微信 WebView 或公司终端。未完整覆盖每一个条件分支按钮、真实弱网、字号缩放与所有报告页面的人工目检。对外前补做。 |

## 7　自动化、稳定性和恢复测试

| 版本或专项 | 实际命令与结果 | 原始记录 |
|---|---|---|
| 原版 44e8cdf | 类型、格式、构建通过。235 项 Node + 72 项后端浏览器 + 58 项演示浏览器，共 365 项。另跑重启、交付峰值、QA01、稳定性与容器 | [分离检出后六项作业](https://github.com/cvcingcvc-code/geo/actions/runs/52671034249) |
| 中间修复版 1b8547c | 238 + 76 + 58 通过，随后发现依赖告警。后续更新另行构建并重新验证 | [当时的记录](https://github.com/cvcingcvc-code/geo/actions/runs/52672121728) |
| 新版 467486e | `npm ci`、`npx playwright install chromium --with-deps`、`npm run verify` 通过。格式、类型、构建、238 项 Node 测试和 76 项 Chromium 测试通过，各系统单独计数 | [Ubuntu 26.04](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895678) · [Ubuntu 24.04](https://github.com/cvcingcvc-code/geo/actions/runs/52674091765/job/163012091866) |
| 新版独立静态演示 | `npm run build:netlify`、`npm run test:netlify` 通过，50 项资源，2 个合成项目、2 轮、1,160 次模拟采样，58 个双视口用例 | [演示构建和浏览器](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895729) |
| 新版 QA01 | 原等待限制，5 个用例 × 2 个视口 × 3 次，30/30。两组曾超时的用例分别用时 9.5–11.4 秒、6.4–7.7 秒 | [专项日志](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895346) |
| 新版交付峰值 | `npm run test:delivery-peak -- 3 150`，3 企业各 150 题 × 4 平台，1,800 个有效格。12 份包生成用时 5,839.2 ms，验证 528.2 ms，读回 2,827,806 字节。拒绝 3 次跨企业下载，外发与费用记录均为 0 | [峰值和重启](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895703) |
| 新版进程恢复 | `node --import tsx scripts/check-restart.ts` 核对 HTTP 与 Worker 重启、失联与恢复、等待及超时任务、暂停恢复。原会话重启后有效，撤权后两个客户刷新均被拒 | [双进程记录](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895703) |
| 新版稳定性 | 8 个合成账号，每户 1,500 笔历史订单，300,038 ms 内完成 3,248 次脚本操作和 304 笔合成订单，读耗时 P95 为 5.03 ms，峰值 RSS 432,268 KiB | [5 分钟合成压力](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895734) |
| 新版附加复核 | `csv:check`、`demo:export`、`delivery:check`、`smoke` 和 4 档宽度的首次访问、刷新、回读通过 | [屏幕及样本检查](https://github.com/cvcingcvc-code/geo/actions/runs/52674091717/job/163012091711) |

**最终代码主回归合计 372 项通过**，含 238 项服务端、76 项带后端的浏览器和 58 项静态演示测试。同一测试在专项、两套系统或其他版本重复运行不累加。压力脚本的操作次数不表示模型调用次数。峰值测试使用模拟时钟推进批次，不能推算商业吞吐量。容器验收、静态演示和有后端的浏览器测试各有独立数据源。

## 8　客户业务流程和页面体验

[双视口浏览器复核记录](RC_BROWSER_MATRIX.md)逐条列出带后端和静态演示的浏览器用例、源文件与实测时长，另标明待真机补签的项目。

新增[双企业五角色测试](../tests/rc-tenants.test.ts)在独立业务库内创建“合成江柏工业设备有限公司”和“合成雨杉餐饮有限公司”。两户各有受委派企业管理员、客户、运营、审核、独立销售，另有一名平台管理员，共 11 个合成账号。销售按线索分配，没有自动取得项目权限。浏览器、服务端和容器测试分段验证，不能拼接为一笔真实交易。

| 入口 | 已覆盖结果 | 测试定位 |
|---|---|---|
| /quick | 完整企业名、品牌歧义补充、选择行业、问题预览、切换和刷新、无 Key 待核，拒绝其他访客读取。合成返回单独验证三次独立请求、来源与引用。自愿申请、重复提交同号、先撤回后删除。 | [访客](../tests/quick.spec.ts) · [交接](../tests/rc-handoff.spec.ts) |
| /sales | 手机视口提交，独立 1366px 浏览器上下文查询同编号，另测受派销售、意向状态、提醒、跟进、停用和线索回收。已核对重复线索、转客户、订单、合同凭证及撤回后账务保留。 | [跨会话流程](../tests/visitor-sales.spec.ts) · [销售权限](../tests/sales.test.ts) |
| /login | 新建和切换企业、题库导入、客户确认、基线与采样、证据录入、分析和生成模拟稿、审核与发布回填、复测计划、客户报告和下载。没有向外部平台发文。 | [工作流](../tests/workflow.spec.ts) · [生产记录](../tests/production.spec.ts) · [报告](../tests/delivery.spec.ts) |
| /entitlements | 未付款保护、核销、授权使用和到期、重复凭证、退款记录及跨企业拒绝。订单、收款和服务状态分开处理。 | [权益](../tests/entitlements.test.ts) · [核账](../tests/rc-funds.test.ts) |
| /control | 平台状态与环境开关、全站及分项预算、企业上限、调用记录、暂停、异常恢复、回执和待核账。服务端强停时不可在界面提前恢复。环境级 Key 和平台启用仍需运维配置。 | [控制台](../tests/rc-crosscheck.spec.ts) · [费用](../tests/spending.test.ts) · [队列](../tests/queue-controls.test.ts) |

**页面抽查。** 无 Key 时，首屏解释用户可以先看 3 个问题，客户无需提供联系方式。审核 375px 和 1366px 截图，主题、输入框、按钮、未开放说明均可见。320、375、414、1366px 在同机回环环境从打开到刷新核对分别约 937、892、889、893 ms，未发现超出断言的横向溢出。前三档为 Chromium 触控模拟并使用 Android 微信标识，不能证明微信内核或物理双设备通过。断线、分包加载失败、重试、切换企业、空回执、停用后的清屏另有自动化验证。

**报告抽查。** 固定样本为 10 页 A4 中文 PDF。首页抽查可见模拟提示、三类结论、待核数、可比范围与下一步，中文字体正常。该固定样本是 580/600 有效格，与下面为复算专设的 480/600 和峰值的每户 600/600 分开。没有将截图检查外推到全部设备、按钮或文件页。

**同一容器的跨会话实测。** [独立 HTTPS 浏览器任务](https://github.com/cvcingcvc-code/geo/actions/runs/52674288669/job/163012726435)在全新构建后另开测试工作目录。Chromium 只将测试域名解析到回环代理，为该临时证书单独固定公钥。375px 触控视口创建无 Key 的三题清单、自愿留资、刷新保留编号。1366px 独立桌面会话从登录页进入，查同号和掩码、保存意向、创建待核销的模拟订单。手机端先删被拒，撤回后可删除，桌面重读已无该线索。页面未观察到第三方请求。此流程不包括真实付款。

## 9　独立复算及四处比对

独立取 150 道题，编号 1 到 150，每 5 题的末题超时。前 45 题中其余 36 题正文出现推荐，前 15 题中其余 12 题附官网正文引用。其余有效题均未提及品牌。四个平台复用同一分布，便于检验跨平台去重。每平台有效率为 120 ÷ 150 = 80%，有效回答品牌提及率为 36 ÷ 120 = 30%，有效未提及为 120 − 36 = 84，失败为 150 ÷ 5 = 30。

| 选择 | 实际格 | 有效格 | 提及 | 有效未提及 | 超时失败 | 有效率 | 有效提及率 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 单平台 | 150 | 120 | 36 | 84 | 30 | 80% | 30% |
| 双平台 | 300 | 240 | 72 | 168 | 60 | 80% | 30% |
| 四平台 | 600 | 480 | 144 | 336 | 120 | 80% | 30% |

1. [逐层复核](https://github.com/cvcingcvc-code/geo/actions/runs/52674033113/job/163011895204)通过独立 SQL 对选中尝试按判定分组，核对 HTTP、桌面和手机分析面板以及浏览器实际下载的补充 CSV。每平台 36 个明确推荐、12 个官网正文引用。单列检索链接不算第三方正文引用。没有真实费用时 billing 为 null。
2. [另建等分布样本并读取交付包](https://github.com/cvcingcvc-code/geo/actions/runs/52674098262/job/163012114189)。逐题 XLSX 和 CSV 均为 150 个唯一题号，四列分别为 36 / 84 / 30，待核格合计 120。PDF 文本为有效采样 480/600、已搜到 36、四平台均未搜到 84、待核实 30，保留模拟标记。四平台报告按题去重，所选单、双平台使用补充 CSV，不生成同口径的独立单、双平台合同 PDF。
3. 失败是有明确失败原因的可核查记录。本样本中超时数恰与待核数相同。没有采样、拒答、无联网依据、缺证、同名歧义不能一律算失败或未提及。没有有效样本时有效未提及数和提及率留空，无可核记录时明确失败数留空。
4. [指标定义](DATA_ANALYTICS.md)与回归同时覆盖历史基线、竞品、搜索和正文引用、同问新增与丢失。变更地区、模型、题目和授权会影响可比性。缺少可比样本、竞品配置或账单时相应指标留空。经营转化只依据独立登记的线索、销售结果和合同核销。未采集真实成交或模型成本，无法评价 ROI，不能把提及增长当作成交增长。

## 10　数据安全核验

| 风险面 | 本次证据与边界 |
|---|---|
| 身份与权限 | 两户五角色、访客归属、销售分派、管理员范围、切换身份、撤权、停用、历史会话、报告与附件、分享撤销和证据到期均有回归。测试路径见[业务清单](BUSINESS_ACCEPTANCE.md)和[台账](RC41_RECHECK.md)。 |
| 隐私与删除 | HTTPS 重复咨询只生成一个编号，销售列表展示掩码，恢复库联系方式字段不含测试明文。撤回后销售列表消失，账务独立。初查默认 24 小时，咨询默认 90 天，到期后的申请需有效受理渠道。历史备份不能自动反映快照之后的新撤回。 |
| 密钥与日志 | 合成密钥仅在临时受限文件、内存或凭据挂载中使用。覆盖错误回显、凭据形似型号、转义敏感内容、无留存授权的数据不进入数据库、日志、导出和备份。本报告不含真实凭据。未审计公司的网关日志和供应商内部系统。 |
| 模型出站 | 检测按单题构造，生成独立白名单与敏感字段校验。检查合成请求和阻断测试，未发现业务对象中的联系方式、销售记录、合同金额、经营账本自动拼入请求。仍需审核自由文本中的隐私和授权。此次未实发。 |
| 成本与一致性 | 预占、去重、并发背压、北京时间日界、待核回执、防止中断任务重发、超额暂停、写锁超时、迁移连续性、备份恢复均做隔离测试。真实账单、跨系统共享配额和长期保留策略待核。 |

复核对象限授权项目的预期功能和合成数据。公司应按[安全复核](SECURITY_REVIEW.md)对真实环境另签字，尤其核准日志可读人员、隐私申请时限、离职停用、备份保留和受托处理边界。

## 11　火山引擎与其他模型

**仅完成官方资料、实现与模拟传输核对。未进行真实联调。** 协议核对参考[豆包助手](https://docs.volcengine.com/docs/ark/doubao-assistant?lang=zh)、[Responses](https://docs.volcengine.com/docs/ark/create-model-responses-api?lang=zh)、[千问联网搜索](https://help.aliyun.com/zh/model-studio/web-search)、[DeepSeek 网页工具](https://api-docs.deepseek.com/zh-cn/guides/web_tools/)及[腾讯元宝接口](https://cloud.tencent.com/document/product/1849/142342)。供应商账号实际开放的版本、字段和计费仍须用获批的最小请求复验。

- [豆包检测](../server/adapters/doubao.ts)使用北京区 `/api/v3/responses`。[公共发送入口](../server/adapters/index.ts)附 `ark-beta-doubao-app: true`。一个新问题、一个 `doubao_app`，强制搜索只启用 `ai_search`。与 chat 互斥，关闭 deep_chat、reasoning_search，未把自然聊天作为实测替代。请求设置 `stream=false`、`store=false`，不沿用会话 ID。后者控制响应保存，不能替代供应商数据使用授权。
- 只把完成的 search 块里的 `results[].text_card.url` 归为检索来源。正文 URL 标注或明确编号另行匹配。失败工具、歧义编号、孤立数字、截断、拒答和没有有效联网依据的回答不签为有效未提及。
- [生成](../server/agents/assist.ts)使用单独的模型、凭据和调用上界。选择 ark 时为方舟 Chat Completions，不借用检测工具或检测密钥。生成和检测均通过[任务队列](../server/agents/queue.ts)与[支出控制](../server/spending.ts)检查。认证失败、限流、超时、并发、预算、幂等及中断均使用合成响应和本地任务验证。计费不明保留核账，不能因 5xx 直接补发。
- 千问、元宝、DeepSeek 适配器均保持关闭，分别按各自协议测试。检索策略不同，不能用其他模型补空位，也不能将 API 样本标为 App 或微信实测。

### 14 个配置项核对

以下均从 [生产 Compose](../compose.production.yaml)显式映射到服务端。金额以分为单位。不得在前端或日志中回显。

| 参数 | 服务端用途和检查位置 |
|---|---|
| `ARK_API_KEY` | 豆包适配器读取的检测凭据，仅用于授权请求 |
| `ARK_MODEL` | 助手底层模型标识，发送前和配置一致性核对 |
| `DOUBAO_ENABLED` | adapters/index 中按平台前缀解析的开关，Compose 默认 false。绕过 Compose 时勿省略 |
| `DOUBAO_TERMS_CONFIRMED` | 发送和初查策略校验，许可确认前保持 false |
| `GENERATION_PROVIDER` | agents/assist 选择 ark 或 bailian，未指定默认 bailian |
| `GENERATION_API_KEY` | 独立生成授权，缺失时不能调度生成 |
| `GENERATION_MODEL` | 生成型号与发送配置核对 |
| `GENERATION_MAX_CENTS` | 生成单次费用上界，入队、预占和执行时核对 |
| `SITE_DAILY_CENTS` | spending 全站当日总预算，持久化库无预算不放行 |
| `DETECTION_DAILY_CENTS` | 企业检测与访客检测共享的当日预算 |
| `GENERATION_DAILY_CENTS` | 当日生成预算，仍受全站约束 |
| `QUICK_POLICY_ID` | quick 中的咨询前检测授权策略版本，变更后原授权需重新核对 |
| `QUICK_UNIT_CENTS` | 访客检测每题预占上界 |
| `QUICK_DAILY_CENTS` | 访客检测专属日上限，另受检测与全站预算约束 |

## 12　缺少的凭据、授权和下次联调顺序

本轮没有注入任何供应商凭据。这里只说明本次环境缺少的输入，不推断公司是否已采购。

| 项目 | 以后由公司凭据系统及审批人提供 |
|---|---|
| 豆包助手 | 独立 ARK_API_KEY、获准模型和助手能力、地域与数据传输范围、[适用条款](https://docs.volcengine.com/docs/ark/doubao-assistant-terms-and-data-authorization-agreement?lang=zh)下获客与商用所需书面许可、证据展示和存储许可、预算与账单权限 |
| 文章生成 | 单独的 GENERATION_API_KEY、服务商、模型、结构化能力、内容权利与费用审批。方舟另核对[模型服务协议](https://docs.volcengine.com/docs/ark/doubao-model-service-agreement?lang=zh) |
| 千问、元宝、DeepSeek | 分别为 DASHSCOPE_API_KEY 与 QWEN_MODEL、YUANBAO_API_KEY 与 YUANBAO_AGENT_ID 和固定端点、DEEPSEEK_API_KEY 与 DEEPSEEK_MODEL。各自核定用途、联网能力、存档和导出权限 |
| 公司预发布 | 专用域名与证书、网关准入、受理人及有效隐私联系方式、独立测试账号、分离托管的咨询和备份凭据、告警接收人。不要复用临时凭据或在聊天中传值 |

签批后单独排期，依次完成 **一道问题真实检测 → 回答正文、来源与供应商账单逐项核对 → 一次独立文章生成 → 三题受控初查 → 小规模授权试点**。每步保存脱敏请求编号、策略、模型版本、核准上界和实际结算，异常即停。没有授权不得开放外部服务或执行 150 题真实付费任务。

## 13　加密备份和恢复

在运行中的独立预发布卷以只读方式获取一致性快照。第二个工具容器禁网、只读根文件系统，无应用写入副本。临时私有内存盘保存 `GEO_BACKUP_KEY_FILE` 和恢复文件，密钥单独随机生成。运行 [secure-backup.ts](../scripts/secure-backup.ts) 的 backup、密文摘要复核、restore 至空目录，然后以 SQLite 只读连接独立检查。

| 主验收机记录 | 大小 | SHA-256 |
|---|---:|---|
| 密文归档 | 966,692 B | `31582b197686a5ca03c960e1f9e4b2c57a9696c61a84e8e640331efd3c2c09da` |
| 恢复后的合成库 | 966,656 B | `938df3c6a6b937de3d06adf51da95f40dc20912870a3a04e5ed1af895cfaee6d` |

[主验收日志](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895782)和 [Compose v2 复验](https://github.com/cvcingcvc-code/geo/actions/runs/52674098262/job/163012114551)均通过。完整性为 ok，外键异常为 0，一个合成管理员和一条受保护的合成线索保留，联系人字段不含测试明文，登录会话、访客任务、访客会话、有效分享与费用记录均为 0。这里是无付费样本，另有未决费用保留待核的自动化用例。

原卷随后撤回，销售查询不再显示该条。恢复早期快照后，必须按受控撤回与删除台账重放后续变更，核对权限、脱敏和费用，再允许访问。仅做了同机断网恢复与 systemd 单元静态校验。未启用公司定时任务、异地存储、密钥轮换或实测公司恢复时间和可承受数据损失窗口。现场文件及密钥均未发布。

## 14　回退方案

1. 就绪失败、Worker 失联、迁移异常、错账或越权时，切维护页，阻断外部访问和付费，停止新写入，保留现场及脱敏日志。记录尚未核账和仍在执行的任务。
2. 核对上一个获批镜像 ID、配置版本、数据库迁移和备份摘要。只有确认没有不兼容迁移或写入，才可在旧实例完全停止后切回旧镜像。不得自动取 main 或默认把本次原版当作获批回退版本。
3. 若数据结构或写入不兼容，按[备份手册](BACKUP_RECOVERY.md)使用匹配的迁移前快照与旧代码恢复到新目录或新卷。保留原卷，禁止 down -v、覆盖运行中数据库、多个实例并写和未核账任务重发。
4. 在隔离副本核对完整性、权限、撤回、登录失效、分享、订单和费用。复验 HTTPS、就绪、Worker、客户报告及线索隔离。审批后只切换一个写入实例，记录中断和数据缺口。本轮验证过重建及还原，未执行公司主机版本切换。

## 15　公司维护操作

| 时点 | 操作与留证 |
|---|---|
| 接手 | 审核[候选差异](https://github.com/cvcingcvc-code/geo/compare/3e6a4abb5ab5a6490f258ef0ca0452771bc7c6d3...467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd)。按[部署检查单](DEPLOYMENT_CHECKLIST.md)和[受限预发布手册](STAGING_DEPLOYMENT.md)将上文完整代码 SHA 写入审批记录。隔离检出、重建、核对镜像和卷后才启动。禁止在公司主机运行 scripts/ci-staging-smoke.sh 或其他执行器清理脚本。 |
| 首次和改配置后 | 用受限文件或凭据系统，按第 3 节保持所有外发关闭。检查配置和镜像，重建后核对运行时挂载、健康、Worker、Cookie、证书和真实来源 IP。修改环境文件后不能仅重启进程。 |
| 每日 | 记录磁盘余量与增长、错误率、队列等待、心跳、待核费用、全站与各企业预算、备份时间和密文校验。按[费用手册](COST_CONTROL.md)按项目拆分同一企业预算，排查重复凭证与过期待核。 |
| 每周及人员变更后 | 核对管理员与销售分配、停用和会话失效、撤回和到期清理、异常入口、报告与附件权限。复跑 QA01。按公司策略复验可信证书、备份取回和密钥可用性。 |
| 每次发布前 | 固定新 SHA 重跑完整回归，留存可信镜像和摘要、脱敏日志、备份与回退演练证据。公司测试人员用真实手机和桌面完成同一笔合成咨询的端到端签收。供应商和财务审批独立完成。 |

**下一次放行依据**应包括公司测试主机实际记录、真机验收、签批和对账凭证。GitHub 临时任务链接会受日志保留期限制，长期留档只保留脱敏摘要及经批准的证据。
