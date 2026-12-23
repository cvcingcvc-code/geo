# 独立部署、监测与恢复演练

多浏览器共用客户报告需要一个可持续运行的服务端、持久 SQLite 数据卷和 HTTPS 域名。Netlify 静态演示只含合成样例和浏览器内的练习记录。正式分享使用独立部署的服务域名。每位客户以自己的项目成员账号登录，分享可设置 1 至 30 天有效期。

## 部署服务端

生产示例使用单机单实例。`scripts/run.mjs` 先启动 HTTP，完成数据库迁移后再启动后台进程。进程异常退出会结束同组进程，Compose 按重启策略恢复服务。不要对同一数据卷水平扩容。下列指令在项目根目录执行，先替换域名。域名只写协议、主机与必要端口，末尾不加斜线。

```sh
export GEO_PUBLIC_ORIGIN=https://geo.example.org
export GEO_HTTP_PORT=3030
docker compose -p geo-production -f compose.production.yaml config -q
docker compose -p geo-production -f compose.production.yaml up -d --build
docker compose -p geo-production -f compose.production.yaml ps
docker compose -p geo-production -f compose.production.yaml exec geo node scripts/check-health.mjs
```

1. `compose.production.yaml` 单独使用，正式库挂载到命名卷 `geo-live`。本机 `compose.yaml` 属于演示环境，使用独立卷。生产默认仅向宿主机回环地址开放 3030 端口，启用安全 Cookie，禁用演示、检测外发、网页调研和模型生成。
2. 配置受控的 HTTPS 反向代理，外部域名须与 `GEO_PUBLIC_ORIGIN` 一致，代理到 `127.0.0.1:3030` 并保留请求域名。关闭 API、登录、附件和报告缓存，禁止记录 Cookie、请求正文及认证参数。限制管理入口与监控工具访问。客户端通过 HTTPS 登录，直接浏览容器的 HTTP 地址无法使用安全 Cookie。
3. 参考[正式账号配置](../README.md)创建管理员，再添加各企业独立账号和最小权限成员。密钥应由服务端秘密管理系统传递，不进入构建、浏览器、日志或文档。生产数据只写入专有持久卷，并按[备份与恢复](BACKUP.md)完成加密保管和恢复演练。
4. 验收时使用两个独立浏览器登录同一项目的不同客户账号，从客户交付页面创建限时报告。核对两边的轮次和证据，同时检查匿名访问、无关企业、过期和撤销后的请求均被拒绝。撤销限制今后的访问，不清除已合法查看、截图或下载的副本，也不代替移除项目成员。
5. 无容器部署时使用 Node.js 24.15 或更新的 24.x，先安装锁定版本依赖、运行 `npm run build`，再由服务管理器以非特权账号运行 `npm start`。配置同样的生产环境变量、独立 `DATA_DIR` 和代理，将 `HOST` 设为 `127.0.0.1`。`npm run serve` 单独启动 HTTP，持续调度需要同时运行后台进程。

## 健康检查

| 检查                                      | 健康状态                           | 异常时检查                                               |
| ----------------------------------------- | ---------------------------------- | -------------------------------------------------------- |
| `GET /api/health`                         | HTTP 200，`ok` 为真                | 服务监听、数据库连接、系统资源                           |
| `GET /api/ready`                          | HTTP 200，`ok` 为真                | HTTP 503 时检查工作进程、时钟、磁盘与维护告警            |
| `PORT=3030 node scripts/check-health.mjs` | 仅访问本机，两个检查都通过时退出 0 | 退出 1 表示不可用，2 表示端口配置错误。容器内端口为 3000 |

工作进程启动时及此后约每分钟记录维护心跳。监测接口检查正式库和已启用的演示库，要求心跳未超过 180 秒、时钟合理，且最近一轮任务恢复、留存清理、复测调度和定时交付没有维护告警。进程刚启动时可能短暂返回 503。心跳正常不保证外部接口成功或某一项目按时交付，应继续监测失败任务、待核账费用、报告延迟、磁盘余量及最后成功备份时间。

镜像每 30 秒运行一次健康检查，启动宽限期 90 秒，连续失败 3 次标记异常。Docker 的健康标记本身不会重启仍在运行的容器，应由监控系统告警并安排处理。异常退出则由进程重启策略处理。中断超过 120 秒且没有费用占用的任务可被恢复。已预占费用的任务进入待核账，不自动重复外部调用。已暂停任务保留暂停状态。

## 在隔离环境复现验收

以下测试使用临时合成库、随机本机端口和已安装的 Chromium。不会启动已有业务目录。先安装开发依赖并构建前端，Linux 默认查找 `/usr/bin/chromium`，也可以指定 `CHROMIUM_PATH`。

```sh
npm run build
node --import tsx --test tests/health.test.ts tests/backup.test.ts
node --import tsx scripts/check-restart.ts
```

重启演练启动真实 HTTP 与后台子进程，使用两个独立浏览器访问同一限时报告。它终止后台进程，在临时库中模拟心跳过期、任务到期及中途中断，随后重启两个服务。检查本地任务实际完成、暂停和恢复、会话持久、跨企业拒绝、过期及撤销。测试仅在本机回环 HTTP 下关闭安全 Cookie，平台外发与费用开关保持关闭。真实浏览器跨网访问、TLS、供应商接口和生产恢复均需单独验证。

已在本机构建对应镜像时，还可以执行 `sh scripts/check-container.sh <镜像名>`。它使用禁网临时容器分别检查正式和演示环境，数据仅存放在临时内存卷。
