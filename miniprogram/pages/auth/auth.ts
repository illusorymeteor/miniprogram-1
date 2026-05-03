import {
  cloudLogin,
  cloudRegister,
  getStoredCloudUser,
  logoutCloudUser,
  persistCloudUser,
} from '../../services/cloudAuth'
import type { UserRole } from '../../models/types'
import { syncCloudUserToLocalDemo } from '../../services/syncCloudUserLocal'

const LOGIN_PORTAL_KEY = 'authLoginPortal_v1'
type LoginPortal = 'student' | 'teacher'

function readLoginPortal(): LoginPortal {
  try {
    const v = wx.getStorageSync(LOGIN_PORTAL_KEY)
    if (v === 'teacher' || v === 'student') {
      return v
    }
  } catch {
    /* ignore */
  }
  return 'student'
}

function persistLoginPortal(p: LoginPortal): void {
  try {
    wx.setStorageSync(LOGIN_PORTAL_KEY, p)
  } catch {
    /* ignore */
  }
}

function roleMatchesPortal(role: string, portal: LoginPortal): boolean {
  if (portal === 'teacher') {
    return role === 'TEACHER'
  }
  return role === 'STUDENT' || role === 'MONITOR'
}

Page({
  data: {
    demoStudentHint: '',
    demoTeacherHint: '',
    loginPortal: 'student' as LoginPortal,
    showRegister: false,
    studentNoLogin: '',
    password: '',
    regStudentNo: '',
    regRealName: '',
    regPassword: '',
    regPassword2: '',
    loading: false,
    tip: '',
    hasSession: false,
  },
  onLoad() {
    this.setData({
      loginPortal: readLoginPortal(),
    })
    this.refreshSessionFlag()
    void this.loadDemoHintsFromCloud()
  },
  async loadDemoHintsFromCloud() {
    if (!wx.cloud) {
      this.setData({
        demoStudentHint: '请启用云开发后查看账号示例',
        demoTeacherHint: '',
      })
      return
    }
    try {
      const res = await wx.cloud.callFunction({
        name: 'auth',
        data: { action: 'loginHints' },
      })
      const raw = res.result
      if (raw != null && typeof raw === 'object') {
        const r = raw as Record<string, unknown>
        if (r.ok === true) {
          this.setData({
            demoStudentHint: String(r.studentHint != null ? r.studentHint : ''),
            demoTeacherHint: String(r.teacherHint != null ? r.teacherHint : ''),
          })
          return
        }
      }
    } catch {
      /* ignore */
    }
    this.setData({
      demoStudentHint: '请部署云函数 auth 后自动加载账号示例',
      demoTeacherHint: '',
    })
  },
  onShow() {
    this.setData({ loginPortal: readLoginPortal() })
    this.refreshSessionFlag()
  },
  onPortalStudent() {
    this.setData({ loginPortal: 'student', showRegister: false, tip: '' })
    persistLoginPortal('student')
  },
  onPortalTeacher() {
    this.setData({ loginPortal: 'teacher', showRegister: false, tip: '' })
    persistLoginPortal('teacher')
  },
  refreshSessionFlag() {
    const u = getStoredCloudUser()
    this.setData({ hasSession: u != null })
  },
  onStudentNoLogin(e: WechatMiniprogram.Input) {
    this.setData({ studentNoLogin: e.detail.value })
  },
  onPassword(e: WechatMiniprogram.Input) {
    this.setData({ password: e.detail.value })
  },
  onRegStudentNo(e: WechatMiniprogram.Input) {
    this.setData({ regStudentNo: e.detail.value })
  },
  onRegRealName(e: WechatMiniprogram.Input) {
    this.setData({ regRealName: e.detail.value })
  },
  onRegPassword(e: WechatMiniprogram.Input) {
    this.setData({ regPassword: e.detail.value })
  },
  onRegPassword2(e: WechatMiniprogram.Input) {
    this.setData({ regPassword2: e.detail.value })
  },
  onShowRegister() {
    if (this.data.loginPortal !== 'student') {
      wx.showToast({ title: '请切换到学生登录后再注册', icon: 'none' })
      return
    }
    this.setData({ showRegister: true, tip: '' })
  },
  onBackLogin() {
    this.setData({ showRegister: false, tip: '' })
  },
  async onLogin() {
    if (this.data.loading) {
      return
    }
    const studentNo = this.data.studentNoLogin.trim()
    const password = this.data.password
    if (!studentNo || !password) {
      wx.showToast({ title: '请填写学号与密码', icon: 'none' })
      return
    }
    this.setData({ loading: true, tip: '' })
    const r = await cloudLogin({ studentNo, password })
    this.setData({ loading: false })
    if (!r.ok) {
      this.setData({
        tip: r.message != null ? r.message : '登录失败',
      })
      wx.showToast({ title: r.code === 'CALL_FAIL' ? '云函数不可用' : '登录失败', icon: 'none' })
      return
    }
    if (r.code === 'NOT_REGISTERED') {
      if (this.data.loginPortal === 'teacher') {
        wx.showToast({ title: '请使用教师工号或联系管理员', icon: 'none' })
        return
      }
      this.setData({
        showRegister: true,
        tip: r.message != null ? r.message : '请注册',
      })
      wx.showToast({ title: '请先注册', icon: 'none' })
      return
    }
    if (r.code === 'OK' && r.user != null) {
      const portal = this.data.loginPortal
      if (!roleMatchesPortal(r.user.role, portal)) {
        const tip =
          portal === 'teacher'
            ? '当前为教师登录，该账号为学生/班委，请切换「学生登录」'
            : '当前为学生登录，该账号为教师，请切换「教师登录」'
        wx.showToast({ title: tip, icon: 'none' })
        return
      }
      persistLoginPortal(portal)
      syncCloudUserToLocalDemo({
        userId: r.user.userId,
        nickName: r.user.nickName,
        role: r.user.role as UserRole,
        studentNo: r.user.studentNo,
      })
      persistCloudUser(r.user)
      wx.showToast({ title: '欢迎', icon: 'success' })
      wx.reLaunch({ url: '/pages/index/index' })
    }
  },
  async onRegister() {
    if (this.data.loginPortal !== 'student') {
      wx.showToast({ title: '仅学生端可注册', icon: 'none' })
      return
    }
    const studentNo = this.data.regStudentNo.trim()
    const nickName = this.data.regRealName.trim()
    const p1 = this.data.regPassword
    const p2 = this.data.regPassword2
    if (!studentNo || !p1) {
      wx.showToast({ title: '请填写学号与密码', icon: 'none' })
      return
    }
    if (!nickName) {
      wx.showToast({ title: '请填写姓名', icon: 'none' })
      return
    }
    if (p1.length < 4) {
      wx.showToast({ title: '密码至少 4 位', icon: 'none' })
      return
    }
    if (p1 !== p2) {
      wx.showToast({ title: '两次密码不一致', icon: 'none' })
      return
    }
    this.setData({ loading: true })
    const r = await cloudRegister({
      studentNo,
      nickName,
      password: p1,
    })
    this.setData({ loading: false })
    if (!r.ok) {
      wx.showToast({ title: r.message != null ? r.message : '注册失败', icon: 'none' })
      return
    }
    if (r.user != null) {
      syncCloudUserToLocalDemo({
        userId: r.user.userId,
        nickName: r.user.nickName,
        role: r.user.role as UserRole,
        studentNo: r.user.studentNo,
      })
      persistCloudUser(r.user)
      wx.showToast({ title: '注册成功', icon: 'success' })
      wx.reLaunch({ url: '/pages/index/index' })
    }
  },
  onEnterWithSession() {
    if (getStoredCloudUser() == null) {
      this.setData({ hasSession: false })
      wx.showToast({ title: '无本地登录信息', icon: 'none' })
      return
    }
    wx.reLaunch({ url: '/pages/index/index' })
  },
  onClearSession() {
    logoutCloudUser()
    this.setData({ hasSession: false, tip: '已清除本机云登录信息，请重新登录' })
    wx.showToast({ title: '已清除', icon: 'none' })
  },
})
