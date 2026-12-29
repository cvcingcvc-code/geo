# 官方模型接入与单题验收

核对日期 2026-12-29。以下是协议核验与合成测试设计，尚未使用真实 Key。模型清单、授权条款与费率均需在公司下单日再次核对。各提供商没有互相兜底，没有证据时显示待核实。

## 一、先核准用途，再开通接口

1. 用公司主体开通账号，分别记录地域、出口地址、模型 ID、用途、授权期限、可保存字段、能否用于商业报告、预算与审批人。真实密钥只由服务端受控注入，预发布与生产分开。控制台按项目、模型和出口 IP 缩小权限。服务端只访问代码中固定的 HTTPS 端点，禁止自定义代理地址和跨域重定向。
2. 商业试点、引流免费诊断和公开展示均需单独核准。按[豆包助手专区条款](https://docs.volcengine.com/docs/ark/doubao-assistant-terms-and-data-authorization-agreement?lang=zh)第 2.2 和第 3 节，公司应确认所购服务适用协议、中国大陆地域、商用或间接收益所需的事先书面许可、用户授权和材料权利。该条款涉及输入与输出数据的传输、使用、存储及技术开发，已使用的数据可能无法撤回。不得上传保密资料。法务确认前保持 `DOUBAO_TERMS_CONFIRMED=false`，开关不能替代合同。
3. 独立的文本模型还要复核[豆包模型服务协议](https://docs.volcengine.com/docs/ark/doubao-model-service-agreement?lang=zh)和开通时的数据授权选项。第三方来源的引用、存档和转交权限分别核对。若项目未取得证据保存与复核许可，不得启动收费检测。
4. 变更 Key 后重新受控注入并重建服务，试单对账后撤销旧 Key。配置指纹不含密钥，轮换后历史有效直连记录不能证明新凭据有效。切换模型、协议或搜索策略须另建轮次。客户端仅反映已配置、可调用及项目联调状态，不回显凭据。

## 二、检测通路

总开关为 `ALLOW_DETECTION`。平台变量分别以 `DOUBAO`、`QWEN`、`DEEPSEEK`、`YUANBAO` 开头，可配置 `_ENABLED`、`_TIMEOUT_MS`、`_CONCURRENCY`。未设置独立开关时沿用总开关及平台权限。超时 1,000 至 90,000 毫秒，默认 60,000。并发配置 1 至 8，默认 1。账户总配额、项目和单任务限额独立控制。HTTP 响应最多两百万字节，非流式，每次仅含一个无品牌引导的新问题，绝不附加上一轮回答。

| 产品 | 服务端凭据及协议 | 策略及检索证据 |
| --- | --- | --- |
| [豆包助手](https://docs.volcengine.com/docs/ark/doubao-assistant?lang=zh) | `ARK_API_KEY`、`ARK_MODEL`，在 Managed Agents 开通助手及对应底层模型。北京区 `/api/v3/responses`，HTTP 头 `ark-beta-doubao-app: true` | 仅开放强制搜索。助手工具仅启用 ai_search，关闭 chat、deep_chat、reasoning_search。自然对话请求构造仅保留协议兼容，真实检测拒绝外发。完成的 doubao_app_call 下取 search 块的 results[].text_card.url 作为来源。只读完成的 output_text，正文角标必须有明确编号或 URL 注释，不按卡片顺序猜引用 |
| [千问](https://help.aliyun.com/zh/model-studio/web-search/) | `DASHSCOPE_API_KEY`、`QWEN_MODEL`，北京区原生 Generation | 自然与强制分别采样，来源取 output.search_info.search_results，正文编号和来源索引匹配才列为引用 |
| [DeepSeek](https://api-docs.deepseek.com/zh-cn/guides/web_tools/) | `DEEPSEEK_API_KEY`、`DEEPSEEK_MODEL`，Chat Completions 声明 deepseek_web_search，关闭思考，无 tool_choice | 仅自然触发，使用 message.server_tool_calls[].calls[] 里完成的 search 动作与 sources，正文 URL 注释单列。阅读链接、推理片段、未执行搜索均不作检索证据 |
| [元宝联网问答 Agent](https://cloud.tencent.com/document/product/1849/142342) | `YUANBAO_API_KEY`、`YUANBAO_AGENT_ID`、`YUANBAO_URL=https://agentapi.tybas.cloud.tencentcs.com/openapi/v1/chat/completions`，设置 X-Agent-Id | 仅自然触发。message.references 是搜索返回清单，只有正文明确的 citation 编号匹配时列入引用。按[条款](https://cloud.tencent.com/document/product/301/141973)第 2.9、2.10 条确认未经许可不得留存、不得销售或转售返回内容。留存授权和销售权必须区分。未获许可保持 `ALLOW_YUANBAO_RETENTION=false`。此接口[暂不检索公众号](https://cloud.tencent.com/document/product/1849/142338) |

豆包助手与 DeepSeek、元宝不能在同一检索策略下强行填满四家。保留四平台口径时允许出现待核实，另列本次实际参与的平台和策略。普通联网模型、应用或网页人工实测、模拟响应不可冒充助手 API。自然提及指问句不带品牌，强制联网指工具模式，两者应同时标明。

### 豆包助手注意事项

- [模型列表](https://docs.volcengine.com/docs/ark/model-list)的工具调用矩阵中核对“豆包助手”列。核查时可见 `doubao-seed-2-2-turbo-261215` 等支持版本。公司实际账号可用性待查。正式基线固定版本，谨慎使用自动升级的模型别名。
- [Responses 说明](https://docs.volcengine.com/docs/ark/create-model-responses-api)中的 `store=false` 关闭用于后续 API 查询的响应保存。它无法代替数据处理协议、厂商审查或日志保留政策。不要传 previous_response_id、额外工具、系统指令或客户联系方式。
- [助手计费页](https://docs.volcengine.com/docs/ark/doubao-assistant-pricing?lang=zh)核查时联网搜索为 0.20 元每应计次，助手内底层模型不另计。若三题各有一次应计，合计 0.60 元，未含独立生成等费用。应计次数以厂商账单为准，搜索动作数和任务重试数不能直接作应计量。价格示例不自动写入业务库。
- 官方助手常见问题列的默认账号限额为每秒 2 个请求。运维需在统一出口按账号合并访客、员工、不同进程和其他系统限速，并发数不能替代每秒限速。收到 429 时按审批策略退避。无响应、超时、扣款不明先核账，禁止直接重发。

## 三、模型辅助通路

独立控制 `ALLOW_GENERATION`、`GENERATION_PROVIDER`、`GENERATION_API_KEY`、`GENERATION_MODEL`、`GENERATION_MAX_CENTS`、`GENERATION_TIMEOUT_MS`。选择 `ark` 时调用火山方舟北京区 Chat Completions，选支持[结构化输出](https://docs.volcengine.com/docs/ark/structured-output-beta?lang=zh)及关闭思考的版本，发送 JSON 请求，不附带助手工具。默认 `bailian` 保持已有百炼兼容接口。为生成另发独立凭据，不把检测密钥自动传给其他服务。按[模型价格](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh)的长度阶梯，分别用各类输入、输出及计费缓存量乘对应单价折算。单次费用上界用分核定，不能用助手单价代替。

| 在“任务调度 → 模型辅助”选择 | 允许发送 | 结果去向 |
| --- | --- | --- |
| A 企业资料和行业初判、B 需求与竞品差异 | 本项目一条经复核、允许公开、有效且为最新版本的事实标签和正文 | 只读参考。未提供竞品事实时须声明无法比较 |
| C 检测问题 | 已脱敏需求、类别和样本口径 | 采纳后进入候选，仍需去重、审核与签认 |
| E 优化建议、H 报告与复测总结 | 正式封存轮的获准汇总。E 另含原问。核对采样时、冻结时及当前的分析、导出许可和有效期 | 只读参考，首轮或条件变化不计算增长，不改变既有证据与报告 |
| F 文稿优化 | 经事实校验的待审稿标题、正文、渠道及材料编号 | 采纳后创建待审版本，保留客户与审核人确认、人工发布和复测登记 |

草稿从已有事实与选题工作流生成，然后可调用 F 修订。不向厂商发送客户表、合同附件、跟进记录、真实报价、原始证据和账单。规则筛查仅能识别部分敏感格式，运营须在提交前逐项复核内容、目的和授权。模型输出必须有对应输入编号且结构有效。输出中的业务结论、来源、事实及风险须经人工核对。

## 四、无 Key 回归与获批后的联调

- 无 Key 使用合成数据库及注入响应。运行 `node --import tsx --test tests/provider-contract.test.ts tests/assistance-scope.test.ts tests/adapters.test.ts tests/assist.test.ts tests/queue.test.ts tests/batch-queue.test.ts`，再走全量 CI。检查模式互斥、请求头、来源与正文引用、拒答、截断、限流、超时、授权和跨项目。此处只列测试方法。
- 真实联调须另行审批。使用单独预发布服务、公司测试账号、新建合成企业、已批准的一题和一家，关闭重试，企业和账号次数上限均设 1。先录授权范围和额度，再冻结探索批次。检查请求 ID、时间、模型、入口、工具完成、引用位置、回答完整度、保留期限和账单。未取得实际授权的证据只记录不可用状态。独立生成另审批，不能在首次检测中附带触发。
- 后续扩展平台时在 shared/coverage.ts 注册独立标识，补齐厂商请求构建、固定端点、权限、费用、可比范围和错误降级。避免改写历史四平台分母。新增脱敏合成样本和独立联调记录后再开放。

| 平台 | 版本 / 地域 | 书面用途与可留存范围 | 单题任务 / 厂商编号 | 检索及引用核对 | 实付分 | 复核人及日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 豆包助手、千问、DeepSeek、元宝、独立生成每项各填一行 | 待核 | 待批 | 待实测 | 待实测 | 未知 | 待签 |

## 五、配置生效检查

预发布和生产模板默认 `PAUSE_PAID=true`，即使填好密钥也不会自动开始。平台独立开关默认关闭。批准联调后仍需核准全站和通道预算、企业授权、合同权益和项目额度。公开三题另需 `ALLOW_QUICK_DETECTION`、`QUICK_POLICY_ID`、`QUICK_UNIT_CENTS` 和 `QUICK_DAILY_CENTS`，以及合规主体与隐私受理渠道。授权编号必须是可核验的内部批准版本，不得使用密钥。更新版本会限制旧访客证据查看，操作前评估在途任务与未到期客户权利。

按[成本控制](COST_CONTROL.md)查询回执，独立生成和检测均有合成验证。未授权的真实调用次数为零。盘点助手账号时逐项登记[可用功能和模型](https://docs.volcengine.com/docs/ark/doubao-assistant?lang=zh)、开通地区、控制台实际模型 ID 与版本。平台名称不能替代模型 ID，不在代码中假设某个型号已对公司账户开放。助手的响应调用存在多个条目或显式功能与搜索不符时不据此判定曝光。
