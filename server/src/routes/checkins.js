import { Router } from 'express';
import { asyncRoute, HttpError } from '../lib/async-route.js';
import { requireLogin } from '../lib/auth.js';
import { query, transaction } from '../mysql.js';
import { ensureUser, statsView } from '../lib/users.js';
import { TYPES, recomputeStats, unlockAchievements } from '../lib/calc.js';
import {
  exerciseListFromRow,
  summaryTypeLabel,
  sanitizeSubmittedExercises,
  estimateExercisesCalories,
  sanitizeTypeCustom,
} from '../lib/exercises.js';
import {
  addDays,
  dateInTz,
  diffDays,
  isValidDate,
  isValidMonth,
  monthOf,
  monthRange,
  nowIso,
  weekRange,
  weekdayOf,
} from '../lib/date.js';
import { findSensitive } from '../lib/sensitive.js';
import { newId } from '../lib/ids.js';
import { photoUpload, removePhotoFiles, sanitizePhotos, UPLOAD_URL_PREFIX } from '../lib/uploads.js';
import { clientIp, ipLocate, reverseGeocode, sanitizeLocation, searchPlaces } from '../lib/location.js';

export const checkinsApi = Router();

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

export function checkinView(row, today) {
  const photos = parseJson(row.photos, []);
  const items = parseJson(row.items, []);
  // v5.0 多项运动：exercises 为 [{ type, typeCustom, typeLabel, durationMin }]；老记录自动回退为单个项目
  const exercises = exerciseListFromRow(row);
  return {
    id: row.id,
    planId: row.plan_id || null,
    checkinDate: String(row.checkin_date),
    type: row.type,
    typeCustom: row.type === 'other' ? row.type_custom || '' : '',
    typeLabel: summaryTypeLabel(exercises),
    exercises,
    durationMin: Number(row.duration_min),
    calories: row.calories != null ? Number(row.calories) : null,
    note: row.note || '',
    location: row.location || '',
    items: Array.isArray(items) ? items : [],
    photos: Array.isArray(photos) ? photos : [],
    isMakeup: Number(row.is_makeup) === 1,
    isPublic: Number(row.is_public) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    canUndo: today ? Number(row.is_makeup) !== 1 && String(row.checkin_date) === today : false,
  };
}

function sanitizeItems(input) {
  if (!Array.isArray(input)) return null;
  return input
    .slice(0, 20)
    .map((it) => ({ title: String(it?.title || '').trim().slice(0, 40), meta: String(it?.meta || '').trim().slice(0, 30) }))
    .filter((it) => it.title);
}

/** 本周 7 天状态条：done 正式 / makeup 补卡 / missed 漏打 / today 今天未打 / todo 未到 */
function buildWeek(today, rows) {
  const map = new Map(rows.map((r) => [String(r.checkin_date), r]));
  const { start } = weekRange(today);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    const r = map.get(date);
    const isToday = date === today;
    let state;
    if (r) state = Number(r.is_makeup) === 1 ? 'makeup' : 'done';
    else if (isToday) state = 'today';
    else if (date < today) state = 'missed';
    else state = 'todo';
    return { date, weekday: i + 1, isToday, state };
  });
}

/** 今日概览：今天日期与星期 + 今日打卡状态 + 本周条 + 补卡券（「计划」功能已下线，不再返回计划/任务） */
checkinsApi.get(
  '/today',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile, settings } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    const wd = weekdayOf(today);

    const [todayCheckin] = await query('SELECT * FROM fit_checkins WHERE user_id = ? AND checkin_date = ?', [req.user.id, today]);
    const { start, end } = weekRange(today);
    const weekRows = await query('SELECT * FROM fit_checkins WHERE user_id = ? AND checkin_date BETWEEN ? AND ?', [req.user.id, start, end]);

    res.json({
      date: today,
      weekday: wd,
      checkedIn: Boolean(todayCheckin),
      checkin: todayCheckin ? checkinView(todayCheckin, today) : null,
      makeupCards: Number(settings.makeup_cards || 0),
      week: buildWeek(today, weekRows),
    });
  }),
);

/**
 * 上传打卡照片：multipart/form-data，字段名 photos（1–3 张，单张 ≤ 5MB，JPG/PNG/WebP）
 * 成功返回 { urls: ['/fit/uploads/fitimg_xxx.jpg'] }，再把 urls 放进 POST /checkins 的 photos
 */
checkinsApi.post('/uploads', requireLogin, (req, res, next) => {
  photoUpload(req, res, (err) => {
    if (err) return next(err);
    const files = Array.isArray(req.files) ? req.files : [];
    if (!files.length) return res.status(400).json({ error: '请选择要上传的照片（字段名 photos）' });
    res.status(201).json({ urls: files.map((f) => `${UPLOAD_URL_PREFIX}/${f.filename}`) });
  });
});

/**
 * 定位逆地理编码：GET /geo/reverse?lng=113.93&lat=22.53 → { name: '广东省深圳市南山区·xx' }
 * 浏览器先拿经纬度再调用；返回的地点名放进 POST /checkins 的 location，经纬度本身不落库
 */
checkinsApi.get(
  '/geo/reverse',
  requireLogin,
  asyncRoute(async (req, res) => {
    const name = await reverseGeocode(req.query.lng, req.query.lat);
    res.json({ name });
  }),
);

/**
 * 浏览器定位不可用（WebView / 未授权 / 超时）时的兜底：按访问 IP 估算到城市级
 * 返回 { name: '广东省深圳市', city: '深圳市' }；内网 IP / 查不到时两者为空串（前端转为搜索 + 手动输入）
 */
checkinsApi.get(
  '/geo/ip',
  requireLogin,
  asyncRoute(async (req, res) => {
    const info = await ipLocate(clientIp(req));
    res.json({ name: info.name || '', city: info.city || '' });
  }),
);

/**
 * 地点选择（类微信朋友圈“所在位置”）：
 * GET /geo/places?lng=&lat=&keyword=&city=
 * - 不传 keyword + 传 lng/lat → 2km 内周边地点（按距离排序）
 * - 传 keyword → 搜索地点（有坐标按距离排序并带 distance；无坐标用 city 限定城市）
 * 返回 { places: [{ name, address, district, city, distance }] }
 */
checkinsApi.get(
  '/geo/places',
  requireLogin,
  asyncRoute(async (req, res) => {
    const num = (v) => (v === undefined || v === null || v === '' ? NaN : Number(v));
    const places = await searchPlaces({
      lng: num(req.query.lng),
      lat: num(req.query.lat),
      keyword: req.query.keyword,
      city: req.query.city,
    });
    res.json({ places });
  }),
);

/**
 * 打卡：正式打卡（默认今天）或补卡（useMakeup + date）
 * - 每天仅 1 条记录（唯一索引）
 * - 补卡：过去 1–7 天内、该日无记录、消耗 1 张补卡券；补卡永不公开
 * - 备注公开到首页前做敏感词校验
 */
checkinsApi.post(
  '/checkins',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile, settings } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    const body = req.body || {};
    const useMakeup = Boolean(body.useMakeup);

    // v5.0 多项运动：优先读 exercises（1–6 项，每项类型 + 可选自定义名 + 时长，合计 1–600 分钟）；
    // 未传 exercises 时兼容旧客户端按单项目 type/typeCustom/durationMin 处理
    let exercises;
    if (Array.isArray(body.exercises)) {
      const parsed = sanitizeSubmittedExercises(body.exercises);
      if (!parsed.ok) return res.status(400).json({ error: parsed.error });
      exercises = parsed.list;
    } else {
      const t = String(body.type || '');
      if (!TYPES.includes(t)) return res.status(400).json({ error: '请选择训练类型（力量 / 有氧 / 拉伸 / 其他）' });
      const tc = t === 'other' ? sanitizeTypeCustom(body.typeCustom) : '';
      const dm = Math.round(Number(body.durationMin));
      if (!Number.isFinite(dm) || dm < 1 || dm > 600) {
        return res.status(400).json({ error: '训练时长需为 1–600 分钟' });
      }
      exercises = [{ type: t, typeCustom: tc, durationMin: dm }];
    }
    // 兼容旧字段：type/type_custom 取第一项，duration_min 为所有项目的合计时长（排行榜、时长统计、徽章时长都按合计）
    const type = exercises[0].type;
    const typeCustom = exercises[0].typeCustom;
    const durationMin = exercises.reduce((s, e) => s + e.durationMin, 0);
    const note = String(body.note ?? '').trim().slice(0, 500);
    // 定位（选填）：客户端提交的是 /geo/reverse 返回的地点名称文本，只保留文本、限长 120
    const location = sanitizeLocation(body.location);

    let checkinDate;
    if (useMakeup) {
      checkinDate = String(body.date || '');
      if (!isValidDate(checkinDate)) return res.status(400).json({ error: '请选择要补卡的日期' });
      const gap = diffDays(checkinDate, today);
      if (gap < 1 || gap > 7) return res.status(400).json({ error: '只能补过去 7 天内漏打的日期' });
    } else {
      checkinDate = today;
    }

    const [existing] = await query('SELECT id FROM fit_checkins WHERE user_id = ? AND checkin_date = ?', [req.user.id, checkinDate]);
    if (existing) {
      if (useMakeup) return res.status(409).json({ error: '该日已有打卡记录，不能补卡', code: 'DATE_TAKEN' });
      return res.status(409).json({ error: '今日已打卡，可先撤销再重新打卡', code: 'ALREADY_CHECKED_IN' });
    }

    const isPublic = useMakeup ? 0 : body.isPublic === false ? 0 : 1;
    // 照片：只接受本站 /uploads 返回的地址，最多 3 张；补卡可带照片但永不公开
    const photos = sanitizePhotos(body.photos);
    if (isPublic) {
      // 定位、各项运动的自定义名称都可手动填写，公开前与备注一起做敏感词校验
      const customHit = exercises.map((e) => findSensitive(e.typeCustom)).find(Boolean) || '';
      const hit = findSensitive(note) || findSensitive(location) || customHit;
      if (hit) {
        return res
          .status(400)
          .json({ error: `备注、定位或运动名称包含敏感词「${hit}」，无法公开到首页；请修改内容或关闭「公开到首页」`, code: 'SENSITIVE' });
      }
    }

    if (useMakeup && Number(settings.makeup_cards || 0) < 1) {
      return res.status(400).json({ error: '补卡券不足（每自然月发放 1 张，持有上限 3 张）', code: 'NO_MAKEUP_CARD' });
    }
    // 计划功能已下线：不再从计划生成动作快照，仅保留旧接口传入 items 的兼容（新前端不再传）
    const snapshot = sanitizeItems(body.items) || [];

    // 未手填消耗：按「每项时长 × 该类型强度系数」求和估算
    const calories =
      body.calories === null || body.calories === undefined || body.calories === ''
        ? estimateExercisesCalories(exercises)
        : Math.max(0, Math.min(5000, Math.round(Number(body.calories) || 0)));

    const id = newId('fitc');
    const now = nowIso();
    const result = await transaction(async (conn) => {
      await conn.query(
        `INSERT INTO fit_checkins
           (id, user_id, plan_id, checkin_date, type, type_custom, duration_min, calories, note, location, photos, items, exercises, is_makeup, is_public, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          req.user.id,
          null,
          checkinDate,
          type,
          typeCustom,
          durationMin,
          calories,
          note,
          location,
          JSON.stringify(photos),
          JSON.stringify(snapshot),
          JSON.stringify(exercises),
          useMakeup ? 1 : 0,
          isPublic,
          now,
          now,
        ],
      );
      if (useMakeup) {
        await conn.query('UPDATE fit_user_settings SET makeup_cards = makeup_cards - 1, updated_at = ? WHERE user_id = ?', [now, req.user.id]);
      }
      const stats = await recomputeStats(conn, req.user.id);
      const unlocked = useMakeup ? [] : await unlockAchievements(conn, req.user.id, stats, today);
      return { stats, unlocked };
    });

    const [row] = await query('SELECT * FROM fit_checkins WHERE id = ?', [id]);
    const [st] = await query('SELECT * FROM fit_user_settings WHERE user_id = ?', [req.user.id]);
    res.status(201).json({
      checkin: checkinView(row, today),
      stats: statsView(result.stats, today),
      unlocked: result.unlocked,
      makeupCards: Number(st.makeup_cards || 0),
    });
  }),
);

/** 某月全部打卡记录（月历用） */
checkinsApi.get(
  '/checkins',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile, settings } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    const month = String(req.query.month || monthOf(today));
    if (!isValidMonth(month)) return res.status(400).json({ error: '月份格式应为 YYYY-MM' });
    const { start, end } = monthRange(month);
    const rows = await query(
      'SELECT * FROM fit_checkins WHERE user_id = ? AND checkin_date BETWEEN ? AND ? ORDER BY checkin_date ASC',
      [req.user.id, start, end],
    );
    res.json({
      month,
      today,
      makeupCards: Number(settings.makeup_cards || 0),
      days: rows.map((r) => {
        const exercises = exerciseListFromRow(r);
        return {
          id: r.id,
          date: String(r.checkin_date),
          type: r.type,
          typeLabel: summaryTypeLabel(exercises),
          exercises,
          durationMin: Number(r.duration_min),
          calories: r.calories != null ? Number(r.calories) : null,
          isMakeup: Number(r.is_makeup) === 1,
          isPublic: Number(r.is_public) === 1,
          hasNote: Boolean(r.note),
        };
      }),
    });
  }),
);

/** 某日打卡详情 */
checkinsApi.get(
  '/checkins/:date',
  requireLogin,
  asyncRoute(async (req, res) => {
    if (!isValidDate(req.params.date)) return res.status(400).json({ error: '日期格式应为 YYYY-MM-DD' });
    const { profile } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    const [row] = await query('SELECT * FROM fit_checkins WHERE user_id = ? AND checkin_date = ?', [req.user.id, req.params.date]);
    if (!row) return res.status(404).json({ error: '该日没有打卡记录' });
    res.json({ checkin: checkinView(row, today) });
  }),
);

/** 撤销打卡：仅当天创建的正式打卡；补卡不可撤销；动态与点赞一并删除 */
checkinsApi.delete(
  '/checkins/:id',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile } = await ensureUser(req.user);
    const today = dateInTz(profile.timezone);
    const [row] = await query('SELECT * FROM fit_checkins WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    if (!row) return res.status(404).json({ error: '打卡记录不存在' });
    if (Number(row.is_makeup) === 1) throw new HttpError(400, '补卡记录不可撤销', 'MAKEUP_READONLY');
    if (String(row.checkin_date) !== today) throw new HttpError(400, '只能撤销当天的打卡', 'NOT_TODAY');

    const stats = await transaction(async (conn) => {
      await conn.query('DELETE FROM fit_checkin_likes WHERE checkin_id = ?', [row.id]);
      await conn.query('DELETE FROM fit_checkins WHERE id = ? AND user_id = ?', [row.id, req.user.id]);
      return recomputeStats(conn, req.user.id);
    });
    // 撤销后同步清理这条打卡上传的照片文件（动态与点赞已在事务内删除）
    const oldPhotos = parseJson(row.photos, []);
    if (Array.isArray(oldPhotos) && oldPhotos.length) removePhotoFiles(oldPhotos);
    res.json({ ok: true, stats: statsView(stats, today) });
  }),
);
