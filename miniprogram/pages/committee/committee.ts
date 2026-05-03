import type { Activity, Registration, User } from '../../models/types'
import { resolveUserIdFromQueryOrCloud } from '../../services/cloudAuth'
import * as Core from '../../services/classPointsCore'

type PendingRow = Registration & { activityTitle: string; studentName: string }

const PLACE_OPTIONS = [
  '教学楼 A101',
  '教学楼 B201',
  '图书馆前广场',
  '报告厅',
  '体育场',
  '学生活动中心',
]

function pad2(n: number): string {
  return (n < 10 ? '0' : '') + n
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

Page({
  data: {
    userId: '',
    activities: [] as Activity[],
    activityLabels: [] as string[],
    activityIndex: 0,
    students: [] as User[],
    studentLabels: [] as string[],
    studentIndex: 0,
    attended: true,
    basePoints: '5',
    pending: [] as PendingRow[],
    pubTitle: '',
    placeOptions: PLACE_OPTIONS,
    placeIndex: 0,
    pubDate: '',
    pubDateStart: '',
    pubTimeOnly: '18:00',
    pubQuota: '30',
    mpStudentIndex: 0,
    mpDelta: '2',
    mpReason: '',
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
    this.initPublishPickers()
    this.refresh()
  },
  onShow() {
    this.refresh()
  },
  initPublishPickers() {
    const now = new Date()
    const start = ymd(now)
    const fut = new Date(now.getTime() + 4 * 86400000)
    this.setData({
      pubDateStart: start,
      pubDate: ymd(fut),
      pubTimeOnly: '18:00',
    })
  },
  refresh() {
    const activities = Core.getActivityList()
    const students = Core.listStudents()
    const pendingRegs = Core.listPendingRegistrations()
    const pending: PendingRow[] = pendingRegs.map((r) => {
      const act = activities.find((a) => a.activityId === r.activityId)
      const stu = Core.getUserById(r.studentId)
      return {
        ...r,
        activityTitle: act != null ? act.title : '',
        studentName: stu != null ? stu.name : r.studentId,
      }
    })
    this.setData({
      activities,
      activityLabels: activities.map((a) => a.title),
      students,
      studentLabels: students.map((s) => s.name),
      pending,
    })
  },
  onPickActivity(e: WechatMiniprogram.PickerChange) {
    this.setData({ activityIndex: Number(e.detail.value) })
  },
  onPickStudent(e: WechatMiniprogram.PickerChange) {
    this.setData({ studentIndex: Number(e.detail.value) })
  },
  onPickMpStudent(e: WechatMiniprogram.PickerChange) {
    this.setData({ mpStudentIndex: Number(e.detail.value) })
  },
  onToggleAttend(e: WechatMiniprogram.SwitchChange) {
    this.setData({ attended: e.detail.value })
  },
  onBasePts(e: WechatMiniprogram.Input) {
    this.setData({ basePoints: e.detail.value })
  },
  onPubTitle(e: WechatMiniprogram.Input) {
    this.setData({ pubTitle: e.detail.value })
  },
  onPickPlaceIdx(e: WechatMiniprogram.PickerChange) {
    this.setData({ placeIndex: Number(e.detail.value) })
  },
  onPickPubDate(e: WechatMiniprogram.PickerChange) {
    this.setData({ pubDate: e.detail.value })
  },
  onPickPubTime(e: WechatMiniprogram.PickerChange) {
    this.setData({ pubTimeOnly: e.detail.value })
  },
  onPubQuota(e: WechatMiniprogram.Input) {
    this.setData({ pubQuota: e.detail.value })
  },
  onMpDelta(e: WechatMiniprogram.Input) {
    this.setData({ mpDelta: e.detail.value })
  },
  onMpReason(e: WechatMiniprogram.Input) {
    this.setData({ mpReason: e.detail.value })
  },
  onPublish() {
    const title = this.data.pubTitle.trim()
    const place = this.data.placeOptions[this.data.placeIndex]
    const quota = parseInt(this.data.pubQuota, 10)
    const timeStr = `${this.data.pubDate} ${this.data.pubTimeOnly}:00`
    if (!title) {
      wx.showToast({ title: '请填写活动标题', icon: 'none' })
      return
    }
    const res = Core.publishActivity(
      {
        title,
        time: timeStr,
        place: place != null ? place : '',
        quota: Number.isFinite(quota) ? quota : 0,
      },
      this.data.userId
    )
    if (!res.ok) {
      wx.showToast({ title: res.message != null ? res.message : '失败', icon: 'none' })
      return
    }
    wx.showToast({ title: '已发布', icon: 'success' })
    this.setData({ pubTitle: '', pubQuota: '30', placeIndex: 0 })
    this.initPublishPickers()
    this.refresh()
  },
  onAudit(e: WechatMiniprogram.TouchEvent) {
    const id = e.currentTarget.dataset.id as string
    const ok = e.currentTarget.dataset.ok === '1'
    const res = Core.auditRegistration(id, ok ? 'APPROVED' : 'REJECTED', this.data.userId)
    if (!res.ok) {
      wx.showToast({ title: res.message != null ? res.message : '失败', icon: 'none' })
      return
    }
    wx.showToast({ title: '已处理', icon: 'success' })
    this.refresh()
  },
  onRecordPart() {
    const { activities, activityIndex, students, studentIndex, attended, basePoints, userId } =
      this.data
    const act = activities[activityIndex]
    const stu = students[studentIndex]
    if (!act || !stu) {
      wx.showToast({ title: '请选择活动与学生', icon: 'none' })
      return
    }
    const pts = parseInt(basePoints, 10)
    const res = Core.recordParticipation({
      activityId: act.activityId,
      studentId: stu.userId,
      attended,
      basePoints: Number.isFinite(pts) ? pts : 0,
      recorderId: userId,
    })
    if (!res.ok) {
      wx.showToast({ title: res.message != null ? res.message : '失败', icon: 'none' })
      return
    }
    wx.showToast({ title: '已登记并计分', icon: 'success' })
    this.refresh()
  },
  onManagePoints() {
    const { students, mpStudentIndex, mpDelta, mpReason, userId } = this.data
    const stu = students[mpStudentIndex]
    if (!stu) {
      wx.showToast({ title: '请选择学生', icon: 'none' })
      return
    }
    const delta = parseInt(mpDelta, 10)
    if (!Number.isFinite(delta) || delta === 0) {
      wx.showToast({ title: '积分变化需为非 0 整数', icon: 'none' })
      return
    }
    const res = Core.managePoints(stu.userId, delta, mpReason, userId)
    if (!res.ok) {
      wx.showToast({ title: res.message != null ? res.message : '失败', icon: 'none' })
      return
    }
    wx.showToast({ title: '已调整', icon: 'success' })
    this.setData({ mpReason: '' })
    this.refresh()
  },
})
