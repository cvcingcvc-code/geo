# 基连互动 GEO 商业化整改交接

> **版本提示**　[主线交接与现行限制](MAIN_RELEASE.md)已更新。下文中的旧分支、提交和镜像仅用于追溯。

2026-12-29 · `feat/geo-commercial-pilot` · [代码分支](https://github.com/cvcingcvc-code/geo/tree/feat/geo-commercial-pilot)

**发布建议为仅允许公司准备受限预发布。** 先验证无外发版本的跨设备转单、客户签认、报告、账务和恢复。公司未授权真实调用、直接上线或客户营销，现有 Netlify 演示站不能作为本分支的生产服务。

## 给部署同事的版本单

建议公司审批以下**受限预发布候选**。先核对[完整提交](https://github.com/cvcingcvc-code/geo/commit/ad18ef9619bd4dc72da3df8b43cc35354b3f1fde)，再按[预发布步骤](STAGING_DEPLOYMENT.md)在独立环境构建。不要直接拉取浮动分支作为上线版本。下列提交号用于构建和复验。后续交接记录只补充文档时，仍按这个版本取制品。

`ad18ef9619bd4dc72da3df8b43cc35354b3f1fde`

- [原有 CI](https://github.com/cvcingcvc-code/geo/actions/runs/52497421857) 和 [分项验收](https://github.com/cvcingcvc-code/geo/actions/runs/52497421910) 在同一提交通过。格式、类型、构建、演示包、205 项单元和集成测试，桌面和 360px 手机视口各 27 项浏览器测试。相同用例跨任务或跨视口运行不能相加作为独立场景数。
- [容器及 HTTPS 演练](https://github.com/cvcingcvc-code/geo/actions/runs/52497421910/job/162410450087) 使用临时证书、隔离数据卷和合成企业，测试受保护的会话、三题保存和容器重建前后同一任务的完整性。重建时保留原卷。备份文件恢复另有合成回归，公司异地取回、可恢复时长和丢失窗口仍待实测。
- 首次验收维持 `PAUSE_PAID=true`，模型凭据留空，整站只允许公司测试人员访问。客户资料、真实付款和对外发布均不在本轮范围。无 Key 受理仅保存问题，测试留资另需合成主体与邮箱、测试加密密钥和独立同意。
- 同一企业若有多个项目，财务须拆分企业总限额。首轮建议一企一项目。在统一出口限制供应商账号速率，同时在厂商侧设置预算和告警。按[上线检查单](GO_LIVE_CHECKLIST.md)分别决定内部、外部和收费范围。

## 签批判断

| 问题 | 本次结论 |
| --- | --- |
| 1. 能否部署预发布 | 可以交同事在独立环境做受控部署验证。固定通过检查的提交，使用合成资料，关闭演示和付费，不导入客户数据 |
| 2. 能否内部运营 | 可以培训、合成验收和演练。内部真实项目需通过环境和数据验收，落实客户授权与身份隔离后可先做人工采样 |
| 3. 能否对外免费诊断 | 暂不开放。无 Key 时只能预览和保存行业三题，不能声称 AI 已经检测。真实体验需账号、商业许可、隐私公示、成本上限和真机联调 |
| 4. 能否正式收费 | 暂不建议。已支持线下对公核销、退款登记和权益控制。仍需真实账单、合同、实际交付和复测验收，线上支付关闭 |
| 5. 还需要什么 | 独立主机、域名、TLS、管理网关、备份目的地、测试与生产专用管理员、密钥管理和隐私邮箱。火山方舟助手 `ARK_API_KEY` 和 `ARK_MODEL`，独立文本生成 `GENERATION_PROVIDER=ark`、`GENERATION_API_KEY`、`GENERATION_MODEL`。另设 `GEO_LEAD_KEY` 和 `GEO_BACKUP_KEY_FILE`。千问、DeepSeek、元宝按需逐家开通 |
| 6. 还缺什么授权 | 豆包助手商业或间接收益用途的书面许可及地域核对，其他模型使用条款，数据处理及保留、引用、客户展示与导出权。公司按实际架构核实域名备案、生成式 AI 备案或登记、公示、内容标识及隐私授权 |
| 7. 还存在哪些数据风险 | 旧档案和历史备份可能存敏感字段。数据库依赖主机加密卷，权限集中，应用未内建强制多因素。自由文本、供应商留存、导出副本、代理与网关日志、恢复后撤回同步仍须治理 |
| 8. 哪些环节需要人工 | 核实重名主体及资料公开权，批准预算和单次联调，审核事实、内容与证据，登记发布、签约和银行凭证，核账与异常处置，复核续费流失、客户删除申请、备份恢复及最终切换 |

## 测试与版本

代码基线 `63c9bd9`。真实模型调用、生产部署、外部发布、客户消息、生产库数据操作均未执行。下表记录实际云端隔离结果，合成协议与真实接口分别验收。

| 范围 | 证据 |
| --- | --- |
| 初始预算与历史证据 | `9bff89f` 阶段 165 项测试，桌面与手机各 24 项 |
| 全链路演练 | `b04f16c` [分项运行](https://github.com/cvcingcvc-code/geo/actions/runs/52495222550) 204 项隔离回归，桌面和手机各 27 项，容器通过。该次格式任务有差异 |
| 供应商回执、分享授权 | `62ba9ac` [分项运行](https://github.com/cvcingcvc-code/geo/actions/runs/52495877808) 205 项隔离测试、桌面和手机各 27 项及容器检查通过。中间提交不作为放行版本 |
| 已核对的业务代码 | [1eae535](https://github.com/cvcingcvc-code/geo/commit/1eae535d8b6ee42de185350d3f2019d33cecd337) [仓库 CI](https://github.com/cvcingcvc-code/geo/actions/runs/52496640262) 与 [分项验收](https://github.com/cvcingcvc-code/geo/actions/runs/52496640230)。格式、类型、构建、205 项单元及集成测试、桌面 27 项、360px 手机 27 项、Netlify 独立包及隔离容器通过。两条工作流重复的回归只计一次 |
| 真实验证 | 真实供应商响应、账单和授权、国内网络、公司域名及证书、生产卷、网关、真实用户、真实业务转化与到期复测均待验 |

## 同事接手顺序

1. 阅读[审查记录](PROJECT_AUDIT.md)、[全流程](BUSINESS_WORKFLOW.md)、[安全边界](DATA_SECURITY.md)，按[预发布手册](STAGING_DEPLOYMENT.md)建立新卷。承接旧项目需先读[旧咨询迁移](LEGACY_LEADS.md)和[备份恢复](BACKUP_RECOVERY.md)。
2. 按[管理员手册](ADMIN_MANUAL.md)、[客户手册](CUSTOMER_MANUAL.md)、[销售手册](SALES_MANUAL.md)重演受控业务。核对[内容签认和复测](CONTENT_WORKFLOW.md)、[数据口径](DATA_ANALYTICS.md)、[模型接入](API_INTEGRATION.md)和[费用控制](COST_CONTROL.md)。
3. 按[业务验收](BUSINESS_ACCEPTANCE.md)记录证据，逐项执行[放行检查](GO_LIVE_CHECKLIST.md)。只有公司签批后才由指定人员执行[生产部署及回退](PRODUCTION_DEPLOYMENT.md)。当前没有生产批准。
