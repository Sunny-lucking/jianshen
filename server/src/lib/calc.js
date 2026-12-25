import { diffDays, nowIso, weekRange } from './date.js';
import { newId } from './ids.js';

export const TYPES = ['strength', 'cardio', 'stretch', 'other'];
export const TYPE_LABEL = { strength: '力量', cardio: '有氧', stretch: '拉伸', other: '其他' };
/** 消耗估算系数 kcal/分钟：力量 6 / 有氧 8 / 拉伸 3 / 其他 5 */
export const TYPE_FACTOR = { strength: 6, cardio: 8, stretch: 3, other: 5 };

export const GOALS = [
  { code: 'lose_fat', label: '减脂' },
  { code: 'muscle_gain', label: '增肌' },
  { code: 'keep_fit', label: '保持' },
  { code: 'endurance', label: '耐力' },
];

export function goalLabel(code) {
  return GOALS.find((g) => g.code === code)?.label || '保持';
}

export function estimateCalories(type, minutes) {
  return Math.round(Math.max(0, Number(minutes) || 0) * (TYPE_FACTOR[type] || 5));
}

/** 计划项的展示文案：优先时长，其次「次数 × 组数」 */
export function itemMeta(item) {
  const d = Number(item.duration_min ?? item.durationMin ?? 0);
  const sets = Number(item.sets ?? 0);
  const reps = Number(item.reps ?? 0);
  const unit = item.reps_unit ?? item.repsUnit ?? '次';
  if (d > 0) return `${d} 分钟`;
  if (sets > 0) return `${reps || 0} ${unit || '次'} × ${sets} 组`;
  if (reps > 0) return `${reps} ${unit || '次'}`;
  return '按计划完成';
}

/** 计划项的预计时长（分钟）：时长型直接取值；次数/秒数型按 3 秒/次 粗略折算 */
export function estimateItemMinutes(item) {
  const d = Number(item.duration_min ?? item.durationMin ?? 0);
  if (d > 0) return d;
  const sets = Number(item.sets ?? 0);
  const reps = Number(item.reps ?? 0);
  const unit = item.reps_unit ?? item.repsUnit ?? '次';
  if (!sets || !reps) return 0;
  if (unit === '秒') return Math.max(1, Math.round((sets * reps) / 60));
  if (unit === '分钟') return sets * reps;
  return Math.max(1, Math.round((sets * reps * 3) / 60));
}

/**
 * 展示用当前连续：
 * 最近正式打卡日为今天或昨天 → 返回 current_streak；否则已断签返回 0
 */
export function computeValidStreak(stats, today) {
  if (!stats) return 0;
  const last = stats.last_checkin_date ?? stats.lastCheckinDate ?? null;
  const cur = Number(stats.current_streak ?? stats.currentStreak ?? 0);
  if (!last || cur <= 0) return 0;
  const diff = diffDays(String(last), today);
  return diff === 0 || diff === 1 ? cur : 0;
}

/** 成就徽章（顺序即成就墙展示顺序） */
export const BADGES = [
  { code: 'first_checkin', title: '首次打卡', desc: '完成第一次正式打卡', metric: 'total', target: 1 },
  { code: 'streak_3', title: '连续 3 天', desc: '连续打卡 3 天', metric: 'streak', target: 3 },
  { code: 'streak_7', title: '连续 7 天', desc: '连续打卡 7 天', metric: 'streak', target: 7 },
  { code: 'streak_30', title: '连续 30 天', desc: '连续打卡 30 天', metric: 'streak', target: 30 },
  { code: 'streak_100', title: '连续 100 天', desc: '连续打卡 100 天', metric: 'streak', target: 100 },
  { code: 'total_10', title: '累计 10 天', desc: '累计正式打卡 10 天', metric: 'total', target: 10 },
  { code: 'total_50', title: '累计 50 天', desc: '累计正式打卡 50 天', metric: 'total', target: 50 },
  { code: 'total_100', title: '累计 100 天', desc: '累计正式打卡 100 天', metric: 'total', target: 100 },
  // 周期 / 行为类成就（v3.0）：让长期用户也有新目标，同时鼓励用照片、定位、早起、周末打卡
  { code: 'week_3', title: '本周 3 练', desc: '同一个自然周内完成 3 次正式打卡', metric: 'week', target: 3 },
  { code: 'early_bird', title: '早起打卡', desc: '在早上 7 点前完成一次正式打卡', metric: 'early', target: 1 },
  { code: 'weekend_5', title: '周末也不落', desc: '周六 / 周日累计正式打卡 5 天', metric: 'weekend', target: 5 },
  { code: 'photo_10', title: '影像记录', desc: '累计 10 次正式打卡带了照片', metric: 'photo', target: 10 },
  { code: 'location_5', title: '足迹打卡', desc: '累计 5 次正式打卡带了定位', metric: 'location', target: 5 },
];

/**
 * 按打卡记录全量重算统计缓存（打卡 / 撤销 / 补卡后调用）
 * - total_days：正式打卡天数；makeup_days：补卡天数；total_minutes：全部记录时长
 * - current_streak：截至最近正式打卡日的连续天数（展示时再按今天/昨天判断是否有效）
 * - longest_streak：历史最长连续（只算正式打卡）
 */
export async function recomputeStats(conn, userId) {
  const [rows] = await conn.query(
    'SELECT checkin_date, is_makeup, duration_min FROM fit_checkins WHERE user_id = ? ORDER BY checkin_date ASC',
    [userId],
  );

  let totalDays = 0;
  let makeupDays = 0;
  let totalMinutes = 0;
  const formal = [];
  for (const r of rows) {
    totalMinutes += Number(r.duration_min) || 0;
    if (Number(r.is_makeup) === 1) {
      makeupDays += 1;
    } else {
      totalDays += 1;
      formal.push(String(r.checkin_date));
    }
  }

  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of formal) {
    run = prev && diffDays(prev, d) === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = d;
  }
  const current = formal.length ? run : 0;
  const last = formal.length ? formal[formal.length - 1] : null;

  await conn.query(
    `INSERT INTO fit_user_stats
       (user_id, current_streak, longest_streak, total_days, makeup_days, total_minutes, last_checkin_date, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       current_streak = VALUES(current_streak),
       longest_streak = VALUES(longest_streak),
       total_days = VALUES(total_days),
       makeup_days = VALUES(makeup_days),
       total_minutes = VALUES(total_minutes),
       last_checkin_date = VALUES(last_checkin_date),
       updated_at = VALUES(updated_at)`,
    [userId, current, longest, totalDays, makeupDays, totalMinutes, last, nowIso()],
  );

  return {
    current_streak: current,
    longest_streak: longest,
    total_days: totalDays,
    makeup_days: makeupDays,
    total_minutes: totalMinutes,
    last_checkin_date: last,
  };
}

/**
 * 正式打卡后解锁新徽章：返回本次新解锁的徽章（已解锁的不重复）
 * - streak / total 来自传入的 stats
 * - week / photo / location / early / weekend 按 fit_checkins 实时统计（只在需要时查询一次）
 *   早起：created_at 存的是 UTC ISO 字符串，北京时间 00:00–06:59 对应 UTC 小时 16–22
 */
export async function unlockAchievements(conn, userId, stats, today) {
  const unlocked = [];
  let extra = null;
  const extraMetrics = async () => {
    if (extra) return extra;
    const week = weekRange(today);
    const [rows] = await conn.query(
      `SELECT
         COALESCE(SUM(CASE WHEN checkin_date BETWEEN ? AND ? THEN 1 ELSE 0 END), 0) AS week_cnt,
         COALESCE(SUM(CASE WHEN photos IS NOT NULL AND JSON_LENGTH(photos) > 0 THEN 1 ELSE 0 END), 0) AS photo_cnt,
         COALESCE(SUM(CASE WHEN location <> '' THEN 1 ELSE 0 END), 0) AS loc_cnt,
         COALESCE(SUM(CASE WHEN SUBSTRING(created_at, 12, 2) IN ('16','17','18','19','20','21','22') THEN 1 ELSE 0 END), 0) AS early_cnt,
         COALESCE(SUM(CASE WHEN DAYOFWEEK(checkin_date) IN (1, 7) THEN 1 ELSE 0 END), 0) AS weekend_cnt
       FROM fit_checkins
      WHERE user_id = ? AND is_makeup = 0`,
      [week.start, week.end, userId],
    );
    extra = rows[0] || {};
    return extra;
  };
  const valueOf = async (metric) => {
    if (metric === 'streak') return Number(stats.current_streak) || 0;
    if (metric === 'total') return Number(stats.total_days) || 0;
    const e = await extraMetrics();
    if (metric === 'week') return Number(e.week_cnt) || 0;
    if (metric === 'photo') return Number(e.photo_cnt) || 0;
    if (metric === 'location') return Number(e.loc_cnt) || 0;
    if (metric === 'early') return Number(e.early_cnt) || 0;
    if (metric === 'weekend') return Number(e.weekend_cnt) || 0;
    return 0;
  };
  for (const b of BADGES) {
    const value = await valueOf(b.metric);
    if (value < b.target) continue;
    const [res] = await conn.query(
      'INSERT IGNORE INTO fit_achievements (id, user_id, badge_code, unlocked_at) VALUES (?, ?, ?, ?)',
      [newId('fita'), userId, b.code, nowIso()],
    );
    if (res.affectedRows > 0) unlocked.push({ code: b.code, title: b.title, desc: b.desc });
  }
  return unlocked;
}
