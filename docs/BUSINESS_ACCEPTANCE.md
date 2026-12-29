# 商业业务验收清单

运行记录见[交付报告](FINAL_DELIVERY_REPORT.md)。本表复用于公司目标主机，勾选只代表该环境通过。准备两个互不关联的合成企业、独立管理员、运营、审核、客户和两个销售账号。使用独立数据卷、合成素材以及公司测试密钥系统提供的临时咨询保护密钥，不接入外部模型、不使用真实电话或客户数据。

## 自动检查

在隔离云端 Linux、Node.js 24.15 以上的 24.x、中文字体、已安装 Chromium 和 Docker 的环境执行。未使用本机现有业务目录、生产 .env 或客户资料。

```bash
npm ci
npx playwright install chromium --with-deps
npm run verify
npm run build:netlify
GEO_PUBLIC_ORIGIN=https://stage.example.invalid docker compose -f compose.production.yaml config -q
GEO_PUBLIC_ORIGIN=https://stage.example.invalid docker compose -p geo-staging -f compose.production.yaml -f compose.staging.yaml config -q
docker build -t jilian-geo:pilot .
sh scripts/check-container.sh jilian-geo:pilot
```

云端为缩短等待，将格式、构建、单元及集成、浏览器桌面和 360px、演示打包、容器检查拆为并行任务。`CI` 仍执行仓库原始格式、构建、全量测试和独立演示包检查。`Pilot verification` 验证分支的额外路径。只看相同提交，取消、排队、未执行和失败均不能作为放行依据。

分支还在 [GitHub 临时容器任务](https://github.com/cvcingcvc-code/geo/actions/runs/52497421910/job/162410450087) 做了一次回环 HTTPS 演练。该脚本只运行于临时执行器。公司人员请按[预发布手册](STAGING_DEPLOYMENT.md)在自有受控主机验证，记录实际域名、脱敏证据、构建版本、卷名、审批人和日期。

## 无外发验收

| 公司复验 | 情景与通过标准 | 主要自动检查文件，均在 tests 目录 |
| --- | --- | --- |
| [ ] | 全新库由管理员开账号，正确口令进入。未登录、停用、撤权和跨企业读取受阻。检查客户不能分配管理员、销售不能读项目 | members.spec.ts、delegation.test.ts、permissions.test.ts、privacy.spec.ts |
| [ ] | 新建企业并切换，草稿、订单、成员、样例、报告和采样不能串用。服务重启仍可核对旧资料 | multi-company-pipeline.test.ts、switch-context.spec.ts、restart.test.ts、commercial-privacy.test.ts |
| [ ] | 手机输入完整企业名和短品牌，模糊时先问行业、官网或全称。调换主体不显示旧诊断，不可自带 150 题，无 Key 仅显示待复核 | quick.test.ts、quick.spec.ts、diagnosis.spec.ts、pilot-project.test.ts |
| [ ] | 重复提交返回已有任务。跨浏览器复制任务链接不可接管。浏览器刷新可恢复任务。删除不返还次数，在途回调不能复活记录 | quick.test.ts、quick.spec.ts |
| [ ] | 三次合成请求各有新问题，核对来源和引用分离。失败、拒答、截断、超时、无联网证据及同名均不当未提及 | provider-contract.test.ts、adapters.test.ts、quick.test.ts、monitor.test.ts |
| [ ] | 无配置、低预算、超额、重复预占、限流、暂停、进程退出及超时不产生盲重试。核账不能伪造结果。缺失供应商用量保持空 | spending.test.ts、queue.test.ts、batch-queue.test.ts、supplier-receipts.test.ts |
| [ ] | 实际访客表单自愿留资、手机刷新、重启后独立后台查同号、跟进、授权转单、核销、授予权益、撤回及保留财务记录 | visitor-sales.spec.ts、sales.spec.ts、sales.test.ts |
| [ ] | 销售越权及重复绑定被拒。退款、重复凭证、跨企业、合同过期及越额受限。续费和到期需人工核实 | entitlements.test.ts、sales-outcomes.test.ts |
| [ ] | 单平台、多平台、正式四平台分开。过期原件、无效摘要、撤权受限。补充 CSV 只含可导出汇总，禁止越权创建分享 | platform-metrics.test.ts、coverage.test.ts、report-consent.test.ts、reports.test.ts |
| [ ] | 采样前签认、真实材料、客户确认、独立审核、人工发布登记、复测、不可比和证据到期路径。确认无自动发文 | content-scope.test.ts、content-selection.test.ts、production.test.ts、workflow.spec.ts |
| [ ] | 经营指标不把未知填零。核对实际收款、退款、实际接口成本和客户业务数据的来源 | sales-outcomes.test.ts、customer-outcomes.test.ts、expenses.test.ts、commercial.spec.ts |
| [ ] | 备份损坏、错误密钥、恢复路径覆盖和旧咨询迁移均有保护。恢复后无活动会话。低磁盘不就绪，Worker 失联会告警 | secure-backup.test.ts、backup.test.ts、legacy-leads.test.ts、health.test.ts |
| [ ] | 管理域准入、外网 HTTPS、Cookie、安全头、公司手机与内置浏览器、真实反向代理限流、恢复时间和异地存储 | 公司环境另验，浏览器模拟尺寸和隔离容器不足以签字 |

## 获批后另做真实验收

1. 取得公司预算、数据授权和供应商书面许可。选一个新建合成企业、一个供应商、一题，后台次数限 1，重试关，访客入口关。确认响应状态、联网证据、真实引用、隐私过滤、拒答处理、请求编号、模型版本及账单一一匹配。
2. 独立测试一次生成，复查公开事实、输出内容、用量和实际费用。无依据内容不得采纳。模型 ID、Key、区域或协议变化后重新验收。
3. 前两项和客户条款都获批后才开放受控访客三题，不要把三题试用作为单次一题联调。记录有效样本数、延迟、费用、错误、同名误归因和人工核对意见。禁止在正式站人为制造限流。
4. 由业务人员完成首个获授权试点，保存基线、稿件版本、发布核验和实际到期复测结果，记录未提升案例。跨期对比、归因和续约须有真实数据。

| 日期、部署环境、提交号、镜像 ID | 验收人及角色 | 场景、证据内部编号、实际结果 | 问题级别、责任人和复验结论 |
| --- | --- | --- | --- |
| 待公司填写 | 待签 | 不记录密钥、真实电话和原始合同 | 未放行 |
