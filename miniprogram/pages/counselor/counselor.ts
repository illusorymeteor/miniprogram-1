import type { Warning } from '../../models/types'
import { resolveUserIdFromQueryOrCloud } from '../../services/cloudAuth'
import * as Core from '../../services/classPointsCore'

type WarnView = Warning & { studentName: string }

type RosterRow = {
  userId: string
  name: string
  role: string
  isMonitor: boolean
}

Page({
  data: {
    userId: '',
    metrics: {
      studentCount: 0,
      avgPoints: 0,
      lowCount: 0,
      activityCount: 0,
      pendingRegistrations: 0,
    },
    warnings: [] as WarnView[],
    warnIndex: 0,
    warnLabels: [] as string[],
    note: '',
    roster: [] as RosterRow[],
  },
  onLoad(query: Record<string, string | undefined>) {
    const userId = resolveUserIdFromQueryOrCloud(query)
    if (userId == null) {
      wx.showToast({ title: '请先云登录后从首页进入', icon: 'none' })
      setTimeout(() => {
        wx.navigateBack({
          fail: () => {
            wx.reLaunch({ url: '/pages/index/index' })
          },
        })
      }, 1600)
      return
    }
    this.setData({ userId })
    this.refresh()
  },
  onShow() {
    this.refresh()
  },
  refresh() {
    const metrics = Core.getClassMetrics()
    const raw = Core.getWarningListForCounselor()
    const warnings: WarnView[] = raw.map((w) => {
      const s = Core.getUserById(w.studentId)
      return {
        ...w,
        studentName: s != null ? s.name : w.studentId,
      }
    })
    const warnLabels = warnings.map(
      (w) => `${w.studentName} · ${w.warningType} · ${w.status}`
    )
    const roster: RosterRow[] = Core.listStudents().map((u) => ({
      userId: u.userId,
      name: u.name,
      role: u.role,
      isMonitor: u.role === 'MONITOR',
    }))
    this.setData({
      metrics,
      warnings,
      warnLabels,
      warnIndex: 0,
      roster,
    })
  },
  onPickWarn(e: WechatMiniprogram.PickerChange) {
    this.setData({ warnIndex: Number(e.detail.value) })
  },
  onNote(e: WechatMiniprogram.Input) {
    this.setData({ note: e.detail.value })
  },
  onToggleCounselorMonitor(e: WechatMiniprogram.SwitchChange) {
    const userId = e.currentTarget.dataset.uid as string
    const asMonitor = e.detail.value
    const res = Core.setStudentMonitorByCounselor(userId, asMonitor, this.data.userId)
    if (!res.ok) {
      wx.showToast({ title: res.message != null ? res.message : '失败', icon: 'none' })
      this.refresh()
      return
    }
    wx.showToast({ title: asMonitor ? '已设为班委' : '已改为学生', icon: 'success' })
    this.refresh()
  },
  onProcess() {
    const { warnings, warnIndex, note, userId } = this.data
    const w = warnings[warnIndex]
    if (!w) {
      wx.showToast({ title: '暂无预警', icon: 'none' })
      return
    }
    const res = Core.processWarning(w.warningId, userId, note)
    if (!res.ok) {
      wx.showToast({ title: res.message != null ? res.message : '失败', icon: 'none' })
      return
    }
    wx.showToast({ title: '已记录处置', icon: 'success' })
    this.setData({ note: '' })
    this.refresh()
  },
})
