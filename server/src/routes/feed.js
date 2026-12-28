import { Router } from 'express';
import { asyncRoute } from '../lib/async-route.js';
import { requireLogin } from '../lib/auth.js';
import { query } from '../mysql.js';
import { BEIJING, dateInTz, nowIso } from '../lib/date.js';
import { computeValidStreak } from '../lib/calc.js';
import { exerciseListFromRow, summaryTypeLabel } from '../lib/exercises.js';
import { newId } from '../lib/ids.js';

export const feedApi = Router();

/** 动态快捷回应（预设标签，类似朋友圈的轻互动）：code 固定这 4 个，文案由前端展示 */
export const REACTIONS = ['awesome', 'keep', 'me_too', 'stretch'];

/** 某条动态（或一批动态）的回应统计：{ [checkinId]: [{ code, count, mine }] }（4 个预设都返回，count 可为 0） */
async function reactionsByCheckin(checkinIds, viewer) {
  const map = new Map();
  if (!checkinIds.length) return map;
  const rows = await query(
    `SELECT checkin_id, code, COUNT(*) AS n, MAX(user_id = ?) AS mine
       FROM fit_checkin_reactions
      WHERE checkin_id IN (?)
      GROUP BY checkin_id, code`,
    [viewer || '', checkinIds],
  );
  for (const r of rows) {
    if (!map.has(r.checkin_id)) map.set(r.checkin_id, new Map());
    map.get(r.checkin_id).set(r.code, { count: Number(r.n || 0), mine: Boolean(Number(r.mine || 0)) });
  }
  const out = new Map();
  for (const id of checkinIds) {
    const sub = map.get(id);
    out.set(
      id,
      REACTIONS.map((code) => ({ code, count: sub?.get(code)?.count || 0, mine: sub?.get(code)?.mine || false })),
    );
  }
  return out;
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value;
}

function parseCursor(raw) {
  if (!raw) return null;
  const s = String(raw);
  const idx = s.indexOf('_');
  if (idx <= 0) return null;
  const createdAt = s.slice(0, idx);
  const id = s.slice(idx + 1);
  if (!createdAt || !id) return null;
  return { createdAt, id };
}

/**
 * 首页「大家的打卡」动态流（公开只读，游客可看；登录后额外带 likedByMe / isMine）
 * 只包含：正式打卡（is_makeup=0）且本次公开（is_public=1）且账号公开（feed_visible=1）
 * 排序：提交时间倒序（created_at DESC, id DESC），游标分页
 */
feedApi.get(
  '/feed',
  asyncRoute(async (req, res) => {
    const limit = Math.max(1, Math.min(50, Math.round(Number(req.query.limit || 20)) || 20));
    const cursor = parseCursor(req.query.cursor);
    const viewer = req.user?.id || '';

    const params = [viewer];
    let sql = `
      SELECT c.id, c.user_id, c.checkin_date, c.type, c.type_custom, c.duration_min, c.calories, c.note, c.location, c.items, c.exercises, c.photos, c.created_at,
             u.name, u.avatar, u.avatar_color,
             s.current_streak, s.last_checkin_date,
             (SELECT COUNT(*) FROM fit_checkin_likes l WHERE l.checkin_id = c.id) AS like_count,
             EXISTS(SELECT 1 FROM fit_checkin_likes l2 WHERE l2.checkin_id = c.id AND l2.user_id = ?) AS liked_by_me
      FROM fit_checkins c
      JOIN users u ON u.id = c.user_id
      JOIN fit_user_settings st ON st.user_id = c.user_id AND st.feed_visible = 1
      LEFT JOIN fit_user_stats s ON s.user_id = c.user_id
      WHERE c.is_makeup = 0 AND c.is_public = 1 AND c.admin_hidden = 0`;
    if (cursor) {
      sql += ' AND (c.created_at < ? OR (c.created_at = ? AND c.id < ?))';
      params.push(cursor.createdAt, cursor.createdAt, cursor.id);
    }
    sql += ' ORDER BY c.created_at DESC, c.id DESC LIMIT ?';
    params.push(limit);

    const rows = await query(sql, params);
    const today = dateInTz(BEIJING);
    const reactionMap = await reactionsByCheckin(rows.map((r) => r.id), viewer);

    const items = rows.map((r) => {
      const itemsSnap = Array.isArray(r.items) ? r.items : parseJson(r.items, []);
      const photos = Array.isArray(r.photos) ? r.photos : parseJson(r.photos, []);
      // v5.0 多项运动：exercises = [{ type, typeCustom, typeLabel, durationMin }]（老记录回退为单个项目）
      const exercises = exerciseListFromRow(r);
      return {
        id: r.id,
        user: { id: r.user_id, name: r.name || '健身用户', avatar: r.avatar || null, avatarColor: r.avatar_color || '#ff2b4e' },
        createdAt: r.created_at,
        checkinDate: String(r.checkin_date),
        type: r.type,
        typeCustom: r.type === 'other' ? r.type_custom || '' : '',
        typeLabel: summaryTypeLabel(exercises),
        exercises,
        durationMin: Number(r.duration_min),
        calories: r.calories != null ? Number(r.calories) : null,
        note: r.note || '',
        location: r.location || '',
        items: Array.isArray(itemsSnap) ? itemsSnap : [],
        photos: Array.isArray(photos) ? photos : [],
        streakDays: computeValidStreak({ current_streak: r.current_streak, last_checkin_date: r.last_checkin_date }, today),
        likeCount: Number(r.like_count || 0),
        likedByMe: Boolean(Number(r.liked_by_me)),
        reactions: reactionMap.get(r.id) || [],
        isMine: Boolean(req.user && req.user.id === r.user_id),
      };
    });

    const last = rows[rows.length - 1];
    const nextCursor = rows.length === limit && last ? `${last.created_at}_${last.id}` : null;
    res.json({ items, nextCursor, today });
  }),
);

/** 可被点赞 / 举报的动态：公开的正式打卡，且发布者账号公开 */
async function loadPublicCheckin(id) {
  const rows = await query(
    `SELECT c.*, st.feed_visible
       FROM fit_checkins c
       JOIN fit_user_settings st ON st.user_id = c.user_id
      WHERE c.id = ?`,
    [id],
  );
  const row = rows[0];
  if (!row || Number(row.is_makeup) === 1 || Number(row.is_public) !== 1 || Number(row.feed_visible) !== 1 || Number(row.admin_hidden) === 1) {
    return null;
  }
  return row;
}

async function likeCountOf(checkinId) {
  const rows = await query('SELECT COUNT(*) AS n FROM fit_checkin_likes WHERE checkin_id = ?', [checkinId]);
  return Number(rows[0]?.n || 0);
}

/** 点赞（幂等） */
feedApi.post(
  '/checkins/:id/like',
  requireLogin,
  asyncRoute(async (req, res) => {
    const target = await loadPublicCheckin(req.params.id);
    if (!target) return res.status(404).json({ error: '动态不存在或已隐藏', code: 'NOT_FOUND' });
    await query('INSERT IGNORE INTO fit_checkin_likes (checkin_id, user_id, created_at) VALUES (?, ?, ?)', [target.id, req.user.id, nowIso()]);
    res.json({ liked: true, likeCount: await likeCountOf(target.id) });
  }),
);

/** 取消赞（幂等） */
feedApi.delete(
  '/checkins/:id/like',
  requireLogin,
  asyncRoute(async (req, res) => {
    const target = await loadPublicCheckin(req.params.id);
    if (!target) return res.status(404).json({ error: '动态不存在或已隐藏', code: 'NOT_FOUND' });
    await query('DELETE FROM fit_checkin_likes WHERE checkin_id = ? AND user_id = ?', [target.id, req.user.id]);
    res.json({ liked: false, likeCount: await likeCountOf(target.id) });
  }),
);

/** 快捷回应（切换）：POST /checkins/:id/reactions { code } → 已回应则取消，否则加上；返回该动态最新的 { reactions } */
feedApi.post(
  '/checkins/:id/reactions',
  requireLogin,
  asyncRoute(async (req, res) => {
    const code = String(req.body?.code || '').trim();
    if (!REACTIONS.includes(code)) return res.status(400).json({ error: '不支持的回应类型', code: 'BAD_REACTION' });
    const target = await loadPublicCheckin(req.params.id);
    if (!target) return res.status(404).json({ error: '动态不存在或已隐藏', code: 'NOT_FOUND' });
    const existed = await query('SELECT 1 FROM fit_checkin_reactions WHERE checkin_id = ? AND user_id = ? AND code = ?', [target.id, req.user.id, code]);
    if (existed.length) {
      await query('DELETE FROM fit_checkin_reactions WHERE checkin_id = ? AND user_id = ? AND code = ?', [target.id, req.user.id, code]);
    } else {
      await query('INSERT IGNORE INTO fit_checkin_reactions (checkin_id, user_id, code, created_at) VALUES (?, ?, ?, ?)', [target.id, req.user.id, code, nowIso()]);
    }
    const map = await reactionsByCheckin([target.id], req.user.id);
    res.json({ reactions: map.get(target.id) || [] });
  }),
);

/** 举报动态（原因：广告引流 / 辱骂攻击 / 色情低俗 / 虚假打卡 / 其他） */
feedApi.post(
  '/checkins/:id/report',
  requireLogin,
  asyncRoute(async (req, res) => {
    const target = await loadPublicCheckin(req.params.id);
    if (!target) return res.status(404).json({ error: '动态不存在或已隐藏', code: 'NOT_FOUND' });
    const REASONS = ['广告引流', '辱骂攻击', '色情低俗', '虚假打卡', '其他'];
    const rawReason = String(req.body?.reason || '其他').trim();
    const reason = REASONS.includes(rawReason) ? rawReason : '其他';
    const detail = String(req.body?.detail || '').trim().slice(0, 200);
    // 同一用户对同一条动态只保留一条举报（重复提交视为更新原因/补充说明，幂等）
    await query(
      `INSERT INTO fit_reports (id, checkin_id, reporter_id, reason, detail, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?)
       ON DUPLICATE KEY UPDATE reason = VALUES(reason), detail = VALUES(detail)`,
      [newId('fitr'), target.id, req.user.id, reason, detail, nowIso()],
    );
    res.status(201).json({ ok: true });
  }),
);
