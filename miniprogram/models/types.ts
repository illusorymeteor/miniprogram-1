/** 实体与枚举：对齐类图（User/Activity/积分/预警等） */

export type UserRole = 'STUDENT' | 'MONITOR' | 'TEACHER'

export type RegistrationStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export type WarningStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'

export type WarningType = 'LOW_POINTS' | 'INACTIVE'

export interface User {
  userId: string
  openid: string
  name: string
  role: UserRole
  /** 学号（与云 users.studentNo 对齐，用于合并种子用户与云登录，避免重复展示） */
  studentNo?: string
}

export interface Activity {
  activityId: string
  title: string
  time: string
  place: string
  quota: number
  publisherId: string
  createdAt: string
}

export interface Registration {
  registrationId: string
  activityId: string
  studentId: string
  registerTime: string
  status: RegistrationStatus
  remark?: string
}

export interface ParticipationRecord {
  recordId: string
  activityId: string
  studentId: string
  attended: boolean
  recordedAt: string
  recorderId: string
  /** 班委登记的本次参与积分（可 0） */
  basePoints: number
}

export interface Question {
  questionId: string
  content: string
  options: string[]
  answerIndex: number
}

export interface AnswerRecord {
  answerRecordId: string
  questionId: string
  studentId: string
  selectedAnswer: number
  isCorrect: boolean
  answeredAt: string
}

export interface PointAccount {
  accountId: string
  studentId: string
  totalPoints: number
}

export interface PointLog {
  logId: string
  accountId: string
  studentId: string
  pointChange: number
  reason: string
  createdAt: string
}

export interface RankingEntry {
  studentId: string
  rankNo: number
  totalPoints: number
  name: string
}

export interface WarningRule {
  ruleId: string
  minPointThreshold: number
  inactiveDays: number
}

export interface Warning {
  warningId: string
  studentId: string
  warningType: WarningType
  status: WarningStatus
  message: string
  createdAt: string
}

export interface InterventionRecord {
  interventionId: string
  warningId: string
  counselorId: string
  note: string
  createdAt: string
}

export interface AppState {
  users: User[]
  activities: Activity[]
  registrations: Registration[]
  participationRecords: ParticipationRecord[]
  questions: Question[]
  answerRecords: AnswerRecord[]
  pointAccounts: PointAccount[]
  pointLogs: PointLog[]
  ranking: RankingEntry[]
  warningRules: WarningRule[]
  warnings: Warning[]
  interventions: InterventionRecord[]
  /** 与云库 class_state 同步的版本时间戳（毫秒） */
  _cloudUpdatedAt?: number
}
