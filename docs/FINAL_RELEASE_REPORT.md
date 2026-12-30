# 基连互动 GEO 候选验收报告

> **历史快照**　下文结果对应上一次交接。修复后的代码、测试与本轮限制以[12 月 30 日部署验收报告](RELEASE_CROSSCHECK_20261230.md)和[逐项复核](RC41_RECHECK.md)为准。

2026 年 12 月 29 日　｜　**可以交给公司技术同事做受限预发布。暂不对外开放免费 AI 诊断或商业收费。**

代码提交为 [44e8cdf83f2567b0e944d08783e9cd67e850572d](https://github.com/cvcingcvc-code/geo/commit/44e8cdf83f2567b0e944d08783e9cd67e850572d)，以此提交为构建依据。分支为 `feat/geo-release-qa`，基于 `feat/geo-commercial-pilot` 的 `498f564cf6c2eaeddca8c14693e0d2431f00b0fb`。交接资料使用候选分支后续纯文档提交。未合入稳定分支，未发布镜像、部署生产、接入真实模型或操作生产数据。

## 四项独立决策

| 场景 | 结论 | 实际依据及限制 |
|---|---|---|
| 内部演示 | 通过 | 全新合成库、独立演示包和两个 Chromium 视口均通过。使用合成企业培训并向观看者说明数据来源。既有公网演示站版本未替换 |
| 内部运营 | 真实经营未通过，允许封闭演练 | 管理员登录、销售分配和跟进、运营签认、审核、模拟对公核销、报告与重启已测。尚无公司主机访问控制、真实备份恢复和业务责任人签字 |
| 客户试点 | 未通过 | 三题结果由合成响应驱动，未验证外部模型、授权或真实账单，不接收真实联系方式。无 Key 时只生成问题清单并标待复核 |
| 公开商业上线 | 未通过 | 尚缺商业授权、隐私与备案确认、真实试点交付和复测、目标环境容量及故障回退签收 |

## 十二项验收答复

| 事项 | 答复 |
|---|---|
| 1　发现数量 | 40 项可定位缺陷和防护缺口，包含本轮集成及部署模板问题。另有 QA01 浏览器超时现象。按全部问题跟踪为 41 项 |
| 2　修复数量 | 40 项已修改并在候选提交通过对应的隔离回归。含 P0 共 20 项，P1 共 19 项，P2 共 1 项。计数按原因拆分 |
| 3　剩余数量 | 已定位的 40 项中无未修复项。另有 1 项测试稳定性观察 QA01，保留原始失败证据。外部审批与公司环境共 5 组前置事项单列 |
| 4　高优先级 | 当前已登记的代码问题无开放 P0 或 P1。未验证权限、费用和生产保障仍是对客阻断条件 |
| 5　自动化 | 同一代码提交 [分支验收](https://github.com/cvcingcvc-code/geo/actions/runs/52505250499)与[原始 CI](https://github.com/cvcingcvc-code/geo/actions/runs/52505250469)合计 11 项检查通过。365 次主测试通过，其中 235 项单元和集成，服务版浏览器 72 次，演示浏览器 58 次。另有 5 项专项各在两个视口重复两次，合计 20 次通过。不同设备配置分别计次 |
| 6　业务 | 合成客户、销售、运营、审核及签约客户分段跑通。验证了编号、分配、提醒、权益、发布登记、复测记录和导出。真实采购、支付、对外发表、跨实际周期复测及销售转化均未验证 |
| 7　数据安全 | 已覆盖的隔离场景通过，包括多租户、访客、授权、敏感字段、费用、会话、备份和恢复。未替代生产安全评估 |
| 8　火山配置 | 公司火山方舟项目，开通豆包助手、联网搜索及受支持的具体模型版本。检测使用 `ARK_API_KEY` 和 `ARK_MODEL`。生成单独设置 `GENERATION_PROVIDER=ark`、`GENERATION_API_KEY`、`GENERATION_MODEL` |
| 9　真实 Key | 豆包助手检索、独立生成、千问、DeepSeek、元宝均待验证。需检查真实工具调用、正文引用、拒答、用量、并发、授权及收款账单。未配置的平台不得算入真实结果 |
| 10　内部部署 | 可在全新、封闭、停用外发的预发布主机演练。候选 Docker 镜像已在临时执行器内构建及启动，未上传制品 |
| 11　商业放行 | 未通过。即使访客免费，也需核实获客用途的许可，核对供应商合同和数据处理范围 |
| 12　部署同事待办 | 依[部署检查](DEPLOYMENT_CHECKLIST.md)锁定提交、重新构建、配置隔离域名和卷、创建管理员、验证恢复与回退，按角色和实际业务签字，获批后再做小额联调 |

## 如何从无 Key 转到受控联调

1. 初始维持 `PAUSE_PAID=true`，关闭所有外发开关。为公司部署准备域名、证书、受控主机、数据库卷、私有备份存储、负责人、独立环境账号及密钥管理权限。配置 `GEO_PUBLIC_ENTITY`、`GEO_PRIVACY_EMAIL`、适用的 `GEO_AI_DISCLOSURE`。联系信息和备份分别使用 `GEO_LEAD_KEY`、`GEO_BACKUP_KEY_FILE`。不向协作群发送任何凭据。
2. 公司确认[豆包助手专区条款](https://docs.volcengine.com/docs/ark/doubao-assistant-terms-and-data-authorization-agreement?lang=zh)的地域、商业及间接收益许可和数据授权，单独确认第三方证据保存、客户报告交付及[基础模型协议](https://docs.volcengine.com/docs/ark/doubao-model-service-agreement?lang=zh)。法务核定适用备案、生成合成内容标识与隐私流程。`store=false` 只约束相应响应保存选项。
3. 由公司核准 `SITE_DAILY_CENTS`、`DETECTION_DAILY_CENTS`、`GENERATION_DAILY_CENTS`、`GENERATION_MAX_CENTS` 和企业合同限额。按[助手协议](https://docs.volcengine.com/docs/ark/doubao-assistant?lang=zh)、[模型列表](https://docs.volcengine.com/docs/ark/model-list)及[计费规则](https://docs.volcengine.com/docs/ark/doubao-assistant-pricing?lang=zh)核对账号实价、限流和出口。获书面授权后才允许设置 `DOUBAO_TERMS_CONFIRMED` 及相应检测授权。后台仅批准一题，关闭自动重试，核实 `ark-beta-doubao-app: true`、单独启用 `ai_search`、独立会话、引用与账单。完成即重新暂停。
4. 分别给生成和访客初查审批。生成只接受允许公开的资料，需人工审核。访客三题还需 `QUICK_POLICY_ID`、`QUICK_UNIT_CENTS`、`QUICK_DAILY_CENTS`、`ALLOW_QUICK_DETECTION`。未联调前不要将填入企业名描述为已获得真实 AI 结果。个人姓名分析关闭。
5. 其他平台按需分别开通。[千问](https://help.aliyun.com/zh/model-studio/web-search)使用 `DASHSCOPE_API_KEY` 和 `QWEN_MODEL`，[DeepSeek](https://api-docs.deepseek.com/zh-cn/guides/web_tools/)使用 `DEEPSEEK_API_KEY` 和 `DEEPSEEK_MODEL`，[元宝](https://cloud.tencent.com/document/product/1849/142342)还需 `YUANBAO_API_KEY`、`YUANBAO_AGENT_ID`、受支持端点和留存许可。各自使用单独开关与预算，不能充当消费端 App 实测。详见[接口手册](API_INTEGRATION.md)。

## 复核材料

- [问题及复现](BUG_REPORT.md)与[修改、回归、提交](BUG_FIX_LOG.md)
- [三轮回归与独立复算](REGRESSION_TEST_REPORT.md)与[商业验收](BUSINESS_ACCEPTANCE.md)
- [安全复核](SECURITY_REVIEW.md)与[已知问题及外部阻塞](KNOWN_ISSUES.md)
- [部署检查](DEPLOYMENT_CHECKLIST.md)、[预发布步骤](STAGING_DEPLOYMENT.md)、[备份恢复](BACKUP_RECOVERY.md)
