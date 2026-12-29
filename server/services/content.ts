import { briefFor, composeSection, factGap } from '../../shared/editorial'
import { z } from 'zod'
import { sameContentConfig } from '../../shared/content-comparison'
import { actions, formats, canWrite, defaultChannels } from '../../shared/content'
import { platformNames, entries } from '../../shared/coverage'
import { required, field } from '../../shared/project'
import { type Ctx, operations, review, customer } from '../auth'
import { uid, ensure, json } from '../db'
import { round, roundList } from './rounds'
import { contentRows, contentScope } from './content-scope'
import { detail } from './evidence'
import { validFacts, type Fact, type Material } from './research'
import { project } from './enterprise'
import { normalized, similar } from '../../shared/questions'
import { productionPlan } from './production-analysis'
import { type Question } from './questions'

const refSchema = z.object({ rid: required(), qid: required() })
const writingSchema = refSchema.extend({
  action: z.enum(actions),
  gap: field(1200),
  channel: field(100),
  why: field(1200),
  outline: field(1600),
  owner: field(),
  retest: field(700),
  counter: field(1000),
  materials: z.array(required()).max(20).default([]),
  facts: z.array(required()).max(20).default([]),
})
export type Advice = ReturnType<typeof diagnose>
export type Plan = z.infer<typeof writingSchema> & { evidence: Advice }
export type Decision = { id: string; rid: string; qid: string; plan: Plan; uid: string; created: number }
type Target = { qid: string; rid: string; heading: string; decision: string }
type Version = {
  id: string
  article: string
  version: number
  title: string
  body: string
  facts: string[]
  origin: string
  author: string
  created: number
  customer: string | null
  confirmed: number | null
  reviewer: string | null
  approved: number | null
  comment: string | null
}
type Article = { id: string; channel: string; version: number; created: number; updated: number }
export type Release = {
  id: string
  versionId: string
  url: string
  channel: string
  position: string
  published: number
  created: number
  author: string
  verified: number | null
  verifier: string | null
  verification: string | null
}
export type Reminder = {
  id: string
  release: string
  rid: string
  days: number
  due: number
  completedRound: string | null
  note: string
}
type Channel = { id: string; name: string; domain: string; note: string; active: number }
export function decisions({ db, pid }: Ctx) {
  return db
    .all<Omit<Decision, 'plan'> & { plan: string }>(
      'SELECT * FROM decisions WHERE pid=? ORDER BY created DESC,rowid DESC',
      pid,
    )
    .map((d) => ({ ...d, plan: JSON.parse(d.plan) as Plan }))
}
export function diagnose(ctx: Ctx, body: unknown) {
  const { rid, qid } = refSchema.parse(body)
  const { db, pid } = ctx,
    r = round(ctx, rid)
  const row = contentRows(ctx, r, qid)[0]
  ensure(row, '本轮没有此词条', 404)
  const demand =
    row.demand &&
    db.get<Material>("SELECT * FROM materials WHERE id=? AND pid=? AND kind='demand'", row.demand, pid)
  const missing = row.chosen
    .filter((p) => !row.eligible.includes(p))
    .map(
      (p) =>
        platformNames[p] +
        ' · ' +
        (row.cells[p] === 'UNKNOWN' ? row.meta[p].reason : '证据过期或缺少分析许可'),
    )
  const refs = row.eligible.flatMap((platform) => {
    const d = detail(ctx, row.meta[platform].id),
      a = d.attempts.find((item) => item.id === d.cell.selected)
    return a?.analyzable && a.proof
      ? a.proof.citations.map((url) => ({ platform, attempt: a.id, url }))
      : []
  })
  const pages = db.all<Material>(
    "SELECT * FROM materials WHERE pid=? AND kind='supply' ORDER BY created DESC",
    pid,
  )
  const peers = pages.filter((m) => m.category === '同行页面' && refs.some((c) => c.url === m.locator))
  const old = pages.filter(
    (m) => m.category !== '同行页面' && ['产品页', '报价页', '企业官网'].includes(m.category),
  )
  const releases = db.all<{ id: string; url: string; published: number; verified: number }>(
    `SELECT DISTINCT l.id,l.url,l.published,l.verified FROM releases l
 JOIN sections s ON l.versionId=s.versionId JOIN decisions d ON d.id=s.decision WHERE l.pid=? AND d.pid=? AND d.qid=? AND l.verified IS NOT NULL`,
    pid,
    pid,
    qid,
  )
  const blocked =
    releases.some(
      (l) =>
        db.get<{ result: string }>(
          'SELECT result FROM release_checks WHERE pid=? AND release=? ORDER BY rowid DESC LIMIT 1',
          pid,
          l.id,
        )?.result !== '通过',
    ) || old.some((m) => /需登录|无正文|无法访问/.test(m.content))
  // 只能比较本题所在轮次及以前的样本，不从已撤权的原始格中直接累计历史结果。
  const published = Math.min(...releases.map((l) => l.published))
  let misses = 0
  if (releases.length && r.scope === 'formal' && row.result === 'NOT_FOUND') {
    for (const sampled of roundList(ctx)) {
      if (
        !sampled.sealed ||
        sampled.no > r.no ||
        !sameContentConfig(r, sampled, row.platform) ||
        sampled.created < published
      )
        continue
      if ((contentScope(ctx, sampled)?.platform ?? null) !== row.platform) continue
      const item = contentRows(ctx, sampled, qid)[0]
      if (item?.text === row.text && item.result === 'NOT_FOUND' && ++misses >= 2) break
    }
  }
  const repeat = misses >= 2
  const table =
    !!demand &&
    row.result === 'NOT_FOUND' &&
    !blocked &&
    !repeat &&
    old.some(
      (m) =>
        m.category === '报价页' &&
        /未说明|缺少|没有|未列出/.test(m.content) &&
        /重复|合并|去重/.test(m.content),
    ) &&
    peers.some((m) => /合并示例|对照表|去重示例/.test(m.content)) &&
    /同义|重复/.test(row.text)
  const action: (typeof actions)[number] = !demand
    ? '补调研'
    : row.risk
      ? '纠正信息'
      : row.result === 'PENDING'
        ? '补测'
        : row.result === 'FOUND'
          ? '暂不行动'
          : blocked
            ? '修复页面'
            : repeat
              ? '暂不行动'
              : old.length || releases.length
                ? '更新旧稿'
                : '撰写新稿'
  const observation = `第 ${r.no} 轮 · ${entries[r.entry]} · ${row.description}，${row.eligible.length} 个有效回答。${row.risk ? '存在负面或事实风险。' : ''}${blocked ? '已登记页面访问问题。' : ''}${repeat ? '核验发布后至少两轮仍未搜到。' : ''}`
  const assumption = !demand
    ? '尚无可核的独立需求，先找经授权的脱敏咨询或真实追问。'
    : table
      ? '已有被引用的合并示例和报价页缺口记录。建议补一张去重对照表，先核实真实计价条款。'
      : row.result === 'PENDING'
        ? '采样不完整，不推断内容原因。'
        : repeat
          ? '建议暂停新稿，重新检查发布渠道、页面可读性和原问对应关系。'
          : row.result === 'FOUND'
            ? '复查当前企业资料的准确性，暂不据此扩写同义文章。'
            : old.length
              ? '旧页可能没有直接回答问题，需逐段核对。'
              : '尚无可核对的企业旧页记录，请先确认页面是否存在。'
  const unknown =
    '平台实际选择原因未知。' +
    (refs.length ? '引用不等于推荐，不能由此推断平台偏好。' : '缺少可分析的引用，具体来源未知。')
  const subject = db.one<Question>('SELECT * FROM questions WHERE pid=? AND qid=?', pid, qid)
  return {
    task: productionPlan(project(ctx), pages, subject, row),
    qid,
    rid,
    text: row.text,
    action,
    brief: briefFor({ text: row.text, action, table, kind: row.kind }),
    observation,
    assumption,
    unknown,
    missing,
    refs: [...new Map(refs.map((x) => [x.url, x])).values()],
    demand: demand
      ? {
          id: demand.id,
          category: demand.category,
          occurred: demand.occurred,
          unit: demand.unit,
          dedup: demand.dedup,
          locator: demand.locator,
        }
      : null,
    audience: subject.audience,
    peerIds: peers.map((x) => x.id),
    pages: old.map((x) => x.id),
    releases: releases.map((x) => x.id),
    attempts: row.eligible.map((p) => row.meta[p].selected).filter(Boolean),
    contentPlatform: row.platform,
    ready:
      !!demand &&
      !!r.sealed &&
      r.scope === 'formal' &&
      row.missing === 0 &&
      row.result !== 'PENDING' &&
      !blocked &&
      !repeat &&
      (!row.risk || row.result === 'FOUND'),
    sealed: !!r.sealed,
    risk: row.risk,
    entry: r.entry,
  }
}
export function channels({ db, pid }: Ctx) {
  return db.all<Channel>('SELECT * FROM channels WHERE pid=? ORDER BY created', pid)
}
export function saveChannel(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { name, domain, note } = z
    .object({
      name: required(100),
      domain: required(255).regex(/^[\w.-]+\.[a-z]{2,}$/i),
      note: required(400),
    })
    .parse(body)
  const id = uid('ch')
  ensure(!defaultChannels.includes(name), '系统已内置此渠道')
  ctx.db.run(
    'INSERT INTO channels VALUES(?,?,?,?,?,1,?,?)',
    id,
    ctx.pid,
    name,
    domain.toLowerCase(),
    note,
    ctx.user.id,
    Date.now(),
  )
  return id
}
function getFacts(ctx: Ctx, ids: string[]) {
  const valid = validFacts(ctx)
  return [...new Set(ids)].map((id) => {
    const f = valid.find((v) => v.id === id)
    ensure(f, '所选事实未审核、不可公开、已更新或已过期，请重新核对')
    return f
  })
}
export function decide(ctx: Ctx, body: unknown) {
  operations(ctx)
  const data = writingSchema.parse(body),
    { db, pid, user } = ctx
  const diagnosis = diagnose(ctx, data)
  const id = uid('plan')
  if (canWrite(data.action)) {
    ensure(diagnosis.ready, '发文需有客户签认、需求依据和有效的封存轮次；请先补测或修复页面')
    ensure(
      data.action === diagnosis.action ||
        (['更新旧稿', '撰写新稿'].includes(diagnosis.action) &&
          ['更新旧稿', '撰写新稿'].includes(data.action)),
      '当前应先完成纠错或暂停发文',
    )
    ensure(
      data.gap && data.channel && data.why && data.outline && data.owner && data.retest,
      '请完整填写页面缺口、渠道、理由、提纲、负责人和复测计划',
    )
    ensure(
      defaultChannels.includes(data.channel) ||
        channels(ctx).some((x) => x.name === data.channel && x.active),
      '渠道不存在或不可用',
    )
  }
  getFacts(ctx, data.facts)
  for (const m of data.materials)
    db.one("SELECT id FROM materials WHERE pid=? AND id=? AND kind='supply'", pid, m)
  // 只存引用记录 ID，不复制受限链接或回答到编辑工作区。
  const plan: Plan = {
    ...data,
    evidence: { ...diagnosis, refs: diagnosis.refs.map((x) => ({ ...x, url: '' })) },
  }
  db.run(
    'INSERT INTO decisions VALUES (?,?,?,?,?,?,?)',
    id,
    pid,
    data.rid,
    data.qid,
    json(plan),
    user.id,
    Date.now(),
  )
  return id
}
export function targets(ctx: Ctx, id: string) {
  return ctx.db.all<Target>(
    `SELECT d.qid,d.rid,s.heading,s.decision FROM sections s JOIN decisions d ON s.decision=d.id WHERE d.pid=? AND s.versionId=? ORDER BY s.rowid`,
    ctx.pid,
    id,
  )
}
function current(ctx: Ctx, id: string) {
  const row = ctx.db.one<Omit<Version, 'facts'> & { facts: string; channel: string }>(
    `SELECT v.*,a.channel FROM versions v JOIN articles a ON v.article=a.id AND v.version=a.version AND a.pid=v.pid WHERE v.pid=? AND v.id=?`,
    ctx.pid,
    id,
  )
  return { ...row, facts: JSON.parse(row.facts) as string[] }
}
export function articles(ctx: Ctx) {
  const { db, pid } = ctx,
    approved = validFacts(ctx)
  return db.all<Article>('SELECT * FROM articles WHERE pid=? ORDER BY updated DESC', pid).map((a) => ({
    ...a,
    versions: db
      .all<Omit<Version, 'facts'> & { facts: string }>(
        'SELECT * FROM versions WHERE article=? AND pid=? ORDER BY version DESC',
        a.id,
        pid,
      )
      .map((v) => {
        const facts = JSON.parse(v.facts) as string[]
        return {
          ...v,
          facts,
          sections: targets(ctx, v.id),
          valid: facts.length > 0 && facts.every((id) => approved.some((x) => x.id === id)),
        }
      }),
  }))
}
export function factCheck(title: string, body: string, facts: Fact[], links: Target[], enterprise = '') {
  ensure(facts.length && links.length, '缺少已核实、获授权的企业事实或关联问题')
  ensure(
    !/保证(?:一定)?(?:搜到|命中|进入|推荐|收录)|确保(?:进入|被推荐|搜到)|百分百命中|绝对第一|包上榜|虚构好评|好评率|全网第一|稳居前[三3]|100[%％](?:命中|收录|推荐)/.test(
      title + body,
    ),
    '含未获支持的效果承诺或评价',
  )
  ensure(!/待确认|待补充|待核实|待填写/.test(title + body), '请先处理待确认内容')
  const plain = (title + '\n' + body).normalize('NFKC').replace(/[\s\p{Cf}]/gu, '')
  ensure(
    !/(?:身份[证證](?:号|号码)?[:为]?\d{15}|\b[1-9]\d{5}(?:19|20)\d{9}[\dXx]\b|(?:加我|私加|个人|私人)?(?:微信号?|QQ号?)[:为]?[a-z0-9_-]{5,}|(?:password|api[_-]?key|access[_-]?token|secret|密码|验证码)[:=][^，。]{4,}|sk-[a-z0-9_-]{16,})/i.test(
      plain,
    ),
    '请移除私人联系方式、身份信息和凭据',
  )
  ensure(
    !/(?:全球|全国|行业|全网|全市|销量|排名|综合实力)(?:排名|位列)?第(?:一|1)|(?:排名|稳居)(?:前[一二三123]|TOP\d+)|国家级第一|绝对领先|包治|根治|药到病除|保证治愈|包胜诉|保证胜诉|稳赢官司|稳赚不赔|保证收益|保本保息|零风险投资/i.test(
      plain,
    ),
    '包含无法保证的排名或医疗、法律、金融效果表述',
  )
  for (const f of facts)
    ensure(
      body.includes('【事实 ' + f.id + '】') && body.includes(f.content),
      '事实原句及编号必须保留，更新内容请先核实新事实',
    )
  for (const m of body.matchAll(/【事实 ([^】]+)】/g))
    ensure(
      facts.some((f) => f.id === m[1]),
      '存在未经核准的事实编号',
    )
  for (const t of links) ensure(body.includes(t.heading), '必须保留关联问题的原始小节标题')
  // 只豁免完整的原问和已审核的原句。不能在别处引用相同编号就新增一个价格。
  let unverified = title + '\n' + body
  for (const f of facts) unverified = unverified.replaceAll(f.content + '【事实 ' + f.id + '】', '')
  for (const t of links) {
    const text = t.heading.replace(/^【词条 [^】]+】/, '')
    unverified = unverified.replaceAll(t.heading, '').replaceAll('｜' + text, '')
  }
  unverified = unverified
    .normalize('NFKC')
    .replace(/【事实 [^】]+】|【词条 [^】]+】|更新日期[:：]\d{4}-\d\d-\d\d/g, '')
  if (enterprise) unverified = unverified.replaceAll(enterprise.normalize('NFKC'), '')
  const claimsToVerify = unverified.replace(/[\s\p{Cf}]/gu, '')
  ensure(
    !/(?:1[3-9]\d{9}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|有限公司|集团公司|股份公司|集团控股|注册资本|成立于|持有.{0,10}(?:资质|许可|证书)|取得.{0,12}(?:认证|许可证)|资质齐全|成功案例|真实客户|已服务客户|项目实现|案例显示|临床有效|替代治疗|包赔|年化收益|内部消息|免除法律责任)/i.test(
      claimsToVerify,
    ),
    '企业主体、联系方式、资质、案例或专业声明缺少已审核原句',
  )
  const claims =
    /(?:[0-9]+(?:\.[0-9]+)?\s*(?:元|万|%|折|天|小时|年|个|次|人|份|家|公斤|毫升|毫米|个月)|[￥¥]\s*\d+|[一二三四五六七八九十百千]+元|免费|承诺|保底|通过认证|客户评价|荣获|案例证明|好评率|市场占有率|同比增长|调查显示|用户反馈称)/
  ensure(!claims.test(unverified), '有缺少同段事实依据的价格、参数、承诺或案例。请核对事实原句和编号')
}
function validateArticle(ctx: Ctx, title: string, body: string, facts: Fact[], links: Target[]) {
  factCheck(title, body, facts, links, project(ctx).name)
  const headings = [...body.matchAll(/【词条 ([^】]+)】/g)]
  ensure(
    headings.length === links.length && new Set(headings.map((m) => m[1])).size === links.length,
    '每个原问必须有且只有一个小节',
  )
  for (const [i, heading] of headings.entries()) {
    const link = links.find((t) => t.qid === heading[1])
    const section = body.slice(heading.index, headings[i + 1]?.index)
    ensure(link && section.startsWith(link.heading), '文稿包含无来源的小节')
    const plan = JSON.parse(
      ctx.db.one<{ plan: string }>(
        'SELECT plan FROM decisions WHERE id=? AND pid=?',
        link.decision,
        ctx.pid,
      ).plan,
    ) as Plan
    const used = facts.filter((f) => section.includes(f.content + '【事实 ' + f.id + '】'))
    ensure(
      used.length && used.every((f) => plan.facts.includes(f.id)),
      '小节 ' + link.qid + ' 只能使用本题决策时选定的事实',
    )
    const gap = factGap(plan.evidence.text, used)
    ensure(!gap, '小节 ' + link.qid + ' ' + gap)
  }
}
// 以实际内容核对重复度。排除版本日期和编号，避免换编号、同义替换或改标题后重复发文。
// 规则生成的稿件有共用的阅读提示，单独对照事实原句以免把不同证据误判为同稿。
function rejectCopy(ctx: Ctx, article: string, body: string, origin: string) {
  const strip = (raw: string) => raw.replace(/【(?:词条|事实) [^】]+】|更新日期[:：]\d{4}-\d\d-\d\d/g, '')
  // 词库意图会将整篇含“同义计价”的文稿压缩为一个短语。文章比较保留完整论述。
  const prose = (s: string) =>
    normalized(s)
      .replace(/收费|付费|价格|多少钱|计价/g, '计费')
      .replace(/如何|怎样/g, '怎么')
      .replace(/供应商|服务商/g, '服务方')
  const statements = (raw: string) =>
    prose(
      raw
        .split('\n')
        .filter((line) => line.includes('【事实 '))
        .map(strip)
        .join(''),
    )
  const clean = normalized(strip(body)),
    claims = statements(body),
    meaning = prose(strip(body))
  for (const earlier of ctx.db.all<{ body: string; origin: string }>(
    `SELECT v.body,v.origin FROM articles a JOIN versions v ON a.id=v.article AND a.pid=v.pid AND a.version=v.version WHERE a.pid=? AND a.id<>?`,
    ctx.pid,
    article,
  )) {
    const previous = strip(earlier.body)
    ensure(clean !== normalized(previous), '与已有正文重复，请修订原稿。')
    if (
      origin.endsWith('本地规则草稿') &&
      earlier.origin.endsWith('本地规则草稿') &&
      (origin !== earlier.origin || !similar(claims, statements(earlier.body)))
    )
      continue
    const check = prose(previous)
    if (Math.min(meaning.length, check.length) / Math.max(meaning.length, check.length) < 0.7) continue
    ensure(!similar(meaning, check), '正文与已有稿件高度相似，请合并同义问题或补充独立材料。')
  }
}
function writeVersion(
  ctx: Ctx,
  article: string,
  version: number,
  title: string,
  body: string,
  facts: Fact[],
  links: Target[],
  origin: string,
) {
  validateArticle(ctx, title, body, facts, links)
  rejectCopy(ctx, article, body, origin)
  const id = uid('v'),
    now = Date.now()
  ctx.db.run(
    'INSERT INTO versions VALUES(?,?,?,?,?,?,?,?,?,?,NULL,NULL,NULL,NULL,NULL)',
    id,
    ctx.pid,
    article,
    version,
    title,
    body,
    json(facts.map((f) => f.id)),
    origin,
    ctx.user.id,
    now,
  )
  for (const link of links)
    ctx.db.run('INSERT INTO sections VALUES(?,?,?)', id, link.decision, link.heading)
  ctx.db.run('UPDATE articles SET version=?,updated=? WHERE pid=? AND id=?', version, now, ctx.pid, article)
  return id
}
const composition = z.object({
  decisions: z.array(required()).min(1).max(10),
  facts: z.array(required()).min(1, '请核实可公开事实后再生成').max(30),
  format: z.enum(formats),
})
export function generate(ctx: Ctx, body: unknown) {
  operations(ctx)
  const input = composition.parse(body),
    { db, pid } = ctx
  const available = decisions(ctx)
  const selected = [...new Set(input.decisions)].map((id) => {
    const d = available.find((x) => x.id === id)
    ensure(d && canWrite(d.plan.action) && d.plan.evidence.ready, '请选择本项目已有核实依据的发文决策')
    ensure(
      d.plan.facts.some((f) => input.facts.includes(f)),
      '每个问题都需要选题时已确认的事实，不能事后倒填',
    )
    return d
  })
  ensure(new Set(selected.map((x) => x.plan.channel)).size === 1, '请按同一渠道合并文章')
  ensure(new Set(selected.map((x) => x.qid)).size === selected.length, '同题不能多次加入同一篇稿件')
  const facts = getFacts(ctx, input.facts)
  ensure(
    facts.every((f) => selected.some((d) => d.plan.facts.includes(f.id))),
    '不得添加决策时未知的事实',
  )
  for (const d of selected) {
    const latest = diagnose(ctx, { rid: d.rid, qid: d.qid })
    ensure(
      latest.ready &&
        latest.text === d.plan.evidence.text &&
        latest.contentPlatform === (d.plan.evidence.contentPlatform ?? null) &&
        canWrite(latest.action) &&
        (latest.action === '纠正信息') === (d.plan.action === '纠正信息'),
      '原检测依据、权限或处置建议已变化，请重新核实。',
    )
    const gap = factGap(
      d.plan.evidence.text,
      facts.filter((f) => d.plan.facts.includes(f.id)),
    )
    ensure(!gap, d.qid + ' ' + gap + '，请先核实并重新决策')
  }
  const format = input.format
  if (format === '企业案例' || format === '真实案例')
    ensure(
      facts.some((f) => /案例/.test(f.label)),
      '案例稿需要核实的案例事实',
    )
  if (format === '服务价格说明' || format === '价格说明')
    ensure(
      facts.some((f) => /价格|报价|计价|收费/.test(f.label)),
      '价格说明需要已核实的计价事实',
    )
  const p = project(ctx)
  const headings = selected.map((d) => ({
    qid: d.qid,
    rid: d.rid,
    decision: d.id,
    heading: `【词条 ${d.qid}】${d.plan.evidence.text}`,
  }))
  const intro: Record<typeof format, string> = {
    行业知识: '行业问题释疑',
    企业介绍: '企业业务与适用范围',
    产品介绍: '产品选型说明',
    采购指南: '采购条件与比选方法',
    常见问题: '问题解答',
    服务流程: '办理流程与交接',
    真实案例: '授权案例与适用条件',
    解决方案: '解决思路与实施条件',
    技术分析: '技术依据与复核方法',
    地区服务介绍: '区域服务范围',
    价格说明: '报价与计价口径',
    客户选择指南: '挑选服务前要核实什么',
    职场知识: '工作场景答疑',
    经验分享: '实践记录与适用条件',
    官网文章: '适用范围与核对方法',
    公众号文章: '读者问答：先看适用条件，再看实际条款',
    小红书问答: '签约前，先把这个问题问清楚',
    '产品 FAQ': '常见问题与办理步骤',
    行业科普: '从概念到实际判断',
    企业案例: '案例背景与可核验记录',
    服务价格说明: '报价怎么核对',
    采购选择指南: '采购前的核对清单',
  }
  const title =
    selected.length === 1
      ? intro[format] + '｜' + selected[0].plan.evidence.text
      : intro[format] + '｜' + p.name + '服务说明'
  const sections = selected.map((d, i) => {
    const related = facts.filter((f) => d.plan.facts.includes(f.id))
    return composeSection(
      format,
      headings[i].heading,
      d.plan.evidence.text,
      related,
      !!d.plan.evidence.brief?.outline.includes('去重对照表'),
    )
  })
  const contact = facts.find((f) => /联系|官网/.test(f.label))
  const content = [
    ...sections,
    '更新日期：' +
      new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) +
      (contact ? '' : '\n如需核实，请通过企业公开的服务渠道咨询。'),
  ].join('\n\n')
  const article = uid('article'),
    now = Date.now()
  db.run('INSERT INTO articles VALUES(?,?,?,?,?,?)', article, pid, selected[0].plan.channel, 1, now, now)
  writeVersion(ctx, article, 1, title, content, facts, headings, format + ' · 本地规则草稿')
  return article
}
export function revise(ctx: Ctx, body: unknown, fromModel = false) {
  operations(ctx)
  const {
    id,
    title,
    body: text,
  } = z.object({ id: required(), title: required(600), body: required(50000) }).parse(body)
  const v = current(ctx, id)
  ensure(v.body !== text || v.title !== title, '内容没有变化')
  assertContentBasis(ctx, id)
  writeVersion(
    ctx,
    v.article,
    v.version + 1,
    title,
    text,
    getFacts(ctx, v.facts),
    targets(ctx, id),
    fromModel ? '模型辅助 · 人工采纳' : '人工修订',
  )
  return v.article
}
export function assertContentBasis(ctx: Ctx, id: string) {
  const links = targets(ctx, id)
  ensure(links.length, '缺少关联问题，无法复核采样依据')
  for (const link of links) {
    const r = round(ctx, link.rid)
    const row = contentRows(ctx, r, link.qid)[0]
    const data = ctx.db.one<{ plan: string }>(
      'SELECT plan FROM decisions WHERE pid=? AND id=? AND rid=? AND qid=?',
      ctx.pid,
      link.decision,
      link.rid,
      link.qid,
    )
    const plan = JSON.parse(data.plan) as Plan
    ensure(
      r.sealed &&
        r.scope === 'formal' &&
        row &&
        row.missing === 0 &&
        row.text === plan.evidence.text &&
        row.platform === (plan.evidence.contentPlatform ?? null) &&
        row.eligible.every((p) => plan.evidence.attempts.includes(row.meta[p].selected)) &&
        ctx.db.get(
          'SELECT 1 FROM active_consents WHERE pid=? AND entry=? AND qid=?',
          ctx.pid,
          r.entry,
          link.qid,
        ),
      '关联问题的原始证据、签认或分析授权已失效，请重新核实',
    )
  }
}
export function assertPublishable(ctx: Ctx, id: string) {
  const v = current(ctx, id)
  validateArticle(ctx, v.title, v.body, getFacts(ctx, v.facts), targets(ctx, id))
  assertContentBasis(ctx, id)
  return v
}
export function confirmArticle(ctx: Ctx, body: unknown) {
  customer(ctx)
  const { id } = z.object({ id: required() }).parse(body)
  const v = assertPublishable(ctx, id)
  ensure(!v.confirmed, '本版本已确认')
  ctx.db.run(
    'UPDATE versions SET confirmed=?,customer=? WHERE id=? AND pid=?',
    Date.now(),
    ctx.user.id,
    id,
    ctx.pid,
  )
  return id
}
export function approveArticle(ctx: Ctx, body: unknown) {
  review(ctx)
  const { id, comment } = z.object({ id: required(), comment: field(500) }).parse(body)
  const v = assertPublishable(ctx, id)
  ensure(v.confirmed && !v.approved, '需要客户先确认当前版本')
  // 同一组决策允许保留不同体裁供客户选稿，但同一渠道不能把它们重复批准为多项交付。
  const chosen = targets(ctx, v.id)
    .map((x) => x.decision)
    .sort()
  const existing = ctx.db.all<{ id: string }>(
    `SELECT prior.id FROM articles a
    JOIN versions prior ON prior.pid=a.pid AND prior.article=a.id AND prior.version=a.version
    WHERE a.pid=? AND a.id<>? AND prior.approved IS NOT NULL
    AND a.channel=(SELECT channel FROM articles WHERE pid=? AND id=?)`,
    ctx.pid,
    v.article,
    ctx.pid,
    v.article,
  )
  for (const earlier of existing) {
    ensure(
      json(chosen) !==
        json(
          targets(ctx, earlier.id)
            .map((x) => x.decision)
            .sort(),
        ),
      '本渠道的同一组选题已有批准稿，请在原稿上修订。',
    )
  }
  ensure(v.author !== ctx.user.id && v.customer !== ctx.user.id, '编辑、客户、审核人应分离')
  ctx.db.run(
    'UPDATE versions SET approved=?,reviewer=?,comment=? WHERE id=? AND pid=?',
    Date.now(),
    ctx.user.id,
    comment,
    id,
    ctx.pid,
  )
  return id
}
