/**
 * 学号 + 密码登录；注册时填写学号、姓名（仅写入一次）、密码。
 * users：studentNo 唯一；同一学号可绑定多个微信 openid（openids + openid）。
 * creatorOpenid：完成自助注册/补全的微信，仅一条；与「仅登录他人学号」区分，实现一微信一注册、多账号登录。
 * BUILTIN_ACCOUNTS：内置学号默认密码，与 class_state 内置用户一致，不单独区分「演示/正式」。
 * 登录页示例文案通过 action loginHints 下发。
 */
const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

const db = cloud.database()
const _ = db.command

var BUILTIN_ACCOUNTS = {
  '2021001': { password: '1111', userId: 'u_stu_1', role: 'STUDENT', nickName: '张三' },
  '2021002': { password: '2222', userId: 'u_stu_2', role: 'STUDENT', nickName: '李四' },
  '2021009': { password: '3333', userId: 'u_mon_1', role: 'MONITOR', nickName: '李雷' },
  T0001: { password: '4444', userId: 'u_tea_1', role: 'TEACHER', nickName: '宫导' },
}

var MAX_OPENIDS = 30

function hashPassword(plain) {
  return crypto.createHash('sha256').update('MINIPROGRAM_AUTH:' + String(plain), 'utf8').digest('hex')
}

function safeEqualHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false
  }
  if (a.length !== b.length) {
    return false
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
  } catch (e) {
    return false
  }
}

function normStudentNo(s) {
  return String(s || '')
    .trim()
    .toUpperCase()
}

function isStrongPasswordHash(stored) {
  if (typeof stored !== 'string') {
    return false
  }
  var s = stored.trim()
  return s.length === 64 && /^[a-f0-9]{64}$/i.test(s)
}

function collectOpenIds(row) {
  var out = []
  if (row.openids != null && Array.isArray(row.openids)) {
    for (var i = 0; i < row.openids.length; i++) {
      var x = String(row.openids[i] || '').trim()
      if (x && out.indexOf(x) < 0) {
        out.push(x)
      }
    }
  }
  if (row.openid != null && String(row.openid).trim()) {
    var o = String(row.openid).trim()
    if (out.indexOf(o) < 0) {
      out.push(o)
    }
  }
  return out
}

function mergeOpenIds(row, openid) {
  var list = collectOpenIds(row)
  var cur = String(openid || '').trim()
  if (cur && list.indexOf(cur) < 0) {
    list.push(cur)
  }
  if (list.length > MAX_OPENIDS) {
    list = list.slice(list.length - MAX_OPENIDS)
  }
  return list
}

/** 同一 openid 同时只能挂在一个学号下：从其它用户记录上摘掉后再绑到目标 */
async function stripOpenIdFromOthers(users, exceptId, openid) {
  var cur = String(openid || '').trim()
  if (!cur) {
    return
  }
  var except = String(exceptId)
  var seen = {}
  var acc = []
  function pushDocs(arr) {
    if (!arr) {
      return
    }
    for (var i = 0; i < arr.length; i++) {
      var d = arr[i]
      var id = d._id != null ? String(d._id) : ''
      if (id && !seen[id]) {
        seen[id] = true
        acc.push(d)
      }
    }
  }
  try {
    pushDocs((await users.where({ openid: cur }).get()).data)
  } catch (e) {}
  try {
    pushDocs((await users.where({ openids: cur }).get()).data)
  } catch (e) {}

  var now = new Date().toISOString()
  for (var j = 0; j < acc.length; j++) {
    var doc = acc[j]
    var id = String(doc._id)
    if (id === except) {
      continue
    }
    var list = collectOpenIds(doc).filter(function (x) {
      return x !== cur
    })
    var patch = { openids: list, updatedAt: now }
    if (doc.openid === cur) {
      if (list.length > 0) {
        patch.openid = list[0]
      } else {
        patch.openid = _.remove()
      }
    }
    await users.doc(doc._id).update({ data: patch })
  }
}

async function bindWeChatToUser(users, row, openid, extraData) {
  await stripOpenIdFromOthers(users, row._id, openid)
  var openids = mergeOpenIds(row, openid)
  var now = new Date().toISOString()
  var data = Object.assign(
    {
      openid: String(openid).trim(),
      openids: openids,
      updatedAt: now,
    },
    extraData || {},
  )
  await users.doc(row._id).update({ data: data })
}

exports.main = async function (event) {
  var wxContext = cloud.getWXContext()
  var openid = wxContext.OPENID
  var action = event && event.action

  if (action === 'loginHints' || action === 'demoHints') {
    var st = []
    var te = []
    Object.keys(BUILTIN_ACCOUNTS).forEach(function (k) {
      var p = BUILTIN_ACCOUNTS[k]
      var bit = k + '/' + p.password + ' ' + p.nickName
      if (p.role === 'TEACHER') {
        te.push(bit)
      } else {
        st.push(bit)
      }
    })
    return {
      ok: true,
      studentHint: '账号示例：' + st.join('，') + '（学号不区分大小写）',
      teacherHint: '账号示例：' + te.join('，'),
    }
  }

  if (!openid) {
    return { ok: false, code: 'NO_OPENID', message: '无法获取用户标识' }
  }

  var users = db.collection('users')

  if (action === 'login') {
    var studentNo = normStudentNo((event && event.studentNo) || '')
    var password = String((event && event.password) || '')

    if (!studentNo || !password) {
      return { ok: false, code: 'INVALID_INPUT', message: '请填写学号与密码' }
    }

    var preset = BUILTIN_ACCOUNTS[studentNo]
    var byNo = await users.where({ studentNo: studentNo }).limit(1).get()
    var row = byNo.data && byNo.data.length > 0 ? byNo.data[0] : null

    if (row != null) {
      var expectHash = hashPassword(password)
      var storedHash = String(row.passwordHash || '')
      if (!isStrongPasswordHash(storedHash)) {
        if (password.length < 4) {
          return { ok: false, code: 'WEAK_PASSWORD', message: '旧账号无有效密码，请设置至少 4 位新密码' }
        }
        await bindWeChatToUser(users, row, openid, { passwordHash: expectHash })
        var mergedLogin = Object.assign({}, row, {
          passwordHash: expectHash,
          openid: openid,
          openids: mergeOpenIds(row, openid),
        })
        return { ok: true, code: 'OK', user: sanitizeUser(mergedLogin) }
      }
      if (!safeEqualHash(storedHash, expectHash)) {
        return { ok: false, code: 'BAD_PASSWORD', message: '密码错误' }
      }
      await bindWeChatToUser(users, row, openid, {})
      var mergedOk = Object.assign({}, row, { openid: openid, openids: mergeOpenIds(row, openid) })
      return { ok: true, code: 'OK', user: sanitizeUser(mergedOk) }
    }

    if (preset != null) {
      if (String(password) !== preset.password) {
        return { ok: false, code: 'BAD_PASSWORD', message: '学号或密码错误' }
      }
      var now = new Date().toISOString()
      var doc = {
        openid: openid,
        openids: [String(openid).trim()],
        studentNo: studentNo,
        nickName: preset.nickName,
        userId: preset.userId,
        role: preset.role,
        passwordHash: hashPassword(password),
        updatedAt: now,
      }
      var prev = null
      var existed = await users.where({ openid: openid }).limit(1).get()
      if (existed.data && existed.data.length > 0) {
        prev = existed.data[0]
      } else {
        var ex2 = await users.where({ openids: openid }).limit(1).get()
        if (ex2.data && ex2.data.length > 0) {
          prev = ex2.data[0]
        }
      }

      if (prev != null && normStudentNo(prev.studentNo || '') === studentNo) {
        await stripOpenIdFromOthers(users, prev._id, openid)
        var mergedIds = mergeOpenIds(prev, openid)
        await users.doc(prev._id).update({
          data: {
            openid: doc.openid,
            openids: mergedIds,
            studentNo: doc.studentNo,
            nickName: doc.nickName,
            userId: doc.userId,
            role: doc.role,
            passwordHash: doc.passwordHash,
            updatedAt: doc.updatedAt,
          },
        })
        doc.openids = mergedIds
      } else {
        await stripOpenIdFromOthers(users, '__none__', openid)
        doc.createdAt = now
        await users.add({ data: doc })
      }
      return { ok: true, code: 'OK', user: sanitizeUser(doc) }
    }

    return { ok: true, code: 'NOT_REGISTERED', message: '未找到该学号，请先注册' }
  }

  if (action === 'register') {
    var sNo = normStudentNo((event && event.studentNo) || '')
    var rPass = String((event && event.password) || '')
    var nickName = String((event && event.nickName) || '')
      .trim()
      .slice(0, 32)
    var role = 'STUDENT'

    if (!sNo || !rPass) {
      return { ok: false, code: 'INVALID_INPUT', message: '请填写学号与密码' }
    }
    if (!nickName) {
      return { ok: false, code: 'INVALID_NAME', message: '请填写姓名（注册后不可在此修改）' }
    }
    if (rPass.length < 4) {
      return { ok: false, code: 'WEAK_PASSWORD', message: '密码至少 4 位' }
    }

    var byStudent = await users.where({ studentNo: sNo }).limit(1).get()
    var rowNo = byStudent.data && byStudent.data.length > 0 ? byStudent.data[0] : null
    if (rowNo != null) {
      if (isStrongPasswordHash(String(rowNo.passwordHash || ''))) {
        return { ok: false, code: 'ALREADY_HAS_PASSWORD', message: '该学号已注册，请使用学号与密码登录' }
      }
      var nowRepair = new Date().toISOString()
      var passRepair = hashPassword(rPass)
      await bindWeChatToUser(users, rowNo, openid, {
        nickName: nickName,
        passwordHash: passRepair,
        creatorOpenid: openid,
      })
      var mergedRepair = Object.assign({}, rowNo, {
        nickName: nickName,
        passwordHash: passRepair,
        openid: openid,
        openids: mergeOpenIds(rowNo, openid),
        updatedAt: nowRepair,
      })
      return { ok: true, code: 'OK', user: sanitizeUser(mergedRepair) }
    }

    var selfSnap = await users.where({ creatorOpenid: openid }).limit(1).get()
    if (selfSnap.data && selfSnap.data.length > 0) {
      var sr0 = selfSnap.data[0]
      var srNo = normStudentNo(sr0.studentNo || '')
      if (srNo) {
        return {
          ok: false,
          code: 'ALREADY_SELF_REG',
          message:
            '本微信已自助注册学号「' +
            (sr0.studentNo != null ? String(sr0.studentNo) : '') +
            '」，请用该学号登录；其他学号可直接登录，无需重复注册',
        }
      }
    }

    var openSnap = await users.where({ openid: openid }).limit(1).get()
    var openRow = openSnap.data && openSnap.data.length > 0 ? openSnap.data[0] : null
    if (openRow == null) {
      var snapIds = await users.where({ openids: openid }).limit(1).get()
      if (snapIds.data && snapIds.data.length > 0) {
        openRow = snapIds.data[0]
      }
    }

    var cntNo = await users.where({ studentNo: sNo }).count()
    if (cntNo.total > 0) {
      return { ok: false, code: 'DUPLICATE_STUDENT_NO', message: '学号已被注册' }
    }

    var userId = 'cloud_' + openid.replace(/[^a-zA-Z0-9]/g, '').slice(-16) + '_' + Date.now().toString(36)
    var now2 = new Date().toISOString()
    var passHash = hashPassword(rPass)

    if (openRow != null && !openRow.creatorOpenid) {
      await stripOpenIdFromOthers(users, openRow._id, openid)
      var mergedIdsDemo = mergeOpenIds(openRow, openid)
      var idReplace = openRow._id
      await users.doc(idReplace).update({
        data: {
          openid: openid,
          openids: mergedIdsDemo,
          studentNo: sNo,
          nickName: nickName,
          userId: userId,
          role: role,
          passwordHash: passHash,
          creatorOpenid: openid,
          updatedAt: now2,
        },
      })
      var merged = {
        userId: userId,
        studentNo: sNo,
        nickName: nickName,
        role: role,
        createdAt: openRow.createdAt != null ? openRow.createdAt : now2,
      }
      return { ok: true, code: 'OK', user: sanitizeUser(merged) }
    }

    if (openRow != null) {
      return {
        ok: false,
        code: 'ALREADY_EXISTS',
        message:
          '当前微信已绑定学号「' +
          (openRow.studentNo != null ? String(openRow.studentNo) : '') +
          '」，请用该学号登录',
      }
    }

    await stripOpenIdFromOthers(users, '__none__', openid)
    var doc2 = {
      openid: openid,
      openids: [String(openid).trim()],
      studentNo: sNo,
      nickName: nickName,
      userId: userId,
      role: role,
      passwordHash: passHash,
      creatorOpenid: openid,
      createdAt: now2,
      updatedAt: now2,
    }
    await users.add({ data: doc2 })
    return { ok: true, code: 'OK', user: sanitizeUser(doc2) }
  }

  return { ok: false, code: 'UNKNOWN_ACTION', message: '未知操作' }
}

function sanitizeUser(row) {
  return {
    userId: row.userId,
    studentNo: row.studentNo != null ? row.studentNo : '',
    nickName: row.nickName,
    role: row.role,
    createdAt: row.createdAt,
  }
}
