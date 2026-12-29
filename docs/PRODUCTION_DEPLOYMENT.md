# 生产部署与版本回退手册

**生产变更由公司技术负责人审批并实施。** 这份手册没有连接或修改任何生产服务。预发布结果、真实 API 联调、供应商商业许可和业务放行分别验收。缺任一硬条件时维持被限制的内部版本或停止切流，不开放付费与公开采样。

## 1　适用架构

同机 Nginx 终止 HTTPS，经回环端口 3030 到容器端口 3000。容器以非特权 `node` 用户运行 `scripts/run.mjs`。HTTP 进程首先打开正式库、校验迁移、追加新迁移并监听，随后启动 Worker。HTTP 与 Worker 共享这一个持久数据卷，同一实例维护任务、证据到期、咨询到期、复测及定时交付。

| 环境 | 路径与数据 | 要求 |
|---|---|---|
| 开发 | 本地开发配置、隔离测试库 | 只在公司指定开发环境使用合成资料 |
| Netlify 演示 | 静态部署与浏览器缓存 | 不能接收客户资料，不放凭据或正式库 |
| 预发布 | `geo-staging`、`geo-staging_stage-db`、3031 | 独立主机、域名、测试凭据、全站准入 |
| 正式 | `geo-production`、`geo-production_geo-live`、3030 | 独立受控数据库、备份、访问身份与计费主体 |

SQLite 适用于已验证吞吐量以内的单机试点。使用支持 SQLite 文件锁、同步与 WAL 的本机持久磁盘。不得把同一卷交给多个副本，禁止同时启动两套 Worker。主机磁盘加密，限制管理面与 Docker 控制权。只读根文件系统、独立 /tmp、移除能力和禁止提权的 Compose 默认项应保留。需要多机、故障自动切换或持续写锁争用时，先实测排队时间和写锁，再单独验证 PostgreSQL、迁移校验及幂等任务领取。不得就地强制换库。

## 2　放行前核对

- [ ] 公司确认发布窗口、制品提交号、镜像清单摘要及本机镜像 ID、回退镜像、上一版配置和快照、回退负责人、允许停机时长及数据损失窗口。
- [ ] 核对 [预发布手册](STAGING_DEPLOYMENT.md)、[商业验收](BUSINESS_ACCEPTANCE.md) 和 [上线清单](GO_LIVE_CHECKLIST.md)。同一制品已通过构建、回归、浏览器、独立数据库恢复和业务验收。禁止将生产数据复制到开发或公开演示。
- [ ] 公司法务及合规人员按实际地区、接入架构、面向对象和功能核实域名、备案与许可、生成式人工智能服务备案或登记、生成内容标识、隐私告知与撤回渠道、供应商商业使用与数据处理授权、数据存储地域和保留期限。未获批的平台维持关闭。
- [ ] 确认独立账号、销售与客户角色、最小权限、公司固定出口、网关准入、时钟同步、证书续签、日志脱敏、密钥保管和离职撤权流程。旧库先核实原项目名及真实卷，不得改名启动空库后误判数据丢失。
- [ ] 通过 [备份手册](BACKUP_RECOVERY.md) 的加密备份、异地回读与断网恢复演练。手工核对备份时间和保留策略。使用旧版本配套工具读取旧版本备份。确认恢复后能补执行撤权、到期及删除记录。

## 3　代理与入口

参考 [Nginx 配置](../deploy/nginx-geo.conf)。该文件放在 http 上下文，由运维替换域名、证书路径、端口、管理 VPN 来源并执行 `nginx -t`。确认公司使用的实际 Nginx 版本和 TLS 模块支持配置后再批准加载。示例只适用于 Nginx 直接接入访客的拓扑。

- 宣传材料链接到 `https://正式域名/quick`。根路径 `/` 在关闭演示时引导未登录且没有片段的访客进入 `/quick`。已有会话和 `/#...` 工作台链接保留，不在反代强制跳转。禁止把 Netlify 静态文件当成后端。登录入口为 `/login`，销售为 `/sales`，权益为 `/entitlements`，付费管理为 `/control`。
- 网关只开放必要的 HTTPS 流量。管理路径及 API 仅给批准的来源，用户权限仍由后端核验。示例没有替公司配置身份网关。登录与访客端点分开限速，附件和报告不缓存。禁记请求正文、Cookie、凭据、完整路径和查询参数。另对错误日志、WAF、负载均衡、临时请求文件、APM 及备份日志执行脱敏和访问限制。
- 同机代理会覆盖客户端传入的转发头，不追加任何未受信任的链。把容器实际看到的受控代理对端 IP 填入 `GEO_TRUST_PROXY`，可用逗号分隔单地址。Docker 桥接时对端未必是 127.0.0.1。未确认时留空，默认不信任代理，此时多位用户可能被当作同一个 IP 限速。禁止配置任意来源或整个共享网络。使用前置 CDN、负载均衡、Ingress 或多级代理时，先由运维重新核对真实源地址提取与信任链，不能照搬样例。
- 应用接收同源 JSON 写请求并校验 `X-Geo-Request`，请保留 Host、Origin 和安全 Cookie。不要在代理伪造这些业务头部。先验证 HTTPS、域名、Secure Cookie、两个独立来源的限流和报告鉴权，再放开流量。

## 4　准备镜像与私有配置

在隔离构建机按 [预发布步骤](STAGING_DEPLOYMENT.md) 用 `bash deploy/upgrade.sh "$APPROVED_COMMIT"` 准备镜像。在生产主机只导入公司批准并验证的同一制品，只允许一个实例。手册以下命令在匹配版本的代码根目录和同一 Bash 会话中执行。

在仓库外创建公司部署账号独占的 `/etc/geo`，目录权限 700，以下两个文件权限 600。示例必须替换为批准的真实域名和镜像名。专用机密由受控密钥系统提供，不要粘贴到 Git、聊天或命令行。不要复制开发用的 `.env.example` 整份配置，不要启用默认开发 Compose。

`/etc/geo/production.env` 首次无外发验收按以下值准备。

```dotenv
GEO_PUBLIC_ORIGIN=https://geo.example.com
GEO_HTTP_PORT=3030
GEO_REQUIRE_ENTITLEMENTS=true
PAUSE_PAID=true
ALLOW_DETECTION=false
ALLOW_QUICK_DETECTION=false
ALLOW_GENERATION=false
ALLOW_RESEARCH=false
DOUBAO_ENABLED=false
QWEN_ENABLED=false
YUANBAO_ENABLED=false
DEEPSEEK_ENABLED=false
GEO_TRUST_PROXY=
```

旧库维护期间须保留必要的咨询密钥、历史版本与仍在授权期内的数据处理配置。元宝留存条款独立管理。禁止把空白新装配置覆盖现有部署。未配咨询密钥时不接收新联系方式。模型凭据与通知凭据不要注入本次无外发验收。

`/etc/geo/production.image.yaml` 只允许一个 image 覆盖项。生产建议使用内部镜像仓库已验证的不可变摘要。示例为占位。

```yaml
services:
  geo:
    image: registry.example.com/jilian/geo@sha256:REPLACE_WITH_APPROVED_DIGEST
```

```bash
set -euo pipefail
set +x
ORIGIN=https://geo.example.com
ENVFILE=/etc/geo/production.env
DC=(docker compose --env-file "$ENVFILE" -p geo-production
    -f compose.production.yaml -f /etc/geo/production.image.yaml)
bash deploy/check-release.sh production config "$ENVFILE" "$ORIGIN" "$EXPECTED_ID"
```

`EXPECTED_ID` 由审批记录提供，应是已验证镜像在目标平台的本机 ID。不要用镜像清单摘要替代。检测脚本使用受控 Docker 权限，只比对配置和制品，不会启动或修改服务。脚本仅适配本手册的项目名、默认卷、私有配置路径及零外发验收模式。对已有自定义部署应先按实际拓扑评审独立脚本，不能为通过检查而改名、换卷或扩大权限。

### 开放前的公示和保护

配置 `GEO_MIN_FREE_MB` 为经容量演算的正整数，默认 256。数据盘剩余低于该值、不能读取或阈值错误时检查 `/api/ready` 与管理页，暂停后续计费。设置 `GEO_PUBLIC_ENTITY` 为获准公示的中文主体全称、`GEO_PRIVACY_EMAIL` 为可收信的专用地址。商业模式下缺少其中一项不收集电话，也不发起公开付费检测。公示 `GEO_AI_DISCLOSURE` 时使用经法务批准的服务名称及适用编号，不填密钥。页面会过滤异常格式，务必在目标页面目视核对实际呈现。字段未显示或信息不全时不得开放。

未注册模型和企业账号也可验证首页及行业问题。测试咨询另需 32 字节独立随机咨询密钥 `GEO_LEAD_KEY`，使用 64 位十六进制编码。管理敏感页面限制来源不代替 API 级鉴权。确认证据、附件、咨询和备份的保存期限，另配置主机级容量及心跳告警。默认示例不向外发送消息。

## 5　由公司同事在批准窗口执行

1. 在网关进入维护状态，停新写入。已有环境先在 `/control` 暂停付费，另行停止外部通知与调研，等待在途请求完成。登记未结算调用及任务编号。暂停接口不会追溯取消发出的请求。旧版无相应开关时由公司从网关和出口控制外发。不要在迁移时运行备份任务。
2. 旧版使用原来的部署命令和配置停应用并确认 Worker 已停止。保留原卷与镜像。用旧版工具完成一致性加密快照并核实恢复条件，在独立受控目录演练迁移和回退，绝不对在线原库尝试原地回退。首次空库安装则确认同名卷确实未被其他服务使用。
3. 确认维护窗口、健康监控和回退条件后，由获批同事人工执行以下命令。首次启动会自动追加迁移并启动 Worker。禁止启动第二个写入同一卷的实例。

```bash
"${DC[@]}" up -d --no-build --pull never --wait --wait-timeout 180
bash deploy/check-release.sh production ready "$ENVFILE" "$ORIGIN" "$EXPECTED_ID"
```

4. 仅在全新数据库中创建首个管理员。已存在账户时不要重复执行。使用公司密码库生成的独立口令，至少 12 位，以受控终端录入。

```bash
(
  set +x
  read -r -s -p '正式管理员口令 ' GEO_ADMIN_PASSWORD
  echo
  export GEO_ADMIN_PASSWORD
  "${DC[@]}" exec -T -e GEO_ADMIN_PASSWORD geo npm run admin -- geo-admin
)
```

5. 核对 TLS、真实代理地址、主数据卷、正式账号、数据库迁移、客户隔离、读取与撤销、历史授权、咨询解密、合同限额、队列及告警。在维护状态确认角色权限、无演示资料和零外发。按公司批准范围逐步开放。
6. **真实联调另需批准。** 参照 [接口手册](API_INTEGRATION.md) 与 [成本控制](COST_CONTROL.md) 核对通道开关、预算、供应商授权与公司计费账号。每次只开放核准功能。配置更新需在批准窗口重建容器，不能依赖 restart。先核账一笔，再评估扩大范围。控制台暂停状态、环境暂停状态都要核实。零外发检查脚本不适用于已开启付费的实例。

## 6　监控、备份和回退

- 监测 `/api/health`、`/api/ready` 均为 HTTP 200 且 ok 为真。后者检查 Worker 最近 180 秒内的维护心跳与告警。容器内可执行 `node scripts/check-health.mjs`。健康标签本身不会替代故障告警。另观察排队时长、任务失败、待核账笔数与金额、证据过期、报告延迟、磁盘容量、WAL 增长、备份时间及最近恢复结果。
- 备份是独立服务。Compose 默认只挂载数据卷，未自动安装计时器。`deploy/geo-backup.service` 中的源目录不是 Docker 命名卷的默认宿主目录。请按真实挂载确认只读访问和日志文件可见性，独立保护临时明文及加密归档。备份账号不授予 Docker 控制权。
- 发现就绪失败、迁移不一致、越权、错账或数据异常时保持维护，暂停外发和写入，保留当前现场。确认没有迁移和不兼容写入时才允许切回旧镜像。其他情况须用旧镜像及配套迁移前快照，恢复到新目录或新受控卷。核对新增业务、删除、权限及在途费用，验证旧会话和旧分享失效，确认回退副本不会重复执行任务，再由公司按实际挂载切换唯一写入者。禁止运行 `down -v`、删除原卷或直接覆盖运行中的 SQLite。记录中断范围及实际恢复时间。

参考 [Fastify 信任代理](https://fastify.dev/docs/latest/Reference/Server/#trustproxy)、[Nginx 代理模块](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) 和 [Nginx 限流模块](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html)。
