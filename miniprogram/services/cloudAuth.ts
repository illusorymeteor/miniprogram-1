export type CloudRole = 'STUDENT' | 'MONITOR' | 'TEACHER'

/** 云登录用户：以学号为主键，姓名为注册时写入的 nickName */
export interface CloudUserProfile {
  userId: string
  studentNo: string
  nickName: string
  role: CloudRole
  createdAt?: string
}

const STORAGE_KEY = 'cloudUserProfile_v1'

function parseResult(res: WechatMiniprogram.Cloud.CallFunctionResult): Record<string, unknown> {
  const raw = res.result
  if (raw != null && typeof raw === 'object') {
    return raw as Record<string, unknown>
  }
  return {}
}

export function getStoredCloudUser(): CloudUserProfile | null {
  try {
    const s = wx.getStorageSync(STORAGE_KEY)
    if (!s) {
      return null
    }
    if (typeof s === 'string') {
      return JSON.parse(s) as CloudUserProfile
    }
    return s as CloudUserProfile
  } catch {
    return null
  }
}

/** 页面路由：优先 URL 的 userId，否则用当前云登录用户 */
export function resolveUserIdFromQueryOrCloud(
  query: Record<string, string | undefined>,
): string | null {
  const q = query.userId
  if (typeof q === 'string' && q.trim() !== '') {
    return q.trim()
  }
  const u = getStoredCloudUser()
  return u != null && u.userId.trim() !== '' ? u.userId : null
}

export function setStoredCloudUser(u: CloudUserProfile | null): void {
  if (u == null) {
    wx.removeStorageSync(STORAGE_KEY)
    return
  }
  wx.setStorageSync(STORAGE_KEY, u)
}

function pickRole(v: unknown): CloudRole {
  if (v === 'MONITOR' || v === 'TEACHER' || v === 'STUDENT') {
    return v
  }
  return 'STUDENT'
}

function toProfile(row: Record<string, unknown>): CloudUserProfile {
  return {
    userId: String(row.userId != null ? row.userId : ''),
    studentNo: String(row.studentNo != null ? row.studentNo : ''),
    nickName: String(row.nickName != null ? row.nickName : ''),
    role: pickRole(row.role),
    createdAt: row.createdAt != null ? String(row.createdAt) : undefined,
  }
}

function fixProfile(p: CloudUserProfile): CloudUserProfile {
  if (p.studentNo === 'undefined' || p.studentNo === 'null') {
    return { ...p, studentNo: '' }
  }
  return p
}

export async function cloudLogin(payload: {
  studentNo: string
  password: string
}): Promise<{
  ok: boolean
  code: string
  user?: CloudUserProfile
  message?: string
}> {
  if (!wx.cloud) {
    return { ok: false, code: 'NO_CLOUD', message: '当前基础库不支持云开发' }
  }
  try {
    const res = await wx.cloud.callFunction({
      name: 'auth',
      data: {
        action: 'login',
        studentNo: payload.studentNo,
        password: payload.password,
      },
    })
    const r = parseResult(res)
    const ok = r.ok === true
    const code = String(r.code != null ? r.code : '')
    if (!ok) {
      return {
        ok: false,
        code: code || 'FAIL',
        message: String(r.message != null ? r.message : '登录失败'),
      }
    }
    if (code === 'NOT_REGISTERED') {
      return { ok: true, code: 'NOT_REGISTERED', message: String(r.message != null ? r.message : '') }
    }
    if (code === 'OK' && r.user != null && typeof r.user === 'object') {
      const user = fixProfile(toProfile(r.user as Record<string, unknown>))
      return { ok: true, code: 'OK', user }
    }
    return { ok: false, code: 'BAD_RESPONSE', message: '云函数返回异常' }
  } catch (e) {
    const msg = e instanceof Error ? e.message : '请部署云函数 auth'
    return { ok: false, code: 'CALL_FAIL', message: msg }
  }
}

export async function cloudRegister(payload: {
  studentNo: string
  nickName: string
  password: string
}): Promise<{
  ok: boolean
  code: string
  user?: CloudUserProfile
  message?: string
}> {
  if (!wx.cloud) {
    return { ok: false, code: 'NO_CLOUD', message: '当前基础库不支持云开发' }
  }
  try {
    const res = await wx.cloud.callFunction({
      name: 'auth',
      data: {
        action: 'register',
        studentNo: payload.studentNo,
        nickName: payload.nickName,
        password: payload.password,
      },
    })
    const r = parseResult(res)
    const ok = r.ok === true
    const code = String(r.code != null ? r.code : '')
    if (!ok) {
      return {
        ok: false,
        code: code || 'FAIL',
        message: String(r.message != null ? r.message : '注册失败'),
      }
    }
    if (code === 'OK' && r.user != null && typeof r.user === 'object') {
      const user = fixProfile(toProfile(r.user as Record<string, unknown>))
      return { ok: true, code: 'OK', user }
    }
    return { ok: false, code: 'BAD_RESPONSE', message: '云函数返回异常' }
  } catch (e) {
    const msg = e instanceof Error ? e.message : '请部署云函数 auth'
    return { ok: false, code: 'CALL_FAIL', message: msg }
  }
}

export function logoutCloudUser(): void {
  setStoredCloudUser(null)
  const app = getApp<IAppOption>()
  if (app && app.globalData) {
    app.globalData.cloudUser = undefined
  }
}

export function persistCloudUser(u: CloudUserProfile): void {
  setStoredCloudUser(u)
  const app = getApp<IAppOption>()
  if (app && app.globalData) {
    app.globalData.cloudUser = u
  }
}
