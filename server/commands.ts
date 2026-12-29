import { contentScopeState, signContent } from './services/content-scope'
import { showcase } from './services/showcase'
import { importEvidence } from './services/intake'
import { samplingProgress } from './services/progress'
import { wordbankCommands, wordbank } from './services/wordbank'
import { productionCommands, productionState } from './services/production'
import { retryDelivery, scheduledReports } from './services/schedule'
import { proposeRenewal, resolveRenewal, renewals } from './services/renewal'
import {
  queueState,
  control,
  controlRound,
  enqueue,
  settle,
  saveLimits,
  localJob,
  modelJob,
  researchJob,
} from './agents/queue'
import { applySuggestion, offlinePage } from './agents/assist'
import {
  decide,
  generate,
  revise,
  confirmArticle,
  approveArticle,
  saveChannel,
  decisions,
  articles,
} from './services/content'
import {
  release,
  verifyRelease,
  linkRetest,
  delivery,
  correction,
  resolveCorrection,
} from './services/publication'
import { validFacts } from './services/research'
import { saveShare, dropShare } from './services/reports'
import { startRound, seal, dashboard } from './services/rounds'
import { record, reviewAttempt, feedback, draw, resolveFeedback } from './services/evidence'
import { saveRule } from './services/rules'
import { entrySchema } from '../shared/monitor'
import {
  material,
  importConsultations,
  saveFact,
  approveFact,
  materials,
  facts,
  researchReport,
} from './services/research'
import { addQuestion, questions, counts, trial, transition, importCSV, extract } from './services/questions'
import { type Ctx, memberList, revoke, audit } from './auth'
import { ensure, json, sha } from './db'
import { project, saveProject } from './services/enterprise'
import { confirmCustomerOutcomes, customerOutcomes } from './services/customer-outcomes'
import {
  deleteSamplingDraft,
  getDiagnosisSchedule,
  saveDiagnosisSchedule,
  saveSamplingDraft,
  saveWebsiteAudit,
  submitLead,
  updateLeadStatus,
} from './services/diagnosis-hub'
import { cancelBillingOrder, confirmBillingOrder, createBillingOrder } from './services/membership'
import { z } from 'zod'

const commands: Record<string, (ctx: Ctx, body: unknown) => string> = {
  ...wordbankCommands,
  ...productionCommands,
  重试交付: retryDelivery,
  换题申请: proposeRenewal,
  处理换题: resolveRenewal,
  录入资料: material,
  导入询盘: importConsultations,
  提取问句: extract,
  新增事实: saveFact,
  审核事实: approveFact,
  添加候选: addQuestion,
  导入候选: importCSV,
  词条处理: transition,
  签认内容平台: signContent,
  保存决策: decide,
  生成文稿: generate,
  修订文稿: revise,
  确认文稿: confirmArticle,
  批准文稿: approveArticle,
  新建渠道: saveChannel,
  登记发布: release,
  核验发布: verifyRelease,
  关联复测: linkRetest,
  创建纠错: correction,
  处理纠错: resolveCorrection,
  核对费用: settle,
  保存限额: saveLimits,
  提交检测任务: enqueue,
  队列操作: control,
  按轮调度: controlRound,
  本地任务: localJob,
  模型辅助: modelJob,
  网页调研: researchJob,
  采纳建议: applySuggestion,
  离线网页: offlinePage,
  创建分享: saveShare,
  撤销分享: dropShare,
  冻结并检测: startRound,
  封存报告: seal,
  提交检测: record,
  批量采样回填: importEvidence,
  建立运营演练: showcase,
  复核证据: reviewAttempt,
  随机抽查: draw,
  反馈异议: feedback,
  处理异议: resolveFeedback,
  保存授权: saveRule,
  保存监测频率: saveDiagnosisSchedule,
  提交咨询线索: submitLead,
  更新线索状态: updateLeadStatus,
  保存官网体检: saveWebsiteAudit,
  保存采样草稿: saveSamplingDraft,
  删除采样草稿: deleteSamplingDraft,
  创建会员订单: createBillingOrder,
  确认收款开通: confirmBillingOrder,
  确认首月实绩: confirmCustomerOutcomes,
  取消或作废订单: cancelBillingOrder,
  更新档案: saveProject,
  移除成员: revoke,
}
export function dispatch(ctx: Ctx, body: unknown) {
  const { db, pid, user } = ctx
  const { action, data, request } = z
    .object({ action: z.string(), data: z.unknown(), request: z.uuid() })
    .parse(body)
  ensure(Object.hasOwn(commands, action), '不支持的操作')
  const fingerprint = sha(json([request, action, data]))
  return db.transaction(() => {
    const existing = db.get<{ result: string; action: string }>(
      'SELECT result,action FROM receipts WHERE uid=? AND pid=? AND request=?',
      user.id,
      pid,
      request,
    )
    if (existing) {
      ensure(existing.action === action, '请勿重复使用请求标识', 409)
      const saved = JSON.parse(existing.result) as { id: string; fingerprint?: string }
      ensure(!saved.fingerprint || saved.fingerprint === fingerprint, '请求内容已变化，请重新核对', 409)
      return { id: saved.id }
    }
    const result = { id: commands[action](ctx, data) }
    audit(db, pid, user.id, action, result.id)
    db.run(
      'INSERT INTO receipts VALUES(?,?,?,?,?,?)',
      user.id,
      pid,
      request,
      action,
      json({ ...result, fingerprint }),
      Date.now(),
    )
    return result
  })
}
export function workspace(ctx: Ctx, query: Record<string, string>) {
  const profile = project(ctx)
  const all = questions(ctx)
  const history = ctx.db.all<{
    qid: string
    action: string
    reason: string
    created: number
    displayName: string
  }>(
    'SELECT qid,action,reason,h.created,displayName FROM question_history h JOIN users ON uid=users.id WHERE pid=? ORDER BY h.id DESC',
    ctx.pid,
  )
  const entry = ctx.db.realm === 'demo' ? 'demo' : entrySchema.parse(query.entry || 'app')
  const snapshot = dashboard(ctx, entry, query.round)
  const consents = ctx.db
    .all<{ qid: string }>('SELECT qid FROM active_consents WHERE pid=? AND entry=?', ctx.pid, entry)
    .map((c) => c.qid)
  const published = ctx.db.count(
    'SELECT count(*) n FROM releases WHERE pid=? AND verified IS NOT NULL',
    ctx.pid,
  )
  const due = ctx.db.count(
    'SELECT count(*) n FROM reminders WHERE pid=? AND completedRound IS NULL AND due<=?',
    ctx.pid,
    Date.now(),
  )
  return {
    wordbank: wordbank(ctx, all),
    production: productionState(ctx),
    scheduled: scheduledReports(ctx, entry),
    renewals: renewals(ctx),
    queue: queueState(ctx),
    ...snapshot,
    contentScope: contentScopeState(ctx, snapshot.round),
    progress: samplingProgress(ctx, snapshot),
    ...delivery(ctx),
    decisions: decisions(ctx),
    articles: articles(ctx),
    validFacts: validFacts(ctx),
    published,
    due,
    consents,
    history,
    questions: all,
    counts: counts(all),
    trial: trial(all),
    materials: materials(ctx),
    facts: facts(ctx),
    research: researchReport(ctx),
    diagnosisSchedule: getDiagnosisSchedule(ctx),
    project: profile,
    customerOutcomes: customerOutcomes(ctx, profile),
    role: ctx.role,
    members: memberList(ctx),
    logs:
      ctx.role === 'admin'
        ? ctx.db.all<{ action: string; ref: string; created: number; displayName: string }>(
            'SELECT action,ref,a.created,displayName FROM audit a LEFT JOIN users u ON u.id=a.uid WHERE pid=? ORDER BY seq DESC LIMIT 100',
            ctx.pid,
          )
        : [],
  }
}
export type Workspace = ReturnType<typeof workspace>
