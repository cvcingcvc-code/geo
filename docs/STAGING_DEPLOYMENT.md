# 预发布操作手册

**只由公司人员在获准的独立测试主机执行。** 默认使用合成企业、独立账户、独立数据卷、零厂商凭据和关闭外发的实例。不要把客户数据、生产备份或生产账号带入这里。此手册不证明公司主机已验收。

[本次可构建的提交与测试证据](MAIN_RELEASE.md) · [版本清单](DEPLOY_COMMIT) · [验收记录模板](DEPLOYMENT_CHECKLIST.md)

## 1　确认版本与制品

在独立构建机准备 Linux、Bash、Git、Docker Engine、支持 `config --format json` 和 `up --wait` 的 Docker Compose v2。验收脚本还需要 Python 3.9 以上。核对分支提交、类型检查、单元及集成回归、桌面和手机测试、Netlify 演示包检查和容器任务结果。任何失败均需回到具体记录处理。

本次只从 `main` 取得交接资料。以仓库根目录 [README](../README.md) 的当前发布说明和公司审批单为准，禁止直接构建浮动分支头。旧修复分支、历史验收报告和 Netlify 演示包只供追溯。构建机需配备 Git、Docker BuildKit 和充足的可用磁盘，并能访问批准的软件源。在新目录运行下列命令，输入审批单的完整代码提交号。若版本锁定文件与审批单不符或其后已有代码变化，立即停止。

```bash
set -euo pipefail
read -r -p '已批准的完整候选提交号 ' APPROVED_COMMIT
[[ "$APPROVED_COMMIT" =~ ^[0-9a-f]{40}$ ]]
git clone --branch main --single-branch https://github.com/cvcingcvc-code/geo.git geo-rc
cd geo-rc
test "$(cat docs/DEPLOY_COMMIT)" = "$APPROVED_COMMIT"
git merge-base --is-ancestor "$APPROVED_COMMIT" HEAD
git diff --quiet "$APPROVED_COMMIT" HEAD -- . ':(exclude)*.md' ':(exclude)docs/DEPLOY_COMMIT'
git switch --detach "$APPROVED_COMMIT"
git rev-parse HEAD
test "$(git rev-parse HEAD)" = "$APPROVED_COMMIT"
git status --porcelain
test -z "$(git status --porcelain)"
test ! -e .env
bash deploy/upgrade.sh "$APPROVED_COMMIT"
```


脚本仅从该提交归档构建候选镜像，依赖下载需访问批准的软件源。它复用 `scripts/check-container.sh`，以无网络临时容器分别检查正式模式、演示模式及中文 PDF。测试不使用公司数据卷。它不会推送制品、升级服务或切换流量。妥善记录提交号、候选镜像标签、本机镜像 ID、构建日志和批准人。在不同主机间按内部流程传递已验证的同平台镜像，核对仓库摘要与本机镜像 ID 的关联，二者不一定相同。

## 2　准备隔离配置

- 使用独立域名、HTTPS 证书和公司 VPN 或网关准入。预发布需对整个域名限制访问，不能只限制后台。端口约定为主机 `127.0.0.1:3031` 映射容器 3000。与生产的 3030 分开。
- 由部署账号在仓库外建立私有目录 `/etc/geo`，权限 700。准备下列两个普通文件，禁止符号链接，权限 600。以下域名和镜像名均为占位，必须替换。禁止将实际密钥写入文档。检查当前进程的同名环境变量，避免覆盖文件值。
- 第一个文件 `/etc/geo/staging.env` 用于首次关闭外发验收。测试留资时，通过受控的测试凭据系统额外注入独立的 `GEO_LEAD_KEY`，为 32 字节随机数的 64 位十六进制字符串。未注入时，联系人登记会被拒绝。以下公示信息与邮箱只供隔离验收，不接受实际客户申请。另需测试真实撤回流程时，由公司换成专用可接收邮件的测试地址。不得复用厂商或备份凭据。

```dotenv
GEO_PUBLIC_ORIGIN=https://geo-staging.example.com
GEO_HTTP_PORT=3031
GEO_MIN_FREE_MB=256
GEO_PUBLIC_ENTITY=合成验收企业有限公司
GEO_PRIVACY_EMAIL=privacy@example.invalid
GEO_AI_DISCLOSURE=预发布合成演练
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
GEO_TRUST_PROXY=
```

第二个文件 `/etc/geo/staging.image.yaml` 只选择已拉取或导入过的镜像。替换整段示例镜像名。严禁附带额外的构建指令、端口、挂载或启动命令。

```yaml
services:
  geo:
    image: jilian-geo:REPLACE_WITH_APPROVED_CANDIDATE
```

## 3　检查与人工启动

下列命令在预发布主机对应代码提交的仓库根目录、同一 Bash 会话运行。构建机与测试机分开时，在测试机按第 1 节检出到同一个代码提交即可，无需再次构建。将 `EXPECTED_ID` 设置为审批记录里通过隔离检查的本机镜像 ID，采用 `sha256:` 和 64 位十六进制串。切勿在此处自动拿待验镜像自身的信息当作批准值。

```bash
set -euo pipefail
set +x
read -r -p '审批单中的完整代码提交号 ' GEO_EXPECTED_REVISION
export GEO_EXPECTED_REVISION
test "$(git rev-parse HEAD)" = "$GEO_EXPECTED_REVISION"
read -r -p '审批单中的镜像 ID ' EXPECTED_ID
ORIGIN=https://geo-staging.example.com
ENVFILE=/etc/geo/staging.env
DC=(docker compose --env-file "$ENVFILE" -p geo-staging
    -f compose.production.yaml -f compose.staging.yaml -f /etc/geo/staging.image.yaml)
bash deploy/check-release.sh staging config "$ENVFILE" "$ORIGIN" "$EXPECTED_ID"
```

脚本在进程内检查渲染配置，避免把秘密输出到日志。它只检查本手册定义的单机、单代理、默认命名卷方案。详细核对外部地址、项目名、端口、独立卷、服务范围、容器用户与镜像。已有同名环境时先确认用途和备份，不覆盖未知卷。通过后由同事手动启动。

```bash
"${DC[@]}" up -d --no-build --pull never --wait --wait-timeout 180
bash deploy/check-release.sh staging ready "$ENVFILE" "$ORIGIN" "$EXPECTED_ID"
```

生产 Compose 的 `geo-live` 挂载由预发布文件按同一目标 `/data` 替换。预发布实际卷应为 `geo-staging_stage-db`。使用正式模式的隔离测试库，数据库内部标记仍为 live，不能拿该卷当成公司正式库。避免只运行 `compose.staging.yaml` 或混入开发用 `compose.yaml`。改变环境变量后应由同事确认再重建容器，单独 restart 不会重读配置。

只在全新测试库首次建管理员。已有管理员请沿用受控账户，不重复初始化。使用独立随机密码，至少 12 字符，不放到命令参数、截图、Git 或群聊中。

```bash
(
  set +x
  read -r -s -p '测试管理员口令 ' GEO_ADMIN_PASSWORD
  echo
  export GEO_ADMIN_PASSWORD
  "${DC[@]}" exec -T -e GEO_ADMIN_PASSWORD geo npm run admin -- geo-stage-admin
)
```

## 4　HTTPS 与业务验收

按 [生产手册](PRODUCTION_DEPLOYMENT.md) 调整 [Nginx 样例](../deploy/nginx-geo.conf)。预发布域名、上游端口、证书和限流区名均需独立。由公司网关对预发布整站限制访问。通过真实 HTTPS 测试安全 Cookie，直接打开回环 HTTP 不代表可以登录。

在已获管理网段授权的预发布主机上使用 curl、Python 3 和系统信任链检查代理。此脚本不发送口令。若入口依赖额外的网关登录，需由公司在获准网络验证，保留准入策略。禁止跳过证书校验。

```bash
bash deploy/check-entrypoints.sh "$ORIGIN"
```

六个页面都应返回同一版本的应用入口，主脚本、样式和匿名会话也应通过。管理网段外的访问应被拦截。若回环成功而 HTTPS 错误，排查域名上游、旧静态目录、代理重写和缓存。仅看首页或健康探针不足以验收。用新浏览器打开根路径应进入初查，管理员从 `/login` 登录。空库管理员应看到四个常用入口和待建档的企业菜单。新建一家合成企业后菜单可用，正式模式不包含运营演练。

| 操作 | 预期结果 |
|---|---|
| 新访客使用手机访问 `/quick` | 能输入企业名，同名时可补充资料，个人分析关闭。无 Key 时提示不可实测或待复核，不出现示例成绩 |
| 同一浏览器刷新并换另一浏览器 | 原会话可恢复有效期内任务，另一个会话不能读取。尝试重复提交不新增付费记录 |
| 测试授权留资 | 申请人拿到唯一编号，电脑端管理员从 `/sales` 查到同一编号。授权销售可看脱敏内容，其他销售、客户不能看 |
| 转单、核销、撤回 | 用合成凭证核对 `/entitlements`，收款与未收款权限不同。撤销线索后保留独立账务。不能真实转账或发消息 |
| 客户工作台、报告与撤销 | 登录原入口 `/login`。不同企业分别测试成员访问、报告权限、撤销、附件和过期。旧根路径与含哈希链接保留 |
| 在线状态与重启 | 容器内健康及就绪均通过。仅在测试数据上按原项目名重建后，重新核对项目、订单、权限、授权和已确认记录 |
| 备份与恢复 | 在单独隔离主机用合成业务库完成加密备份与恢复，核实旧会话和旧分享无效。核对待核账记录与已删除数据 |

上述表格由测试同事回填结果，不应预先标为通过。额外记录镜像 ID、配置版本、日期、负责人、证据链接和失败时的处理。缺 Key 时使用合成响应与离线测试。真实接口另在批准后按 [接口接入](API_INTEGRATION.md) 和 [费用控制](COST_CONTROL.md) 单平台小额联调。不得用开启外发的配置去通过本手册的零外发检查。

参考 [Compose 文件合并](https://docs.docker.com/reference/compose-file/merge/)、[Compose 配置检查](https://docs.docker.com/reference/cli/docker/compose/config/) 及 [启动参数](https://docs.docker.com/reference/cli/docker/compose/up/)。

## 云端合成演练的边界

`scripts/ci-staging-smoke.sh` 仅由本分支 GitHub 托管临时执行器调用，拒绝已有同名卷或实例。使用隔离镜像、临时自签证书、回环地址、Nginx 样例和无外发配置，检查容器就绪、HTTPS 信任、Cookie 属性、空库创建首个合成管理员、正式模式登录且没有演示企业、三题保存、服务容器重建及原会话读取。该测试不连接公司域名或真实主机，不能替代公司证书链、真实来源 IP、可用性和异地恢复验收。切勿在公司主机上运行本脚本。
