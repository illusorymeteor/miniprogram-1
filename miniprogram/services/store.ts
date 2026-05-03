import type { AppState } from '../models/types'

const STORAGE_KEY = 'CLASS_POINTS_APP_STATE_V1'

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

/** 本地初始空壳；班级内置用户与活动数据由云端 classSync.seedDefaultIfEmpty 写入后下拉同步 */
export function createEmptyState(): AppState {
  return {
    users: [],
    activities: [],
    registrations: [],
    participationRecords: [],
    questions: [],
    answerRecords: [],
    pointAccounts: [],
    pointLogs: [],
    ranking: [],
    warningRules: [{ ruleId: 'rule_1', minPointThreshold: 20, inactiveDays: 30 }],
    warnings: [],
    interventions: [],
    _cloudUpdatedAt: 0,
  }
}

function computeRanking(state: AppState): AppState['ranking'] {
  const students = state.users.filter((u) => u.role !== 'TEACHER')
  const rows = students
    .map((u) => {
      const acc = state.pointAccounts.find((a) => a.studentId === u.userId)
      return {
        studentId: u.userId,
        totalPoints: acc != null ? acc.totalPoints : 0,
        name: u.name,
      }
    })
    .sort((a, b) => b.totalPoints - a.totalPoints)

  return rows.map((r, i) => ({
    studentId: r.studentId,
    rankNo: i + 1,
    totalPoints: r.totalPoints,
    name: r.name,
  }))
}

/**
 * 读取状态：仅在内存中重算 ranking，不在每次读取时写盘。
 */
export function loadState(): AppState {
  try {
    const raw = wx.getStorageSync(STORAGE_KEY) as string | AppState | undefined
    if (!raw) {
      const empty = createEmptyState()
      saveState(empty, { skipCloudPush: true })
      return empty
    }
    let parsed: AppState
    if (typeof raw === 'string') {
      parsed = JSON.parse(raw) as AppState
    } else {
      parsed = raw as AppState
    }
    parsed.ranking = computeRanking(parsed)
    return parsed
  } catch {
    const empty = createEmptyState()
    saveState(empty, { skipCloudPush: true })
    return empty
  }
}

export interface SaveStateOptions {
  /** 从云端拉取后写本地，不再立刻回推，避免循环 */
  skipCloudPush?: boolean
}

let cloudPushTimer: ReturnType<typeof setTimeout> | null = null
const CLOUD_PUSH_DEBOUNCE_MS = 600

function scheduleCloudPush(): void {
  if (!wx.cloud) {
    return
  }
  if (cloudPushTimer != null) {
    clearTimeout(cloudPushTimer)
  }
  cloudPushTimer = setTimeout(() => {
    cloudPushTimer = null
    const snap = loadState()
    wx.cloud
      .callFunction({
        name: 'classSync',
        data: { action: 'push', payload: snap },
      })
      .then((res) => {
        const r = res.result as Record<string, unknown>
        if (r && r.ok === true && r.serverUpdatedAt != null) {
          const cur = loadState()
          cur._cloudUpdatedAt = Number(r.serverUpdatedAt)
          wx.setStorageSync(STORAGE_KEY, JSON.stringify(cur))
        }
      })
      .catch(() => {})
  }, CLOUD_PUSH_DEBOUNCE_MS)
}

/**
 * 写本地 Storage；默认防抖上传到云集合 class_state（班委活动、报名、积分等整包同步）。
 */
export function saveState(state: AppState, options?: SaveStateOptions): void {
  state.ranking = computeRanking(state)
  if (options == null || options.skipCloudPush !== true) {
    state._cloudUpdatedAt = Date.now()
  }
  wx.setStorageSync(STORAGE_KEY, JSON.stringify(state))
  if (options != null && options.skipCloudPush === true) {
    return
  }
  scheduleCloudPush()
}

export { uid }
