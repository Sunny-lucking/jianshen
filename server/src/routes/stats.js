import { Router } from 'express';
import { asyncRoute } from '../lib/async-route.js';
import { requireLogin } from '../lib/auth.js';
import { query } from '../mysql.js';
import { ensureUser, statsView } from '../lib/users.js';
import { TYPE_LABEL, TYPES } from '../lib/calc.js';
import { exerciseListFromRow } from '../lib/exercises.js';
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
      `SELECT checkin_date, type, type_custom, duration_min, exercises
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
      // 多项运动（v5.0）：按每项运动的时长分别计入对应训练类型；老记录回退为单个项目
      for (const ex of exerciseListFromRow(r)) {
        const cur = byType.get(ex.type) || { type: ex.type, count: 0, minutes: 0 };
        cur.count += 1;
        cur.minutes += ex.durationMin;
        byType.set(ex.type, cur);
      }
    }

    const series = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const v = byDate.get(d);
      series.push({ date: d, count: v?.count || 0, minutes: v?.minutes || 0 });
    }

    let typeMinutesTotal = 0;
    for (const v of byType.values()) typeMinutesTotal += v.minutes;

    const typeDist = TYPES.map((t) => {
      const v = byType.get(t) || { count: 0, minutes: 0 };
      return {
        type: t,
        label: TYPE_LABEL[t] || t,
        count: v.count,
        minutes: v.minutes,
        pct: typeMinutesTotal > 0 ? Math.round((v.minutes / typeMinutesTotal) * 100) : 0,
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

/**
 * 体重记录变化后，把健身资料的「当前体重」同步为最新一条体重记录，并维护起点体重 start_weight_kg（目标体重进度条基线）
 * - 起点只确定一次：第一次记录体重前资料里已填的体重优先（先填 79 再记录 78.5 → 起点 79，进度立刻可见）；
 *   否则用最早一条体重记录；之后手动改「体重」不会再改起点
 * - 体重记录全部删除后清空起点（进度条回到「记录一次体重后显示进度」），当前体重保留最后同步值
 */
async function syncWeightProfile(userId, opts = {}) {
  const { isFirstRecord = false, profile = null } = opts;
  const rows = await query(
    'SELECT weight_kg FROM fit_body_records WHERE user_id = ? AND weight_kg IS NOT NULL ORDER BY record_date ASC, id ASC',
    [userId],
  );
  if (!rows.length) {
    await query('UPDATE fit_user_profiles SET start_weight_kg = NULL, updated_at = ? WHERE user_id = ?', [nowIso(), userId]);
    return;
  }
  const latest = Number(rows[rows.length - 1].weight_kg);
  let start = profile && profile.start_weight_kg != null ? Number(profile.start_weight_kg) : null;
  if (start == null) {
    const pre = profile && profile.weight_kg != null ? Number(profile.weight_kg) : null;
    if (isFirstRecord && pre != null && Math.abs(pre - latest) >= 0.05) start = pre;
    else start = Number(rows[0].weight_kg);
  }
  await query('UPDATE fit_user_profiles SET weight_kg = ?, start_weight_kg = ?, updated_at = ? WHERE user_id = ?', [
    latest,
    start,
    nowIso(),
    userId,
  ]);
}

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

    // 是否「第一次记录体重」：排除同一天被覆盖的旧记录后，之前没有任何带体重的记录
    const [prevWeight] = await query(
      'SELECT COUNT(*) AS n FROM fit_body_records WHERE user_id = ? AND weight_kg IS NOT NULL AND record_date <> ?',
      [req.user.id, recordDate],
    );
    const isFirstWeightRecord = Number(prevWeight?.n || 0) === 0;

    const now = nowIso();
    await query(
      `INSERT INTO fit_body_records (id, user_id, record_date, weight_kg, body_fat_pct, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE weight_kg = VALUES(weight_kg), body_fat_pct = VALUES(body_fat_pct), updated_at = VALUES(updated_at)`,
      [newId('fitb'), req.user.id, recordDate, weightKg, bodyFatPct, now, now],
    );
    // 带了体重：同步健身资料里的「当前体重」与起点体重，让「我的」目标体重进度条实时变化
    if (weightKg != null) await syncWeightProfile(req.user.id, { isFirstRecord: isFirstWeightRecord, profile });
    const rows = await query('SELECT * FROM fit_body_records WHERE user_id = ? AND record_date = ?', [req.user.id, recordDate]);
    res.status(201).json({ record: recordView(rows[0]) });
  }),
);

statsApi.delete(
  '/body-records/:id',
  requireLogin,
  asyncRoute(async (req, res) => {
    const [row] = await query('SELECT id, weight_kg FROM fit_body_records WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    if (!row) return res.status(404).json({ error: '记录不存在' });
    await query('DELETE FROM fit_body_records WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    // 删除的是体重记录：当前体重回退到剩余最新一条（全删则清空起点，进度条等待下一次记录）
    if (row.weight_kg != null) {
      const { profile } = await ensureUser(req.user);
      await syncWeightProfile(req.user.id, { profile });
    }
    res.json({ ok: true });
  }),
);
