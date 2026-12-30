# 候选交接与部署检查

**本次交付范围仅为候选评估。** 公司技术负责人决定何时在独立环境执行。不得将演示静态包当作后端，禁止把示例数据或真实客户资料搬进预发布。以下公司项均待签字。

## 交接顺序

1. [12 月 30 日部署验收报告](RELEASE_CROSSCHECK_20261230.md)中的代码 SHA 必须与[候选回归](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126)一致。先核准 `fix/geo-crosscheck-20261230` 的 [467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd](https://github.com/cvcingcvc-code/geo/commit/467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd)。不从 main、旧候选分支或后续纯文档提交构建。若有新的非文档改动须重测并生成新镜像。
2. 按[预发布手册](STAGING_DEPLOYMENT.md)第 1 节在新目录检出，核对 `git rev-parse HEAD` 和 `git status --porcelain`，再执行 `bash deploy/upgrade.sh "$APPROVED_COMMIT"`。脚本构建和检查本机镜像，服务启动需单独审批。Git、Docker BuildKit、Compose v2、Bash、Python、中文字体和软件源访问须提前准备。
3. 使用独立域名、证书、准入网关、日志与卷。按手册建立权限 600 的仓库外配置和镜像文件，固定镜像摘要。先运行 `bash deploy/check-release.sh staging config "$ENVFILE" "$ORIGIN" "$EXPECTED_ID"`。禁止输出含实际值的 Compose 展开结果。确认没有使用生产目录或生产网络凭据。
4. 按手册在授权预发布主机启动，检查 `/api/health`、`/api/ready`、Worker 心跳、队列积压和磁盘。使用手册的安全输入方式在容器中运行 `npm run admin -- geo-stage-admin`，仅对该进程传递一次性口令。登录后确认没有任何示例企业，禁止共享管理员。
5. 通过受控域名验证 TLS、禁止未授权访问、代理 IP 与限流、Cookie 和禁止缓存敏感页。检查登录、跨账号、三题清单、合成咨询、订单和报告。按相同配置重建容器，重复核对会话、任务、证据与数据库卷。执行 `bash deploy/check-release.sh staging ready "$ENVFILE" "$ORIGIN" "$EXPECTED_ID"`，再按[业务清单](BUSINESS_ACCEPTANCE.md)逐项签字。
6. 按[备份手册](BACKUP_RECOVERY.md)在公司同款主机验证专用账号、systemd 凭据、单元和定时器、磁盘余量与告警。确认独立异地密文可读、密钥可用，实际恢复到新目录，核对一致性、敏感记录清除、未决费用及撤权，再登记恢复耗时。
7. 升级前先暂停外发、停止新增写入、等待执行中任务结束或进入待核、制作可恢复的加密快照，保留旧镜像及配置。迁移只能在副本先演练。回退遇到更高版本数据库时切回匹配旧镜像的已核验副本，由财务和业务核对增量、删除及授权，禁止直接覆盖现库。任何关键检查失败都不切换流量。

## 默认停用与公司审批

- [ ] 技术确认 `ENABLE_DEMO=false`、`GEO_REQUIRE_ENTITLEMENTS=true`、`PAUSE_PAID=true`。`ALLOW_DETECTION`、`ALLOW_QUICK_DETECTION`、`ALLOW_GENERATION`、`ALLOW_RESEARCH`、各供应商开关及自动通知均关闭。无 Key 页面允许保存问题清单，展示待人工复核。
- [ ] 配置实际服务主体、隐私渠道和适用的 AI 信息公示。按环境隔离 `GEO_LEAD_KEY` 和 `GEO_BACKUP_KEY_FILE`。前者为独立随机 32 字节的十六进制编码，后者仅指向备份服务专属凭据文件。旧密钥用于受控轮换。禁止提供给前端、Git、转发群及工单。
- [ ] 法务与业务核实国内域名和备案、生成式服务及标识义务、平台商业授权、材料权利、留存和删除条款，明确免费获客及客户报告的使用范围。财务确认预算、核账、退款和履约责任。审批前不接单、不对客开放。
- [ ] 独立联调获准后依次放行一题检测、一次独立生成、三题受控试验，逐笔核账后再决定扩大。实际生产另见[生产手册](PRODUCTION_DEPLOYMENT.md)。

## 签收记录

| 环境、日期 | 代码 SHA 与镜像摘要 | 业务与安全证据编号 | 备份时间、恢复耗时、可容忍数据损失 | 运维、业务、法务、财务签字 |
|---|---|---|---|---|
| 公司预发布 | 待核 | 待填 | 待测 | 待签 |
| 生产 | 未部署 | 未放行 | 未测 | 未签 |
