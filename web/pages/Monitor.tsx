import { EvidenceImport } from '../components/EvidenceImport'
import { SamplingProgress } from '../components/SamplingProgress'
import { useEffect, useState } from 'react'
import { ArrowRight, Lock, Play, Plus } from 'lucide-react'
import { entries, platformNames, platforms, type Platform } from '../../shared/coverage'
import { permissionLabels, readable, type Policy } from '../../shared/monitor'
import { useApp, fmt, localInput, timeOf } from '../api'
import { Alert, Button, Card, CheckBox, Empty, Field, Form, KV, Modal, Tag, Title } from '../components/UI'
import { PlatformName, RoundChooser, Verdict } from '../components/Measurement'
import { Evidence } from '../components/Evidence'
export function StartRound({ close, reminder }: { close: () => void; reminder?: string }) {
  const {
    route,
    state: { consents, questions, rules, project, rounds, reminders, queue, contentPlatformByRound },
    act,
    select,
  } = useApp()
  const due = reminders.find((x) => x.id === reminder && !x.completedRound)
  const original = due && rounds.find((x) => x.id === due.rid && x.entry === route.entry)
  const begin = due ? Math.max(Date.now(), Math.ceil(due.due / 60000) * 60000) : Date.now()
  const [explore, toggle] = useState(false),
    [list, set] = useState<string[]>([])
  const selectable = questions.filter((q) => ['candidate', 'pending', 'ready'].includes(q.status))
  const n = explore ? list.length : consents.length
  const last =
    original || rounds.find((x) => x.entry === route.entry && x.scope === (explore ? 'explore' : 'formal'))
  const api = route.entry === 'api'
  const independent = original && contentPlatformByRound[original.id]
  const onlyDoubao =
    api &&
    queue.connections.doubao.enabled &&
    platforms.every((p) => p === 'doubao' || !queue.connections[p].enabled)
  const unknown = platforms.filter((p) => rules[p].unitCents === null)
  const cost = n * platforms.reduce((sum, p) => sum + (rules[p].unitCents ?? 0), 0)
  const unavailable = platforms.filter((p) => !readable(rules[p]))
  if (reminder && (!due || !original))
    return (
      <Modal title="复测安排" close={close}>
        <Alert>这项提醒已完成或无法查看。</Alert>
      </Modal>
    )
  return (
    <Modal title="新建检测轮次" close={close} wide>
      <Form
        submit={async (v) => {
          const starts = timeOf(v.starts),
            ends = timeOf(v.ends)
          const params = original
            ? {
                region: original.config.region,
                strategy: original.config.strategy,
                models: original.config.models,
                params: original.config.params,
                rule: original.config.rule,
                retries: original.config.retries,
                reminder,
              }
            : { retries: +v.retries }
          const id = await act(
            '冻结并检测',
            {
              ...v,
              ...params,
              serviceBefore: !!v.serviceBefore,
              scope: explore ? 'explore' : 'formal',
              qids: explore ? list : [],
              starts,
              ends,
              entry: route.entry,
            },
            '检测计划已冻结',
          )
          close()
          select({ round: id, page: 'monitor', focus: '' })
        }}
        cancel={close}
        label="冻结词单并发起检测"
        disabled={!n}
      >
        <div className="row">
          <Tag tone="good">{entries[route.entry]}</Tag>
          <strong>{project.name}</strong>
        </div>
        {original && due && (
          <Alert kind="info">
            沿用第 {original.no} 轮的原问、入口、联网策略和参数。复测日为 {fmt(due.due, true)}
            ，计划覆盖本入口全部已签认问题。保存后须按期执行，封存后再关联复测。
          </Alert>
        )}
        <Field
          disabled={!!original}
          label="采样范围"
          name="scope"
          options={{ formal: '正式监测 · 本入口全部已签认问题', explore: '探索批次 · 与正式成果完全分开' }}
          onChange={(s) => toggle(s === 'explore')}
        />
        {explore && (
          <div className="stack tight scroll-box">
            {selectable.length ? (
              selectable.map((q) => (
                <CheckBox
                  key={q.qid}
                  name={'q-' + q.qid}
                  label={q.qid + ' · ' + q.text}
                  checked={list.includes(q.qid)}
                  onChange={(on) => set(on ? [...list, q.qid] : list.filter((x) => x !== q.qid))}
                />
              ))
            ) : (
              <p>没有可选的独立候选题。</p>
            )}
          </div>
        )}
        {independent ? (
          <Alert kind="info">
            关联复测沿用{platformNames[independent]}独立内容口径。四平台验收仍单列。
          </Alert>
        ) : (
          !explore &&
          !original && (
            <Alert kind="info">
              如需单平台内容分析，请填写准确的模型版本。{api && '豆包助手只支持强制搜索。'}
              冻结后请客户先到“内容生产”签认平台，再采样或排队。
            </Alert>
          )
        )}
        {!n && <Alert>该范围没有可用的题目。正式题需完成需求核实、人工去重和此入口的客户签认。</Alert>}
        <div className="grid2">
          <Field
            label="轮次名称"
            name="label"
            key={String(explore)}
            defaultValue={
              due
                ? '发布后第 ' + due.days + ' 天复测'
                : explore
                  ? '探索采样'
                  : last
                    ? '常规复测'
                    : '首次监测'
            }
            required
          />
          <Field
            disabled={!!original}
            label="采样区域"
            name="region"
            defaultValue={last?.config.region || project.region || '中国大陆'}
            required
          />
          <Field
            label="窗口开始"
            name="starts"
            type="datetime-local"
            defaultValue={localInput(begin)}
            required
          />
          <Field
            label="窗口结束"
            name="ends"
            type="datetime-local"
            defaultValue={localInput(begin + 7 * 86400000)}
            required
          />
          <Field
            disabled={!!original}
            label="联网策略"
            name="strategy"
            defaultValue={original?.config.strategy ?? (onlyDoubao ? '强制搜索' : last?.config.strategy)}
            options={['自然触发', '强制搜索']}
          />
          <Field
            disabled={!!original}
            label="模型版本或重大变化"
            name="models"
            defaultValue={
              api && !original && (!last?.config.models || /未知|待确认|待核|不详/.test(last.config.models))
                ? ''
                : last?.config.models || '版本未知'
            }
            placeholder="请按供应商控制台登记模型版本"
            required
          />
          <Field
            disabled={!!original}
            label="中立参数版本"
            name="params"
            defaultValue={last?.config.params || '中立新会话 v1'}
            required
          />
          <Field
            disabled={!!original}
            label="无效采样重试上限"
            name="retries"
            type="number"
            defaultValue={last?.config.retries ?? 2}
            min={0}
            max={3}
            required
          />
        </div>
        {!explore && !last && (
          <CheckBox
            name="serviceBefore"
            label="确认本次采样在服务开始前完成，单列为服务前基线。已在服务期内请留空。"
          />
        )}
        <Field label="同期改站、活动、平台变化等备注" name="note" />
        <div className="box">
          <h3>
            {n} 条 × 4 个平台，共 {n * 4} 个计划格
          </h3>
          <p>
            {api
              ? '已知单轮费用上界 ¥' +
                (cost / 100).toFixed(2) +
                '，未知费用项 ' +
                unknown.length +
                ' 个平台。冻结不调用接口，另行提交队列。'
              : '人工或模拟采样，无平台 API 费用。'}
          </p>
          <small>每题每平台 1 个观察位，仅无效时可按约定补测。首个有效回答自动锁定。</small>
        </div>
        {unavailable.length > 0 && (
          <Alert>
            {unavailable.map((p) => platformNames[p]).join('、')}{' '}
            的权限未齐备。缺授权的计划格保持待核实，本轮不能追加扩大授权。
          </Alert>
        )}
        <CheckBox required name="understood" label="已核对授权范围与采样配置，确认冻结后不删除或挑选词条" />
      </Form>
    </Modal>
  )
}
export function Seal({ close }: { close: () => void }) {
  const {
    state: { round: r, summary: s },
    act,
  } = useApp()
  if (!r) return null
  return (
    <Modal title="封存本轮报告" close={close}>
      <Alert>封存后无法补填或改写本轮。未完成的 {s.planned - s.valid} 个采样格将保留缺测说明。</Alert>
      <KV
        data={{
          本轮: r.label,
          入口: entries[r.entry],
          有效采样: s.valid + ' / ' + s.planned,
          已搜到: s.FOUND + ' 条',
          未搜到: s.NOT_FOUND + ' 条',
          待核实: s.PENDING + ' 条',
        }}
      />
      <Form
        label="确认封存"
        cancel={close}
        submit={async () => {
          await act('封存报告', { rid: r.id }, '报告已封存')
          close()
        }}
      >
        <CheckBox name="accept" label="已核查本轮结果和缺失项，理解封存不可撤回" required />
      </Form>
    </Modal>
  )
}
export function Monitor() {
  const {
    state: { round: r, rows, rounds, summary: s },
    route,
    ops,
    canReview,
    select,
    go,
  } = useApp()
  const [focusId, focusParam] = route.focus.split(':')
  const repeat = focusId === '@repeat' && ops ? focusParam : ''
  const initial = platforms.find((x) => x === focusParam) ?? 'doubao'
  const [mode, set] = useState(repeat ? 'plan' : ''),
    [qid, open] = useState(focusId),
    [p, choose] = useState<Platform>(initial),
    [keyword, find] = useState(''),
    [missing, only] = useState(false)
  const selected = rows.find((x) => x.qid === qid)
  const local = rounds.filter((x) => x.entry === route.entry)
  const current = local.find((x) => !x.sealed && x.scope === 'formal')
  const close = () => {
    set('')
    if (repeat) select({ focus: '' })
  }
  const shown = rows.filter(
    (row) =>
      (!missing || row.missing > 0) && (row.text + row.qid).toLowerCase().includes(keyword.toLowerCase()),
  )
  useEffect(() => {
    open(focusId)
    choose(initial)
    if (repeat) set('plan')
  }, [focusId, initial, repeat])
  return (
    <>
      <Title title="检测中心" sub={<RoundChooser />}>
        {ops && r && !r.sealed && r.entry !== 'api' && (
          <Button onClick={() => set('intake')}>批量回填采样</Button>
        )}
        {r && !r.sealed && canReview && (
          <Button onClick={() => set('seal')}>
            <Lock />
            封存本轮
          </Button>
        )}
        {ops && (
          <Button className="primary" onClick={() => set('plan')}>
            <Plus />
            新建检测
          </Button>
        )}
      </Title>
      {current && current.id !== r?.id && (
        <div className="row banner">
          有一轮检测尚未封存{' '}
          <Button className="link" onClick={() => select({ round: current.id })}>
            打开进行中轮次 <ArrowRight />
          </Button>
        </div>
      )}
      {!r ? (
        <Card>
          <Empty
            title="尚未检测"
            info="先冻结当前入口的词单，再逐格采集。无需已有文章。只有确认在服务开始前采样，才会单列为服务前基线。"
          >
            <Button onClick={() => go('questions')}>查看签认状态</Button>
          </Empty>
        </Card>
      ) : (
        <>
          <SamplingProgress watch={!mode && !selected} />
          <Card
            title={r.label}
            extra={
              <>
                <Tag tone="good">题库 V{r.version}</Tag>
                <Tag>{entries[r.entry]}</Tag>
                <Button className="small" onClick={() => go('home')}>
                  查看矩阵
                  <ArrowRight />
                </Button>
              </>
            }
          >
            <div className="grid2">
              <KV
                data={{
                  采样窗口: fmt(r.starts, true) + ' 至 ' + fmt(r.ends, true),
                  配置: r.config.region + ' · ' + r.config.strategy + ' · ' + r.config.params,
                  规则: r.config.rule + ' · 无效最多重试 ' + r.config.retries + ' 次',
                }}
              />
              <KV
                data={{
                  有效回答: s.valid + ' / ' + s.planned + ' 次',
                  模型: r.config.models,
                  同期变化: r.config.note || '未记录',
                }}
              />
            </div>
            {r.config.models.includes('未知') && (
              <small>模型版本未知，前后对比可能受到平台变化影响。</small>
            )}
            {r.entry === 'api' && ops && (
              <Button onClick={() => go('jobs')}>
                <Play />
                提交 API 队列
              </Button>
            )}
          </Card>
          <Card
            title={`采样清单 · ${shown.length} 条`}
            extra={
              <>
                <input
                  aria-label="搜索采样清单"
                  placeholder="搜索问句或编号"
                  value={keyword}
                  onChange={(e) => find(e.target.value)}
                />
                <CheckBox name="missing" label="只看缺测" onChange={only} />
              </>
            }
          >
            <p className="muted">
              点击平台查看证据{ops && !r.sealed && r.entry !== 'api' ? '或录入结果' : ''}
              。必须按原问、独立新会话、相同配置操作。
            </p>
            {shown.map((row) => (
              <div className="sample-row" key={row.qid}>
                <div className="grow">
                  <small>
                    {row.qid} · {row.topic}
                  </small>
                  <b>{row.text}</b>
                </div>
                <div className="platform-tabs">
                  {platforms.map((k) => (
                    <button
                      key={k}
                      aria-label={row.qid + ' 采样 ' + platformNames[k]}
                      onClick={() => {
                        open(row.qid)
                        choose(k)
                      }}
                    >
                      <PlatformName p={k} />
                      <Verdict value={row.cells[k]} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </Card>
        </>
      )}
      {!!local.length && (
        <Card title="历史轮次">
          {local.map((x) => (
            <div className="list-row" key={x.id}>
              <div>
                <b>
                  第 {x.no} 轮 · {x.label}
                </b>{' '}
                <Tag>{x.scope === 'formal' ? '正式词单' : '探索'}</Tag>
                <small>
                  V{x.version} · {fmt(x.starts)} 至 {fmt(x.ends)} · {x.sealed ? '已封存' : '进行中'}
                </small>
              </div>
              <Button className="small" onClick={() => select({ round: x.id, focus: '' })}>
                查看轮次
              </Button>
            </div>
          ))}
        </Card>
      )}
      {mode === 'plan' && <StartRound close={close} reminder={repeat || undefined} />}
      {r && mode === 'intake' && <EvidenceImport close={close} />}
      {mode === 'seal' && <Seal close={close} />}
      {selected && <Evidence key={qid + ':' + p} row={selected} platform={p} close={() => open('')} />}
    </>
  )
}
export function Permissions() {
  const {
    state: { rules },
    route,
    session,
    act,
  } = useApp()
  const [current, set] = useState<Platform>()
  const rule = current && rules[current]
  return (
    <>
      <Title title="采样授权" sub={<RoundChooser />} />
      <Alert kind="info">
        权限随轮次冻结，收紧后立即限制读取。正式环境默认关闭全部权限，未核实前请勿开启。授权不等于已完成平台联调。
      </Alert>
      <div className="grid2">
        {platforms.map((p) => {
          const item = rules[p]
          return (
            <Card
              key={p}
              title={<PlatformName p={p} />}
              extra={
                <Tag tone={readable(item) ? 'good' : 'warn'}>{readable(item) ? '允许核验' : '受限'}</Tag>
              }
            >
              <KV
                data={{
                  授权依据: item.basis || '未配置',
                  留存期限: item.retain ? item.days + ' 天' : '禁止留存',
                  开放权限:
                    Object.entries(permissionLabels)
                      .filter(([k]) => item[k as keyof Policy])
                      .map(([, v]) => v)
                      .join('、') || '全部关闭',
                  单次费用上界: item.unitCents === null ? '未知' : '¥' + (item.unitCents / 100).toFixed(2),
                }}
              />
              {!session.demo && !!session.user?.admin && <Button onClick={() => set(p)}>配置授权</Button>}
            </Card>
          )
        })}
      </div>
      {rule && current && (
        <Modal title={platformNames[current] + ' · ' + entries[route.entry]} close={() => set(undefined)}>
          {current === 'yuanbao' && route.entry === 'api' && (
            <Alert>
              元宝 API 涉及地域、留存和转售限制。未取得额外许可前不得留存或导出。请核对服务条款第
              2.1、2.9、2.10 条。
            </Alert>
          )}
          <Form
            label="保存授权"
            submit={async (v) => {
              const checked = Object.fromEntries(Object.keys(permissionLabels).map((k) => [k, !!v[k]]))
              await act('保存授权', {
                entry: route.entry,
                platform: current,
                config: {
                  ...checked,
                  basis: v.basis,
                  days: +v.days,
                  unitCents: v.unitCents === '' ? null : +v.unitCents,
                },
              })
              set(undefined)
            }}
          >
            <Field
              label="授权依据、使用范围及地域"
              name="basis"
              defaultValue={rule.basis}
              rows={3}
              required
            />
            <div className="grid2">
              {(Object.keys(permissionLabels) as (keyof typeof permissionLabels)[])
                .filter((k) => k !== 'paid' || route.entry === 'api')
                .map((k) => (
                  <CheckBox key={k} name={k} checked={rule[k]} label={permissionLabels[k]} />
                ))}
            </div>
            <Field
              name="days"
              label="留存期限（天）"
              type="number"
              min={1}
              max={3650}
              required
              defaultValue={rule.days}
            />
            <Field
              name="unitCents"
              label="每次费用上界（分，未知留空）"
              type="number"
              min={0}
              defaultValue={rule.unitCents}
            />
            <CheckBox label="我已核对权限，了解撤回留存许可将清除对应证据" required name="approve" />
          </Form>
        </Modal>
      )}
    </>
  )
}
