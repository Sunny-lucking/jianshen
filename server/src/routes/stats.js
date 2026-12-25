import { Router } from 'express';
import { asyncRoute } from '../lib/async-route.js';
import { requireLogin } from '../lib/auth.js';
import { query } from '../mysql.js';
import { ensureUser, statsView } from '../lib/users.js';
import { TYPE_LABEL, TYPES } from '../lib/calc.js';
import { addDays, dateInTz, isValidDate, monthOf, monthRange, nowIso, weekRange } from '../lib/date.js';
import { newId } from '../lib/ids.js';

export const statsApi = Router();

function recordView(row) {
  return {
    id: row.id,
    recordDate: String(row.record_date),
    weightKg: row.weight_kg != null ? Number(row.weight_kg) : null,
    bodyFatPct: row.body_fat_pct != null ? Number(row.body_fat_pct) : null,
  };
}

/** 统计概览：连续 / 累计 + 本周（次数、时长）+ 上周对比 + 本月 */
statsApi.get(
  '/stats/summary',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile, stats } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    const week = weekRange(today);
    const month = monthRange(monthOf(today));
    const lastWeekStarts = { start: addDays(week.start, -7), end: addDays(week.start, -1) };

    const weekRows = await query(
      'SELECT checkin_date, is_makeup, duration_min FROM fit_checkins WHERE user_id = ? AND checkin_date BETWEEN ? AND ?',
      [req.user.id, week.start, today],
    );
    const formalWeek = weekRows.filter((r) => Number(r.is_makeup) === 0);
    const weekCount = formalWeek.length;
    const weekMinutes = formalWeek.reduce((s, r) => s + (Number(r.duration_min) || 0), 0);

    // 上周（上周一至上周日）正式打卡：用于「本周 vs 上周」对比
    const lastWeekRows = await query(
      'SELECT duration_min FROM fit_checkins WHERE user_id = ? AND is_makeup = 0 AND checkin_date BETWEEN ? AND ?',
      [req.user.id, lastWeekStarts.start, lastWeekStarts.end],
    );
    const lastWeekMinutes = lastWeekRows.reduce((s, r) => s + (Number(r.duration_min) || 0), 0);

    const monthRows = await query(
      'SELECT is_makeup, duration_min FROM fit_checkins WHERE user_id = ? AND checkin_date BETWEEN ? AND ?',
      [req.user.id, month.start, today],
    );
    const formalMonth = monthRows.filter((r) => Number(r.is_makeup) === 0);

    res.json({
      today,
      stats: statsView(stats, today),
      week: { start: week.start, end: week.end, count: weekCount, minutes: weekMinutes },
      lastWeek: { start: lastWeekStarts.start, end: lastWeekStarts.end, count: lastWeekRows.length, minutes: lastWeekMinutes },
      month: {
        month: monthOf(today),
        count: formalMonth.length,
        minutes: formalMonth.reduce((s, r) => s + (Number(r.duration_min) || 0), 0),
      },
    });
  }),
);

/** 趋势：每日训练时长序列 + 训练类型分布（均只统计正式打卡） */
statsApi.get(
  '/stats/trend',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    const range = ['week', 'month', '90d'].includes(String(req.query.range)) ? String(req.query.range) : 'week';

    let start;
    let end;
    if (range === 'week') {
      const w = weekRange(today);
      start = w.start;
      end = w.end;
    } else if (range === 'month') {
      const m = monthRange(monthOf(today));
      start = m.start;
      end = m.end;
    } else {
      start = addDays(today, -89);
      end = today;
    }

    const rows = await query(
      `SELECT checkin_date, type, duration_min
         FROM fit_checkins
        WHERE user_id = ? AND is_makeup = 0 AND checkin_date BETWEEN ? AND ?`,
      [req.user.id, start, end],
    );

    const byDate = new Map();
    const byType = new Map();
    let totalMinutes = 0;
    for (const r of rows) {
      const date = String(r.checkin_date);
      const minutes = Number(r.duration_min) || 0;
      totalMinutes += minutes;
      const d = byDate.get(date) || { count: 0, minutes: 0 };
      d.count += 1;
      d.minutes += minutes;
      byDate.set(date, d);
      const t = byType.get(r.type) || { type: r.type, count: 0, minutes: 0 };
      t.count += 1;
      t.minutes += minutes;
      byType.set(r.type, t);
    }

    const series = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const v = byDate.get(d);
      series.push({ date: d, count: v?.count || 0, minutes: v?.minutes || 0 });
    }

    const typeDist = TYPES.map((t) => {
      const v = byType.get(t) || { count: 0, minutes: 0 };
      return {
        type: t,
        label: TYPE_LABEL[t] || t,
        count: v.count,
        minutes: v.minutes,
        pct: totalMinutes > 0 ? Math.round((v.minutes / totalMinutes) * 100) : 0,
      };
    });

    res.json({ range, start, end, today, series, typeDist, totalMinutes, totalCount: rows.length });
  }),
);

/** 体重体脂记录列表（按日期升序） */
statsApi.get(
  '/body-records',
  requireLogin,
  asyncRoute(async (req, res) => {
    await ensureUser(req.user);
    const { from, to } = req.query;
    let sql = 'SELECT * FROM fit_body_records WHERE user_id = ?';
    const params = [req.user.id];
    if (isValidDate(String(from || ''))) {
      sql += ' AND record_date >= ?';
      params.push(String(from));
    }
    if (isValidDate(String(to || ''))) {
      sql += ' AND record_date <= ?';
      params.push(String(to));
    }
    sql += ' ORDER BY record_date ASC LIMIT 400';
    const rows = await query(sql, params);
    res.json({ records: rows.map(recordView) });
  }),
);

/** 新增 / 覆盖同日体重体脂记录（日期默认今天，不能是未来） */
statsApi.post(
  '/body-records',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    const body = req.body || {};
    const recordDate = body.recordDate ? String(body.recordDate) : today;
    if (!isValidDate(recordDate)) return res.status(400).json({ error: '记录日期格式应为 YYYY-MM-DD' });
    if (recordDate > today) return res.status(400).json({ error: '不能记录未来日期的体重' });

    const parseOpt = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? Math.round(n * 10) / 10 : NaN;
    };
    const weightKg = parseOpt(body.weightKg);
    const bodyFatPct = parseOpt(body.bodyFatPct);
    if (Number.isNaN(weightKg) || Number.isNaN(bodyFatPct)) return res.status(400).json({ error: '请输入数字' });
    if (weightKg == null && bodyFatPct == null) return res.status(400).json({ error: '请至少填写体重或体脂率' });
    if (weightKg != null && (weightKg < 20 || weightKg > 400)) return res.status(400).json({ error: '体重需在 20–400 kg 之间' });
    if (bodyFatPct != null && (bodyFatPct < 1 || bodyFatPct > 75)) return res.status(400).json({ error: '体脂率需在 1–75% 之间' });

    const now = nowIso();
    await query(
      `INSERT INTO fit_body_records (id, user_id, record_date, weight_kg, body_fat_pct, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE weight_kg = VALUES(weight_kg), body_fat_pct = VALUES(body_fat_pct), updated_at = VALUES(updated_at)`,
      [newId('fitb'), req.user.id, recordDate, weightKg, bodyFatPct, now, now],
    );
    const rows = await query('SELECT * FROM fit_body_records WHERE user_id = ? AND record_date = ?', [req.user.id, recordDate]);
    res.status(201).json({ record: recordView(rows[0]) });
  }),
);

statsApi.delete(
  '/body-records/:id',
  requireLogin,
  asyncRoute(async (req, res) => {
    const result = await query('DELETE FROM fit_body_records WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    if (!result.affectedRows) return res.status(404).json({ error: '记录不存在' });
    res.json({ ok: true });
  }),
);
