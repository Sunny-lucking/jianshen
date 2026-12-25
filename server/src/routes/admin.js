import { Router } from 'express';
import crypto from 'node:crypto';
import { CONFIG } from '../config.js';
import { asyncRoute } from '../lib/async-route.js';
import { query } from '../mysql.js';
import { addDays, BEIJING, dateInTz, nowIso } from '../lib/date.js';
import { ADMIN_HTML } from '../lib/admin-page.js';

/** 管理后台接口：挂在 /fit/api/admin/*，用请求头 x-admin-token 校验口令（FIT_ADMIN_TOKEN） */
export const adminApi = Router();
/** 管理后台页面：挂在 /fit/admin（页面本身不含数据，所有数据都需口令调接口） */
export const adminPage = Router();

function tokenOk(req) {
  const expected = CONFIG.admin.token;
  if (!expected) return false;
  const given = String(req.headers['x-admin-token'] || req.query.token || '').trim();
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

adminApi.use('/admin', (req, res, next) => {
  if (!CONFIG.admin.token) {
    return res.status(503).json({ error: '管理后台未配置（FIT_ADMIN_TOKEN）', code: 'ADMIN_DISABLED' });
  }
  if (!tokenOk(req)) {
    return res.status(401).json({ error: '管理口令不正确', code: 'ADMIN_UNAUTHORIZED' });
  }
  next();
});

function parsePhotos(value) {
  let arr = value;
  if (typeof arr === 'string') {
    try {
      arr = JSON.parse(arr);
    } catch {
      arr = [];
    }
  }
  return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
}

/** 举报列表（status=pending 只看待处理；all 看全部） */
adminApi.get(
  '/admin/reports',
  asyncRoute(async (req, res) => {
    const status = String(req.query.status || 'pending') === 'all' ? 'all' : 'pending';
    const where = status === 'all' ? '' : "WHERE r.status = 'pending'";
    const rows = await query(
      `SELECT r.id, r.checkin_id, r.reason, r.detail, r.status, r.created_at AS reported_at, r.handled_at,
              c.id AS c_id, c.user_id AS author_id, c.checkin_date, c.type, c.duration_min, c.note, c.location, c.photos,
              c.is_public, c.is_makeup, c.admin_hidden, c.created_at AS checkin_created_at,
              u.name AS author_name, ur.name AS reporter_name
         FROM fit_reports r
         LEFT JOIN fit_checkins c ON c.id = r.checkin_id
         LEFT JOIN users u ON u.id = c.user_id
         JOIN users ur ON ur.id = r.reporter_id
         ${where}
        ORDER BY r.created_at DESC
        LIMIT 200`,
    );
    const [cnt] = await query("SELECT SUM(status = 'pending') AS pending, COUNT(*) AS total FROM fit_reports");
    res.json({
      reports: rows.map((r) => ({
        id: r.id,
        checkinId: r.checkin_id,
        reason: r.reason,
        detail: r.detail || '',
        status: r.status || 'pending',
        reportedAt: r.reported_at,
        handledAt: r.handled_at || null,
        reporterName: r.reporter_name || '用户',
        authorName: r.author_name || '已注销用户',
        checkinDate: r.checkin_date ? String(r.checkin_date) : '',
        type: r.type || '',
        durationMin: r.duration_min != null ? Number(r.duration_min) : null,
        note: r.note || '',
        location: r.location || '',
        photos: parsePhotos(r.photos),
        isPublic: Number(r.is_public) === 1,
        adminHidden: Number(r.admin_hidden) === 1,
        checkinMissing: !r.c_id,
      })),
      counts: { pending: Number(cnt?.pending || 0), total: Number(cnt?.total || 0) },
    });
  }),
);

/**
 * 处理举报：action = hide（下架动态：admin_hidden=1，该动态所有待处理举报一并标记 hidden）
 *            | dismiss（忽略举报）| restore（恢复显示：admin_hidden=0）
 */
adminApi.post(
  '/admin/reports/:id/action',
  asyncRoute(async (req, res) => {
    const action = String(req.body?.action || '');
    const [report] = await query('SELECT * FROM fit_reports WHERE id = ?', [req.params.id]);
    if (!report) return res.status(404).json({ error: '举报不存在' });
    const now = nowIso();
    if (action === 'dismiss') {
      await query("UPDATE fit_reports SET status = 'dismissed', handled_at = ? WHERE id = ?", [now, report.id]);
      return res.json({ ok: true, status: 'dismissed' });
    }
    if (action === 'hide') {
      await query('UPDATE fit_checkins SET admin_hidden = 1 WHERE id = ?', [report.checkin_id]);
      await query("UPDATE fit_reports SET status = 'hidden', handled_at = ? WHERE checkin_id = ? AND status = 'pending'", [now, report.checkin_id]);
      return res.json({ ok: true, status: 'hidden' });
    }
    if (action === 'restore') {
      await query('UPDATE fit_checkins SET admin_hidden = 0 WHERE id = ?', [report.checkin_id]);
      await query("UPDATE fit_reports SET status = 'restored', handled_at = ? WHERE id = ?", [now, report.id]);
      return res.json({ ok: true, status: 'restored' });
    }
    return res.status(400).json({ error: '未知操作' });
  }),
);

/** 意见反馈列表（status=new 只看未处理；all 看全部） */
adminApi.get(
  '/admin/feedback',
  asyncRoute(async (req, res) => {
    const status = String(req.query.status || 'new') === 'all' ? 'all' : 'new';
    const where = status === 'all' ? '' : "WHERE f.status = 'new'";
    const rows = await query(
      `SELECT f.id, f.user_id, f.content, f.contact, f.page, f.status, f.created_at, f.handled_at, u.name AS user_name
         FROM fit_feedback f
         LEFT JOIN users u ON u.id = f.user_id
         ${where}
        ORDER BY f.created_at DESC
        LIMIT 200`,
    );
    const [cnt] = await query("SELECT SUM(status = 'new') AS news, COUNT(*) AS total FROM fit_feedback");
    res.json({
      feedback: rows.map((r) => ({
        id: r.id,
        userName: r.user_name || '用户',
        content: r.content,
        contact: r.contact || '',
        page: r.page || '',
        status: r.status,
        createdAt: r.created_at,
        handledAt: r.handled_at || null,
      })),
      counts: { news: Number(cnt?.news || 0), total: Number(cnt?.total || 0) },
    });
  }),
);

/** 处理反馈：action = done | reopen */
adminApi.post(
  '/admin/feedback/:id/action',
  asyncRoute(async (req, res) => {
    const action = String(req.body?.action || '');
    const [row] = await query('SELECT id FROM fit_feedback WHERE id = ?', [req.params.id]);
    if (!row) return res.status(404).json({ error: '反馈不存在' });
    if (action === 'done') {
      await query("UPDATE fit_feedback SET status = 'done', handled_at = ? WHERE id = ?", [nowIso(), row.id]);
      return res.json({ ok: true, status: 'done' });
    }
    if (action === 'reopen') {
      await query("UPDATE fit_feedback SET status = 'new', handled_at = NULL WHERE id = ?", [row.id]);
      return res.json({ ok: true, status: 'new' });
    }
    return res.status(400).json({ error: '未知操作' });
  }),
);

/** 运营数据看板（最小版）：核心总量 + 最近 7 天每日打卡人数/次数 */
adminApi.get(
  '/admin/stats',
  asyncRoute(async (_req, res) => {
    const today = dateInTz(BEIJING);
    const since7 = addDays(today, -6);
    const sinceIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const [tot] = await query(
      `SELECT
         (SELECT COUNT(*) FROM fit_user_profiles) AS users,
         (SELECT COUNT(*) FROM fit_user_profiles WHERE created_at >= ?) AS new_users_7d,
         (SELECT COUNT(*) FROM fit_checkins WHERE is_makeup = 0) AS formal_total,
         (SELECT COUNT(*) FROM fit_checkins WHERE is_makeup = 1) AS makeup_total,
         (SELECT COUNT(*) FROM fit_checkins WHERE is_makeup = 0 AND checkin_date = ?) AS today_checkins,
         (SELECT COUNT(DISTINCT user_id) FROM fit_checkins WHERE is_makeup = 0 AND checkin_date = ?) AS today_users,
         (SELECT COUNT(*) FROM fit_checkins WHERE is_makeup = 0 AND checkin_date BETWEEN ? AND ?) AS week_checkins,
         (SELECT COUNT(DISTINCT user_id) FROM fit_checkins WHERE is_makeup = 0 AND checkin_date BETWEEN ? AND ?) AS week_users,
         (SELECT COUNT(*) FROM fit_checkins WHERE is_makeup = 0 AND is_public = 1 AND admin_hidden = 0) AS public_posts,
         (SELECT COUNT(*) FROM fit_checkin_likes) AS likes,
         (SELECT COUNT(*) FROM fit_checkin_reactions) AS reactions,
         (SELECT COUNT(*) FROM fit_reports WHERE status = 'pending') AS reports_pending,
         (SELECT COUNT(*) FROM fit_feedback WHERE status = 'new') AS feedback_new`,
      [sinceIso, today, today, since7, today, since7, today],
    );
    const daily = await query(
      `SELECT checkin_date, COUNT(*) AS n, COUNT(DISTINCT user_id) AS u
         FROM fit_checkins
        WHERE is_makeup = 0 AND checkin_date BETWEEN ? AND ?
        GROUP BY checkin_date`,
      [since7, today],
    );
    const byDate = new Map(daily.map((r) => [String(r.checkin_date), r]));
    const series = [];
    for (let d = since7; d <= today; d = addDays(d, 1)) {
      series.push({ date: d, checkins: Number(byDate.get(d)?.n || 0), users: Number(byDate.get(d)?.u || 0) });
    }
    res.json({
      today,
      totals: {
        users: Number(tot.users || 0),
        newUsers7d: Number(tot.new_users_7d || 0),
        formalTotal: Number(tot.formal_total || 0),
        makeupTotal: Number(tot.makeup_total || 0),
        todayCheckins: Number(tot.today_checkins || 0),
        todayUsers: Number(tot.today_users || 0),
        weekCheckins: Number(tot.week_checkins || 0),
        weekUsers: Number(tot.week_users || 0),
        publicPosts: Number(tot.public_posts || 0),
        likes: Number(tot.likes || 0),
        reactions: Number(tot.reactions || 0),
        reportsPending: Number(tot.reports_pending || 0),
        feedbackNew: Number(tot.feedback_new || 0),
      },
      series,
    });
  }),
);

/** 管理后台页面（纯静态 HTML，口令与数据都在浏览器里通过接口带 x-admin-token 访问） */
adminPage.get('/', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.type('html').send(ADMIN_HTML);
});
