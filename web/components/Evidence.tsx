import { useState, useEffect } from 'react'
import { ArrowRight, ChevronRight, ExternalLink, Flag, Paperclip } from 'lucide-react'
import { entries, platforms, platformNames, verdicts, type Platform } from '../../shared/coverage'
import { errors, readable } from '../../shared/monitor'
import { list } from '../../shared/project'
import type { MatrixRow } from '../../server/services/rounds'
import type { Detail } from '../../server/services/evidence'
import { fmt, request, downloadLink, errorText, localInput, timeOf, useApp } from '../api'
import { Alert, Button, CheckBox, Copy, Field, Form, KV, Modal, Tag, Empty } from './UI'
import { Verdict, PlatformName, ResultTag, Delta } from './Measurement'
export function Links({ values }: { values: string[] }) {
  return values.length ? (
    <div>
      {values.map((s, i) => (
        <a className="url" key={i} href={s} target="_blank" rel="noopener noreferrer nofollow">
          {s}
          <ExternalLink size={12} />
        </a>
      ))}
    </div>
  ) : (
    <>未知</>
  )
}
export function EvidenceForm({ d, done }: { d: Detail; done: () => void }) {
  const { act, session } = useApp()
  const [error, set] = useState('')
  const [opened] = useState(() => Date.now())
  return (
    <div className="box stack">
      <h3>
        {session.demo ? '录入模拟结果' : '记录人工实测'} · {platformNames[d.cell.platform]}
      </h3>
      {session.demo && <Alert kind="info">模拟数据，非平台实测。仅使用虚构内容。</Alert>}
      <Form
        label="提交本次记录"
        submit={async (v, form) => {
          let attachment
          const file = (form.elements.namedItem('attachment') as HTMLInputElement | null)?.files?.[0]
          if (file) {
            if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 2097152)
              throw new Error('仅支持 2 MB 以内的 PNG / JPEG 图片')
            attachment = await new Promise<string>((res, rej) => {
              const reader = new FileReader()
              reader.onload = () => res(String(reader.result))
              reader.onerror = () => rej(new Error('图片读取失败'))
              reader.readAsDataURL(file)
            })
          }
          await act(
            '提交检测',
            {
              cell: d.cell.id,
              observed: v.observed === localInput(opened) ? opened : timeOf(v.observed),
              fresh: !!v.fresh,
              complete: !!v.complete,
              error: v.error,
              ambiguous: !!v.ambiguous,
              risk: !!v.risk,
              body: v.body,
              network: v.network,
              url: v.url,
              search: list(v.search || ''),
              citations: list(v.citations || ''),
              attachment,
            },
            '检测已记录',
          )
          done()
        }}
      >
        <Field
          name="observed"
          type="datetime-local"
          label="采样时间"
          defaultValue={localInput(opened)}
          required
        />
        <Field name="error" label="回答情况" options={{ '': '收到回答', ...errors }} onChange={set} />
        {!error && (
          <>
            <Field
              name="network"
              label="实际联网依据"
              rows={2}
              placeholder="写明前台检索步骤、结果条数与位置。只有开关、未知或未联网均按待核实。"
              hint="请根据实际页面填写，只有检索开关或引用链接不足以证明调用已执行。"
            />
            <Field
              name="body"
              label="回答正文"
              rows={5}
              required
              placeholder="仅粘贴已获准留存的脱敏正文，移除历史对话、来源区和内部推理"
            />
            <Field name="url" type="url" label="回答原始链接" />
            <div className="grid2">
              <Field name="search" rows={2} label="检索列表网址" placeholder="每行一个公开网址" />
              <Field name="citations" rows={2} label="实际引用页面" placeholder="每行一个公开网址" />
            </div>
            {d.rule.attachment && (
              <label className="field">
                脱敏附件（选填，2 MB 以内）
                <input name="attachment" type="file" accept="image/png,image/jpeg" />
              </label>
            )}
            <CheckBox name="fresh" label="按冻结原问开启新会话，入口及配置一致" />
            <CheckBox name="complete" label="确认回答完整，无拒答或截断" />
            <CheckBox name="ambiguous" label="存在同名或主体不确定，需人工消歧" />
            <CheckBox name="risk" label="存在负面或事实风险" />
            <CheckBox name="consent" required label="已核实留存权限并移除隐私和敏感凭据" />
          </>
        )}
        <small>首个有效结果将锁定。未提及同样是有效记录，不能反复追问。</small>
      </Form>
    </div>
  )
}
export function Evidence({
  row,
  platform,
  close,
}: {
  row: MatrixRow
  platform: Platform
  close: () => void
}) {
  const { state, route, ops, canReview, client, act, go, session, handle } = useApp()
  const [p, choose] = useState(platform),
    [d, set] = useState<Detail>(),
    [error, fail] = useState(''),
    [rev, reload] = useState(0),
    [feedback, show] = useState(false)
  const cell = row.meta[p].id
  useEffect(() => {
    let active = true
    set(undefined)
    fail('')
    show(false)
    request<Detail>(`/projects/${route.pid}/cells/${cell}`)
      .then((r) => {
        if (active) set(r)
      })
      .catch((e) => {
        if (active) fail(errorText(e))
      })
    return () => {
      active = false
    }
  }, [cell, rev, route.pid])
  const r = state.round!,
    a = d?.attempts[0]
  const ready =
    ops &&
    d &&
    !d.r.sealed &&
    !d.cell.locked &&
    d.r.entry !== 'api' &&
    d.attempts.length <= r.config.retries
  const demand = state.materials.find((m) => m.id === row.demand)
  return (
    <Modal title="词条证据" drawer close={close}>
      <div className="row">
        <Tag>{row.qid}</Tag>
        <Tag>{row.topic}</Tag>
        <ResultTag result={row.result} />
        <Delta value={row.change} />
      </div>
      <div className="stack tight">
        <h2>{row.text}</h2>
        <div className="row">
          <Copy value={row.text} />
          <span className="muted">
            {entries[r.entry]} · 第 {r.no} 轮 · V{r.version}
          </span>
        </div>
      </div>
      {session.demo && <Alert kind="info">模拟数据，非平台实测。</Alert>}
      {row.risk && <Alert kind="bad">存在负面或事实风险。请核对原句和事实来源，提及不代表平台背书。</Alert>}
      <div className="platform-tabs">
        {platforms.map((k) => (
          <button className={k === p ? 'active' : ''} key={k} onClick={() => choose(k)}>
            <PlatformName p={k} />
            <Verdict value={row.cells[k]} />
          </button>
        ))}
      </div>
      {error && <Alert kind="bad">{error}</Alert>}
      {!error && !d && <small>正在读取证据…</small>}
      {d && (
        <>
          <div className="row">
            <h3>
              {platformNames[p]} · {d.cell.reason}
            </h3>
            <span className="spacer" />
            <Tag tone={d.revisions.length ? 'good' : ''}>
              {d.revisions.length ? '人工已复核' : '未人工复核'}
            </Tag>
          </div>
          {ready &&
            (readable(d.rule) ? (
              <EvidenceForm d={d} done={() => reload(rev + 1)} />
            ) : (
              <Alert>缺少采样、保留、统计或客户核验许可。请由管理员确认授权后新建轮次。</Alert>
            ))}
          {!a && !ready && (
            <Empty
              title={d.cell.reason}
              info={
                r.entry === 'api' ? '官方接口独立执行，不支持人工代填。' : '此计划格暂无可回放的实测证据。'
              }
            />
          )}
          {d.attempts.map((t) => (
            <section className="box stack tight" key={t.id}>
              <div className="row">
                <b>
                  第 {t.seq} 次 · {t.channel}
                </b>
                <Verdict value={t.verdict} />
                <span className="spacer" />
                <Tag>{t.status}</Tag>
              </div>
              <small>
                {fmt(t.observed, true)} · {t.reason}
              </small>
              {t.proof && (
                <>
                  <h3>实际联网依据</h3>
                  <p>{t.proof.network || '未知，不能确认联网'}</p>
                  <h3>允许展示的回答正文</h3>
                  <p className="prose answer">{t.proof.body || '无完整回答'}</p>
                  <KV
                    data={{
                      匹配依据: t.match
                        ? '正文含「' + t.match + '」' + (t.excerpt ? ' · ' + t.excerpt : '')
                        : t.reason,
                      检索列表: <Links values={t.proof.search} />,
                      实际引用: <Links values={t.proof.citations} />,
                      原始链接: t.proof.url ? <Links values={[t.proof.url]} /> : '未提供',
                    }}
                  />
                </>
              )}
              {t.attachment && (
                <a href={t.attachment} onClick={(e) => downloadLink(e, handle)}>
                  <Paperclip size={15} /> 下载附件（授权 5 分钟）
                </a>
              )}
              <details>
                <summary>记录与校验信息</summary>
                <KV
                  data={{
                    记录编号: t.id,
                    计划格: d.cell.id,
                    入库时间: fmt(t.created, true),
                    留存至: fmt(t.expires, true),
                    校验值: t.digest || '不可用',
                  }}
                />
                <small>校验值用于发现留存后变动，不能证明来源真实。</small>
              </details>
            </section>
          ))}
          {d.revisions.map((v) => (
            <Alert key={v.id} kind="info">
              {fmt(v.created, true)} · {v.displayName} · {verdicts[v.previous]} → {verdicts[v.verdict]}
              <br />
              {v.reason}
            </Alert>
          ))}
          {canReview && !r.sealed && a?.proof && (
            <details>
              <summary>人工复核与消歧</summary>
              <Form
                label="追加复核记录"
                submit={async (v) => {
                  await act('复核证据', { ...v, id: a.id })
                  reload(rev + 1)
                }}
              >
                <Field label="复核结论" name="verdict" defaultValue={d.cell.verdict} options={verdicts} />
                <Field label="复核原因和独立依据" name="reason" rows={2} required />
              </Form>
            </details>
          )}
          <details>
            <summary>需求依据与采样条件</summary>
            <KV
              data={{
                需求来源: demand?.locator,
                需求依据: demand?.content,
                入口: entries[r.entry],
                区域: r.config.region,
                策略: r.config.strategy,
                版本: r.config.models,
                配置: r.config.params,
                规则: r.config.rule,
                允许重试: r.config.retries + ' 次',
                可现场核查: d.rule.onsite ? '是' : '未授权',
                窗口: fmt(r.starts, true) + ' 至 ' + fmt(r.ends, true),
              }}
            />
            <Button className="link" onClick={() => go('questions', row.qid)}>
              查看词条和签认记录
              <ChevronRight />
            </Button>
          </details>
          <div className="actions">
            <Button onClick={() => go('analysis', row.qid)}>
              查看优化建议
              <ArrowRight />
            </Button>
            {state.articles
              .filter((a) => a.versions.some((v) => v.sections.some((t) => t.qid === row.qid)))
              .map((a) => (
                <Button key={a.id} className="link wrap" onClick={() => go('content', a.id)}>
                  {a.versions[0].title}
                </Button>
              ))}
            {state.releases
              .filter(
                (l) =>
                  l.sections.some((s) => s.qid === row.qid) || l.citations.some((x) => x.qid === row.qid),
              )
              .map((l) => (
                <Button key={l.id} className="link wrap" onClick={() => go('publication', l.id)}>
                  关联发布 · {l.url}
                </Button>
              ))}
          </div>
          {ops && (d.cell.risk > 0 || d.cell.reason === '同名待消歧') && (
            <details>
              <summary>创建纠错任务</summary>
              <Form label="提交纠错" submit={(v) => act('创建纠错', { cell, ...v })}>
                <Field label="核对说明（请勿复制受限原答）" name="note" required rows={2} />
                <Field
                  label="正确事实来源"
                  name="fact"
                  options={{
                    '': '待补事实',
                    ...Object.fromEntries(state.validFacts.map((f) => [f.id, f.label])),
                  }}
                />
              </Form>
            </details>
          )}
          <div>
            <h3>最近三轮 · {platformNames[p]}</h3>
            <div className="row history">
              <span>
                本轮 <Verdict value={row.cells[p]} />
              </span>
              {[0, 1].map((i) => {
                const prior = row.history[i]
                return (
                  <span key={i}>
                    {prior ? '第 ' + prior.no + ' 轮' : '无历史'}{' '}
                    {prior?.cells ? <Verdict value={prior.cells[p]} /> : <small>缺测</small>}
                  </span>
                )
              })}
            </div>
          </div>
          <div className="box stack tight">
            <h3>自主抽查</h3>
            <p>
              复制原问，在{entries[r.entry]}
              用新会话、相同区域和联网设置复问。结果可能变化，复问不会替换历史样本。
            </p>
            {client && (
              <Button onClick={() => show(!feedback)}>
                <Flag />
                提交不一致
              </Button>
            )}
            {feedback && (
              <Form
                label="提交异议"
                submit={async (v) => {
                  await act('反馈异议', { cell, checked: timeOf(v.checked), detail: v.detail })
                  show(false)
                }}
              >
                <Field
                  name="checked"
                  type="datetime-local"
                  label="复问时间"
                  defaultValue={localInput()}
                  required
                />
                <Field
                  name="detail"
                  label="差异说明"
                  hint="仅填写差异描述，请勿粘贴受限原答或个人信息。"
                  required
                  rows={3}
                />
              </Form>
            )}
            {state.feedback
              .filter((x) => x.cell === cell)
              .map((x) => (
                <p key={x.id}>
                  {fmt(x.checked, true)} · {x.detail} · {x.resolution || '待复核'}
                </p>
              ))}
          </div>
        </>
      )}
    </Modal>
  )
}
