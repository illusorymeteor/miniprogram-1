// app.ts
import { CLOUD_ENV_ID } from './config/cloud'
import { hydrateClassStateFromCloud } from './services/cloudClassState'
import { getStoredCloudUser } from './services/cloudAuth'
import { loadState } from './services/store'

const LOGS_CAP = 80

App<IAppOption>({
  globalData: {},
  onLaunch() {
    const stored = getStoredCloudUser()
    if (stored != null) {
      this.globalData.cloudUser = stored
    }

    setTimeout(() => {
      loadState()
      if (!wx.cloud) {
        return
      }
      try {
        const opts: { traceUser: boolean; env?: string } = {
          traceUser: true,
        }
        if (CLOUD_ENV_ID) {
          opts.env = CLOUD_ENV_ID
        } else {
          console.warn(
            '[云开发] 未配置 CLOUD_ENV_ID（miniprogram/config/cloud.ts）。若 callFunction 报 -501000，请填写环境 ID 或在云开发控制台绑定默认环境。'
          )
        }
        wx.cloud.init(opts)
      } catch (e) {
        console.warn('wx.cloud.init failed', e)
      }
      void hydrateClassStateFromCloud()
    }, 0)

    const logs = (wx.getStorageSync('logs') || []) as number[]
    logs.unshift(Date.now())
    if (logs.length > LOGS_CAP) {
      logs.length = LOGS_CAP
    }
    wx.setStorageSync('logs', logs)

    wx.login({
      success: (res) => {
        console.log(res.code)
      },
    })
  },
})
