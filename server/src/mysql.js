import mysql from 'mysql2/promise';
import { CONFIG } from './config.js';

let pool = null;

/** 连接池：只连接主站已有的 peigexing 库，不创建新库 */
export function getPool() {
  if (!pool) {
    const { host, port, user, password, database, connectionLimit } = CONFIG.mysql;
    pool = mysql.createPool({
      host,
      port,
      user,
      password,
      database,
      waitForConnections: true,
      connectionLimit,
      queueLimit: 0,
      charset: 'utf8mb4',
      allowPublicKeyRetrieval: true,
      // DATE 列按 'YYYY-MM-DD' 字符串返回，避免时区偏移
      dateStrings: true,
    });
  }
  return pool;
}

/** 普通查询：返回行数组 */
export async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

/** 事务：回调里用 conn.query 执行 SQL */
export async function transaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* ignore rollback failure */
    }
    throw err;
  } finally {
    conn.release();
  }
}

/** 本项目自己的表：全部 fit_ 前缀，CREATE TABLE IF NOT EXISTS，不改动主站任何表 */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS fit_user_profiles (
    user_id VARCHAR(64) NOT NULL PRIMARY KEY,
    height_cm DECIMAL(5,1) NULL,
    weight_kg DECIMAL(5,1) NULL,
    start_weight_kg DECIMAL(5,1) NULL,
    target_weight_kg DECIMAL(5,1) NULL,
    goal VARCHAR(32) NOT NULL DEFAULT 'keep_fit',
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Shanghai',
    timezone_changed_month VARCHAR(7) NULL,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // 说明：计划功能已下线（v4.0）；历史库里的 fit_plans / fit_plan_items 表保留但不再读写，新建库不再创建
  `CREATE TABLE IF NOT EXISTS fit_checkins (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    plan_id VARCHAR(64) NULL,
    checkin_date DATE NOT NULL,
    type VARCHAR(16) NOT NULL DEFAULT 'other',
    type_custom VARCHAR(20) NOT NULL DEFAULT '',
    duration_min SMALLINT NOT NULL DEFAULT 0,
    calories SMALLINT NULL,
    note VARCHAR(500) NOT NULL DEFAULT '',
    location VARCHAR(120) NOT NULL DEFAULT '',
    photos JSON NULL,
    items JSON NULL,
    exercises JSON NULL,
    is_makeup TINYINT(1) NOT NULL DEFAULT 0,
    is_public TINYINT(1) NOT NULL DEFAULT 1,
    admin_hidden TINYINT(1) NOT NULL DEFAULT 0,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    UNIQUE KEY uk_fit_checkins_user_date (user_id, checkin_date),
    INDEX idx_fit_checkins_public (is_public, created_at),
    INDEX idx_fit_checkins_date (checkin_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fit_checkin_likes (
    checkin_id VARCHAR(64) NOT NULL,
    user_id VARCHAR(64) NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    PRIMARY KEY (checkin_id, user_id),
    INDEX idx_fit_likes_checkin (checkin_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fit_checkin_reactions (
    checkin_id VARCHAR(64) NOT NULL,
    user_id VARCHAR(64) NOT NULL,
    code VARCHAR(16) NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    PRIMARY KEY (checkin_id, user_id, code)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fit_reports (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    checkin_id VARCHAR(64) NOT NULL,
    reporter_id VARCHAR(64) NOT NULL,
    reason VARCHAR(32) NOT NULL,
    detail VARCHAR(200) NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    handled_at VARCHAR(40) NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX idx_fit_reports_checkin (checkin_id),
    UNIQUE KEY uk_fit_reports_checkin_reporter (checkin_id, reporter_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fit_feedback (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    content VARCHAR(500) NOT NULL,
    contact VARCHAR(80) NOT NULL DEFAULT '',
    page VARCHAR(120) NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'new',
    created_at VARCHAR(40) NOT NULL,
    handled_at VARCHAR(40) NULL,
    INDEX idx_fit_feedback_user (user_id),
    INDEX idx_fit_feedback_status (status, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fit_body_records (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    record_date DATE NOT NULL,
    weight_kg DECIMAL(5,1) NULL,
    body_fat_pct DECIMAL(4,1) NULL,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    UNIQUE KEY uk_fit_body_user_date (user_id, record_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fit_achievements (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    badge_code VARCHAR(32) NOT NULL,
    unlocked_at VARCHAR(40) NOT NULL,
    UNIQUE KEY uk_fit_ach_user_badge (user_id, badge_code)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fit_user_settings (
    user_id VARCHAR(64) NOT NULL PRIMARY KEY,
    remind_enabled TINYINT(1) NOT NULL DEFAULT 0,
    remind_time CHAR(5) NOT NULL DEFAULT '20:00',
    makeup_cards INT NOT NULL DEFAULT 0,
    makeup_reset_month CHAR(7) NULL,
    leaderboard_visible TINYINT(1) NOT NULL DEFAULT 1,
    feed_visible TINYINT(1) NOT NULL DEFAULT 1,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fit_user_stats (
    user_id VARCHAR(64) NOT NULL PRIMARY KEY,
    current_streak INT NOT NULL DEFAULT 0,
    longest_streak INT NOT NULL DEFAULT 0,
    total_days INT NOT NULL DEFAULT 0,
    makeup_days INT NOT NULL DEFAULT 0,
    total_minutes INT NOT NULL DEFAULT 0,
    last_checkin_date DATE NULL,
    updated_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

/** 旧表补列（CREATE TABLE IF NOT EXISTS 不会给已存在的表加新列） */
async function ensureColumn(table, column, ddl) {
  const [cols] = await getPool().query(`SHOW COLUMNS FROM ${table} LIKE ?`, [column]);
  if (!cols.length) await getPool().query(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

/** 索引是否存在 */
async function hasIndex(table, keyName) {
  const [rows] = await getPool().query(`SHOW INDEX FROM ${table} WHERE Key_name = ?`, [keyName]);
  return rows.length > 0;
}

/** 启动时确保 fit_* 表存在（只建自己的表，不动主站表结构） */
export async function ensureSchema() {
  for (const sql of SCHEMA) {
    await getPool().query(sql);
  }
  // 打卡定位地点名称（v1.7 新增）：老库补列
  await ensureColumn('fit_checkins', 'location', "location VARCHAR(120) NOT NULL DEFAULT '' AFTER note");
  // 管理后台隐藏（被举报下架，v2.0）：老库补列
  await ensureColumn('fit_checkins', 'admin_hidden', 'admin_hidden TINYINT(1) NOT NULL DEFAULT 0 AFTER is_public');
  // 「其他」训练类型的自定义名称（v3.1）：老库补列
  await ensureColumn('fit_checkins', 'type_custom', "type_custom VARCHAR(20) NOT NULL DEFAULT '' AFTER type");
  // 一次打卡多项运动（v5.0）：exercises JSON 数组 [{ type, typeCustom, durationMin }]；老记录为 NULL 时按单个 type/duration_min 读取
  await ensureColumn('fit_checkins', 'exercises', 'exercises JSON NULL AFTER items');
  // 目标体重进度条的「起点体重」（v4.5）：老库补列；已有体重记录的老用户回填：起点=最早一条体重记录、当前体重=最新一条体重记录
  await ensureColumn('fit_user_profiles', 'start_weight_kg', 'start_weight_kg DECIMAL(5,1) NULL AFTER weight_kg');
  await getPool().query(
    `UPDATE fit_user_profiles p
        SET p.start_weight_kg = (SELECT b.weight_kg FROM fit_body_records b WHERE b.user_id = p.user_id AND b.weight_kg IS NOT NULL ORDER BY b.record_date ASC, b.id ASC LIMIT 1),
            p.weight_kg = (SELECT b.weight_kg FROM fit_body_records b WHERE b.user_id = p.user_id AND b.weight_kg IS NOT NULL ORDER BY b.record_date DESC, b.id DESC LIMIT 1)
      WHERE p.start_weight_kg IS NULL
        AND EXISTS (SELECT 1 FROM fit_body_records b WHERE b.user_id = p.user_id AND b.weight_kg IS NOT NULL)`,
  );
  // 举报处理状态（v2.0）：pending / dismissed / hidden / restored
  await ensureColumn('fit_reports', 'status', "status VARCHAR(16) NOT NULL DEFAULT 'pending' AFTER detail");
  await ensureColumn('fit_reports', 'handled_at', 'handled_at VARCHAR(40) NULL AFTER status');
  // 同一用户对同一条动态只能举报一次（v2.0）：先去重，再补唯一索引
  if (!(await hasIndex('fit_reports', 'uk_fit_reports_checkin_reporter'))) {
    await getPool().query(
      `DELETE r1 FROM fit_reports r1
         JOIN fit_reports r2
           ON r1.checkin_id = r2.checkin_id AND r1.reporter_id = r2.reporter_id
          AND (r1.created_at > r2.created_at OR (r1.created_at = r2.created_at AND r1.id > r2.id))`,
    );
    await getPool().query('ALTER TABLE fit_reports ADD UNIQUE KEY uk_fit_reports_checkin_reporter (checkin_id, reporter_id)');
  }
  // 意见反馈（v2.0）：老库建表（SCHEMA 里的 CREATE TABLE IF NOT EXISTS 已覆盖，此处无需额外处理）
}
