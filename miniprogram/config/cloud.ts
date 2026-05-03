/**
 * 云开发环境 ID（必填，否则会报 -501000：Environment not found）
 *
 * 获取方式：
 * 1. 微信开发者工具 → 顶部「云开发」→ 打开控制台 → 设置 / 概览里复制「环境 ID」
 * 2. 形如：cloud1-1g2h3j4k 或你的自定义环境名
 *
 * 若已在工具里为当前小程序绑定「默认环境」，理论上可不填；多数账号仍须显式填写下面这一行。
 *
 * 部署云函数：根目录 project.private.config.json 里的 cloudbaseEnv 须与这里一致，
 * 否则可能提示「please select an env in the editor (cloudfunctionRoot)」。
 *
 * 云数据库集合（控制台新建，权限建议仅云函数可读写）：
 * - users：学号 studentNo、姓名 nickName（注册时写入）、密码哈希等（云函数 auth）
 * - class_state：班级整包状态（活动/报名/参与/积分/预警等，云函数 classSync）
 */
export const CLOUD_ENV_ID = 'cloud1-d2g4mrz2d3f19ce7c'
