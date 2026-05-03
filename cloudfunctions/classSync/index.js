/**
 * 班级数据云同步：单文档 class_state/default 存整包 AppState。
 * 默认班级示例数据仅在本云函数内生成并写入云端，不在小程序包内预置用户列表。
 */
const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

const db = cloud.database()
var COL = 'class_state'
var DOC_ID = 'default'

function computeRanking(state) {
  var students = state.users.filter(function (u) {
    return u.role !== 'TEACHER'
  })
  var rows = students
    .map(function (u) {
      var acc = state.pointAccounts.find(function (a) {
        return a.studentId === u.userId
      })
      return {
        studentId: u.userId,
        totalPoints: acc != null ? acc.totalPoints : 0,
        name: u.name,
      }
    })
    .sort(function (a, b) {
      return b.totalPoints - a.totalPoints
    })
  return rows.map(function (r, i) {
    return {
      studentId: r.studentId,
      rankNo: i + 1,
      totalPoints: r.totalPoints,
      name: r.name,
    }
  })
}

/** 与小程序 AppState 内置示例一致，仅用于云端首次写入 class_state */
function buildDefaultClassPayload() {
  var now = new Date()
  function iso(d) {
    return d.toISOString().slice(0, 19).replace('T', ' ')
  }

  var users = [
    { userId: 'u_stu_1', openid: 'cloud_demo', name: '张三', role: 'STUDENT', studentNo: '2021001' },
    { userId: 'u_stu_2', openid: 'cloud_demo', name: '李四', role: 'STUDENT', studentNo: '2021002' },
    { userId: 'u_mon_1', openid: 'cloud_demo', name: '李雷', role: 'MONITOR', studentNo: '2021009' },
    { userId: 'u_tea_1', openid: 'cloud_demo', name: '宫导', role: 'TEACHER', studentNo: 'T0001' },
  ]

  var activities = [
    {
      activityId: 'act_1',
      title: '主题班会：学风建设',
      time: iso(new Date(now.getTime() + 86400000 * 3)),
      place: '教学楼 A101',
      quota: 40,
      publisherId: 'u_mon_1',
      createdAt: iso(now),
    },
    {
      activityId: 'act_2',
      title: '志愿服务：校园清洁',
      time: iso(new Date(now.getTime() + 86400000 * 7)),
      place: '图书馆前广场',
      quota: 25,
      publisherId: 'u_mon_1',
      createdAt: iso(now),
    },
  ]

  var registrations = [
    {
      registrationId: 'reg_1',
      activityId: 'act_1',
      studentId: 'u_stu_1',
      registerTime: iso(now),
      status: 'APPROVED',
    },
    {
      registrationId: 'reg_2',
      activityId: 'act_1',
      studentId: 'u_stu_2',
      registerTime: iso(now),
      status: 'PENDING',
    },
  ]

  var participationRecords = [
    {
      recordId: 'part_1',
      activityId: 'act_2',
      studentId: 'u_stu_1',
      attended: true,
      recordedAt: iso(now),
      recorderId: 'u_mon_1',
      basePoints: 5,
    },
  ]

  var questions = [
    {
      questionId: 'q_1',
      content: '社会主义核心价值观中，社会层面的价值取向是？',
      options: ['富强、民主、文明、和谐', '自由、平等、公正、法治', '爱国、敬业、诚信、友善'],
      answerIndex: 1,
    },
    {
      questionId: 'q_2',
      content: '班级建设积分主要用于？',
      options: ['惩罚学生', '激励参与班级建设', '随机发放'],
      answerIndex: 1,
    },
  ]

  var pointAccounts = users
    .filter(function (u) {
      return u.role !== 'TEACHER'
    })
    .map(function (u) {
      return {
        accountId: 'acc_' + u.userId,
        studentId: u.userId,
        totalPoints: u.userId === 'u_stu_2' ? 8 : u.userId === 'u_stu_1' ? 42 : 35,
      }
    })

  var pointLogs = [
    {
      logId: 'log_1',
      accountId: 'acc_u_stu_1',
      studentId: 'u_stu_1',
      pointChange: 5,
      reason: '活动参与：志愿服务',
      createdAt: iso(now),
    },
    {
      logId: 'log_2',
      accountId: 'acc_u_stu_1',
      studentId: 'u_stu_1',
      pointChange: 10,
      reason: '知识问答正确',
      createdAt: iso(now),
    },
  ]

  var warningRules = [{ ruleId: 'rule_1', minPointThreshold: 20, inactiveDays: 30 }]

  var lowAcc = pointAccounts.find(function (a) {
    return a.studentId === 'u_stu_2'
  })
  var warnings =
    lowAcc && lowAcc.totalPoints < 20
      ? [
          {
            warningId: 'warn_1',
            studentId: 'u_stu_2',
            warningType: 'LOW_POINTS',
            status: 'OPEN',
            message: '当前积分低于班级预警线，请及时参与班级活动或联系班委。',
            createdAt: iso(now),
          },
        ]
      : []

  var state = {
    users: users,
    activities: activities,
    registrations: registrations,
    participationRecords: participationRecords,
    questions: questions,
    answerRecords: [],
    pointAccounts: pointAccounts,
    pointLogs: pointLogs,
    ranking: [],
    warningRules: warningRules,
    warnings: warnings,
    interventions: [],
    _cloudUpdatedAt: 0,
  }
  state.ranking = computeRanking(state)
  return state
}

exports.main = async function (event) {
  var action = event && event.action
  var col = db.collection(COL)

  if (action === 'pull') {
    try {
      var res = await col.doc(DOC_ID).get()
      var d = res && res.data
      if (!d || !d.payload) {
        return { ok: true, exists: false }
      }
      return {
        ok: true,
        exists: true,
        payload: d.payload,
        updatedAt: d.updatedAt != null ? d.updatedAt : 0,
      }
    } catch (err) {
      return { ok: true, exists: false }
    }
  }

  if (action === 'push') {
    var payload = event && event.payload
    if (!payload || typeof payload !== 'object') {
      return { ok: false, message: 'invalid payload' }
    }
    var now = Date.now()
    await col.doc(DOC_ID).set({
      data: {
        payload: payload,
        updatedAt: now,
      },
    })
    return { ok: true, serverUpdatedAt: now }
  }

  if (action === 'seedDefaultIfEmpty') {
    try {
      var got = await col.doc(DOC_ID).get()
      if (got.data && got.data.payload && got.data.payload.users && got.data.payload.users.length > 0) {
        return { ok: true, seeded: false, message: 'class_state already has data' }
      }
    } catch (e) {
      /* doc missing */
    }
    var built = buildDefaultClassPayload()
    var nowTs = Date.now()
    await col.doc(DOC_ID).set({
      data: {
        payload: built,
        updatedAt: nowTs,
      },
    })
    return { ok: true, seeded: true, updatedAt: nowTs }
  }

  return { ok: false, message: 'unknown action' }
}
