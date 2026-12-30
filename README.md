# 基连互动 GEO 智能检索优化平台

> **公司部署只认 main 的版本清单**　[本次签收说明与测试记录](docs/MAIN_RELEASE.md) · [预发布操作手册](docs/STAGING_DEPLOYMENT.md) · [交付检查单](docs/DEPLOYMENT_CHECKLIST.md)
>
> 构建 [docs/DEPLOY_COMMIT](docs/DEPLOY_COMMIT) 中固定的代码 [bfceecf9e76787e1b93c4f151e5aaadc77a4bf67](https://github.com/cvcingcvc-code/geo/commit/bfceecf9e76787e1b93c4f151e5aaadc77a4bf67)。主线最上方另有交接文档提交。请在干净目录按手册校验版本后构建，禁止使用旧分支、分支浮动版本或源码压缩包。

- 使用完整 Node 服务与独立 Worker。不要复制静态演示目录，不使用开发用 `compose.yaml`。
- 访客从 `/` 进入初查。员工从 `/login` 登录。新管理员可以先访问初查、销售、合同权益和费用控制，建档后启用企业工作台。
- 仅限合成测试，关闭所有真实调用。历史分支、旧报告及下方演示截图不作为部署依据。

为企业核对一件事，**本轮有多少个独立问题能在联网回答正文中搜到企业**。每个问题只计一次，原问、入口、采样过程、可查证据、内容与复测分开留存。系统包含中文浏览器界面、HTTP 服务、独立任务进程、SQLite 迁移和隔离演示。

[业务操作手册](docs/USER_GUIDE.md) · [模型接入](docs/API_INTEGRATION.md) · [架构和数据流](ARCHITECTURE.md) · [安全复核记录](docs/SECURITY_REVIEW.md) · [本版测试报告](docs/MAIN_RELEASE.md) · [开发进度](PROJECT_STATUS.md) · [任务表](TASKS.md) · [同行调研](COMPETITOR_RESEARCH.md)

![演示项目的检索概览，所有数据均为模拟](docs/images/overview.png)

## 业务使用与历史资料

**首月试点**可打印[30 天客户验收单](docs/PILOT_REVIEW.pdf)，配合[客户复盘指南](docs/CLIENT_GUIDE.md#30-天后如何决定是否继续投入)使用。在「客户驾驶舱」逐题核对跨日复测结果。客户可以用站点统计和销售记录填报 AI 引荐访问、有效询盘与成交，并单独下载经营复盘表。复盘表不随公开演示和常规报告对外分发。

[业务分工与历史资料](docs/LAUNCH_PLAYBOOK.md) · [全周期风险与应对预案](docs/RISK_AND_CONTINGENCY_PLAYBOOK.md) · [历史业务手册 PDF，部署指令已过期](docs/基连互动GEO_落地部署与实战运营手册.pdf) · [运营演练与原站](docs/NETLIFY.md) · [博百家职场专项](docs/CAREER_GUIDE.md) · [管理员使用说明](docs/ADMIN_GUIDE.md) · [客户使用说明](docs/CLIENT_GUIDE.md) · [预发布](docs/STAGING_DEPLOYMENT.md) · [加密备份和恢复](docs/BACKUP_RECOVERY.md) · [阶段交付清单](DELIVERY_REPORT.md)

新建企业后从市场调研、批量词库和智能词库开始。客户确认原问后冻结基线。检测中心可以按轮次下载采样模板，任务调度单独管理官方 API。批量生产按事实与审核状态建稿，登记发布后在复测日历跟进。客户驾驶舱对照初始与上轮变化，交付中心提供一键交付、Excel、PDF 和按日归档。

执行 `npm run demo:career -- demo-output/career` 可用独立内存库生成博百家职场问题、去重分析、重点清单、选题、排期和探索采样计划。按模拟业务规划，不使用正式账号或真实客户资料。

执行 `npm run demo:showcase -- demo-output/showcase` 可从独立合成库导出带有发文、复测及引用记录的澄禾工坊演练包。候选阶段可调整排期和负责人，具备正式封存轮次、独立签认、有效事实与相同渠道决策后，在「批量生产」中点「转入执行批次」。不会自动发布或产生付费任务。

## Netlify 站点与运行缓存

[Netlify 交付说明](docs/NETLIFY.md) · [历史演示包，不能部署业务服务](delivery/GEO-Netlify.zip) · [SHA-256](delivery/GEO-Netlify.zip.sha256)

以下为发布包功能。原站是否已发布最新提交请查看[阶段验收](DELIVERY_REPORT.md)。站点发布后，访客打开[检索概览](https://amazing-fox-a03706.netlify.app/)即可查看、筛选和打印 150 条模拟结果，无需登录。点击问题可对比四个平台的模拟回答、复制本题链接，也可[下载完整 PDF](https://amazing-fox-a03706.netlify.app/GEO-report.pdf)。[在线工作台](https://amazing-fox-a03706.netlify.app/demo/) 可直接打开查看图表和证据，编辑功能在后台加载，练习记录保存在当前浏览器，不接收正式账号和真实资料。下文为可独立部署的服务端版本。

## 本地演示与开发

以下开发命令仅供隔离环境使用。公司预发布请使用上方手册。

使用 64 位 Node.js **24.15 或更新的 24.x LTS** 和配套 npm。首次安装需要访问 npm 软件包。进入项目根目录，在当前云实例中路径为 `/workspace/geo`。使用默认设置无需密钥、外部数据库或付费服务。

```sh
npm ci --no-audit --no-fund
npm run db:migrate
npm run build
npm start
```

Linux 或 macOS 可用 `sh start.sh` 一次执行安装、迁移、构建和启动。Windows 可以双击 `start-windows.cmd`。Windows 脚本已编写，未在原生 Windows 上运行。构建成功后再次启动只需 `npm start`。首次初始化模拟样本需要一点时间，出现“GEO 工作进程已启动”后即可操作。

| 用途 | 在运行机器本地访问 |
| --- | --- |
| 演示工作台 | 3000 端口的 `/demo`，默认从演示管理员进入。右上角切换客户、运营、审核人 |
| 正式登录 | 同端口的 `/login`。正式库无内置密码和客户数据 |
| 健康检查 | `/api/health`。另开终端运行 `npm run smoke` 可同时验证构建资源、会话和演示口径 |
| 本地开发 | `npm run dev` 同时启动后端、任务进程与 5173 端口的 Vite，前端通过 `/api` 代理。修改服务端代码后重启进程 |

如已有正式会话，请先退出或另开独立浏览器会话体验演示。默认根路径在未登录且启用演示时进入演示库。访问 `/login` 可选择正式账号。停止服务用 Ctrl+C。

- **青岚数字科技** 提供 S001 至 S150 两轮模拟结果。第 2 轮有效采样 580/600，68 条已搜到、62 条四平台均未搜到、20 条待核实。130 条可比，新增 10、丢失 2，净增 8。每项数字可追溯至矩阵。
- **云溪咨询 · 练习项目** 留有待验证的 Q011 和不计数的同义问法。跟随[逐步演练](docs/USER_GUIDE.md)操作。演示库在同一安装内共享，请只录入合成资料。
- `npm run demo` 可重复初始化演示数据。已有演示项目时保留现有内容。`npm run demo:export` 在独立内存库生成模拟 CSV、PDF 和 ZIP，输出到 `demo-output` 的新子目录。
- `npm run delivery:check -- /path/report.zip` 本机复核完整交付的 13 份文件（11 份 CSV、工作簿和 PDF），核对摘要并根据四平台逐题复算覆盖、增减及累计值。也兼容含 5 份文件的单轮证据包。只检查本系统生成的可信交付包，工具不验证第三方来源真实性。
- 中文 PDF 需要服务器有中文字体。Linux 推荐 `fonts-noto-cjk`，Windows 默认查找微软雅黑，macOS 查找苹方。也可在服务端指定 `PDF_FONT` 路径与字体集合中的 `PDF_FONT_FACE`。找不到字体时，可在浏览器打印或导出 CSV。

## 本地开发库初始化账号

公司预发布环境请使用[容器内建号步骤](docs/STAGING_DEPLOYMENT.md)，避免在宿主机另建空库。

正式数据与演示数据分别存到 `.data/live.sqlite` 和 `.data/demo.sqlite`。可用 `DATA_DIR` 改变目录。先设置目录并执行迁移，再在同一目录、同一配置下创建管理员。账号为 3 至 64 位字母、数字或 `@._+-`，密码 12 至 200 字符。命令只新增账号，不会覆盖已有账号。

Bash 终端可用以下命令，输入密码时不显示字符。

```bash
read -rsp "请输入管理员密码 " GEO_ADMIN_PASSWORD
printf '\n'
export GEO_ADMIN_PASSWORD
npm run admin -- geo-admin
unset GEO_ADMIN_PASSWORD
```

在 Windows PowerShell 中使用以下命令。

```powershell
$secure = Read-Host "请输入管理员密码" -AsSecureString
try {
  $env:GEO_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $secure).Password
  npm.cmd run admin -- geo-admin
} finally {
  Remove-Item Env:GEO_ADMIN_PASSWORD -ErrorAction SilentlyContinue
  $secure.Dispose()
}
```

用新账号从 `/login` 登录。新建企业，进入 **企业管理 → 企业成员 → 添加成员**，分别建立客户、运营和审核人。通过受控渠道分发初始口令，成员可自行修改密码。修改密码会注销该账号的所有会话。切换演示角色不能取得正式权限。

## 配置与边界

默认本机监听 `127.0.0.1` 的 3000 端口。参考 [.env.example](.env.example) 在服务端按需配置。进程环境优先于 `.env`。请勿将敏感值写进前端构建变量、Git 或文档。

- 正式运行前设置 `NODE_ENV=production`、`ENABLE_DEMO=false`、`SECURE_COOKIE=true`、精确的 `PUBLIC_ORIGIN` 和 HTTPS 反向代理。示例文件是本机配置，不能直接当生产配置。独立部署正式库，限制数据库目录访问。
- `ALLOW_DETECTION`、`ALLOW_GENERATION`、`ALLOW_RESEARCH` 默认关闭，元宝 API 另有留存开关。问答、网页调研和编辑辅助分开授权。密钥、模型、地域、存储与显示许可、费用及真实联网状态均需逐一核实。见[真实联调清单](docs/API_CONFIGURATION.md)。
- 已实现本地采集、审批、报告、任务调度、适配器及固定响应测试。四个平台尚未真实联调。演示值不能用作客户成效。系统无自动发文功能。
- **原始文件缺失**。收到任务书与粘贴需求，未收到 `GEO_150.csv` 或原版 `coverage.test.ts`。当前使用 [16 列 UTF-8 BOM 模板](public/GEO_template.csv)和[按任务书迁移的测试](tests/coverage.test.ts)。模板只含 Q011。原表到位后可执行 `npm run csv:check -- /path/GEO_150.csv --expect-150`，只在内存中导入两次检查，不修改原件或写入正式库。


## 开发与验收

```sh
npm run format:check
npm run build
npm test
npm run test:e2e
```

`npm run verify` 串行执行以上检查。浏览器测试优先使用 `CHROMIUM_PATH` 或 Linux 的 `/usr/bin/chromium`。没有可用浏览器时，可在装好依赖后用 `npx playwright install chromium` 安装。浏览器测试会启用临时数据库以及本机 39791 端口，在独立服务上分别跑桌面和手机宽度。请勿配置真实客户或平台授权来运行测试。`npm run format` 会格式化源码。

| 目录 | 主要内容 |
| --- | --- |
| `web/` | 界面、筛选、证据抽屉、内容审核及客户交付 |
| `server/` | 会话、权限、领域服务、适配器与工作进程 |
| `shared/` | 统计真值表、校验、过滤和编辑规则 |
| `db/migrations/` | 追加式 SQLite 迁移。已执行文件有校验值 |
| `public/` | 导入模板。此目录内容随前端公开，请勿放入原始客户文件 |
| `tests/` | 规则、隔离、任务、持久化与 Playwright 流程 |
| `scripts/` | 初始化、预检、示例交付和运行验证 |

## Docker 本地验证

```sh
docker compose config -q
docker compose up --build
```

Compose 示例只将 3000 映射到本机，启用演示，关闭外发，数据保存在 `geo-local` 命名卷内。停止可按 Ctrl+C。请保留数据卷。镜像单独启动时默认正式模式、关闭演示、要求安全 Cookie。容器中的管理员也可通过同一条命令创建。先按前文方式在当前终端设置临时变量，然后执行 `docker compose exec -e GEO_ADMIN_PASSWORD geo npm run admin -- geo-admin`，完成后清除终端变量。

维护者可以在已安装 Docker 的 Linux 机器运行以下断网自检。测试临时容器不读写日常数据卷。

```sh
docker build -t jilian-geo:local .
sh scripts/check-container.sh jilian-geo:local
```

若组织使用受信网络代理，可在构建时通过 BuildKit 的 `--secret id=proxy_ca,src=/path/to/trusted-ca.pem` 临时挂载管理员提供的 CA。不要禁用 TLS 验证。

## 恢复工作

先读 [PROJECT_STATUS.md](PROJECT_STATUS.md) 和 [TASKS.md](TASKS.md)。保留现有源码、迁移和数据库。若新机器只有空远程仓库，请使用已准备的环境快照，或把交付源码解压到新目录后再安装。云环境配置草稿只保存安装与启动方式，远程仓库不会因此获得代码。

