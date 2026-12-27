# 基连互动 GEO · 落地部署、服务商 Key 接入、体验核查与文案分工手册

> 适用于 `main`。当前首月验收流程见[客户复盘指南](CLIENT_GUIDE.md#30-天后如何决定是否继续投入)。下方 PDF 为此前版本，不含经营数据填报与跨日复测更新。
> 配套预案与可打印版：[全周期风险与应对预案](RISK_AND_CONTINGENCY_PLAYBOOK.md) · [基连互动GEO_落地部署与实战运营手册.pdf](基连互动GEO_落地部署与实战运营手册.pdf)（8 页 A4 中文排版，汇总部署命令、服务商 Key 清单、三端体验走查、文案分工 SOP、2026 竞品优势、30 天冷启动、6 大棘手问题第一方案、4 条 Plan B 退路、地推心态心法与五大类 12 项核心风险防控矩阵）。
> 安全红线：所有密钥与 Webhook 地址**只放在受控服务端 `.env` 或密钥管理系统**，严禁写入前端 `VITE_` 变量、Git 仓库、聊天截图或日志；未获正式授权前保持全部 `ALLOW_*` 开关为 `false`。

---

## 一、按使用场景选择部署方式

### 方式 A：正式商用 / 局域网推荐 —— Docker 单机持久卷（最稳、自带中文字体）

前提：Linux 服务器已安装 Docker + Docker Compose，并准备好一个指向本机的 **HTTPS 反向代理域名**（Nginx / Caddy 均可，代理至 `127.0.0.1:3030`）。

```bash
# 1. 拉取仓库并切到目标版本
git clone https://github.com/cvcingcvc-code/geo.git
cd geo
git checkout feat/brand-diagnosis-entry   # 合并主干后改为 git checkout main

# 2. 准备受控服务端 .env（不要提交到 Git）
cp .env.example .env
chmod 600 .env
# 编辑 .env：确保 ENABLE_DEMO=false、SECURE_COOKIE=true、PUBLIC_ORIGIN=https://你的域名

# 3. 启动生产容器（正式库保存在命名卷 geo-live）
export GEO_PUBLIC_ORIGIN=https://geo.your-domain.com
export GEO_HTTP_PORT=3030
docker compose -p geo-production -f compose.production.yaml config -q
docker compose -p geo-production -f compose.production.yaml up -d --build

# 4. 校验服务与后台工作进程心跳（返回退出码 0 即健康）
docker compose -p geo-production -f compose.production.yaml exec geo node scripts/check-health.mjs

# 5. 创建首位正式管理员账号（密码 12–200 位，输入时不回显）
read -rsp "请输入管理员密码: " GEO_ADMIN_PASSWORD
printf '\n'
docker compose -p geo-production -f compose.production.yaml exec \
  -e GEO_ADMIN_PASSWORD="$GEO_ADMIN_PASSWORD" geo npm run admin -- geo-admin
unset GEO_ADMIN_PASSWORD
```

> **反代关键要求**：将外部 HTTPS 域名反向代理至 `127.0.0.1:3030`，保留 `Host` 头；关闭 `/api/`、`/login`、报告与附件缓存；禁止在访问日志打印 Cookie 或请求体。详见 [独立部署手册](DEPLOYMENT.md) 与 [备份与恢复](BACKUP.md)。

---

### 方式 B：无 Docker 裸机部署（Linux / macOS，需 Node.js 24.15+）

```bash
# 1. 确认 Node 24 与中文字体（Linux 需安装 fonts-noto-cjk 以便导出中文 PDF）
node scripts/check-node.mjs

# 2. 安装锁定依赖、执行追加式数据库迁移并构建
npm ci --no-audit --no-fund
npm run db:migrate
npm run build

# 3. 创建正式管理员账号（正式库默认存于 .data/live.sqlite）
read -rsp "请输入管理员密码: " GEO_ADMIN_PASSWORD
printf '\n'
export GEO_ADMIN_PASSWORD
npm run admin -- geo-admin
unset GEO_ADMIN_PASSWORD

# 4. 启动 HTTP 服务 + 后台调度进程（生产建议用 systemd / pm2 托管）
npm start

# 5. 另开终端核验健康探针与冒烟
PORT=3000 node scripts/check-health.mjs
```

- **局域网临时试跑注意事项**：若内网仅走 HTTP（无 HTTPS 证书），需在 `.env` 临时设 `HOST=0.0.0.0`、`SECURE_COOKIE=false`、`PUBLIC_ORIGIN=http://<内网IP>:3000`；正式公网必须切回 HTTPS 与 `SECURE_COOKIE=true`。
- **每日定时备份**：在宿主机 crontab 加入 `npm run backup`，并将加密备份同步至异地存储。

---

### 方式 C：对外纯前端演示站（Netlify，零服务端成本）

- 仅用于展示公开合成样本（不含正式账号、密钥和真实客户数据）。
- 本地构建与纯净巡检：`npm run build:netlify`（自动校验 50 项资源与 6 张新表零残留）。
- 线上 PR 预览由 GitHub PR 自动触发；正式主站合入 `main` 后由 Netlify 自动发布 `netlify-site/`。详见 [Netlify 发布说明](NETLIFY.md)。

---

## 二、要接入哪些服务商的 Key？（完整清单与启用顺序）

**重要前提**：首月跑 15–20 题冷启动试点**可以 0 密钥开工**（直接用系统内「人工采样半自动解析器」）。当准备开启全自动检测、定时飞书晨报或在线收款时，按下面优先级分批向服务商申请并在服务端 `.env` 配置：

### 1. 第一批（核心监测与晨报协同 —— 优先接入）

| 优先级 | 服务商与产品 | 服务端 `.env` 变量名 | 开关变量（默认 `false`） | 申请与联调必核项 |
| :---: | :--- | :--- | :--- | :--- |
| **P0** | **飞书开放平台**（群自定义机器人 · 07:35 晨报推送） | `FEISHU_WEBHOOK_URL`<br>`FEISHU_WEBHOOK_SECRET`<br>`FEISHU_DAILY_ENTRY=app` | `ALLOW_FEISHU_NOTIFY=true` | 零费用、10 分钟可通；仅允许官方 `https://open.feishu.cn/open-apis/bot/v2/hook/...` 或 `open.larksuite.com` 地址，强烈建议开启签名校验。 |
| **P1** | **字节跳动 · 火山引擎方舟**（豆包助手联网问答） | `ARK_API_KEY`<br>`ARK_MODEL` | `ALLOW_DETECTION=true` | 开通「豆包助手 / `doubao_app` 联网搜索」权限，在控制台先设消费上限，再单题核对 `output_text` 与引用 URL。 |
| **P1** | **阿里云 · 百炼 DashScope**（通义千问联网问答） | `DASHSCOPE_API_KEY`<br>`QWEN_MODEL` | `ALLOW_DETECTION=true` | 确认所选模型支持原生 `enable_search` 与引用角标返回；平台端先设日预算上限。 |
| **P1** | **深度求索 · DeepSeek 开放平台**（DeepSeek 对话） | `DEEPSEEK_API_KEY`<br>`DEEPSEEK_MODEL` | `ALLOW_DETECTION=true` | 联调前务必核实官方 API 当前是否支持原生 `web_search` 联网；若官方 API 仅离线回复，不得混入联网覆盖率统计，继续走 App/Web 人工入口。 |
| **P2** | **腾讯云 · 元宝联网问答 Agent**（腾讯元宝） | `YUANBAO_API_KEY`<br>`YUANBAO_AGENT_ID`<br>`YUANBAO_URL` | `ALLOW_DETECTION=true`<br>`ALLOW_YUANBAO_RETENTION=false` | **合规最严**：逐条核对服务条款与数据留存限制（默认禁止留存与导出）；且该 Agent 公开 FAQ 提示不检索公众号，勿拿 API 结果替代元宝 App 实测。 |

### 2. 第二批（按需选配 —— 降本增效与在线收款）

| 服务商与用途 | 服务端 `.env` 变量名 | 开关变量 | 说明 |
| :--- | :--- | :--- | :--- |
| **阿里云百炼 · 文稿编辑辅助**（独立凭据） | `GENERATION_API_KEY`<br>`GENERATION_MODEL`<br>`GENERATION_MAX_CENTS` | `ALLOW_GENERATION=true` | 仅用于按已审核事实辅助起草，单次费用按“分”设上限；未开时系统自带确定性规则实证稿包，照样可用。 |
| **授权单页网页调研**（无需外部 Key） | `RESEARCH_HOSTS`（逗号分隔白名单域名） | `ALLOW_RESEARCH=true` | 仅允许读取获准公开 HTTPS 页面的正文，拒绝内网/登录墙/跨站跳转。 |
| **微信支付 / 支付宝企业商户号** | 待企业资质获批后接入回调模块 | — | 首期直接用系统内置的**「三档会员 + 对公合同人工核销」**收款，不影响接单。 |

### 3. 第三批（国内 6 大扩展 AI 观测生态 —— 暂不强制买 Key）
- **Kimi（月之暗面）、文心一言 / 百度 AI、智谱清言、夸克 AI 搜索、秘塔 AI 搜索、纳米 AI 搜索**：目前已在品牌诊断页作为「扩展观测生态」展示并标注各自内容信源偏好，**不计入核心四平台验收分母**；后续视签约客户行业诉求再逐家接实采 Key。

> 详细单题联调步骤、预占与核账流程见 [API_CONFIGURATION.md](API_CONFIGURATION.md)。

---

## 三、用户体验上线前走查清单（桌面 + 真机手机必测）

正式发给老板或首位付费客户前，按下面 **8 项** 在「电脑 Chrome + 真机 iPhone Safari + 微信内置浏览器」各走一遍：

1. **首屏与视觉干净度**：打开品牌诊断页（`/demo/#page=diagnosis` 或正式站），确认 macOS 纯白毛玻璃排版整齐、0 坏图、0 横向滚动条、页面最底部无多余灰条。
2. **售前 3 分钟谈单流**：输入真实测试品牌名 → 选行业 → 体验防作弊问句体检（试录一句带品牌名的题看是否被拦截进自查隔离区）→ 点击 **「导出老板简报 (HTML/PDF)」**，确认打印预览排版美观、内置「30 天 15–20 题冷启动试点路线」。
3. **真实案例外链可点**：检查首页与品牌诊断页的 4 大非餐饮案例（教育托管含长宁政府备案链接、家装、口腔、财税），确认原文外链可正常打开。
4. **逐题溯源 + 5 步闭环体检**：切换到「逐题溯源」，确认多轮趋势折线、P0 掉出预警、「5 步实战闭环体检看板」卡点跳转按钮、以及「整改动作 → 复测归因时间轴」正常展示。
5. **一键整改包与防软文质检**：点开「一键生成整改 FAQ + Schema」，依次切换 4 个标签页（FAQ / JSON-LD / **分平台实证稿包 3 渠道** / 渠道策略与 30 天试点），确认 GEO 质检评分卡、一键复制与 `.html` 下载正常。
6. **官网 7 项自检 & 人工采样解析**：在「提效与自检」贴一段真实网页正文，确认能准确检测出登录墙/空壳或“前 160 字未绑定品牌”；贴一段 AI 回答确认不从 URL 瞎猜品牌。
7. **多客户总览 & 飞书汇总卡片**：进入「多客户运营总览」，点 **「飞书汇总报告」**，确认 Markdown 与 Webhook v2 JSON 预览、一键复制正常，演示环境明确禁用外发按钮。
8. **正式库权限与隔离**：在正式部署环境用两个不同浏览器分别登录「运营账号」与「客户账号」，确认客户只能看本企业授权范围、看不到竞品内部信息、无法导出多客户跟进表，修改密码后旧会话立即失效。

---

## 四、核心分工 SOP：我们的文案到底要谁来写？

这是 GEO 项目最容易翻车和扯皮的环节：**让纯不懂业务的写手去写，写出来全是 AI 讨厌的空洞软文；让客户自己从零写，客户根本没时间写。**

必须严格执行 **「客户给真材实料 + 系统出结构化初稿 + 我方运营精修把关 + 客户终审发布」** 的三方流水线分工：

### 1. 角色职责一眼表

| 环节 | 负责角色 | 具体做什么 | 红线与耗时 |
| :--- | :--- | :--- | :--- |
| **① 提供真实事实原料** | **客户方接口人**（老板 / 产品 / 市场） | 填写《企业核验事实表》：营业/行业备案号、执业资质、透明收费区间、明确不含项、交付周期/SLA、2–3 个脱敏真实案例。 | **绝不由我方或 AI 替客户编造任何数字、资质或案例**（首次建档约 30 分钟）。 |
| **② 事实入库与审核** | **我方运营 + 审核人** | 把客户资料录入「市场调研 → 品牌知识库」，逐条核验出处与时效，标记为「已审核 · 可公开」。 | 未审或过期事实不得用于成稿。 |
| **③ 生成官网 FAQ 与 3 渠道初稿** | **本系统自动生成 + 我方运营/编辑精修** | 系统自动读取已审事实，一键生成带 `[事实编号]` 的 **官网 FAQ/JSON-LD** 及 **公众号 / 知乎 / 头条** 3 套初稿；运营花 **15–20 分钟/篇**润色为自然口吻、补实拍图或对比表，并通过 **5 维 GEO 质检（≥80 分、0 违禁词）**。 | 首段 160 字内必须自然带出品牌全称 + 量化事实（防“AI 抄内容不提品牌”）；严禁出现“全网第一 / 100%保证”等违禁广告词。 |
| **④ 双审签字定稿** | **我方审核人一审 → 客户接口人二审** | 一审核对事实编号与禁用词；二审由客户在系统内点击确认对外口径。 | 未经客户确认的稿件绝不外发。 |
| **⑤ 发布与 URL 回填** | **客户技术/新媒体发布 + 我方运营核验登记** | 官网 `.html` / JSON-LD 由客户建站人员贴到官网公开路径（免登录可读）；公众号/知乎/头条发到客户官方号或授权渠道；我方运营将公网 URL 回填进「发布核验」台账。 | 本系统**不接管客户账号、不自动代发**，保证账号安全与合规可追溯。 |
| **⑥ 第 14 / 30 天按原条件复测** | **我方运营与审核人** | 核对条件、原问及有效样本后封存。分列服务前后净变化、上轮变化、跨日复现和官网引用的可分析题数。 | 发文或时间先后不能证明产生效果。 |
| **⑦ 服务满 30 天后复盘** | **客户与销售负责人** | 用客户账号在驾驶舱填写两期同口径汇总数并下载复盘表。双方对照核验过的页面和咨询路径，列出具体改进、责任人与复查时间。 | 缺少经营数据时保留“未核实”。询盘无改善先排查原因，暂停扩量。 |

---

### 2. 团队人力配置建议（不同阶段怎么配人）

- **首批试点**建议先为一家企业实测工时。20 道问题、4 个平台、3 轮共需核对 240 格，还要预留异常补采、内容核实和复盘时间。按实测工时安排运营与独立审核人员，再决定同时服务多少家企业。
- **增长期（10–30 家客户）**：拆分为 **1 名客户成功/运营（对接客户收事实、跑复测、讲月报）+ 1 名内容编辑（专职精修行业实证长文、做对比图/表）+ 1 名兼职审核人（把关事实与合规红线）**。
- **如果客户坚持“纯全包、一个字不想写”**：我方可以按 **“半小时访谈录音 → 运营整理成《品牌事实清单》 → 发客户微信/系统点确认”** 的方式替代让客户填表，既保住客户体验，又守住“事实由客户确认”的合规底线。
