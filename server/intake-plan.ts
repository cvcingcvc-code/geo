import { z } from 'zod'
import { required } from '../shared/project'
import { type Store } from './db'
import { type User, access } from './auth'
import { createProject } from './services/enterprise'
import { addQuestion } from './services/questions'

export function createWithPlan(db: Store, user: User, body: unknown) {
  const { candidates } = z
    .object({
      candidates: z
        .array(z.object({ prompt: required(400).min(4), phase: required(80) }))
        .max(150)
        .default([]),
    })
    .parse(body)
  return db.transaction(() => {
    const id = createProject(db, user, body)
    const ctx = access(db, user, id)
    for (const q of candidates) {
      addQuestion(ctx, { text: q.prompt, topic: q.phase, original: { 来源: '诊断向导，待核验需求及签认' } })
    }
    return id
  })
}
