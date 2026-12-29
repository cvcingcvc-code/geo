import { z } from 'zod'
import { required } from '../shared/project'
import { ensure, json, sha, type Store } from './db'
import { type User, access } from './auth'
import { createProject } from './services/enterprise'
import { addQuestion } from './services/questions'

export function createWithPlan(db: Store, user: User, body: unknown) {
  const { candidates, requestId } = z
    .object({
      requestId: z.uuid().optional(),
      candidates: z
        .array(z.object({ prompt: required(400).min(4), phase: required(80) }))
        .max(150)
        .default([]),
    })
    .parse(body)
  return db.transaction(() => {
    const fingerprint = requestId && sha(json(body))
    if (requestId) {
      const prior = db.get<{ pid: string; result: string }>(
        "SELECT pid,result FROM receipts WHERE uid=? AND request=? AND action='初建企业'",
        user.id,
        requestId,
      )
      if (prior) {
        ensure(
          JSON.parse(prior.result).fingerprint === fingerprint,
          '企业创建资料已变化，请先核对原档案',
          409,
        )
        return access(db, user, prior.pid).pid
      }
    }
    const id = createProject(db, user, body)
    const ctx = access(db, user, id)
    for (const q of candidates) {
      addQuestion(ctx, { text: q.prompt, topic: q.phase, original: { 来源: '诊断向导，待核验需求及签认' } })
    }
    if (requestId)
      db.run(
        "INSERT INTO receipts VALUES(?,?,?,'初建企业',?,?)",
        user.id,
        id,
        requestId,
        json({ id, fingerprint }),
        Date.now(),
      )
    return id
  })
}
