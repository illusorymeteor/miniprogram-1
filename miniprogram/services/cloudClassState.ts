/**
 * 将本地班级状态与云数据库 class_state 同步（活动、报名、参与、积分、预警等）。
 */
import type { AppState } from '../models/types'
import { dedupeUsersByStudentNoInState } from './syncCloudUserLocal'
import { loadState, saveState } from './store'

function parsePullResult(res: WechatMiniprogram.Cloud.CallFunctionResult): Record<string, unknown> {
  const raw = res.result
  if (raw != null && typeof raw === 'object') {
    return raw as Record<string, unknown>
  }
  return {}
}

function applyServerTsFromPush(res: WechatMiniprogram.Cloud.CallFunctionResult): void {
  const r = parsePullResult(res)
  if (r.ok !== true || r.serverUpdatedAt == null) {
    return
  }
  const cur = loadState()
  cur._cloudUpdatedAt = Number(r.serverUpdatedAt)
  saveState(cur, { skipCloudPush: true })
}

/** 启动时拉云；若 class_state 尚无数据则云函数写入默认班级包再下拉；若云端更新则覆盖本地。 */
export async function hydrateClassStateFromCloud(): Promise<void> {
  if (!wx.cloud) {
    return
  }
  try {
    const res = await wx.cloud.callFunction({
      name: 'classSync',
      data: { action: 'pull' },
    })
    const r = parsePullResult(res)
    if (r.ok !== true) {
      return
    }
    const local = loadState()
    const localTs = local._cloudUpdatedAt != null ? local._cloudUpdatedAt : 0

    if (r.exists !== true) {
      await wx.cloud.callFunction({
        name: 'classSync',
        data: { action: 'seedDefaultIfEmpty' },
      })
      const pull2 = await wx.cloud.callFunction({
        name: 'classSync',
        data: { action: 'pull' },
      })
      const r2 = parsePullResult(pull2)
      if (r2.ok === true && r2.exists === true && r2.payload != null && typeof r2.payload === 'object') {
        const payload = r2.payload as AppState
        payload._cloudUpdatedAt = Number(r2.updatedAt != null ? r2.updatedAt : 0)
        dedupeUsersByStudentNoInState(payload)
        saveState(payload, { skipCloudPush: true })
      }
      return
    }

    const remoteTs = Number(r.updatedAt != null ? r.updatedAt : 0)
    if (remoteTs >= localTs) {
      const payload = r.payload as AppState
      if (payload != null && typeof payload === 'object') {
        payload._cloudUpdatedAt = remoteTs
        dedupeUsersByStudentNoInState(payload)
        saveState(payload, { skipCloudPush: true })
      }
    } else {
      dedupeUsersByStudentNoInState(local)
      saveState(local, { skipCloudPush: true })
      const pushRes = await wx.cloud.callFunction({
        name: 'classSync',
        data: { action: 'push', payload: loadState() },
      })
      applyServerTsFromPush(pushRes)
    }
  } catch (e) {
    console.warn('[classSync] hydrate failed', e)
  }
}
