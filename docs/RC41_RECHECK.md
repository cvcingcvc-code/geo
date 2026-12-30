# 41 项历史问题独立复核台账

2026-12-30 · [部署验收报告](RELEASE_CROSSCHECK_20261230.md) · [原始问题](BUG_REPORT.md) · [原修复记录](BUG_FIX_LOG.md)

以 [44e8cdf](https://github.com/cvcingcvc-code/geo/commit/44e8cdf83f2567b0e944d08783e9cd67e850572d) 为原版，以 [467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd](https://github.com/cvcingcvc-code/geo/commit/467486ec2b026d9fcb23caa2a5c2ca6eb49d2efd) 为本次修复候选。编号和原始优先级沿用原台账，结论按本轮实际覆盖重新填写。优先级表示发生该缺陷时的影响，不能理解为当前尚有同级事故。

## 结果与证据

- **40 项原修复在隔离回归覆盖范围内通过**。以原问题、对应实现、断言和本次执行结果交叉核对。部分用例一次覆盖多个编号，表中每行不等于一次单独的人工复现。
- **QA01 仍观察**。原始失败记录及限制见[已知问题](KNOWN_ISSUES.md)。没有把重复通过当作根因已经消除。
- [原版独立运行](https://github.com/cvcingcvc-code/geo/actions/runs/52671034249) · [新候选完整运行](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126) · [新增专项](https://github.com/cvcingcvc-code/geo/actions/runs/52674033113/job/163011895204) · [Ubuntu 24.04 另一次全量验证](https://github.com/cvcingcvc-code/geo/actions/runs/52674091765/job/163012091866)。测试文件及实现链接以本次交接快照为准。

## 复核记录

| 编号及原级别 | 原问题 | 复核观察和边界 | 主要实现 | 回归入口 |
|---|---|---|---|---|
| RC01 · P0 | 在途预占能提前核销 | 执行中的预占仍为 reserved 时，人工结算被拒。转待核后，只能成功结算一次。超额暂停。 | [app.ts](../server/app.ts)、[spending.ts](../server/spending.ts) | [rc-funds.test.ts](../tests/rc-funds.test.ts) |
| RC02 · P0 | 异常暂停配置放开支出 | 异常 PAUSE_PAID 字符串均不允许付费。此次另测服务端强停时保留数据库的暂停标记。 | [spending.ts](../server/spending.ts) | [rc-funds.test.ts](../tests/rc-funds.test.ts) |
| RC03 · P0 | 权益开关拼写错误时资料保护被关闭 | 显式异常权益值下隐藏旧联系方式。未配置时兼容旧模式，因此公司 Compose 必须显式保留 true。 | [db.ts](../server/db.ts)、[app.ts](../server/app.ts)、[quick.ts](../server/quick.ts)、[enterprise.ts](../server/services/enterprise.ts)、[diagnosis-hub.ts](../server/services/diagnosis-hub.ts)、[membership.ts](../server/services/membership.ts) | [rc-funds.test.ts](../tests/rc-funds.test.ts)、[commercial-privacy.test.ts](../tests/commercial-privacy.test.ts) |
| RC04 · P0 | 同一收款凭证可用于不同企业 | 两企业共用同一凭证、仅改大小写、退款后再用均拒绝。不同凭证可核销。 | [membership.ts](../server/services/membership.ts) | [rc-funds.test.ts](../tests/rc-funds.test.ts) |
| RC05 · P1 | 重新提交初查时已有线索编号消失 | 同一访客当日再次提交返回同号。其他浏览器拿不到。撤回后不再返回编号。 | [quick.ts](../server/quick.ts) | [quick.test.ts](../tests/quick.test.ts) |
| RC06 · P0 | 重复转单参数冲突仍返回成功 | 同线索转单复用须匹配原订单参数和可用状态，冲突不能产生第二个有效订单。 | [entitlements.ts](../server/entitlements.ts) | [entitlements.test.ts](../tests/entitlements.test.ts) |
| RC07 · P0 | 服务端异常后未核账即可重发 | 模拟 500、502、503、504，每次仅发一笔。503 标记失败，通过未结回执阻止再次提交。 | [index.ts](../server/adapters/index.ts)、[queue.ts](../server/agents/queue.ts) | [rc-adapters.test.ts](../tests/rc-adapters.test.ts)、[queue-controls.test.ts](../tests/queue-controls.test.ts)、[rc-parallel.test.ts](../tests/rc-parallel.test.ts) |
| RC08 · P0 | 型号误填凭据或响应含转义凭据时有留存风险 | 型号误填另一通道凭据、转义后回显、回执夹带凭据均受限。未做真实供应商日志审计。 | [privacy.ts](../server/adapters/privacy.ts)、[index.ts](../server/adapters/index.ts)、[assist.ts](../server/agents/assist.ts)、[queue.ts](../server/agents/queue.ts)、[supplier-receipts.ts](../server/supplier-receipts.ts) | [rc-adapters.test.ts](../tests/rc-adapters.test.ts)、[queue-controls.test.ts](../tests/queue-controls.test.ts)、[supplier-receipts.test.ts](../tests/supplier-receipts.test.ts) |
| RC09 · P1 | 换型号后仍可能显示上次成功 | 切换型号后联调时间和结果清空。换密钥不会改变配置指纹，须重新联调。 | [queue.ts](../server/agents/queue.ts) | [queue-controls.test.ts](../tests/queue-controls.test.ts) |
| RC10 · P0 | 零点附近一次预占属于两个账日 | 北京时区午夜前的预占按单一时刻入账，次日额度独立。 | [spending.ts](../server/spending.ts)、[quick.ts](../server/quick.ts)、[queue.ts](../server/agents/queue.ts) | [rc-funds.test.ts](../tests/rc-funds.test.ts) |
| RC11 · P0 | 内存任务漏传模拟传输层存在真实外发风险 | 内存库未注入模拟传输层，在计费与发送前停止。生成与检测分别受控。 | [queue.ts](../server/agents/queue.ts) | [queue-controls.test.ts](../tests/queue-controls.test.ts) |
| RC12 · P0 | 旧程序可能打开较新或不连续的迁移历史 | 未知迁移或缺中间版本拒绝启动，连续旧前缀可升级。 | [db.ts](../server/db.ts) | [rc-runtime.test.ts](../tests/rc-runtime.test.ts) |
| RC13 · P1 | 旧 Worker 心跳使重启后的服务提前就绪 | 旧心跳不能让重启的应用提前就绪。独立进程脚本复核失联和恢复。 | [main.ts](../server/main.ts)、[health.ts](../server/health.ts)、[app.ts](../server/app.ts) | [rc-runtime.test.ts](../tests/rc-runtime.test.ts)、[check-restart.ts](../scripts/check-restart.ts) |
| RC14 · P1 | 写锁超时返回笼统内部错误 | 第二个 SQLite 连接持有写锁时映射为 503。释放后可重试。 | [app.ts](../server/app.ts) | [rc-runtime.test.ts](../tests/rc-runtime.test.ts) |
| RC15 · P0 | 同一请求编号换内容错误复用成功结果 | 同请求号换订单内容返回冲突。旧记录缺少指纹的兼容风险仍需财务查重。 | [commands.ts](../server/commands.ts) | [rc-idempotence.test.ts](../tests/rc-idempotence.test.ts) |
| RC16 · P1 | 请求已成功但响应丢失时重按会新建两家 | 建档响应丢失后相同编号只建一个项目。关闭页面重新提交不保证沿用原编号。 | [intake-plan.ts](../server/intake-plan.ts)、[api.ts](../web/api.ts)、[Company.tsx](../web/pages/Company.tsx)、[Diagnosis.tsx](../web/pages/Diagnosis.tsx) | [rc-idempotence.test.ts](../tests/rc-idempotence.test.ts) |
| RC17 · P0 | 旧备份路径夹带访客临时记录 | 副本剔除访客记录，未决费用保留待核，原库可用。旧快照含访客凭据时直接恢复被拒。 | [backup.ts](../scripts/backup.ts)、[secure-backup.ts](../scripts/secure-backup.ts) | [rc-backup.test.ts](../tests/rc-backup.test.ts)、[secure-backup.test.ts](../tests/secure-backup.test.ts)、[backup.test.ts](../tests/backup.test.ts) |
| RC18 · P0 | 系统托管凭据的组读位触发严格权限检查 | 模拟只读组权限凭据交付，复制为私有 0400 文件后执行加密备份与恢复。没有安装公司计时器。 | [geo-backup.service](../deploy/geo-backup.service) | [rc-backup.test.ts](../tests/rc-backup.test.ts) |
| API01 · P1 | 正文数字、尾部清单和歧义编号误计引用 | 数字、尾部资料清单、重复索引不作正文明示引用，检索网址另存。 | [common.ts](../server/adapters/common.ts)、[qwen.ts](../server/adapters/qwen.ts)、[deepseek.ts](../server/adapters/deepseek.ts)、[yuanbao.ts](../server/adapters/yuanbao.ts) | [rc-adapters.test.ts](../tests/rc-adapters.test.ts) |
| API02 · P1 | 异常候选或失败工具被采信 | 错误工具、非助手角色、多个候选和不合格结构不作为有效回答。 | [index.ts](../server/adapters/index.ts)、[common.ts](../server/adapters/common.ts)、[doubao.ts](../server/adapters/doubao.ts)、[deepseek.ts](../server/adapters/deepseek.ts)、[yuanbao.ts](../server/adapters/yuanbao.ts) | [rc-adapters.test.ts](../tests/rc-adapters.test.ts) |
| M01 · P1 | 未显示检索结果等否定语句误作已联网 | 否定联网措辞标为 UNKNOWN。确已搜索但目标未出现的正常回答可标为 MISS。 | [monitor.ts](../shared/monitor.ts) | [rc-metrics.test.ts](../tests/rc-metrics.test.ts) |
| M02 · P1 | 中英文拒答进入有效未提及 | 中英文拒答保留待核，不进入有效回答分母。 | [monitor.ts](../shared/monitor.ts) | [rc-metrics.test.ts](../tests/rc-metrics.test.ts) |
| M03 · P0 | 全半角和标点变体可产生重复计费 | 同一问题的全半角、空格和标点变化不能拆成重复计费题。不同地区需人工确认。 | [questions.ts](../server/services/questions.ts) | [rc-metrics.test.ts](../tests/rc-metrics.test.ts) |
| M04 · P0 | 选中判定或封存索引损坏后仍能出报表 | 修改选中格判定或上轮封存摘要，统计和导出均中止。 | [platform-metrics.ts](../server/services/platform-metrics.ts) | [rc-metrics.test.ts](../tests/rc-metrics.test.ts) |
| M05 · P1 | 冻结与封存区间之外的采样进入本轮 | 样本移出冻结窗口后，不计实际或有效回答，且不能单独导出。 | [platform-metrics.ts](../server/services/platform-metrics.ts) | [rc-metrics.test.ts](../tests/rc-metrics.test.ts) |
| M06 · P1 | 23 除以 160 在补充表中显示 14.37% | 补充 CSV 中 23/160 为 14.38%。同格重试仍计一次。 | [platform-metrics.ts](../server/services/platform-metrics.ts) | [rc-metrics.test.ts](../tests/rc-metrics.test.ts) |
| UI01 · P0 | 较慢预览可能覆盖新企业并错绑授权 | 慢预览期间改名，返回后保留新输入。断线可继续。 | [Quick.tsx](../web/Quick.tsx) | [rc-ui.spec.ts](../tests/rc-ui.spec.ts) |
| UI02 · P1 | 切换地址或后退时显示旧报告，首屏断网后无法恢复 | 初查地址切换、前进后退与断网重连不沿用旧报告。 | [Quick.tsx](../web/Quick.tsx) | [rc-ui.spec.ts](../tests/rc-ui.spec.ts)、[rc-operations.spec.ts](../tests/rc-operations.spec.ts) |
| UI03 · P0 | 迟到明文电话覆盖已切换的跟进详情 | 查看电话的迟到响应不覆盖跟进详情。刷新恢复掩码。 | [Sales.tsx](../web/Sales.tsx) | [rc-ui.spec.ts](../tests/rc-ui.spec.ts) |
| UI04 · P0 | 切换销售账号后旧会话仍可使用 | 切换账号后旧销售会话不能继续读取。 | [Sales.tsx](../web/Sales.tsx) | [rc-ui.spec.ts](../tests/rc-ui.spec.ts) |
| UI05 · P1 | 不可用地址静默打开首家可访问企业 | 失效企业链接给出不可访问提示，不能静默打开首家企业。 | [main.tsx](../web/main.tsx) | [rc-ui.spec.ts](../tests/rc-ui.spec.ts) |
| UI06 · P1 | 分包请求中断后页面可能空白 | 阻断独立页分包后可见中文提示，恢复后可以重载。 | [main.tsx](../web/main.tsx) | [rc-ui.spec.ts](../tests/rc-ui.spec.ts) |
| UI07 · P1 | 请求挂起时一直加载，断网提示英文 | 首访请求中断与超时可重连。测试推进模拟时钟，未改真实截止时限。 | [api.ts](../web/api.ts) | [rc-operations.spec.ts](../tests/rc-operations.spec.ts)、[rc-ui.spec.ts](../tests/rc-ui.spec.ts) |
| UI08 · P1 | 临时断线后进度静默停滞 | 队列读取短暂中断时保留上一次进度并提示重试，不重复提交写请求。 | [SamplingProgress.tsx](../web/components/SamplingProgress.tsx)、[Jobs.tsx](../web/pages/Jobs.tsx) | [rc-operations.spec.ts](../tests/rc-operations.spec.ts) |
| UI09 · P0 | 任务到期或在另一标签页删除后仍显示旧结果 | 在其他标签删除后，原页面重新核验清屏。模拟推进 25 小时也会移除结果。 | [Quick.tsx](../web/Quick.tsx) | [rc-ui.spec.ts](../tests/rc-ui.spec.ts) |
| UI10 · P2 | 企业管理员看到无权限的新建入口 | 受委派企业管理员只能管理已有项目，恢复运营身份后可建档。 | [api.ts](../web/api.ts)、[main.tsx](../web/main.tsx)、[Company.tsx](../web/pages/Company.tsx)、[Diagnosis.tsx](../web/pages/Diagnosis.tsx) | [rc-ui-roles.spec.ts](../tests/rc-ui-roles.spec.ts) |
| I01 · P1 | 新增服务端依赖后独立构建中断 | 重新打包离线演示，验证独立依赖、无在线适配器和桌面、窄屏浏览器流程。 | [database.ts](../netlify-demo/database.ts)、[disabled.ts](../netlify-demo/disabled.ts)、[build-netlify.ts](../scripts/build-netlify.ts) | 独立演示构建、双视口演示 |
| I02 · P1 | 咨询条件渲染少闭合符 | 类型检查、前端构建与无密钥初查浏览器流程通过，原 JSX 构建阻塞未重现。 | [Quick.tsx](../web/Quick.tsx) | 构建、[rc-ui.spec.ts](../tests/rc-ui.spec.ts) |
| I03 · P1 | 固定解释器路径不适用部分主机 | 校验 systemd 单元与受控 PATH 下的版本约束。实际部署账号与宿主路径仍待运维签收。 | [geo-backup.service](../deploy/geo-backup.service) | systemd-analyze verify、[rc-backup.test.ts](../tests/rc-backup.test.ts) |
| UI11 · P0 | 保持打开的销售页可继续看到停用前的咨询列表 | 销售停用前保留正常草稿，停用后当前页清屏、原会话拒绝、线索回收。后台休眠时不能承诺即时清屏。 | [Sales.tsx](../web/Sales.tsx)、[api.ts](../web/api.ts)、[sales.ts](../server/sales.ts) | [sales.test.ts](../tests/sales.test.ts)、[rc-handoff.spec.ts](../tests/rc-handoff.spec.ts) |
| QA01 · P2 | 两次跨页面交接或清屏偶发超时 | 专项未复现。保留观察，见下表。 | [关闭服务](../tests/rc-server.ts) | [交接](../tests/rc-handoff.spec.ts)、[跨标签](../tests/rc-ui.spec.ts) |

## QA01 的重复性

每个版本独立运行下列命令。两个视口、五条用例、各运行三次。下表的时长取六次对应测试的日志，单位为秒。专项结果单列，不计入主回归总数。

```bash
npm run test:e2e -- tests/rc-handoff.spec.ts tests/rc-ui.spec.ts --repeat-each=3
```

| 版本与日志 | 通过 | 手机与桌面交接 | 跨标签清屏 |
|---|---:|---:|---:|
| [44e8cdf](https://github.com/cvcingcvc-code/geo/actions/runs/52671034249/job/163002139939) | 30/30 | 9.4–15.2 | 7.6–7.9 |
| [467486e](https://github.com/cvcingcvc-code/geo/actions/runs/52674033126/job/163011895346) | 30/30 | 9.5–11.4 | 6.4–7.7 |

保留 90 秒用例上限及原有断言。按“进入初查→独立请求→刷新→咨询→分配→跟进→重新验证→停用→释放服务”核对日志。没有在本次修复中放宽等待时间。两例历史失败缺少完整的等待位置，不能归结为某一种网络或关闭行为。

再次失败时先保留首个失败任务、提交号、视口、最后步骤、页面错误、挂起请求与服务关闭时刻。仅在受控合成环境收集脱敏追踪，严禁上传真实客户资料、会话或密钥。判明是页面未响应、用例等待还是服务释放问题后再修复，不能只重跑至绿色。
