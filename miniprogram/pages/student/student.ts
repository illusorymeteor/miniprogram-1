import type { Activity, PointLog, RankingEntry, Warning } from '../../models/types'
import { resolveUserIdFromQueryOrCloud } from '../../services/cloudAuth'
import * as Core from '../../services/classPointsCore'

type ActivityView = Activity & { regStatus?: string; canSignUp: boolean }

Page({
  data: {
    userId: '',
    userName: '',
    activities: [] as ActivityView[],
    totalPoints: 0,
    logs: [] as PointLog[],
    ranking: [] as RankingEntry[],
    questions: [] as Core.QuizQuestionView[],
    warnings: [] as Warning[],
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
    this.refreshAll()
  },
  onShow() {
    this.refreshAll()
  },
  refreshAll() {
    const { userId } = this.data
    const u = Core.getUserById(userId)
    const acts = Core.getActivityList()
    const myRegs = Core.getMyRegistrations(userId)
    const activities = acts.map((a) => {
      const r = myRegs.find((x) => x.activityId === a.activityId)
      let canSignUp = !r
      let regStatus: string | undefined
      if (r) {
        regStatus =
          r.status === 'PENDING' ? '待审核' : r.status === 'APPROVED' ? '已通过' : '已驳回'
        canSignUp = false
      }
      return { ...a, regStatus, canSignUp }
    })

    const { total, logs } = Core.getPersonalPoints(userId)
    const ranking = Core.getRanking()
    const questions = Core.getQuestions()
    const warnings = Core.getWarningsForStudent(userId)

    this.setData({
      userName: u != null ? u.name : '同学',
      activities,
      totalPoints: total,
      logs,
      ranking,
      questions,
      warnings,
    })
  },
  onPullRanking() {
    const ranking = Core.updateRanking()
    this.setData({ ranking })
    wx.showToast({ title: '排名已更新', icon: 'none' })
  },
  onSignUp(e: WechatMiniprogram.TouchEvent) {
    const activityId = e.currentTarget.dataset.id as string
    const res = Core.signUpActivity(activityId, this.data.userId)
    if (!res.ok) {
      wx.showToast({ title: res.message != null ? res.message : '失败', icon: 'none' })
      return
    }
    wx.showToast({ title: '报名已提交', icon: 'success' })
    this.refreshAll()
  },
  onPickAnswer(e: WechatMiniprogram.TouchEvent) {
    const questionId = e.currentTarget.dataset.qid as string
    const index = Number(e.currentTarget.dataset.idx)
    const r = Core.submitAnswer(questionId, this.data.userId, index)
    if (!r.ok) {
      wx.showToast({ title: r.message != null ? r.message : '失败', icon: 'none' })
      return
    }
    wx.showToast({
      title: r.correct ? `正确 +${r.points != null ? r.points : 0} 分` : '回答错误',
      icon: 'none',
    })
    this.refreshAll()
  },
})
