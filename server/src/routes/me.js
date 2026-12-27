import { Router } from 'express';
import { asyncRoute } from '../lib/async-route.js';
import { requireLogin } from '../lib/auth.js';
import { query, transaction } from '../mysql.js';
import { ensureUser, normalizeProfile, normalizeSettings, statsView } from '../lib/users.js';
import { BADGE_CATEGORIES, BADGES, GOALS, computeBadgeValues, unlockAchievements } from '../lib/calc.js';
import { dateInTz, nowIso } from '../lib/date.js';

export const meApi = Router();

/** 当前登录态 + 健身资料 + 设置 + 统计（未登录 user: null，不报错） */
meApi.get(
  '/me',
  asyncRoute(async (req, res) => {
    if (!req.user) {
      return res.json({ user: null, profile: null, settings: null, stats: null, today: null, goals: GOALS });
    }
    const { profile, settings, stats } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    res.json({
      user: req.user,
      profile: normalizeProfile(profile),
      settings: normalizeSettings(settings),
      stats: statsView(stats, today),
      today,
      goals: GOALS,
    });
  }),
);

function optNumber(value, min, max) {
  if (value === null || value === '') return { ok: true, value: null };
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return { ok: false, value: null };
  return { ok: true, value: Math.round(n * 10) / 10 };
}

/** 保存健身资料（身高 / 体重 / 目标体重 / 目标；不接收前端传的时区等其它字段，「今天」统一按默认时区 Asia/Shanghai） */
meApi.put(
  '/me/profile',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile } = await ensureUser(req.user);
    const body = req.body || {};

    const parse = (key, column, min, max) => {
      if (body[key] === undefined) {
        return { ok: true, value: profile[column] != null ? Number(profile[column]) : null };
      }
      return optNumber(body[key], min, max);
    };
    const height = parse('heightCm', 'height_cm', 80, 250);
    const weight = parse('weightKg', 'weight_kg', 25, 300);
    const target = parse('targetWeightKg', 'target_weight_kg', 25, 300);
    if (!height.ok) return res.status(400).json({ error: '身高需在 80–250 cm 之间', code: 'INVALID_PROFILE' });
    if (!weight.ok) return res.status(400).json({ error: '体重需在 25–300 kg 之间', code: 'INVALID_PROFILE' });
    if (!target.ok) return res.status(400).json({ error: '目标体重需在 25–300 kg 之间', code: 'INVALID_PROFILE' });

    const goal = body.goal !== undefined ? String(body.goal) : profile.goal;
    if (!GOALS.some((g) => g.code === goal)) {
      return res.status(400).json({ error: '健身目标不合法', code: 'INVALID_PROFILE' });
    }

    // 起点体重（目标体重进度条基线）：一旦确定就不再随手动改体重而变；
    // 还没记录过体重时，手动把体重从 A 改成 B 会把 A 记为起点，这样进度条也能立即反映变化
    let startWeight = profile.start_weight_kg != null ? Number(profile.start_weight_kg) : null;
    const oldWeight = profile.weight_kg != null ? Number(profile.weight_kg) : null;
    if (weight.value == null) {
      startWeight = null;
    } else if (startWeight == null && oldWeight != null && Math.abs(oldWeight - weight.value) >= 0.05) {
      startWeight = oldWeight;
    }

    await query(
      `UPDATE fit_user_profiles
         SET height_cm = ?, weight_kg = ?, start_weight_kg = ?, target_weight_kg = ?, goal = ?, updated_at = ?
       WHERE user_id = ?`,
      [height.value, weight.value, startWeight, target.value, goal, nowIso(), req.user.id],
    );
    const [updated] = await query('SELECT * FROM fit_user_profiles WHERE user_id = ?', [req.user.id]);
    res.json({ profile: normalizeProfile(updated) });
  }),
);

/** 保存设置：提醒、公开上榜（排行榜）、公开我的打卡到首页（动态流） */
meApi.put(
  '/me/settings',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { settings } = await ensureUser(req.user);
    const body = req.body || {};

    const remindEnabled = body.remindEnabled === undefined ? settings.remind_enabled : body.remindEnabled ? 1 : 0;
    const remindTime = body.remindTime === undefined ? settings.remind_time : String(body.remindTime).trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(remindTime)) {
      return res.status(400).json({ error: '提醒时间格式应为 HH:MM' });
    }
    const leaderboardVisible =
      body.leaderboardVisible === undefined ? settings.leaderboard_visible : body.leaderboardVisible ? 1 : 0;
    const feedVisible = body.feedVisible === undefined ? settings.feed_visible : body.feedVisible ? 1 : 0;

    await query(
      `UPDATE fit_user_settings
         SET remind_enabled = ?, remind_time = ?, leaderboard_visible = ?, feed_visible = ?, updated_at = ?
       WHERE user_id = ?`,
      [remindEnabled, remindTime, leaderboardVisible, feedVisible, nowIso(), req.user.id],
    );
    const [row] = await query('SELECT * FROM fit_user_settings WHERE user_id = ?', [req.user.id]);
    res.json({ settings: normalizeSettings(row) });
  }),
);

/**
 * 成就墙：100 枚徽章（已解锁带时间，未解锁 unlocked=false），按 10 个分类返回 categories
 * progress：每枚徽章的当前进度 { current, target }（未解锁徽章用于成就墙进度条与数字提示）
 * 打开时先做一次「懒补发」：把当前已达成但还没发放的徽章补上（老用户升级到 100 枚后立即可见已解锁）
 */
meApi.get(
  '/achievements',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile, stats } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    const { rows, values } = await transaction(async (conn) => {
      await unlockAchievements(conn, req.user.id, stats, today);
      const [r] = await conn.query('SELECT badge_code, unlocked_at FROM fit_achievements WHERE user_id = ?', [req.user.id]);
      const v = await computeBadgeValues(conn, req.user.id, stats, today);
      return { rows: r, values: v };
    });
    const map = new Map(rows.map((r) => [r.badge_code, r.unlocked_at]));
    res.json({
      categories: BADGE_CATEGORIES,
      badges: BADGES.map((b) => ({
        code: b.code,
        title: b.title,
        desc: b.desc,
        category: b.category,
        icon: b.icon,
        unlocked: map.has(b.code),
        unlockedAt: map.get(b.code) || null,
        progress: { current: Math.min(b.target, values[b.metric] || 0), target: b.target },
      })),
    });
  }),
);
