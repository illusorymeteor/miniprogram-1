/// <reference path="./types/index.d.ts" />

/** 与 miniprogram/services/cloudAuth 中 CloudUserProfile 一致 */
interface CloudUserProfileLite {
  userId: string
  studentNo: string
  nickName: string
  role: 'STUDENT' | 'MONITOR' | 'TEACHER'
  createdAt?: string
}

interface IAppOption {
  globalData: {
    userInfo?: WechatMiniprogram.UserInfo
    cloudUser?: CloudUserProfileLite
  }
  userInfoReadyCallback?: WechatMiniprogram.GetUserInfoSuccessCallback
}