import { query } from '../mysql.js';
import { dateInTz, monthOf, nowIso } from './date.js';
import { computeValidStreak } from './calc.js';

const DEFAULT_TZ = 'Asia/Shanghai';

/** 懒建档：首次访问时补齐 profile / settings / stats 三行（INSERT IGNORE，不覆盖已有数据） */
export async function ensureProfile(userId) {
  const now = nowIso();
  await query(
    'INSERT IGNORE INTO fit_user_profiles (user_id, goal, timezone, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    [userId, 'keep_fit', DEFAULT_TZ, now, now],
  );
  await query(
    'INSERT IGNORE INTO fit_user_settings (user_id, remind_enabled, remind_time, makeup_cards, leaderboard_visible, feed_visible, created_at, updated_at) VALUES (?, 0, ?, 0, 1, 1, ?, ?)',
    [userId, '20:00', now, now],
  );
  await query('INSERT IGNORE INTO fit_user_stats (user_id, updated_at) VALUES (?, ?)', [userId, now]);
}

async function getProfileRow(userId) {
  const [row] = await query('SELECT * FROM fit_user_profiles WHERE user_id = ?', [userId]);
  return row;
}

/**
 * 已登录用户进入业务接口时调用：补档 + 补卡券惰性发放 + 读取三份数据
 * 补卡券：每自然月首次访问发放 1 张，持有上限 3 张
 */
export async function ensureUser(user) {
  await ensureProfile(user.id);
  const profile = await getProfileRow(user.id);
  let [settings] = await query('SELECT * FROM fit_user_settings WHERE user_id = ?', [user.id]);

  const month = monthOf(dateInTz(profile.timezone));
  if (settings.makeup_reset_month !== month) {
    await query(
      'UPDATE fit_user_settings SET makeup_cards = LEAST(3, makeup_cards + 1), makeup_reset_month = ?, updated_at = ? WHERE user_id = ?',
      [month, nowIso(), user.id],
    );
    [settings] = await query('SELECT * FROM fit_user_settings WHERE user_id = ?', [user.id]);
  }

  const [stats] = await query('SELECT * FROM fit_user_stats WHERE user_id = ?', [user.id]);
  return { profile, settings, stats };
}

export function normalizeProfile(row) {
  return {
    heightCm: row.height_cm != null ? Number(row.height_cm) : null,
    weightKg: row.weight_kg != null ? Number(row.weight_kg) : null,
    // 起点体重：目标体重进度条的分母（首次记录体重前的体重 / 最早一条体重记录）
    startWeightKg: row.start_weight_kg != null ? Number(row.start_weight_kg) : null,
    targetWeightKg: row.target_weight_kg != null ? Number(row.target_weight_kg) : null,
    goal: row.goal || 'keep_fit',
    timezone: row.timezone || DEFAULT_TZ,
  };
}

export function normalizeSettings(row) {
  return {
    remindEnabled: Boolean(row.remind_enabled),
    remindTime: row.remind_time || '20:00',
    makeupCards: Number(row.makeup_cards || 0),
    leaderboardVisible: Boolean(row.leaderboard_visible),
    feedVisible: Boolean(row.feed_visible),
  };
}

/** stats 行 → 前端展示口径（currentStreak 已按「今天/昨天」判断有效性） */
export function statsView(stats, today) {
  const totalDays = Number(stats?.total_days ?? 0);
  const makeupDays = Number(stats?.makeup_days ?? 0);
  const last = stats?.last_checkin_date || null;
  return {
    currentStreak: computeValidStreak(stats, today),
    longestStreak: Number(stats?.longest_streak ?? 0),
    totalDays,
    makeupDays,
    totalMinutes: Number(stats?.total_minutes ?? 0),
    totalCount: totalDays + makeupDays,
    lastCheckinDate: last,
    checkedInToday: last === today,
    today,
  };
}
