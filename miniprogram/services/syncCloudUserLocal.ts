/**
 * 仅依赖 store，供登录页等首屏引用，避免整包拉取 classPointsCore。
 */
import type { AppState, User, UserRole } from '../models/types'
import { loadState, saveState } from './store'

function normStudentNo(s: string): string {
  return String(s || '')
    .trim()
    .toUpperCase()
}

function normName(s: string): string {
  return String(s || '').trim()
}

function hasStudentNo(u: User): boolean {
  return u.studentNo != null && String(u.studentNo).trim() !== ''
}

/** 将班级数据里旧 userId 全部替换为云登录 userId（同学号合并时用） */
function migrateUserIds(state: AppState, fromId: string, toId: string): void {
  if (fromId === toId) {
    return
  }
  for (const a of state.activities) {
    if (a.publisherId === fromId) {
      a.publisherId = toId
    }
  }
  for (const r of state.registrations) {
    if (r.studentId === fromId) {
      r.studentId = toId
    }
  }
  for (const p of state.participationRecords) {
    if (p.studentId === fromId) {
      p.studentId = toId
    }
    if (p.recorderId === fromId) {
      p.recorderId = toId
    }
  }
  for (const ar of state.answerRecords) {
    if (ar.studentId === fromId) {
      ar.studentId = toId
    }
  }
  const accFrom = state.pointAccounts.find((x) => x.studentId === fromId)
  const accTo = state.pointAccounts.find((x) => x.studentId === toId)
  if (accFrom != null && accTo != null && accFrom !== accTo) {
    accTo.totalPoints += accFrom.totalPoints
    state.pointAccounts = state.pointAccounts.filter((x) => x.studentId !== fromId)
  } else if (accFrom != null && accTo == null) {
    accFrom.studentId = toId
    accFrom.accountId = `acc_${toId}`
  }
  for (const l of state.pointLogs) {
    if (l.studentId === fromId) {
      l.studentId = toId
    }
    if (l.accountId === `acc_${fromId}`) {
      l.accountId = `acc_${toId}`
    }
  }
  for (const w of state.warnings) {
    if (w.studentId === fromId) {
      w.studentId = toId
    }
  }
  for (const iv of state.interventions) {
    if (iv.counselorId === fromId) {
      iv.counselorId = toId
    }
  }
}

/**
 * 合并班级 users 重复行：先按学号，再按「同角色 + 同名」且学号不互相矛盾（全空或至多一种学号）。
 * @returns 是否删除了用户行（有变更则应 saveState）
 */
export function dedupeUsersByStudentNoInState(state: AppState): boolean {
  let changed = false
  const groups = new Map<string, User[]>()
  for (const u of state.users) {
    const raw = u.studentNo
    if (raw == null || String(raw).trim() === '') {
      continue
    }
    const k = normStudentNo(String(raw))
    const arr = groups.get(k)
    if (arr != null) {
      arr.push(u)
    } else {
      groups.set(k, [u])
    }
  }
  for (const arr of groups.values()) {
    if (arr.length < 2) {
      continue
    }
    arr.sort((a, b) => {
      const ac = a.userId.includes('cloud') ? 1 : 0
      const bc = b.userId.includes('cloud') ? 1 : 0
      if (bc !== ac) {
        return bc - ac
      }
      return b.userId.localeCompare(a.userId)
    })
    const keep = arr[0]
    for (let i = 1; i < arr.length; i++) {
      const drop = arr[i]
      migrateUserIds(state, drop.userId, keep.userId)
      state.users = state.users.filter((x) => x.userId !== drop.userId)
      changed = true
    }
  }

  const byNameRole = new Map<string, User[]>()
  for (const u of state.users) {
    if (u.role === 'TEACHER') {
      continue
    }
    const k = `${u.role}|${normName(u.name)}`
    const arr = byNameRole.get(k)
    if (arr != null) {
      arr.push(u)
    } else {
      byNameRole.set(k, [u])
    }
  }
  for (const arr of byNameRole.values()) {
    if (arr.length < 2) {
      continue
    }
    const nonempty = new Set(
      arr
        .filter(hasStudentNo)
        .map((u) => normStudentNo(String(u.studentNo))),
    )
    if (nonempty.size > 1) {
      continue
    }
    arr.sort((a, b) => {
      const ha = hasStudentNo(a) ? 1 : 0
      const hb = hasStudentNo(b) ? 1 : 0
      if (hb !== ha) {
        return hb - ha
      }
      const ac = a.userId.includes('cloud') ? 1 : 0
      const bc = b.userId.includes('cloud') ? 1 : 0
      if (bc !== ac) {
        return bc - ac
      }
      return b.userId.localeCompare(a.userId)
    })
    const keep = arr[0]
    if (nonempty.size === 1) {
      const onlySn = [...nonempty][0]
      if (!hasStudentNo(keep)) {
        keep.studentNo = onlySn
      }
    }
    for (let i = 1; i < arr.length; i++) {
      const drop = arr[i]
      migrateUserIds(state, drop.userId, keep.userId)
      state.users = state.users.filter((x) => x.userId !== drop.userId)
      changed = true
    }
  }

  return changed
}

/**
 * 把云登录用户写入本地班级 users。
 * 若本地已有相同学号（如种子数据 u_stu_1 与云账号同学号），则合并为一条并迁移引用，避免出现两个同名学生。
 * @returns 写入后应使用的 userId（与 persistCloudUser 一致）
 */
export function syncCloudUserToLocalDemo(profile: {
  userId: string
  nickName: string
  role: UserRole
  studentNo?: string
}): string {
  const state = loadState()
  const sn = profile.studentNo != null && profile.studentNo !== '' ? normStudentNo(profile.studentNo) : ''

  const byId = state.users.find((u) => u.userId === profile.userId)
  if (byId != null) {
    byId.name = profile.nickName
    byId.role = profile.role
    if (sn) {
      byId.studentNo = sn
    }
    dedupeUsersByStudentNoInState(state)
    saveState(state)
    return profile.userId
  }

  if (sn) {
    let byNo = state.users.find(
      (u) => u.studentNo != null && normStudentNo(String(u.studentNo)) === sn,
    )
    if (byNo == null && profile.role === 'STUDENT') {
      byNo = state.users.find(
        (u) =>
          u.role === 'STUDENT' &&
          (u.studentNo == null || String(u.studentNo).trim() === '') &&
          u.name.trim() === profile.nickName.trim(),
      )
    }
    if (byNo != null && byNo.userId !== profile.userId) {
      migrateUserIds(state, byNo.userId, profile.userId)
      byNo.userId = profile.userId
      byNo.name = profile.nickName
      byNo.role = profile.role
      byNo.studentNo = sn
      byNo.openid = 'cloud'
      dedupeUsersByStudentNoInState(state)
      saveState(state)
      return profile.userId
    }
  }

  const newUser: User = {
    userId: profile.userId,
    openid: 'cloud',
    name: profile.nickName,
    role: profile.role,
    ...(sn !== '' ? { studentNo: sn } : {}),
  }
  state.users.push(newUser)
  if (profile.role !== 'TEACHER') {
    state.pointAccounts.push({
      accountId: `acc_${profile.userId}`,
      studentId: profile.userId,
      totalPoints: 0,
    })
  }
  dedupeUsersByStudentNoInState(state)
  saveState(state)
  return profile.userId
}
