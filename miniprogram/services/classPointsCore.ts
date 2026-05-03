/**
 * 控制层逻辑聚合：活动 / 报名 / 参与 / 积分 / 问答 / 排名 / 预警
 * 页面通过本模块调用，对应类图中的 Control 与 Entity 协作。
 */

import type {
  Activity,
  AppState,
  InterventionRecord,
  ParticipationRecord,
  RankingEntry,
  Registration,
  User,
  UserRole,
  Warning,
} from '../models/types'
import { createEmptyState, loadState, saveState, uid } from './store'
import { dedupeUsersByStudentNoInState } from './syncCloudUserLocal'

export interface QuizQuestionView {
  questionId: string
  content: string
  options: string[]
}

function nowIso(): string {
  const d = new Date()
  return d.toISOString().slice(0, 19).replace('T', ' ')
}

function getUser(state: AppState, userId: string): User | undefined {
  return state.users.find((u) => u.userId === userId)
}

function assertRole(userId: string, allowed: UserRole[]): User | undefined {
  const state = loadState()
  const u = getUser(state, userId)
  if (!u || !allowed.includes(u.role)) {
    return undefined
  }
  return u
}

function accountForStudent(state: AppState, studentId: string) {
  let acc = state.pointAccounts.find((a) => a.studentId === studentId)
  if (!acc) {
    acc = {
      accountId: uid('acc'),
      studentId,
      totalPoints: 0,
    }
    state.pointAccounts.push(acc)
  }
  return acc
}

/** 积分计算核心：写台账、流水，并触发排名与低分预警（<<extend>>） */
function applyPointChange(
  state: AppState,
  studentId: string,
  delta: number,
  reason: string,
  _operatorId: string
): void {
  const acc = accountForStudent(state, studentId)
  acc.totalPoints += delta
  state.pointLogs.push({
    logId: uid('log'),
    accountId: acc.accountId,
    studentId,
    pointChange: delta,
    reason,
    createdAt: nowIso(),
  })
  syncLowPointWarnings(state, studentId)
}

function syncLowPointWarnings(state: AppState, focusStudentId?: string): void {
  const rule = state.warningRules[0]
  if (!rule) return

  const checkIds = focusStudentId
    ? [focusStudentId]
    : state.pointAccounts.map((a) => a.studentId)

  for (const sid of checkIds) {
    const acc = state.pointAccounts.find((a) => a.studentId === sid)
    if (!acc) continue

    if (acc.totalPoints < rule.minPointThreshold) {
      const exists = state.warnings.some(
        (w) =>
          w.studentId === sid &&
          w.warningType === 'LOW_POINTS' &&
          (w.status === 'OPEN' || w.status === 'ACKNOWLEDGED')
      )
      if (!exists) {
        state.warnings.push({
          warningId: uid('warn'),
          studentId: sid,
          warningType: 'LOW_POINTS',
          status: 'OPEN',
          message: `当前积分 ${acc.totalPoints} 低于阈值 ${rule.minPointThreshold}，请关注学习参与情况。`,
          createdAt: nowIso(),
        })
      }
    } else {
      for (const w of state.warnings) {
        if (
          w.studentId === sid &&
          w.warningType === 'LOW_POINTS' &&
          w.status === 'OPEN'
        ) {
          w.status = 'RESOLVED'
        }
      }
    }
  }
}

/** ActivityControl */
function cmpTimeDesc(a: string, b: string): number {
  if (a < b) return 1
  if (a > b) return -1
  return 0
}

export function getActivityList(): Activity[] {
  return loadState().activities.slice().sort((a, b) => cmpTimeDesc(a.time, b.time))
}

export function publishActivity(
  input: { title: string; time: string; place: string; quota: number },
  publisherId: string
): { ok: boolean; message?: string } {
  const u = assertRole(publisherId, ['MONITOR'])
  if (!u) return { ok: false, message: '仅班委可发布活动' }

  const state = loadState()
  const t = Date.parse(input.time.replace(/-/g, '/'))
  if (Number.isNaN(t) || t <= Date.now()) {
    return { ok: false, message: '活动时间需晚于当前时间' }
  }
  if (input.quota <= 0) {
    return { ok: false, message: '名额需大于 0' }
  }
  state.activities.push({
    activityId: uid('act'),
    title: input.title.trim(),
    time: input.time.trim(),
    place: input.place.trim(),
    quota: input.quota,
    publisherId,
    createdAt: nowIso(),
  })
  saveState(state)
  return { ok: true }
}

/** RegistrationContr */
export function signUpActivity(
  activityId: string,
  studentId: string,
  remark?: string
): { ok: boolean; message?: string } {
  const u = assertRole(studentId, ['STUDENT', 'MONITOR'])
  if (!u) return { ok: false, message: '当前身份不可报名' }

  const state = loadState()
  const act = state.activities.find((a) => a.activityId === activityId)
  if (!act) return { ok: false, message: '活动不存在' }

  const dup = state.registrations.some(
    (r) => r.activityId === activityId && r.studentId === studentId
  )
  if (dup) return { ok: false, message: '已报名该活动' }

  const approved = state.registrations.filter(
    (r) => r.activityId === activityId && r.status === 'APPROVED'
  ).length
  if (approved >= act.quota) {
    return { ok: false, message: '名额已满' }
  }

  state.registrations.push({
    registrationId: uid('reg'),
    activityId,
    studentId,
    registerTime: nowIso(),
    status: 'PENDING',
    remark,
  })
  saveState(state)
  return { ok: true }
}

export function listPendingRegistrations(): Registration[] {
  const state = loadState()
  return state.registrations.filter((r) => r.status === 'PENDING')
}

export function auditRegistration(
  registrationId: string,
  status: 'APPROVED' | 'REJECTED',
  auditorId: string
): { ok: boolean; message?: string } {
  const u = assertRole(auditorId, ['MONITOR'])
  if (!u) return { ok: false, message: '仅班委可审核' }

  const state = loadState()
  const reg = state.registrations.find((r) => r.registrationId === registrationId)
  if (!reg || reg.status !== 'PENDING') {
    return { ok: false, message: '报名记录不可审核' }
  }

  if (status === 'APPROVED') {
    const act = state.activities.find((a) => a.activityId === reg.activityId)
    if (!act) return { ok: false, message: '活动不存在' }
    const approved = state.registrations.filter(
      (r) => r.activityId === reg.activityId && r.status === 'APPROVED'
    ).length
    if (approved >= act.quota) {
      return { ok: false, message: '名额已满，无法通过' }
    }
  }

  reg.status = status
  saveState(state)
  return { ok: true }
}

/** 班委记录参与 -> 触发积分计算 */
export function recordParticipation(input: {
  activityId: string
  studentId: string
  attended: boolean
  basePoints: number
  recorderId: string
}): { ok: boolean; message?: string } {
  const u = assertRole(input.recorderId, ['MONITOR'])
  if (!u) return { ok: false, message: '仅班委可登记参与' }

  const state = loadState()
  const act = state.activities.find((a) => a.activityId === input.activityId)
  if (!act) return { ok: false, message: '活动不存在' }

  const regOk = state.registrations.some(
    (r) =>
      r.activityId === input.activityId &&
      r.studentId === input.studentId &&
      r.status === 'APPROVED'
  )
  if (!regOk) {
    return { ok: false, message: '该学生尚未通过报名审核' }
  }

  const dup = state.participationRecords.some(
    (p) => p.activityId === input.activityId && p.studentId === input.studentId
  )
  if (dup) {
    return { ok: false, message: '该活动已登记过该学生' }
  }

  const rec: ParticipationRecord = {
    recordId: uid('part'),
    activityId: input.activityId,
    studentId: input.studentId,
    attended: input.attended,
    recordedAt: nowIso(),
    recorderId: input.recorderId,
    basePoints: input.attended ? Math.max(0, Math.min(500, input.basePoints)) : 0,
  }
  state.participationRecords.push(rec)

  if (rec.attended && rec.basePoints > 0) {
    applyPointChange(
      state,
      input.studentId,
      rec.basePoints,
      `活动参与：${act.title}`,
      input.recorderId
    )
  }

  saveState(state)
  return { ok: true }
}

/** 班委手工调整积分 -> 包含积分计算 */
export function managePoints(
  studentId: string,
  delta: number,
  reason: string,
  operatorId: string
): { ok: boolean; message?: string } {
  const u = assertRole(operatorId, ['MONITOR'])
  if (!u) return { ok: false, message: '仅班委可管理积分' }

  if (!reason.trim()) return { ok: false, message: '请填写事由' }

  const state = loadState()
  const target = getUser(state, studentId)
  if (!target || target.role === 'TEACHER') {
    return { ok: false, message: '无效学生' }
  }

  applyPointChange(state, studentId, delta, `班委调整：${reason.trim()}`, operatorId)
  saveState(state)
  return { ok: true }
}

/** QuizControl */
export function getQuestions(): QuizQuestionView[] {
  return loadState().questions.map((q) => ({
    questionId: q.questionId,
    content: q.content,
    options: q.options,
  }))
}

export function submitAnswer(
  questionId: string,
  studentId: string,
  selectedIndex: number
): { ok: boolean; correct?: boolean; points?: number; message?: string } {
  const u = assertRole(studentId, ['STUDENT', 'MONITOR'])
  if (!u) return { ok: false, message: '当前身份不可答题' }

  const state = loadState()
  const q = state.questions.find((x) => x.questionId === questionId)
  if (!q) return { ok: false, message: '题目不存在' }

  const answered = state.answerRecords.some(
    (a) => a.questionId === questionId && a.studentId === studentId
  )
  if (answered) return { ok: false, message: '本题已作答' }

  const correct = selectedIndex === q.answerIndex
  state.answerRecords.push({
    answerRecordId: uid('ans'),
    questionId,
    studentId,
    selectedAnswer: selectedIndex,
    isCorrect: correct,
    answeredAt: nowIso(),
  })

  let points = 0
  if (correct) {
    points = 5
    applyPointChange(state, studentId, points, '知识问答正确', studentId)
  }

  saveState(state)
  return { ok: true, correct, points: correct ? points : 0 }
}

/** RankingCentre：查看排名前刷新 */
export function updateRanking(): RankingEntry[] {
  const state = loadState()
  saveState(state)
  return state.ranking
}

export function getRanking(): RankingEntry[] {
  return updateRanking()
}

/** 个人积分与流水 */
export function getPersonalPoints(studentId: string): {
  total: number
  logs: AppState['pointLogs']
} {
  const state = loadState()
  const acc = state.pointAccounts.find((a) => a.studentId === studentId)
  const logs = state.pointLogs
    .filter((l) => l.studentId === studentId)
    .slice()
    .sort((a, b) => cmpTimeDesc(a.createdAt, b.createdAt))
  return { total: acc != null ? acc.totalPoints : 0, logs }
}

/** WarningContr */
export function getWarningsForStudent(studentId: string): Warning[] {
  return loadState()
    .warnings.filter((w) => w.studentId === studentId)
    .slice()
    .sort((a, b) => cmpTimeDesc(a.createdAt, b.createdAt))
}

export function getWarningListForCounselor(): Warning[] {
  return loadState()
    .warnings.filter((w) => w.status === 'OPEN' || w.status === 'ACKNOWLEDGED')
    .slice()
    .sort((a, b) => cmpTimeDesc(a.createdAt, b.createdAt))
}

export function processWarning(
  warningId: string,
  counselorId: string,
  note: string
): { ok: boolean; message?: string } {
  const u = assertRole(counselorId, ['TEACHER'])
  if (!u) return { ok: false, message: '仅辅导员可处理预警' }

  if (!note.trim()) return { ok: false, message: '请填写处置说明' }

  const state = loadState()
  const w = state.warnings.find((x) => x.warningId === warningId)
  if (!w || w.status === 'RESOLVED') {
    return { ok: false, message: '预警不存在或已关闭' }
  }

  const iv: InterventionRecord = {
    interventionId: uid('iv'),
    warningId,
    counselorId,
    note: note.trim(),
    createdAt: nowIso(),
  }
  state.interventions.push(iv)
  w.status = 'ACKNOWLEDGED'
  saveState(state)
  return { ok: true }
}

/** 辅导员：班级数据 / 表现概览 */
export function getClassMetrics(): {
  studentCount: number
  avgPoints: number
  lowCount: number
  activityCount: number
  pendingRegistrations: number
} {
  const state = loadState()
  const students = state.users.filter((u) => u.role !== 'TEACHER')
  const totals = students.map((s) => {
    const a = state.pointAccounts.find((x) => x.studentId === s.userId)
    return a != null ? a.totalPoints : 0
  })
  const sum = totals.reduce((a, b) => a + b, 0)
  const rule = state.warningRules[0]
  const lowCount = rule
    ? totals.filter((t) => t < rule.minPointThreshold).length
    : 0

  return {
    studentCount: students.length,
    avgPoints: students.length ? Math.round((sum / students.length) * 10) / 10 : 0,
    lowCount,
    activityCount: state.activities.length,
    pendingRegistrations: state.registrations.filter((r) => r.status === 'PENDING')
      .length,
  }
}

export function listStudents(): User[] {
  const state = loadState()
  if (dedupeUsersByStudentNoInState(state)) {
    saveState(state)
  }
  return state.users.filter((u) => u.role !== 'TEACHER')
}

/** 仅辅导员：为本班学生设置或取消班委（MONITOR / STUDENT） */
export function setStudentMonitorByCounselor(
  studentId: string,
  asMonitor: boolean,
  counselorId: string
): { ok: boolean; message?: string } {
  const u = assertRole(counselorId, ['TEACHER'])
  if (!u) {
    return { ok: false, message: '仅辅导员可设置班委' }
  }
  const state = loadState()
  const stu = getUser(state, studentId)
  if (!stu) {
    return { ok: false, message: '学生不存在' }
  }
  if (stu.role === 'TEACHER') {
    return { ok: false, message: '不能修改辅导员' }
  }
  stu.role = asMonitor ? 'MONITOR' : 'STUDENT'
  saveState(state)
  return { ok: true }
}

export function getUserById(userId: string): User | undefined {
  return getUser(loadState(), userId)
}

export function getMyRegistrations(studentId: string): Registration[] {
  return loadState()
    .registrations.filter((r) => r.studentId === studentId)
    .slice()
}

export { syncCloudUserToLocalDemo } from './syncCloudUserLocal'

export function resetDemoData(): void {
  saveState(createEmptyState(), { skipCloudPush: true })
}
