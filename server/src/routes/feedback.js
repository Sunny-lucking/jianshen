import { Router } from 'express';
import { asyncRoute } from '../lib/async-route.js';
import { requireLogin } from '../lib/auth.js';
import { query } from '../mysql.js';
import { newId } from '../lib/ids.js';
import { nowIso } from '../lib/date.js';

export const feedbackApi = Router();

const MAX_CONTENT = 500;
const RATE_MS = 30 * 1000;

/** 提交意见反馈（需登录）：内容 1–500 字，联系方式选填；同一用户 30 秒内只能提交一次 */
feedbackApi.post(
  '/feedback',
  requireLogin,
  asyncRoute(async (req, res) => {
    const body = req.body || {};
    // 去掉控制字符（保留换行），去首尾空白
    // eslint-disable-next-line no-control-regex
    const content = String(body.content ?? '')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .trim();
    if (!content) return res.status(400).json({ error: '请填写反馈内容', code: 'EMPTY_FEEDBACK' });
    if (content.length > MAX_CONTENT) return res.status(400).json({ error: `反馈内容最多 ${MAX_CONTENT} 字`, code: 'TOO_LONG' });
    const contact = String(body.contact ?? '')
      .replace(/[\r\n]/g, ' ')
      .trim()
      .slice(0, 80);
    const page = String(body.page ?? '').trim().slice(0, 120);

    const [last] = await query('SELECT created_at FROM fit_feedback WHERE user_id = ? ORDER BY created_at DESC LIMIT 1', [req.user.id]);
    const lastTs = last ? Date.parse(last.created_at) : 0;
    if (lastTs && Date.now() - lastTs < RATE_MS) {
      return res.status(429).json({ error: '提交太频繁，请稍后再试', code: 'TOO_FREQUENT' });
    }

    await query(
      'INSERT INTO fit_feedback (id, user_id, content, contact, page, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [newId('fitfb'), req.user.id, content, contact, page, 'new', nowIso()],
    );
    res.status(201).json({ ok: true });
  }),
);
