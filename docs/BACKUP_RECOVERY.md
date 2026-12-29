# 加密备份、异地保管与恢复演练

## 保护范围

`scripts/secure-backup.ts` 复用[现有在线备份与校验](BACKUP.md)。源库只读，通过 SQLite 在线快照获取已提交记录（包括 WAL）。快照会清除登录会话并撤销分享，另外在隔离临时副本中移除短期访客会话、问题与回答、限额桶及临时盐。访客未决预占转为待核实，不自动重放。销售线索及其授权、费用、正式项目和证据仍在备份中。原库不被迁移或清理。

密文格式为固定版本头、12 字节独立随机值、流式加密数据库及 16 字节认证标签，采用 Node.js 内置 AES-256-GCM，头部也参与认证。成功输出归档文件名、字节数、环境及密文 SHA-256。恢复时先验密文来源、密钥版本和独立保存的 SHA-256，程序验证认证标签后再检查迁移、环境、SQLite 完整性、外键、登录与分享状态。恢复命令输出的 SHA-256 对应恢复后的数据库文件，与归档的密文摘要不同。

## 运行前

- 使用与应用相同的代码、原始迁移文件、锁定依赖和 Node.js 24.15 以上的 24.x 版本。下方路径为 Linux 单机示例。正式、预发布、演示分别使用不同账号、密钥、源目录、临时卷和归档目录。严禁把生产密钥或快照带入演示、测试或 Git。
- 由公司凭据系统生成独立 32 字节随机密钥，按 64 个十六进制字符保存，文件权限 0400 或 0600。不要与联系方式密钥、模型密钥共用。运行账号只读取受控凭据文件，禁止写入命令行、仓库或应用容器环境。台账记录归档名、密钥版本、提交号和密文摘要，旧密钥保留到对应快照全部按期销毁。密钥单独托管，双人授权恢复。密钥丢失无法恢复。
- 专用受控卷 `/srv/geo-private/scratch` 存放短期明文，目录权限 0700，禁止让 Web 服务访问。使用已加密磁盘或容量足够的受限内存卷，关闭未加密交换区和进程内存转储。归档目录 `/srv/geo-vault` 使用独立加密卷，权限 0700，需支持硬链接及文件系统同步。不得用不受信任的用户可写父目录或链接替代。
- 每次执行检查剩余空间。按源库与 WAL 总大小估算，备份临时卷预留至少三倍，归档卷至少一倍，恢复时两卷各预留一倍，同卷相加，另留至少 64 MiB 余量。实际还应留出增长、压缩和日志空间。进程异常断电可能遗留 `.geo-private-*` 或 `.geo-encrypt-*`，先核实归属、运行状态及数据保管要求，再由授权人员处理。
- 备份账号仅需读取源数据库和所需 WAL、SHM 文件。先检查所用 SQLite 和文件系统在只读挂载上可以读取当前 WAL 状态。只读环境异常时查阅源卷权限与日志状态，禁止绕过一致性校验或只复制正在写入的主文件。

## 单次与定时备份

在已安装锁定依赖的部署目录运行，确保 `node --version` 和 `node --import tsx -e "process.exit(0)"` 检查通过。示例只包含凭据路径。由公司凭据系统预先挂载手动命令专用的 0400 或 0600 文件，替换下面的示例路径。命令不读取应用 `.env`。

```sh
umask 077
export GEO_BACKUP_KEY_FILE=/run/geo-backup-manual/backup.key
export GEO_BACKUP_SCRATCH=/srv/geo-private/scratch
export TMPDIR="$GEO_BACKUP_SCRATCH"
export SQLITE_TMPDIR="$GEO_BACKUP_SCRATCH"
node --import tsx scripts/secure-backup.ts daily /srv/geo-data/live.sqlite /srv/geo-vault
```

也可用 `backup` 替代 `daily`，最后一项须是未使用的 `.geoenc` 新文件名。命令不做历史清理。退出码 0 代表完成，1 表示失败，2 表示参数或环境缺失。

[服务样例](../deploy/geo-backup.service)和[定时器样例](../deploy/geo-backup.timer)适用于可访问真实挂载路径的 Linux 主机。需替换源卷、代码、凭据及 Node 路径。服务通过 `/usr/bin/env` 在 `/usr/local/bin:/usr/bin:/bin` 查找 Node，启动前检查为 24.15 以上的 24.x。仅用管理员所有且备份账号不可写的目录，若采用其他受控安装位置须修改模板中的 PATH。Docker 命名卷不自动等同于 `/srv/geo-data`，应由运维核对实际挂载。不要给备份账号 Docker 控制权或更改正在使用的数据卷。若使用隔离备份容器，仅挂载源卷只读、专用临时与归档卷可写、凭据文件只读，关闭网络，禁止复用业务容器的环境变量。

- 服务模板使用独立的 `geo-backup` 账号。确认专用单元名称、运行目录和备份路径未与其他实例共用。主机的 systemd 须支持 `LoadCredential`、`%d` 和 `RuntimeDirectory`，安装 GNU coreutils 的 `/usr/bin/install`。先在预发布中执行 `systemd-analyze verify deploy/geo-backup.service deploy/geo-backup.timer`，检查受控主机的服务账号权限、实际 Node 路径及工作目录。
- systemd 对非特权账号授权时可能借助 ACL，交付的凭据在文件状态中可能呈现组读位。脚本仍然拒绝权限过宽的文件。服务启动前通过 `install -m 0400` 将该凭据复制到本单元的 0700 运行目录。服务停止时由 systemd 清理该目录。确认 `/run` 受保护、排除备份、无明文交换，凭据不得由其他服务共享。检查执行成功、目录清理和实际加密恢复，不能只核对时钟。手动运行的凭据目录与此临时目录分开。
- 样例按北京时间每日 02:15 后随机延迟最多 5 分钟，停机错过后补跑。公司审批后，由运维先对合成库运行 `systemd-analyze verify`、手动执行服务和恢复演练，再安装并启用对应定时器。此提交不会启动服务或计划任务。
- 监控服务退出码、最后成功时间、密文字节数变化、磁盘容量、异地复制和最近恢复演练。示例告警阈值为失败即报、距上次成功超过 26 小时或剩余空间低于 20%。由公司确定业务可接受的数据损失窗口、恢复时限和通知人员，按需要缩短间隔。没有配置自动通知。

## 异地与恢复

1. 仅将已完成的 `.geoenc` 归档通过公司批准的加密传输同步到经审核地域的独立受控存储，启用独立账号、不可变保留、版本化及访问审计。不传临时明文、密钥或应用配置。异地回读复核密文 SHA-256。公司确认保留周期、销毁机制和数据处理授权后执行。当前无上传动作。
2. 在隔离、断网、无业务流量且没有任务进程的环境中，取回可信归档、对应版本凭据、代码与审计记录。按上一节设置临时卷和凭据路径，核对归档摘要，再恢复到已建立的空受控目录。

```sh
recovery=$(mktemp -d /srv/geo-private/recovery-XXXXXXXX)
node --import tsx scripts/secure-backup.ts restore /srv/geo-vault/已核对的归档.geoenc "$recovery/live.sqlite"
```

3. 正式库目标限定 `live.sqlite`，演示库限定 `demo.sqlite`。不覆盖原库和已有日志。还原前后保持付费、通知、外发和公开入口关闭。重新应用快照之后发生的权限变更、口令更新、撤销授权、客户删除、证据到期及销售留资撤回，防止已删除数据重新对用户可见。核对中断任务和账单、外部发布与复测计划。所有清理过的快照都会移除短期访客限额，在确认同日已用额度前保持访客调用关闭。含旧访客数据的明文快照不能直接恢复，按[历史快照处理](BACKUP.md)完成隔离复验。
4. 以合成数据先做预演。正式恢复需公司审批，切换前暂停写入与任务，核对增量、账号与跨企业报告，保留旧卷用于回退。按允许窗口切回后重建必要的新分享。每次演练记录备份时间、恢复时间、文件摘要、版本、差异、对账结果、处理人及是否满足恢复目标。

## 回归与边界

```sh
node --import tsx --test tests/backup.test.ts tests/secure-backup.test.ts tests/rc-backup.test.ts
```

回归覆盖在线快照、隔离恢复、无覆盖、权限限制、损坏或不匹配的输入、会话清理和每日命令。Linux 回归用合成凭据模拟 0440 交付、0400 私有复制、每日备份以及恢复。该用例没有启用真实 systemd 服务。生产挂载、真实密钥托管、调度、异地复制、正式恢复耗时和切换均需公司验收。

技术参考：[Node.js 24 加密接口](https://nodejs.org/docs/latest-v24.x/api/crypto.html)、[文件系统接口](https://nodejs.org/docs/latest-v24.x/api/fs.html)、[systemd 凭据及运行隔离](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html)、[定时器](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)。
