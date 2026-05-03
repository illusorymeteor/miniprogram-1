import { hydrateClassStateFromCloud } from '../../services/cloudClassState'
import { getStoredCloudUser, logoutCloudUser } from '../../services/cloudAuth'

type CloudBanner = {
  studentNo: string
  nickName: string
  userId: string
  role: string
}

Page({
  data: {
    title: '班级建设积分小程序',
    cloudUser: null as CloudBanner | null,
  },
  onShow() {
    const u = getStoredCloudUser()
    this.setData({
      cloudUser:
        u != null
          ? {
              studentNo: u.studentNo != null && u.studentNo !== '' ? u.studentNo : '—',
              nickName: u.nickName,
              userId: u.userId,
              role: u.role,
            }
          : null,
    })
  },
  goMyDesk() {
    const u = getStoredCloudUser()
    if (u == null) {
      wx.showToast({ title: '请先完成云登录', icon: 'none' })
      return
    }
    if (u.role === 'TEACHER') {
      wx.navigateTo({
        url: '/pages/counselor/counselor?userId=' + encodeURIComponent(u.userId),
      })
      return
    }
    if (u.role === 'MONITOR') {
      wx.navigateTo({
        url: '/pages/committee/committee?userId=' + encodeURIComponent(u.userId),
      })
      return
    }
    wx.navigateTo({
      url: '/pages/student/student?userId=' + encodeURIComponent(u.userId),
    })
  },
  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' })
  },
  onLogoutCloud() {
    wx.showModal({
      title: '退出云账号',
      content: '清除本机云登录信息（本地班级数据仍保留）',
      success: (res) => {
        if (res.confirm) {
          logoutCloudUser()
          this.setData({ cloudUser: null })
          wx.reLaunch({ url: '/pages/auth/auth' })
        }
      },
    })
  },
  async onCloudClassSync() {
    if (!wx.cloud) {
      wx.showToast({ title: '未启用云开发', icon: 'none' })
      return
    }
    wx.showLoading({ title: '同步班级数据' })
    try {
      await hydrateClassStateFromCloud()
      wx.showToast({ title: '已同步', icon: 'success' })
    } catch {
      wx.showToast({ title: '同步失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },
  goLogs() {
    wx.navigateTo({ url: '/pages/logs/logs' })
  },
})
